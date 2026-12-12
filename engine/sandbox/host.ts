import { spawn } from 'node:child_process';
import { EXEC_TIMEOUT_MS, MAX_CODE_BYTES, MAX_OUTPUT_BYTES } from '../../shared/constants';
import {
  CHILD_ENTRY,
  RUNTIME_PATH,
  SANDBOX_DIR,
  SANDBOX_LOAD_TIMEOUT_MS,
  SANDBOX_MAX_PROTOCOL_BYTES,
  buildChildEnv,
  buildNodeArgs,
  resolvePyodide,
  supportsNetworkDenial,
} from './policy';
import { sanitizeError } from './sanitize';
import type {
  EventTally,
  ExecutePythonOptions,
  ExecutePythonResult,
  PythonCall,
  PythonExecStatus,
  PythonValue,
  CodeAnalysis,
} from './types';

const FUNCTION_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

function failure(
  status: PythonExecStatus,
  errorType: string,
  line: number | null,
  durationMs: number,
  extra: Partial<ExecutePythonResult> = {},
): ExecutePythonResult {
  const { errorMessage } = sanitizeError(errorType, line);
  return {
    status,
    stdout: '',
    calls: [],
    failedCallIndex: null,
    errorType,
    errorMessage,
    errorLine: line,
    checks: null,
    callChecks: [],
    checksReason: null,
    checksByFunction: null,
    callChecksByFunction: [],
    loops: null,
    functionCalls: null,
    callTimesMs: [],
    durationMs,
    ...extra,
    analysis: extra.analysis ?? null,
  };
}

/** 격리 실행이 가능한 환경인지 확인한다. 불가하면 학생 코드를 실행하지 않는다. */
export function getSandboxAvailability(): { available: boolean; reason: string | null } {
  if (!supportsNetworkDenial()) {
    return { available: false, reason: 'node_permission_network_unsupported' };
  }
  if (resolvePyodide() === null) {
    return { available: false, reason: 'pyodide_not_installed' };
  }
  return { available: true, reason: null };
}

interface RawResult {
  stdout: string;
  calls: PythonValue[];
  error: { type: string; line: number | null } | null;
  failedCallIndex: number | null;
  checks: number | null;
  callChecks: number[];
  checksReason?: string | null;
  checksByFunction?: Record<string, number> | null;
  callChecksByFunction?: Array<Record<string, number>>;
  loops?: EventTally | null;
  functionCalls?: EventTally | null;
  callTimesMs?: number[];
  analysis?: CodeAnalysis;
}

function validCalls(calls: PythonCall[]): boolean {
  return calls.every(
    (call) =>
      FUNCTION_NAME.test(call.functionName) &&
      Array.isArray(call.args) &&
      call.args.every(
        (arg) =>
          ['number', 'boolean', 'string'].includes(typeof arg) ||
          (Array.isArray(arg) && arg.length <= 1000 && arg.every((item) => Number.isSafeInteger(item))),
      ),
  );
}

/**
 * 학생 Python 코드를 별도의 권한 제한 프로세스에서 실행한다. 실행마다 새 프로세스를 띄워
 * 전역 상태가 공유되지 않으며, 시간 초과 시 프로세스를 강제 종료한다.
 */
export async function executePython(
  code: string,
  options: ExecutePythonOptions = {},
): Promise<ExecutePythonResult> {
  const startedAt = Date.now();
  const calls = options.calls ?? [];
  const timeoutMs = options.timeoutMs ?? EXEC_TIMEOUT_MS;

  if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) {
    return failure('runtimeError', 'CodeTooLong', null, 0);
  }
  if (!validCalls(calls)) {
    throw new TypeError('Invalid python call specification');
  }
  const availability = getSandboxAvailability();
  const pyodide = resolvePyodide();
  if (!availability.available || pyodide === null) {
    return failure('unavailable', 'SandboxUnavailable', null, 0);
  }

  const args = buildNodeArgs(
    CHILD_ENTRY,
    [SANDBOX_DIR, pyodide.directory],
    [pyodide.moduleUrl, RUNTIME_PATH],
  );

  return new Promise<ExecutePythonResult>((resolve) => {
    const child = spawn(process.execPath, args, {
      env: buildChildEnv(),
      cwd: SANDBOX_DIR,
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });

    let settled = false;
    let jobStartedAt: number | null = null;
    let protocolBytes = 0;
    let pending = '';
    let loadTimer: NodeJS.Timeout | null = setTimeout(
      () => finish(failure('unavailable', 'SandboxUnavailable', null, 0)),
      SANDBOX_LOAD_TIMEOUT_MS,
    );
    let execTimer: NodeJS.Timeout | null = null;

    function finish(result: ExecutePythonResult): void {
      if (settled) return;
      settled = true;
      if (loadTimer) clearTimeout(loadTimer);
      if (execTimer) clearTimeout(execTimer);
      loadTimer = null;
      execTimer = null;
      child.kill('SIGKILL');
      resolve(result);
    }

    const elapsed = (): number => Date.now() - (jobStartedAt ?? startedAt);
    const partialCalls: PythonValue[] = [];
    const partial = (): Partial<ExecutePythonResult> =>
      jobStartedAt === null
        ? {}
        : { calls: [...partialCalls], failedCallIndex: partialCalls.length < calls.length ? partialCalls.length : null };

    function handleLine(line: string): void {
      let message: { type?: string; payload?: string; value?: string };
      try {
        message = JSON.parse(line) as { type?: string; payload?: string; value?: string };
      } catch {
        finish(failure('runtimeError', 'SandboxCrashed', null, elapsed(), partial()));
        return;
      }
      if (message.type === 'progress' && jobStartedAt !== null && typeof message.value === 'string') {
        try {
          partialCalls.push(JSON.parse(message.value) as PythonValue);
          return;
        } catch {
          finish(failure('runtimeError', 'SandboxCrashed', null, elapsed(), partial()));
          return;
        }
      }
      if (message.type === 'ready' && jobStartedAt === null) {
        if (loadTimer) clearTimeout(loadTimer);
        loadTimer = null;
        jobStartedAt = Date.now();
        execTimer = setTimeout(
          () => finish(failure('timeout', 'Timeout', null, timeoutMs, partial())),
          timeoutMs,
        );
        child.stdin.write(
          `${JSON.stringify({
            code,
            calls,
            maxOutputBytes: MAX_OUTPUT_BYTES,
            countChecks: options.countChecks === true,
            countLoops: options.countLoops === true,
            countCalls: options.countCalls === true,
            timeCalls: options.timeCalls === true,
            isolateCalls: options.isolateCalls === true,
            analyzeOnly: options.analyzeOnly === true,
            reservedNames: options.reservedNames,
          })}\n`,
        );
        return;
      }
      if (message.type === 'result' && typeof message.payload === 'string') {
        finish(toResult(message.payload, elapsed()));
        return;
      }
      finish(failure('runtimeError', 'SandboxCrashed', null, elapsed(), partial()));
    }

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      protocolBytes += Buffer.byteLength(chunk);
      if (protocolBytes > SANDBOX_MAX_PROTOCOL_BYTES) {
        finish(failure('runtimeError', 'OutputLimitExceeded', null, elapsed()));
        return;
      }
      pending += chunk;
      let index = pending.indexOf('\n');
      while (index >= 0 && !settled) {
        const line = pending.slice(0, index);
        pending = pending.slice(index + 1);
        handleLine(line);
        index = pending.indexOf('\n');
      }
    });
    child.stdin.on('error', () => undefined);
    child.on('error', () => finish(failure('unavailable', 'SandboxUnavailable', null, 0)));
    child.on('exit', () => {
      if (jobStartedAt === null) {
        finish(failure('unavailable', 'SandboxUnavailable', null, 0));
      } else {
        finish(failure('runtimeError', 'SandboxCrashed', null, elapsed(), partial()));
      }
    });
  });
}

function toResult(payload: string, durationMs: number): ExecutePythonResult {
  let raw: RawResult;
  try {
    raw = JSON.parse(payload) as RawResult;
  } catch {
    return failure('runtimeError', 'SandboxCrashed', null, durationMs);
  }
  if (raw.error === null) {
    return {
      status: 'ok',
      stdout: raw.stdout,
      calls: raw.calls,
      failedCallIndex: null,
      errorType: null,
      errorMessage: null,
      errorLine: null,
      checks: raw.checks,
      callChecks: raw.callChecks,
      checksReason: raw.checksReason ?? null,
      checksByFunction: raw.checksByFunction ?? null,
      callChecksByFunction: raw.callChecksByFunction ?? [],
      loops: raw.loops ?? null,
      functionCalls: raw.functionCalls ?? null,
      callTimesMs: raw.callTimesMs ?? [],
      analysis: raw.analysis ?? null,
      durationMs,
    };
  }
  const isSyntax = raw.error.type === 'SyntaxError';
  const result = failure(
    isSyntax ? 'syntaxError' : 'runtimeError',
    raw.error.type,
    raw.error.line,
    durationMs,
    {
      stdout: raw.stdout,
      calls: raw.calls,
      failedCallIndex: raw.failedCallIndex,
      checks: raw.checks,
      callChecks: raw.callChecks,
      checksReason: raw.checksReason ?? null,
      checksByFunction: raw.checksByFunction ?? null,
      callChecksByFunction: raw.callChecksByFunction ?? [],
      loops: raw.loops ?? null,
      functionCalls: raw.functionCalls ?? null,
      callTimesMs: raw.callTimesMs ?? [],
    },
  );
  return result;
}
