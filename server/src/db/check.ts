import { loadEnvFileIfPresent } from '../loadEnv';
import { checkSupabaseConnection } from './connectionCheck';

// 개발용 원격 연결 점검: npm.cmd run db:check
let envLoaded = false;
try {
  envLoaded = loadEnvFileIfPresent();
} catch {
  console.error('.env 파일을 읽을 수 없습니다. 파일 형식을 확인해 주세요.');
  process.exit(1);
}

const result = await checkSupabaseConnection();
console.log(`환경변수(.env) 로드: ${envLoaded ? '성공' : '.env 파일 없음'}`);
console.log(`Supabase 클라이언트 생성: ${result.clientCreated ? '성공' : '실패'}`);
console.log(`결과 분류: ${result.status}`);
console.log(`HTTP 상태코드: ${result.httpStatus ?? '없음'}`);
console.log(`설명: ${result.message}`);
process.exitCode = result.status === 'success' ? 0 : 1;
