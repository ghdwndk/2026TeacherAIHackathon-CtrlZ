export type LlmRole = 'system' | 'user' | 'assistant';

export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export interface LlmOptions {
  timeoutMs: number;
}

export interface LlmClient {
  /** 응답 텍스트를 돌려준다. 통신 실패·시간 초과는 AiUnavailableError. */
  complete(messages: LlmMessage[], options: LlmOptions): Promise<string>;
}

export const LLM_DEFAULT_TIMEOUT_MS = 15000;
