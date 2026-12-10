import { describe, expect, it } from 'vitest';
import { getStarterCode } from '../starter';

describe('getStarterCode', () => {
  it('blank는 두 함수 모두 빈 코드', () => {
    expect(getStarterCode('agePrice', 'blank')).toBe('');
    expect(getStarterCode('weekendDiscount', 'blank')).toBe('');
  });

  it('skeleton은 계약 시그니처와 pass만 포함', () => {
    expect(getStarterCode('agePrice', 'skeleton')).toBe('def agePrice(age):\n    pass\n');
    expect(getStarterCode('weekendDiscount', 'skeleton')).toBe(
      'def weekendDiscount(price, isWeekend):\n    pass\n',
    );
  });

  it('뼈대에 정답 조건문·가격 숫자가 없다', () => {
    for (const id of ['agePrice', 'weekendDiscount'] as const) {
      const code = getStarterCode(id, 'skeleton');
      expect(code).not.toMatch(/\b(if|elif|else|return)\b/);
      expect(code).not.toMatch(/\d/);
    }
  });

  it('잘못된 입력은 거절(finalPrice는 학생 편집 대상 아님)', () => {
    expect(() => getStarterCode('finalPrice' as never, 'skeleton')).toThrow(RangeError);
    expect(() => getStarterCode('agePrice', 'other' as never)).toThrow(RangeError);
    expect(() => getStarterCode('toString' as never, 'skeleton')).toThrow(RangeError);
  });
});
