import { existsSync } from 'node:fs';

/** 실행 코드에서 .env를 Node 내장 기능으로 로드한다. 값은 읽어 출력하지 않으며, 파일이 없으면 false를 반환한다. */
export function loadEnvFileIfPresent(path = '.env'): boolean {
  if (!existsSync(path)) return false;
  process.loadEnvFile(path);
  return true;
}
