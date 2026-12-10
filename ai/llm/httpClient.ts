import { AiUnavailableError, LlmConfigError } from '../errors';
import type { LlmClient, LlmMessage, LlmOptions } from './client';

type FetchFn = typeof fetch;
type Env = Record<string, string | undefined>;

export interface HttpLlmClientDeps {
  fetchFn?: FetchFn;
  /** 호출 시점마다 읽는다. 기본값은 process.env. */
  getEnv?: () => Env;
}

interface LlmRequest {
  url: string;
  headers: Record<string, string>;
  model: string | null;
}

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new LlmConfigError(`환경 변수 ${name}이(가) 설정되지 않았습니다.`);
  return value;
}

export function buildRequest(env: Env): LlmRequest {
  const apiKey = required(env, 'AI_API_KEY');
  const model = required(env, 'AI_MODEL');
  if (env.AI_PROVIDER?.trim().toLowerCase() === 'azure') {
    const endpoint = required(env, 'AZURE_OPENAI_ENDPOINT').replace(/\/+$/, '');
    const apiVersion = required(env, 'AZURE_OPENAI_API_VERSION');
    return {
      url: `${endpoint}/openai/deployments/${encodeURIComponent(model)}/chat/completions?api-version=${encodeURIComponent(apiVersion)}`,
      headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
      model: null,
    };
  }
  return {
    url: 'https://api.openai.com/v1/chat/completions',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    model,
  };
}

/** Node.js 내장 fetch로 Chat Completions API를 호출한다. 키와 요청 원문은 로그·오류에 넣지 않는다. */
export class HttpLlmClient implements LlmClient {
  private readonly fetchFn: FetchFn;
  private readonly getEnv: () => Env;

  constructor(deps: HttpLlmClientDeps = {}) {
    this.fetchFn = deps.fetchFn ?? ((...args) => fetch(...args));
    this.getEnv = deps.getEnv ?? (() => process.env);
  }

  async complete(messages: LlmMessage[], options: LlmOptions): Promise<string> {
    const request = buildRequest(this.getEnv());
    const body: Record<string, unknown> = { messages };
    if (request.model !== null) body.model = request.model;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      const response = await this.fetchFn(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new AiUnavailableError('http', `LLM 요청 실패: HTTP ${response.status}`);
      }
      const data: unknown = await response.json();
      const content = (data as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0]
        ?.message?.content;
      if (typeof content !== 'string') {
        throw new AiUnavailableError('invalid_response', 'LLM 응답 형식이 올바르지 않습니다.');
      }
      return content;
    } catch (error) {
      if (error instanceof AiUnavailableError) throw error;
      if (controller.signal.aborted) {
        throw new AiUnavailableError('timeout', `LLM 응답 시간 초과(${options.timeoutMs}ms)`);
      }
      throw new AiUnavailableError('network', 'LLM 통신에 실패했습니다.');
    } finally {
      clearTimeout(timer);
    }
  }
}
