import { AI_MAX_REGENERATIONS } from '../../shared/constants';
import type { AiModule, MakeQuestionContext, MakeQuestionOutput } from '../../shared/types';
import { AiUnavailableError } from '../errors';
import { LLM_DEFAULT_TIMEOUT_MS } from '../llm/client';
import type { LlmClient } from '../llm/client';
import { HttpLlmClient } from '../llm/httpClient';
import { getFallbackQuestion } from './fallback';
import type { QuestionContext, ViolationCode } from './filter';
import { validateQuestion } from './filter';
import { buildMessages } from './prompts';

export interface QuestionAttempt {
  raw: string;
  violations: ViolationCode[];
}

export interface MakeQuestionDetailed {
  output: MakeQuestionOutput;
  /** 내부 로그용. 필터에 걸린 원문이 들어 있으므로 학생 응답에 포함하지 않는다. */
  attempts: QuestionAttempt[];
}

export interface MakeQuestionOptions {
  timeoutMs?: number;
  now?: () => number;
}

/** 응답 앞뒤 공백·따옴표만 정리한다. 내용은 바꾸지 않는다. */
function tidy(raw: string): string {
  return raw.trim().replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '').trim();
}

export async function makeQuestionDetailed(
  context: MakeQuestionContext,
  client: LlmClient,
  options: MakeQuestionOptions = {},
): Promise<MakeQuestionDetailed> {
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? LLM_DEFAULT_TIMEOUT_MS;
  const startedAt = now();
  const messages = buildMessages(context);
  const filterContext: QuestionContext = {
    code: context.code,
    functionId: context.functionId,
    failedInputs: context.failedInputs,
    guess: context.guess,
    hintType: context.hintType,
  };

  const attempts: QuestionAttempt[] = [];
  let filtered = false;
  for (let attempt = 0; attempt <= AI_MAX_REGENERATIONS; attempt += 1) {
    // AiUnavailableError는 그대로 전파한다(재생성 도중 실패 포함).
    const raw = await client.complete(messages, { timeoutMs });
    const question = tidy(raw);
    const { ok, violations } = validateQuestion(question, filterContext);
    attempts.push({ raw, violations });
    if (ok) {
      return {
        output: {
          question,
          filtered,
          retries: attempt,
          fallback: false,
          durationMs: Math.max(0, now() - startedAt),
        },
        attempts,
      };
    }
    filtered = true;
  }

  return {
    output: {
      question: getFallbackQuestion(context.hintType, filterContext),
      filtered: true,
      retries: AI_MAX_REGENERATIONS,
      fallback: true,
      durationMs: Math.max(0, now() - startedAt),
    },
    attempts,
  };
}

export async function makeQuestion(
  context: MakeQuestionContext,
  client: LlmClient = new HttpLlmClient(),
  options: MakeQuestionOptions = {},
): Promise<MakeQuestionOutput> {
  return (await makeQuestionDetailed(context, client, options)).output;
}

export { AiUnavailableError };

// AiModule.makeQuestion과 호환되는지 컴파일 시점에 확인한다.
export const _makeQuestionMatchesAiModule: AiModule['makeQuestion'] = makeQuestion;
