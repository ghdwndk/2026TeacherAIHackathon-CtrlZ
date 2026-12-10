// 공통 테스트 fixture (shared/CONTRACT.md 3장). 서버/엔진 전용이며 브라우저 번들에 포함하지 않는다.
// expected는 내부 채점 전용이다. 학생·AI에는 getCommonTestInputs의 입력만 제공한다.

import { ADULT_PRICE, CHILD_PRICE, TEEN_PRICE, WEEKEND_DISCOUNT } from '../shared/constants';
import type { FunctionId, InternalTestCase, TestInput } from '../shared/types';
import { FUNCTION_IDS } from '../shared/types';

const AGE_CASES: ReadonlyArray<readonly [age: number, price: number]> = [
  [0, CHILD_PRICE],
  [13, CHILD_PRICE],
  [14, TEEN_PRICE],
  [18, TEEN_PRICE],
  [19, ADULT_PRICE],
  [65, ADULT_PRICE],
];

const WEEKEND_FLAGS = [false, true] as const;

function discounted(price: number, isWeekend: boolean): number {
  return isWeekend ? price - WEEKEND_DISCOUNT : price;
}

function buildTests(functionId: FunctionId): InternalTestCase[] {
  switch (functionId) {
    case 'agePrice':
      return AGE_CASES.map(([age, price]) => ({ input: [age], expected: price }));
    case 'weekendDiscount':
      return [CHILD_PRICE, TEEN_PRICE, ADULT_PRICE].flatMap((price) =>
        WEEKEND_FLAGS.map((isWeekend) => ({
          input: [price, isWeekend],
          expected: discounted(price, isWeekend),
        })),
      );
    case 'finalPrice':
      return AGE_CASES.flatMap(([age, price]) =>
        WEEKEND_FLAGS.map((isWeekend) => ({
          input: [age, isWeekend],
          expected: discounted(price, isWeekend),
        })),
      );
  }
}

// 호출자가 결과를 변경해도 fixture가 오염되지 않도록 매번 새로 만든다.
export function getCommonTests(functionId: FunctionId): InternalTestCase[] {
  if (!FUNCTION_IDS.includes(functionId)) {
    throw new RangeError(`Unsupported functionId: ${String(functionId)}`);
  }
  return buildTests(functionId);
}

/** 학생에게 공개 가능한 입력만 반환한다(expected 제외). */
export function getCommonTestInputs(functionId: FunctionId): TestInput[] {
  return getCommonTests(functionId).map((test) => test.input);
}
