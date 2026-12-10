import { describe, expect, it } from 'vitest';
import { getCommonTestInputs, getCommonTests } from '../fixtures';

// 계약 3장의 표를 리터럴로 직접 검증한다(구현과 독립).
describe('getCommonTests', () => {
  it('함수 1: 6개 경계값', () => {
    expect(getCommonTests('agePrice')).toEqual([
      { input: [0], expected: 5000 },
      { input: [13], expected: 5000 },
      { input: [14], expected: 7000 },
      { input: [18], expected: 7000 },
      { input: [19], expected: 10000 },
      { input: [65], expected: 10000 },
    ]);
  });

  it('함수 2: 6개 할인 사례', () => {
    expect(getCommonTests('weekendDiscount')).toEqual([
      { input: [5000, false], expected: 5000 },
      { input: [5000, true], expected: 4000 },
      { input: [7000, false], expected: 7000 },
      { input: [7000, true], expected: 6000 },
      { input: [10000, false], expected: 10000 },
      { input: [10000, true], expected: 9000 },
    ]);
  });

  it('통합: 여섯 나이 × 평일/주말 12개', () => {
    const tests = getCommonTests('finalPrice');
    expect(tests).toHaveLength(12);
    expect(tests.slice(0, 4)).toEqual([
      { input: [0, false], expected: 5000 },
      { input: [0, true], expected: 4000 },
      { input: [13, false], expected: 5000 },
      { input: [13, true], expected: 4000 },
    ]);
    expect(tests.slice(-2)).toEqual([
      { input: [65, false], expected: 10000 },
      { input: [65, true], expected: 9000 },
    ]);
  });

  it('통합 기대값은 나이 요금에서 주말이면 1000원 차감', () => {
    const age = new Map(getCommonTests('agePrice').map((t) => [t.input[0], t.expected]));
    for (const { input, expected } of getCommonTests('finalPrice')) {
      const [a, weekend] = input as [number, boolean];
      expect(expected).toBe((age.get(a) as number) - (weekend ? 1000 : 0));
    }
  });

  it('반환값을 수정해도 다음 호출에 영향 없음', () => {
    const first = getCommonTests('agePrice');
    first[0]!.expected = -1;
    first[0]!.input.push(99);
    expect(getCommonTests('agePrice')[0]).toEqual({ input: [0], expected: 5000 });
  });

  it('알 수 없는 functionId는 거절', () => {
    expect(() => getCommonTests('nope' as never)).toThrow(RangeError);
  });
});

describe('getCommonTestInputs', () => {
  it('입력만 반환하고 expected를 포함하지 않는다', () => {
    const inputs = getCommonTestInputs('agePrice');
    expect(inputs).toEqual([[0], [13], [14], [18], [19], [65]]);
    expect(JSON.stringify(inputs)).not.toContain('expected');
  });
});
