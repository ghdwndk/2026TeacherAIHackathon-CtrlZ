import { z } from 'zod';

export const DEFAULT_PORT = 3000;
export const DEFAULT_HOST = '127.0.0.1';

const PORT_MESSAGE = 'PORT must be an integer between 1 and 65535';

const portSchema = z
  .string()
  .regex(/^\d+$/, PORT_MESSAGE)
  .transform(Number)
  .pipe(z.number().int().min(1, PORT_MESSAGE).max(65535, PORT_MESSAGE));

// 빈 문자열(.env.example의 빈 값)은 미설정으로 취급한다.
const normalize = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
};

const envSchema = z.object({
  PORT: z.preprocess(normalize, portSchema.optional()),
  HOST: z.preprocess(normalize, z.string().optional()),
});

export interface ServerConfig {
  port: number;
  host: string;
}

export class ConfigError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid environment configuration: ${issues.join('; ')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

/** 환경변수에서 서버 설정을 읽는다. DB·AI 설정은 이번 단계에서 요구하지 않으며, 오류 메시지에 입력값을 포함하지 않는다. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
  }
  return {
    port: result.data.PORT ?? DEFAULT_PORT,
    host: result.data.HOST ?? DEFAULT_HOST,
  };
}
