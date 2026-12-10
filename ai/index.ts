import type { AiModule } from '../shared/types';
import { validateFeedback } from './feedback/validateFeedback';
import { makeQuestion } from './question/makeQuestion';
import { rankStuckPairs } from './stuck/rankStuckPairs';

/** 컴파일 시점에 AiModule과 맞는지 확인된다. */
export const aiModule: AiModule = {
  makeQuestion: (context) => makeQuestion(context),
  validateFeedback,
  rankStuckPairs,
};

export { makeQuestion, validateFeedback, rankStuckPairs };
export { AiUnavailableError, LlmConfigError } from './errors';
