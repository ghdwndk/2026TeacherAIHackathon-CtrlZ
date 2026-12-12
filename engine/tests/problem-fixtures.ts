// 범용 문제 엔진 테스트용 고정 fixture. 사람이 직접 작성·검산한 값이며 AI 응답을 정답 근거로 쓰지 않는다.
// 학생 공개 명세(ProblemSpec)와 비공개 채점 데이터(ProblemGradingData)를 분리한다.

import type { ProblemFunctionSpec, ProblemGradingData, ProblemSpec, ProblemTestCase } from '../problem';

function fn(
  functionId: string,
  functionName: string,
  role: ProblemFunctionSpec['role'],
  parameters: Array<[string, ProblemFunctionSpec['returnType']]>,
  returnType: ProblemFunctionSpec['returnType'],
): ProblemFunctionSpec {
  return {
    functionId,
    functionName,
    role,
    parameters: parameters.map(([name, type]) => ({ name, type, description: `${name} 값` })),
    returnType,
    description: `${functionName} 함수입니다.`,
  };
}

function tests(functionId: string, rows: Array<[unknown[], unknown, boolean?]>): ProblemTestCase[] {
  return rows.map(([input, expected, boundary], i) => ({
    testId: `${functionId}-${i + 1}`,
    functionId,
    input: input as ProblemTestCase['input'],
    expected: expected as ProblemTestCase['expected'],
    ...(boundary ? { tags: ['boundary' as const] } : {}),
  }));
}

const base = {
  problemVersion: 1,
  language: 'python' as const,
  learningObjectives: ['함수를 나누어 구현한다.'],
  constraints: ['정수만 사용한다.'],
  examples: [],
};

// ── 1. 놀이공원 티켓 문제를 범용 명세로 표현 ──
export const TICKET_SPEC: ProblemSpec = {
  ...base,
  problemId: 'ticket-generic',
  title: '놀이공원 입장료',
  description: '나이와 주말 여부로 입장료를 계산한다.',
  concepts: ['conditionals', 'functions'],
  functions: [
    fn('agePrice', 'agePrice', 'first', [['age', 'int']], 'int'),
    fn('weekendDiscount', 'weekendDiscount', 'second', [['price', 'int'], ['isWeekend', 'bool']], 'int'),
    fn('finalPrice', 'finalPrice', 'integration', [['age', 'int'], ['isWeekend', 'bool']], 'int'),
  ],
  integration: {
    kind: 'chain',
    firstArgs: ['age'],
    secondArgs: [{ from: 'firstResult' }, { from: 'param', name: 'isWeekend' }],
  },
  examples: [{ functionId: 'agePrice', input: [10], output: 5000 }],
  performanceSpec: {
    metric: 'conditionChecks',
    functionId: 'finalPrice',
    datasetId: 'child-heavy-4',
    datasetSize: 4,
    description: '어린이가 많은 4명 데이터에서의 조건 검사 횟수',
  },
};

export const TICKET_GRADING: ProblemGradingData = {
  problemId: 'ticket-generic',
  problemVersion: 1,
  tests: [
    ...tests('agePrice', [
      [[0], 5000, true],
      [[13], 5000, true],
      [[14], 7000, true],
      [[18], 7000, true],
      [[19], 10000, true],
      [[65], 10000],
    ]),
    ...tests('weekendDiscount', [
      [[5000, false], 5000],
      [[5000, true], 4000],
      [[7000, false], 7000],
      [[7000, true], 6000],
      [[10000, false], 10000],
      [[10000, true], 9000],
    ]),
    ...tests('finalPrice', [
      [[0, false], 5000],
      [[0, true], 4000],
      [[13, true], 4000],
      [[14, false], 7000],
      [[18, true], 6000],
      [[19, false], 10000],
      [[65, true], 9000],
    ]),
  ],
  referenceSolutions: {
    agePrice: 'def agePrice(age):\n    if age <= 13:\n        return 5000\n    elif age <= 18:\n        return 7000\n    else:\n        return 10000\n',
    weekendDiscount: 'def weekendDiscount(price, isWeekend):\n    if isWeekend:\n        return price - 1000\n    return price\n',
  },
  performanceData: [
    { datasetId: 'child-heavy-4', functionId: 'finalPrice', inputs: [[5, false], [5, false], [5, false], [30, false]] },
  ],
};

export const TICKET_CHILD_FIRST =
  'def agePrice(age):\n    if age <= 13:\n        return 5000\n    elif age <= 18:\n        return 7000\n    else:\n        return 10000\n';
export const TICKET_ADULT_FIRST =
  'def agePrice(age):\n    if age >= 19:\n        return 10000\n    elif age >= 14:\n        return 7000\n    else:\n        return 5000\n';
export const TICKET_DISCOUNT = TICKET_GRADING.referenceSolutions!.weekendDiscount!;

// ── 2. 구매 금액 할인 문제(함수명·매개변수·반환 자료형이 티켓과 다름) ──
export const SHOP_SPEC: ProblemSpec = {
  ...base,
  problemId: 'shop-discount',
  title: '구매 금액 할인',
  description: '구매 금액에 따라 할인하고 배송비를 더한다.',
  concepts: ['conditionals', 'operators', 'functions'],
  functions: [
    fn('discounted', 'discountedAmount', 'first', [['amount', 'int']], 'int'),
    fn('shipping', 'addShipping', 'second', [['amount', 'int']], 'int'),
    fn('payAmount', 'payAmount', 'integration', [['amount', 'int']], 'int'),
  ],
  integration: { kind: 'chain', firstArgs: ['amount'], secondArgs: [{ from: 'firstResult' }] },
  performanceSpec: {
    metric: 'conditionChecks',
    functionId: 'payAmount',
    datasetId: 'amounts-3',
    datasetSize: 3,
    description: '구매 금액 3건',
  },
};

export const SHOP_GRADING: ProblemGradingData = {
  problemId: 'shop-discount',
  problemVersion: 1,
  tests: [
    // 50000원 이상이면 5000원 할인
    ...tests('discounted', [
      [[10000], 10000],
      [[49999], 49999, true],
      [[50000], 45000, true],
      [[80000], 75000],
    ]),
    // 30000원 미만이면 배송비 3000원 추가
    ...tests('shipping', [
      [[10000], 13000],
      [[29999], 32999, true],
      [[30000], 30000, true],
      [[45000], 45000],
    ]),
    ...tests('payAmount', [
      [[10000], 13000],
      [[49999], 49999],
      [[50000], 45000],
      [[80000], 75000],
    ]),
  ],
  performanceData: [{ datasetId: 'amounts-3', functionId: 'payAmount', inputs: [[10000], [50000], [80000]] }],
};

export const SHOP_FIRST = 'def discountedAmount(amount):\n    if amount >= 50000:\n        return amount - 5000\n    return amount\n';
export const SHOP_SECOND = 'def addShipping(amount):\n    if amount < 30000:\n        return amount + 3000\n    return amount\n';

// ── 3. 반복문 정수 합계 문제(숫자 두 개 매개변수·반환 int) ──
export const SUM_SPEC: ProblemSpec = {
  ...base,
  problemId: 'sum-loop',
  title: '구간 합계',
  description: 'start부터 end까지의 합을 구하고 두 배로 만든다.',
  concepts: ['loops', 'functions'],
  functions: [
    fn('rangeSum', 'rangeSum', 'first', [['start', 'int'], ['end', 'int']], 'int'),
    fn('doubleIt', 'doubleIt', 'second', [['value', 'int']], 'int'),
    fn('doubleRange', 'doubleRange', 'integration', [['start', 'int'], ['end', 'int']], 'int'),
  ],
  integration: { kind: 'chain', firstArgs: ['start', 'end'], secondArgs: [{ from: 'firstResult' }] },
  performanceSpec: null,
};

export const SUM_GRADING: ProblemGradingData = {
  problemId: 'sum-loop',
  problemVersion: 1,
  tests: [
    ...tests('rangeSum', [
      [[1, 1], 1],
      [[1, 10], 55],
      [[3, 5], 12],
      [[5, 3], 0],
    ]),
    ...tests('doubleIt', [
      [[0], 0],
      [[7], 14],
      [[-3], -6],
      [[50], 100],
    ]),
    ...tests('doubleRange', [
      [[1, 10], 110],
      [[3, 5], 24],
      [[2, 2], 4],
      [[5, 3], 0],
    ]),
  ],
};

export const SUM_FIRST = 'def rangeSum(start, end):\n    total = 0\n    for i in range(start, end + 1):\n        total += i\n    return total\n';
export const SUM_SECOND = 'def doubleIt(value):\n    return value * 2\n';

// ── 4. 다른 자료형(리스트·문자열·실수) ──
function chain(id: string, a: ProblemFunctionSpec, b: ProblemFunctionSpec, c: ProblemFunctionSpec): ProblemSpec {
  return {
    ...base,
    problemId: id,
    title: id,
    description: '자료형 점검',
    concepts: ['variables', 'arrays'],
    functions: [a, b, c],
    integration: {
      kind: 'chain',
      firstArgs: a.parameters.map((p) => p.name).map((n) => c.parameters.find((q) => q.name === n)?.name ?? n),
      secondArgs: [{ from: 'firstResult' }],
    },
    performanceSpec: null,
  };
}

export const LIST_SPEC = chain(
  'list-types',
  fn('makeList', 'makeList', 'first', [['count', 'int']], 'intArray'),
  fn('listSum', 'listSum', 'second', [['values', 'intArray']], 'int'),
  fn('sumFirst', 'sumFirst', 'integration', [['count', 'int']], 'int'),
);
export const LIST_GRADING: ProblemGradingData = {
  problemId: 'list-types',
  problemVersion: 1,
  tests: [
    ...tests('makeList', [[[0], []], [[3], [1, 2, 3]], [[1], [1]], [[2], [1, 2]]]),
    ...tests('listSum', [[[[]], 0], [[[1, 2, 3]], 6], [[[5]], 5], [[[-1, 1]], 0]]),
    ...tests('sumFirst', [[[0], 0], [[3], 6], [[1], 1], [[4], 10]]),
  ],
};

export const STRING_SPEC = chain(
  'string-types',
  fn('greet', 'greet', 'first', [['name', 'string']], 'string'),
  fn('shout', 'shout', 'second', [['text', 'string']], 'string'),
  fn('greetLoud', 'greetLoud', 'integration', [['name', 'string']], 'string'),
);
export const STRING_GRADING: ProblemGradingData = {
  problemId: 'string-types',
  problemVersion: 1,
  tests: [
    ...tests('greet', [[['Ann'], 'Hi Ann'], [['Bo'], 'Hi Bo'], [[''], 'Hi '], [['x y'], 'Hi x y']]),
    ...tests('shout', [[['a'], 'A!'], [['ab'], 'AB!'], [[''], '!'], [['Hi Bo'], 'HI BO!']]),
    ...tests('greetLoud', [[['Ann'], 'HI ANN!'], [['Bo'], 'HI BO!'], [[''], 'HI !'], [['x'], 'HI X!']]),
  ],
};

export const FLOAT_SPEC: ProblemSpec = (() => {
  const spec = chain(
    'float-types',
    fn('average', 'average', 'first', [['a', 'int'], ['b', 'int']], 'float'),
    fn('halve', 'halve', 'second', [['x', 'float']], 'float'),
    fn('halfAverage', 'halfAverage', 'integration', [['a', 'int'], ['b', 'int']], 'float'),
  );
  spec.functions[1]!.floatTolerance = 0.001;
  spec.functions[0]!.floatTolerance = 0.001;
  spec.functions[2]!.floatTolerance = 0.001;
  return spec;
})();
export const FLOAT_GRADING: ProblemGradingData = {
  problemId: 'float-types',
  problemVersion: 1,
  tests: [
    ...tests('average', [[[1, 2], 1.5], [[2, 2], 2.0], [[0, 1], 0.5], [[3, 4], 3.5]]),
    ...tests('halve', [[[3.0], 1.5], [[1.0], 0.5], [[0.0], 0.0], [[5.0], 2.5]]),
    ...tests('halfAverage', [[[1, 2], 0.75], [[2, 2], 1.0], [[0, 1], 0.25], [[3, 4], 1.75]]),
  ],
};