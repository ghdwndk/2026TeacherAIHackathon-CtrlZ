import { describe, expect, it, vi } from 'vitest';
import { checkSupabaseConnection } from '../src/db/connectionCheck';

const URL_VALUE = 'https://example-project.supabase.co';
const KEY_VALUE = 'fake-secret-key-for-tests';
const env = { SUPABASE_URL: URL_VALUE, SUPABASE_SECRET_KEY: KEY_VALUE };

describe('checkSupabaseConnection (mock fetch, 실제 Supabase 비의존)', () => {
  it('환경변수가 없으면 config_error이고 요청을 보내지 않는다', async () => {
    const fetchImpl = vi.fn();
    const result = await checkSupabaseConnection({ env: {}, fetchImpl });
    expect(result.status).toBe('config_error');
    expect(result.clientCreated).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('GET /rest/v1/에 apikey 헤더만 전달하고 타임아웃 signal을 사용한다', async () => {
    const fetchImpl = vi.fn(async () => ({ status: 200 }));
    const result = await checkSupabaseConnection({ env, fetchImpl });
    expect(result).toMatchObject({ status: 'success', clientCreated: true, httpStatus: 200 });
    const [endpoint, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(endpoint).toBe(`${URL_VALUE}/rest/v1/`);
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).apikey).toBe(KEY_VALUE);
    expect(Object.keys(init.headers as object)).not.toContain('Authorization');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([401, 403])('HTTP %i는 auth_error', async (status) => {
    const result = await checkSupabaseConnection({ env, fetchImpl: async () => ({ status }) });
    expect(result).toMatchObject({ status: 'auth_error', httpStatus: status });
  });

  it('fetch 예외(연결 실패·타임아웃)는 network_error', async () => {
    const result = await checkSupabaseConnection({
      env,
      fetchImpl: async () => {
        throw new Error(`ENOTFOUND ${URL_VALUE} ${KEY_VALUE}`);
      },
    });
    expect(result.status).toBe('network_error');
  });

  it('그 밖의 상태코드는 unexpected_response', async () => {
    const result = await checkSupabaseConnection({ env, fetchImpl: async () => ({ status: 500 }) });
    expect(result).toMatchObject({ status: 'unexpected_response', httpStatus: 500 });
  });

  it('어떤 결과에도 URL이나 키가 포함되지 않는다', async () => {
    const results = await Promise.all([
      checkSupabaseConnection({ env: { SUPABASE_URL: 'bad', SUPABASE_SECRET_KEY: KEY_VALUE } }),
      checkSupabaseConnection({
        env,
        fetchImpl: async () => {
          throw new Error(KEY_VALUE);
        },
      }),
      checkSupabaseConnection({ env, fetchImpl: async () => ({ status: 401 }) }),
    ]);
    const text = JSON.stringify(results);
    expect(text).not.toContain(KEY_VALUE);
    expect(text).not.toContain('example-project');
  });
});
