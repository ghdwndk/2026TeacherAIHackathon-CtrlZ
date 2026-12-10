import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);

export const SANDBOX_DIR = dirname(fileURLToPath(import.meta.url));
export const CHILD_ENTRY = `${SANDBOX_DIR}\\child.mjs`;
export const RUNTIME_PATH = `${SANDBOX_DIR}\\runtime.py`;

/** 자식 프로세스 JS 힙 상한(MB). WASM 메모리는 별도이므로 컨테이너 한도가 필요하다. */
export const SANDBOX_MAX_OLD_SPACE_MB = 256;

/** 엔진(Pyodide) 로딩 제한(ms). 학생 코드 실행 제한(EXEC_TIMEOUT_MS)에는 포함되지 않는다. */
export const SANDBOX_LOAD_TIMEOUT_MS = 30_000;

/** 자식이 보내는 프로토콜 출력 상한(바이트). 초과 시 강제 종료한다. */
export const SANDBOX_MAX_PROTOCOL_BYTES = 64 * 1024;

export interface PyodideLocation {
  moduleUrl: string;
  directory: string;
}

export function resolvePyodide(): PyodideLocation | null {
  try {
    const modulePath = require.resolve('pyodide/pyodide.mjs');
    return { moduleUrl: pathToFileURL(modulePath).href, directory: dirname(modulePath) };
  } catch {
    return null;
  }
}

/**
 * 네트워크 차단(--allow-net 미부여)을 강제할 수 있는 Node인지 확인한다.
 * 이 플래그가 없는 버전은 --permission이 네트워크를 막지 못하므로 격리 미확보로 본다.
 */
export function supportsNetworkDenial(): boolean {
  return process.allowedNodeEnvironmentFlags.has('--allow-net');
}

/** 권한 모델: 지정한 경로 읽기만 허용. 쓰기·네트워크·자식 프로세스·worker·addon·WASI 미허용. */
export function buildNodeArgs(entry: string, readPaths: string[], extraArgs: string[] = []): string[] {
  return [
    '--permission',
    ...readPaths.map((path) => `--allow-fs-read=${path}`),
    `--max-old-space-size=${SANDBOX_MAX_OLD_SPACE_MB}`,
    entry,
    ...extraArgs,
  ];
}

/** 비밀(API 키, DB URL 등)이 자식에게 전달되지 않도록 환경변수를 비운다. */
export function buildChildEnv(): NodeJS.ProcessEnv {
  return {};
}
