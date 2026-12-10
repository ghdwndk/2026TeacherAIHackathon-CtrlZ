import { z } from 'zod';
import { ConfigError } from '../config';

export interface SupabaseConfig {
  url: string;
  secretKey: string;
}

const REQUIRED = 'is required';

const supabaseUrlSchema = z
  .string()
  .trim()
  .min(1, REQUIRED)
  .refine((value) => {
    try {
      const { protocol } = new URL(value);
      return protocol === 'https:' || protocol === 'http:';
    } catch {
      return false;
    }
  }, 'must be a valid http(s) URL');

const supabaseEnvSchema = z.object({
  SUPABASE_URL: supabaseUrlSchema,
  SUPABASE_SECRET_KEY: z.string().trim().min(1, REQUIRED),
});

/** Supabase 환경변수를 검증한다. 오류 메시지에는 변수 이름만 포함하고 값은 포함하지 않는다. */
export function loadSupabaseConfig(env: NodeJS.ProcessEnv = process.env): SupabaseConfig {
  const result = supabaseEnvSchema.safeParse({
    SUPABASE_URL: env.SUPABASE_URL ?? '',
    SUPABASE_SECRET_KEY: env.SUPABASE_SECRET_KEY ?? '',
  });
  if (!result.success) {
    throw new ConfigError(result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`));
  }
  return { url: result.data.SUPABASE_URL, secretKey: result.data.SUPABASE_SECRET_KEY };
}
