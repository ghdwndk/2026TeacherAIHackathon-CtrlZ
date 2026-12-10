import type { LlmClient, LlmMessage, LlmOptions } from './client';

export type MockResponse = string | Error;

/** 미리 정한 응답을 순서대로 돌려주고, 받은 호출을 기록한다. Error는 던진다. */
export class MockLlmClient implements LlmClient {
  readonly calls: Array<{ messages: LlmMessage[]; options: LlmOptions }> = [];
  private index = 0;

  constructor(private readonly responses: MockResponse[]) {}

  async complete(messages: LlmMessage[], options: LlmOptions): Promise<string> {
    this.calls.push({ messages: structuredClone(messages), options: { ...options } });
    const next = this.responses[this.index];
    this.index += 1;
    if (next === undefined) throw new Error('MockLlmClient: 준비된 응답이 없습니다.');
    if (next instanceof Error) throw next;
    return next;
  }
}
