import { ConfigError } from '../config';
import { createSupabaseClientFromEnv } from './client';
import { loadSupabaseConfig } from './supabaseConfig';

export const DEFAULT_CHECK_TIMEOUT_MS = 10_000;

export type DbCheckStatus = 'config_error' | 'network_error' | 'auth_error' | 'unexpected_response' | 'success';

export interface DbCheckResult {
  status: DbCheckStatus;
  clientCreated: boolean;
  httpStatus?: number;
  message: string;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<{ status: number }>;

export interface DbCheckOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

/**
 * Supabase Data API(GET /rest/v1/)에 Secret Key를 apikey 헤더로만 보내 연결을 점검한다.
 * 결과에는 분류와 HTTP 상태코드만 담고, URL·키·응답 본문·내부 오류는 포함하지 않는다.
 * 테이블 데이터의 저장·조회는 검증하지 않는다.
 */
export async function checkSupabaseConnection(options: DbCheckOptions = {}): Promise<DbCheckResult> {
  const env = options.env ?? process.env;
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS;

  let url: string;
  let secretKey: string;
  let clientCreated = false;
  try {
    ({ url, secretKey } = loadSupabaseConfig(env));
    createSupabaseClientFromEnv(env);
    clientCreated = true;
  } catch (error) {
    const detail = error instanceof ConfigError ? ` (${error.issues.join('; ')})` : '';
    return { status: 'config_error', clientCreated, message: `환경변수 설정 오류${detail}` };
  }

  let httpStatus: number;
  try {
    const endpoint = new URL('/rest/v1/', url).toString();
    const response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { apikey: secretKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    httpStatus = response.status;
  } catch {
    return { status: 'network_error', clientCreated, message: '네트워크 연결 오류 (연결 실패 또는 시간 초과)' };
  }

  if (httpStatus >= 200 && httpStatus < 300) {
    return { status: 'success', clientCreated, httpStatus, message: 'Data API 접근 성공 (테이블 데이터 검증은 아님)' };
  }
  if (httpStatus === 401 || httpStatus === 403) {
    return { status: 'auth_error', clientCreated, httpStatus, message: '인증 및 권한 오류' };
  }
  return { status: 'unexpected_response', clientCreated, httpStatus, message: '예상하지 못한 응답' };
}
