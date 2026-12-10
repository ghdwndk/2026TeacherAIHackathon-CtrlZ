import { describe, expect, it, vi } from 'vitest';
import { ConfigError } from '../src/config';
import { createSupabaseClient, createSupabaseClientFromEnv } from '../src/db/client';
import type { SupabaseClient } from '../src/db/client';
import { loadSupabaseConfig } from '../src/db/supabaseConfig';
import { AppError } from '../src/errors';

const FAKE_URL = 'https://example-project.supabase.co';
const FAKE_KEY = 'fake-secret-key-for-tests';

describe('loadSupabaseConfig', () => {
  it('유효한 값을 읽는다', () => {
    expect(loadSupabaseConfig({ SUPABASE_URL: FAKE_URL, SUPABASE_SECRET_KEY: FAKE_KEY })).toEqual({
      url: FAKE_URL,
      secretKey: FAKE_KEY,
    });
  });

  it.each([
    [{}],
    [{ SUPABASE_URL: '', SUPABASE_SECRET_KEY: '' }],
    [{ SUPABASE_URL: FAKE_URL }],
    [{ SUPABASE_SECRET_KEY: FAKE_KEY }],
    [{ SUPABASE_URL: 'not-a-url', SUPABASE_SECRET_KEY: FAKE_KEY }],
    [{ SUPABASE_URL: 'ftp://example.com', SUPABASE_SECRET_KEY: FAKE_KEY }],
    [{ SUPABASE_URL: FAKE_URL, SUPABASE_SECRET_KEY: '   ' }],
  ])('누락되거나 잘못된 설정은 ConfigError (%#)', (env) => {
    expect(() => loadSupabaseConfig(env)).toThrow(ConfigError);
  });

  it('오류 메시지에 입력값을 포함하지 않는다', () => {
    try {
      loadSupabaseConfig({ SUPABASE_URL: 'bad-url-value-123', SUPABASE_SECRET_KEY: FAKE_KEY });
      expect.unreachable();
    } catch (error) {
      const message = (error as ConfigError).message;
      expect(message).toContain('SUPABASE_URL');
      expect(message).not.toContain('bad-url-value-123');
      expect(message).not.toContain(FAKE_KEY);
    }
  });
});

describe('createSupabaseClient', () => {
  it('설정값으로 팩토리를 호출해 클라이언트를 반환한다', () => {
    const fake = {} as SupabaseClient;
    const factory = vi.fn(() => fake);
    expect(createSupabaseClient({ url: FAKE_URL, secretKey: FAKE_KEY }, factory)).toBe(fake);
    expect(factory).toHaveBeenCalledWith(FAKE_URL, FAKE_KEY);
  });

  it('기본 팩토리로 실제 네트워크 호출 없이 클라이언트를 만든다', () => {
    const client = createSupabaseClient({ url: FAKE_URL, secretKey: FAKE_KEY });
    expect(typeof client.from).toBe('function');
  });

  it('생성 실패 시 비밀값 없는 AppError(500)를 던진다', () => {
    const factory = () => {
      throw new Error(`boom ${FAKE_KEY} ${FAKE_URL}`);
    };
    try {
      createSupabaseClient({ url: FAKE_URL, secretKey: FAKE_KEY }, factory);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.status).toBe(500);
      expect(appError.code).toBe('db_client_error');
      expect(appError.message).not.toContain(FAKE_KEY);
      expect(appError.message).not.toContain(FAKE_URL);
    }
  });

  it('환경변수가 없으면 대체 저장소 없이 ConfigError를 던진다', () => {
    expect(() => createSupabaseClientFromEnv({})).toThrow(ConfigError);
  });

  it('환경변수가 있으면 클라이언트를 만든다', () => {
    const fake = {} as SupabaseClient;
    const client = createSupabaseClientFromEnv(
      { SUPABASE_URL: FAKE_URL, SUPABASE_SECRET_KEY: FAKE_KEY },
      () => fake,
    );
    expect(client).toBe(fake);
  });
});
