import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_HOST, DEFAULT_PORT, loadConfig } from '../src/config';

describe('loadConfig', () => {
  it('환경변수가 없으면 기본 포트 3000과 localhost 바인딩을 사용한다', () => {
    expect(loadConfig({})).toEqual({ port: 3000, host: '127.0.0.1' });
    expect(DEFAULT_PORT).toBe(3000);
    expect(DEFAULT_HOST).toBe('127.0.0.1');
  });

  it('빈 PORT(.env.example의 빈 값)는 기본값으로 처리한다', () => {
    expect(loadConfig({ PORT: '' }).port).toBe(3000);
    expect(loadConfig({ PORT: '   ' }).port).toBe(3000);
  });

  it('유효한 PORT를 숫자로 변환한다', () => {
    expect(loadConfig({ PORT: '4000' }).port).toBe(4000);
    expect(loadConfig({ PORT: '1' }).port).toBe(1);
    expect(loadConfig({ PORT: '65535' }).port).toBe(65535);
  });

  it.each(['abc', '0', '65536', '-1', '3000.5', '1e3', '80 80', '0x50'])(
    '잘못된 PORT %s는 ConfigError를 던진다',
    (port) => {
      expect(() => loadConfig({ PORT: port })).toThrow(ConfigError);
    },
  );

  it('오류 메시지에 입력값을 포함하지 않는다', () => {
    try {
      loadConfig({ PORT: 'secret-value-123' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).message).not.toContain('secret-value-123');
      expect((error as ConfigError).issues[0]).toContain('PORT');
    }
  });

  it('DB·AI 환경변수가 없어도 동작한다', () => {
    expect(() => loadConfig({ AI_API_KEY: '', AI_MODEL: '', DATABASE_URL: '' })).not.toThrow();
  });
});
