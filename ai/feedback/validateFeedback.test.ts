import { describe, expect, it } from 'vitest';
import { MAX_REASON_LENGTH } from '../../shared/constants';
import type { FeedbackInput } from '../../shared/types';
import { validateFeedback } from './validateFeedback';

const ok = (reason: string, extra: Partial<FeedbackInput> = {}): FeedbackInput => ({
  helpful: true,
  reason,
  ...extra,
});
const bad = (value: unknown) => validateFeedback(value as FeedbackInput);

describe('validateFeedback', () => {
  it('정상 입력은 정제해서 돌려준다', () => {
    expect(validateFeedback({ helpful: false, reason: '  어려웠어요  ' })).toEqual({
      valid: true,
      sanitized: { helpful: false, reason: '어려웠어요' },
    });
  });

  it.each([
    ['0자', ''],
    ['공백만', '   \n\t '],
    ['최대+1', 'a'.repeat(MAX_REASON_LENGTH + 1)],
  ])('reason %s는 무효', (_name, reason) => {
    expect(validateFeedback(ok(reason))).toEqual({ valid: false, sanitized: null });
  });

  it.each([
    ['1자', 'a'],
    ['최대 길이', 'a'.repeat(MAX_REASON_LENGTH)],
  ])('reason %s는 유효', (_name, reason) => {
    expect(validateFeedback(ok(reason))).toEqual({ valid: true, sanitized: { helpful: true, reason } });
  });

  it('앞뒤 공백을 뺀 길이로 판단한다', () => {
    expect(validateFeedback(ok(` ${'a'.repeat(MAX_REASON_LENGTH)} `)).valid).toBe(true);
  });

  it.each([['"true" 문자열', 'true'], ['undefined', undefined], ['1', 1], ['null', null]])(
    'helpful이 %s이면 무효',
    (_name, helpful) => {
      expect(bad({ helpful, reason: '이유' })).toEqual({ valid: false, sanitized: null });
    },
  );

  it('reason이 문자열이 아니거나 입력이 객체가 아니면 무효', () => {
    expect(bad({ helpful: true, reason: 5 }).valid).toBe(false);
    expect(bad({ helpful: true }).valid).toBe(false);
    expect(bad(null).valid).toBe(false);
    expect(bad(undefined).valid).toBe(false);
  });

  it('verificationNote: 없음 / 공백만은 없는 것으로 처리', () => {
    expect(validateFeedback(ok('이유'))).toEqual({ valid: true, sanitized: { helpful: true, reason: '이유' } });
    const blank = validateFeedback(ok('이유', { verificationNote: '   ' }));
    expect(blank).toEqual({ valid: true, sanitized: { helpful: true, reason: '이유' } });
    expect(blank.sanitized).not.toHaveProperty('verificationNote');
  });

  it('verificationNote: 정제, 최대 길이 허용, 최대+1 무효, 문자열 아님 무효', () => {
    expect(validateFeedback(ok('이유', { verificationNote: '  확인함 ' })).sanitized).toEqual({
      helpful: true,
      reason: '이유',
      verificationNote: '확인함',
    });
    expect(validateFeedback(ok('이유', { verificationNote: 'a'.repeat(MAX_REASON_LENGTH) })).valid).toBe(true);
    expect(validateFeedback(ok('이유', { verificationNote: 'a'.repeat(MAX_REASON_LENGTH + 1) }))).toEqual({
      valid: false,
      sanitized: null,
    });
    expect(bad({ helpful: true, reason: '이유', verificationNote: 3 }).valid).toBe(false);
  });

  it('입력 객체를 수정하지 않고 알 수 없는 필드는 버린다', () => {
    const input = { helpful: true, reason: ' 이유 ', extra: 'x' } as unknown as FeedbackInput;
    const result = validateFeedback(input);
    expect(input.reason).toBe(' 이유 ');
    expect(result.sanitized).toEqual({ helpful: true, reason: '이유' });
  });
});
