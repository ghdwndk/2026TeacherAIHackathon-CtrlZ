import { MAX_REASON_LENGTH } from '../../shared/constants';
import type { FeedbackInput, FeedbackValidation } from '../../shared/types';

const INVALID: FeedbackValidation = { valid: false, sanitized: null };

function lengthOf(text: string): number {
  return [...text].length;
}

/**
 * 피드백 입력을 검증·정제한다. 저장은 하지 않는다(C 담당).
 * 입력은 신뢰하지 않으므로 런타임 타입을 직접 확인한다.
 */
export function validateFeedback(feedback: FeedbackInput): FeedbackValidation {
  const input = feedback as unknown as Record<string, unknown> | null | undefined;
  if (typeof input !== 'object' || input === null) return INVALID;

  const { helpful, reason, verificationNote } = input;
  if (typeof helpful !== 'boolean') return INVALID;
  if (typeof reason !== 'string') return INVALID;

  const cleanReason = reason.trim();
  if (lengthOf(cleanReason) < 1 || lengthOf(cleanReason) > MAX_REASON_LENGTH) return INVALID;

  if (verificationNote === undefined || verificationNote === null) {
    return { valid: true, sanitized: { helpful, reason: cleanReason } };
  }
  if (typeof verificationNote !== 'string') return INVALID;

  const cleanNote = verificationNote.trim();
  if (cleanNote.length === 0) {
    return { valid: true, sanitized: { helpful, reason: cleanReason } };
  }
  if (lengthOf(cleanNote) > MAX_REASON_LENGTH) return INVALID;
  return { valid: true, sanitized: { helpful, reason: cleanReason, verificationNote: cleanNote } };
}
