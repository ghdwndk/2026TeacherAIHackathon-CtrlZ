import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { EXEC_TIMEOUT_MS, MAX_CODE_BYTES, MAX_OUTPUT_BYTES } from '../../shared/constants';
import { executePython, getSandboxAvailability } from '../sandbox/host';
import { SANDBOX_DIR, buildChildEnv, buildNodeArgs, resolvePyodide } from '../sandbox/policy';
import { sanitizeError } from '../sandbox/sanitize';

const availability = getSandboxAvailability();
// pyodide는 아직 공통 package.json에 없어 설치되지 않은 환경에서는 실행 테스트를 건너뛴다.
const runtime = describe.skipIf(!availability.available);

describe('sandbox policy', () => {
  it('권한 모델을 켜고 위험 권한을 부여하지 않는다', () => {
    const args = buildNodeArgs('child.mjs', ['/a']);
    expect(args).toContain('--permission');
    for (const flag of ['--allow-child-process', '--allow-worker', '--allow-net', '--allow-fs-write', '--allow-addons', '--allow-wasi']) {
      expect(args.some((a) => a.startsWith(flag))).toBe(false);
    }
  });

  it('환경변수(API 키 등)를 자식에게 전달하지 않는다', () => {
    process.env.CTRLZ_TEST_SECRET = 'secret';
    expect(buildChildEnv()).toEqual({});
    delete process.env.CTRLZ_TEST_SECRET;
  });

  it('오류 메시지는 원문·경로 없이 짧은 한국어이다', () => {
    const e = sanitizeError('ZeroDivisionError', 3);
    expect(e.errorMessage).toContain('0으로');
    expect(e.errorMessage).toContain('3번째 줄');
    expect(sanitizeError('C:\\evil\\path', null).errorType).toBe('RuntimeError');
  });
});

describe.skipIf(!availability.available)('sandbox process permissions (Node permission model)', () => {
  const pyodide = resolvePyodide()!;
  const probe = (script: string) =>
    spawnSync(
      process.execPath,
      ['--permission', `--allow-fs-read=${SANDBOX_DIR}`, `--allow-fs-read=${pyodide.directory}`, '-e', script],
      { env: {}, encoding: 'utf8', timeout: 20000 },
    );

  it('파일 읽기/쓰기, 자식 프로세스, 네트워크가 거부된다', () => {
    const script = `
      const out = {};
      const t = async (k, f) => { try { await f(); out[k] = 'allowed'; } catch (e) { out[k] = (e.cause && e.cause.code) || e.code || 'denied'; } };
      (async () => {
        await t('read', () => require('fs').readFileSync(process.platform === 'win32' ? 'C:\\\\Windows\\\\win.ini' : '/etc/passwd'));
        await t('write', () => require('fs').writeFileSync('x.txt', 'x'));
        await t('spawn', () => require('child_process').execSync('echo hi'));
        await t('net', () => new Promise((res, rej) => { try { require('net').connect(8080, '127.0.0.1').on('connect', res).on('error', rej); } catch (e) { rej(e); } }));
        console.log(JSON.stringify(out));
      })();`;
    const r = probe(script);
    const out = JSON.parse(r.stdout.trim().split('\n').pop()!);
    expect(out.read).not.toBe('allowed');
    expect(out.write).not.toBe('allowed');
    expect(out.spawn).not.toBe('allowed');
    expect(out.net).not.toBe('allowed');
    expect(out.net).toBe('ERR_ACCESS_DENIED');
  });
});

runtime('executePython', () => {
  it('print 출력을 수집한다', async () => {
    const r = await executePython('print("안녕")\nprint(1+2)');
    expect(r.status).toBe('ok');
    expect(r.stdout).toBe('안녕\n3\n');
    expect(r.errorType).toBeNull();
  }, 40000);

  it('함수를 호출하고 정수 반환값을 얻는다', async () => {
    const r = await executePython('def agePrice(age):\n    return 5000 if age <= 13 else 7000', {
      calls: [
        { functionName: 'agePrice', args: [13] },
        { functionName: 'agePrice', args: [20] },
      ],
    });
    expect(r.status).toBe('ok');
    expect(r.calls).toEqual([
      { type: 'int', value: 5000 },
      { type: 'int', value: 7000 },
    ]);
  }, 40000);

  it('bool/None/실수/객체 반환 타입을 구분한다', async () => {
    const r = await executePython(
      'def a(x): return True\ndef b(x): pass\ndef c(x): return 1.5\ndef d(x): return {1: 2}\ndef e(x): return 2**60\ndef f(x): return float("inf")',
      { calls: ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => ({ functionName: n, args: [1] })) },
    );
    expect(r.calls.map((c) => c.type)).toEqual(['bool', 'none', 'float', 'other', 'int', 'float']);
    expect(r.calls[4]?.value).toBeNull();
    expect(r.calls[5]?.value).toBeNull();
  }, 40000);

  it('SyntaxError를 구분한다', async () => {
    const r = await executePython('def f(:\n  pass');
    expect(r.status).toBe('syntaxError');
    expect(r.errorType).toBe('SyntaxError');
    expect(r.errorMessage).not.toMatch(/Traceback|<student>|node_modules/);
  }, 40000);

  it('ZeroDivisionError를 실행 오류로 정제한다', async () => {
    const r = await executePython('def f(x):\n    return 1 / x', {
      calls: [{ functionName: 'f', args: [0] }],
    });
    expect(r.status).toBe('runtimeError');
    expect(r.errorType).toBe('ZeroDivisionError');
    expect(r.failedCallIndex).toBe(0);
    expect(r.errorMessage).toContain('0으로');
  }, 40000);

  it('무한 루프를 시간 제한 후 강제 종료한다', async () => {
    const r = await executePython('while True:\n    pass', { timeoutMs: 1000 });
    expect(r.status).toBe('timeout');
    expect(r.errorType).toBe('Timeout');
    expect(EXEC_TIMEOUT_MS).toBeGreaterThan(0);
  }, 40000);

  it('출력 길이 제한을 넘으면 오류로 처리한다', async () => {
    const r = await executePython('while True:\n    print("x" * 100)');
    expect(r.status).toBe('runtimeError');
    expect(r.errorType).toBe('OutputLimitExceeded');
    expect(Buffer.byteLength(r.stdout)).toBeLessThanOrEqual(MAX_OUTPUT_BYTES);
  }, 40000);

  it('출력 제한 예외를 학생 코드가 삼켜도 오류로 남는다', async () => {
    const r = await executePython('try:\n    print("x" * 10000)\nexcept BaseException:\n    pass');
    expect(r.status).toBe('runtimeError');
    expect(r.errorType).toBe('OutputLimitExceeded');
  }, 40000);

  it('코드 길이 제한을 적용하고 실행하지 않는다', async () => {
    const r = await executePython(`x = "${'a'.repeat(MAX_CODE_BYTES)}"`);
    expect(r.errorType).toBe('CodeTooLong');
  });

  it('파일 접근과 위험 모듈 import를 차단한다', async () => {
    for (const src of [
      'open("/etc/passwd")',
      'open("C:/Windows/win.ini")',
      'import os',
      'import socket',
      'import urllib.request',
      'import subprocess',
      'import js',
      'import pyodide_js',
      'import sys',
      'exec("1")',
      '__import__("os")',
    ]) {
      const r = await executePython(src);
      expect(r.status, src).toBe('runtimeError');
      expect(['BlockedOperation', 'ImportError', 'ModuleNotFoundError']).toContain(r.errorType);
    }
  }, 120000);

  it('네트워크/환경변수 접근이 학생 코드에서 불가능하다', async () => {
    process.env.CTRLZ_TEST_SECRET = 'top-secret-value';
    const r = await executePython(
      'import math\nprint(math.sqrt(4))\ntry:\n    import os\n    print(os.environ)\nexcept Exception as e:\n    print("blocked")',
    );
    delete process.env.CTRLZ_TEST_SECRET;
    expect(r.stdout).not.toContain('top-secret-value');
    expect(r.stdout).toContain('blocked');
  }, 40000);

  it('실행 간 전역 상태가 독립적이다', async () => {
    const first = await executePython('counter = 1\nprint(counter)');
    const second = await executePython('print(counter)');
    expect(first.stdout).toBe('1\n');
    expect(second.status).toBe('runtimeError');
    expect(second.errorType).toBe('NameError');
  }, 80000);
});
