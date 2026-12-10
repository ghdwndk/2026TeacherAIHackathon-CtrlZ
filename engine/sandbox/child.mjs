// 샌드박스 자식 프로세스 진입점. 일반 JS(.mjs)로 작성해 TS 변환 없이 `node --permission`으로 실행한다.
// 프로토콜: stdout에 JSON 한 줄씩 출력({type:'ready'} → 작업 수신 후 {type:'result'}).
// 학생 print 출력은 Pyodide 안에서 수집하므로 이 프로세스의 실제 stdout에는 쓰지 않는다.
import { constants as fsConstants, readFileSync, writeSync } from 'node:fs';

const [, , pyodideUrl, runtimePath] = process.argv;

// 권한 모델은 process.binding을 거부하지만 Pyodide의 NODEFS 초기화가 fs 상수만 읽는다.
// 상수만 돌려주는 최소 대체로 막고, 그 외 binding은 계속 거부한다.
process.binding = (name) => {
  if (name === 'constants') return { fs: fsConstants };
  throw new Error('binding denied');
};

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function readLine() {
  return new Promise((resolve, reject) => {
    let buffer = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      buffer += chunk;
      const index = buffer.indexOf('\n');
      if (index >= 0) resolve(buffer.slice(0, index));
    });
    process.stdin.on('end', () => reject(new Error('stdin closed')));
  });
}

try {
  const { loadPyodide } = await import(pyodideUrl);
  const noop = () => {};
  const pyodide = await loadPyodide({
    stdout: noop,
    stderr: noop,
    stdin: () => undefined,
    env: {},
    jsglobals: {},
    fullStdLib: false,
  });
  pyodide.runPython(readFileSync(runtimePath, 'utf8'));
  // 호출이 하나 끝날 때마다 반환값을 호스트에 알려, 시간 초과로 종료돼도 완료분을 보존한다.
  pyodide.globals.set('__ctrlz_progress', (value) => {
    writeSync(1, `${JSON.stringify({ type: 'progress', value })}\n`);
  });
  const run = pyodide.globals.get('__ctrlz_run');
  send({ type: 'ready' });
  const job = await readLine();
  send({ type: 'result', payload: run(job) });
  process.exit(0);
} catch (error) {
  send({ type: 'fatal', name: error instanceof Error ? error.name : 'Error' });
  process.exit(1);
}
