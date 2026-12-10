import { createApp } from './app';
import { ConfigError, loadConfig } from './config';
import type { ServerConfig } from './config';
import { loadEnvFileIfPresent } from './loadEnv';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

// Node 내장 기능으로 .env를 로드한다. 값은 출력하지 않으며 파일이 없으면 건너뛴다.
try {
  loadEnvFileIfPresent();
} catch {
  fail('.env 파일을 읽을 수 없습니다. 파일 형식을 확인해 주세요.');
}

let config: ServerConfig;
try {
  config = loadConfig();
} catch (error) {
  if (error instanceof ConfigError) {
    fail(`서버를 시작할 수 없습니다. 환경변수 설정 오류: ${error.issues.join('; ')}`);
  }
  fail('서버를 시작할 수 없습니다. 설정을 읽는 중 알 수 없는 오류가 발생했습니다.');
}

const server = createApp().listen(config.port, config.host, () => {
  console.log(`Ctrl+Z 서버가 시작되었습니다: http://${config.host}:${config.port}`);
});

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    fail(`포트 ${config.port}이(가) 이미 사용 중입니다. PORT 환경변수를 변경해 주세요.`);
  }
  if (error.code === 'EACCES') {
    fail(`포트 ${config.port}에 접근할 권한이 없습니다. 다른 PORT를 사용해 주세요.`);
  }
  fail(`서버 시작 중 오류가 발생했습니다: ${error.code ?? 'UNKNOWN'}`);
});

function shutdown(): void {
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
