/** LLM 통신 실패·시간 초과. C가 받아서 "재시도 가능"으로 처리한다(DECISIONS 3번). */
export class AiUnavailableError extends Error {
  readonly reason: 'timeout' | 'network' | 'http' | 'invalid_response';

  constructor(reason: AiUnavailableError['reason'], message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AiUnavailableError';
    this.reason = reason;
  }
}

/** 환경 변수 누락 등 설정 오류. 키 값은 메시지에 넣지 않는다. */
export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmConfigError';
  }
}
