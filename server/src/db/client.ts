import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '../errors';
import { loadSupabaseConfig } from './supabaseConfig';
import type { SupabaseConfig } from './supabaseConfig';

export type { SupabaseClient };
export type SupabaseClientFactory = (url: string, secretKey: string) => SupabaseClient;

const defaultFactory: SupabaseClientFactory = (url, secretKey) =>
  createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

/**
 * 서버 전용 Supabase 클라이언트를 만든다. Secret Key를 사용하므로 Express 서버 안에서만 호출해야 하며,
 * 실패 시 InMemory로 대체하지 않고 내부 정보 없는 AppError를 던진다.
 */
export function createSupabaseClient(
  config: SupabaseConfig,
  factory: SupabaseClientFactory = defaultFactory,
): SupabaseClient {
  try {
    return factory(config.url, config.secretKey);
  } catch {
    throw AppError.internal('데이터베이스 클라이언트를 생성할 수 없습니다.', 'db_client_error');
  }
}

/** 환경변수에서 설정을 읽어 클라이언트를 만든다. 설정이 없으면 ConfigError를 던진다. */
export function createSupabaseClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  factory?: SupabaseClientFactory,
): SupabaseClient {
  return createSupabaseClient(loadSupabaseConfig(env), factory);
}
