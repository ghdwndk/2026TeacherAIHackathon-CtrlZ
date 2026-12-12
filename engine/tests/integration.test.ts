// B(AI 문제 생성)·C(서버) 연동 검증용 통합 테스트.
// 아직 B/C 실모듈이 없으므로 "AI가 만든 것으로 가정한 JSON"을 고정 fixture로 사용한다(Mock 통합 테스트).
// JSON 직렬화 왕복을 거쳐 서버 API로 전달되는 형태를 재현하며, 실제 AI 통합이 검증된 것은 아니다.
import { describe, expect, it, vi } from 'vitest';
import {
  getLanguageAdapter,
  getProblemStarterCode,
  getSupportedLanguages,
  measureProblemPerformance,
  mergeProblemFunctions,
  runProblemTests,
  toPublicFailedInputs,
  validateProblemSpec,
} from '../problem';
import type { ProblemGradingData, ProblemSpec } from '../problem';
import { getSandboxAvailability } from '../sandbox/host';
import * as F from './problem-fixtures';

vi.setConfig({ testTimeout: 180000 });
const suite = describe.skipIf(!getSandboxAvailability().available);

const fnJson = (id: string, name: string, role: string, params: Array<[string, string]>, ret: string) => ({
  functionId: id,
  functionName: name,
  role,
  parameters: params.map(([n, t]) => ({ name: n, type: t, description: `${n} 값` })),
  returnType: ret,
  description: `${name} 함수`,
});

const t = (functionId: string, rows: Array<[unknown[], unknown]>) =>
  rows.map(([input, expected], i) => ({ testId: `${functionId}-${i + 1}`, functionId, input, expected }));

// 교사 요청: python / variables·conditionals·functions / 소인·대인 요금이 다른 티켓 문제 (동물원)
const ZOO_SPEC_JSON = JSON.stringify({
  problemId: 'zoo-fare',
  problemVersion: 3,
  title: '동물원 입장권',
  description: '10세 이하는 소인, 그 외는 대인 요금이다. 쿠폰이 있으면 500원을 깎는다.',
  language: 'python',
  concepts: ['variables', 'conditionals', 'functions'],
  learningObjectives: ['조건문으로 요금을 구분한다.'],
  functions: [
    fnJson('fare', 'fareByAge', 'first', [['age', 'int']], 'int'),
    fnJson('coupon', 'applyCoupon', 'second', [['fare', 'int'], ['hasCoupon', 'bool']], 'int'),
    fnJson('total', 'zooTotal', 'integration', [['age', 'int'], ['hasCoupon', 'bool']], 'int'),
  ],
  integration: {
    kind: 'chain',
    firstArgs: ['age'],
    secondArgs: [{ from: 'firstResult' }, { from: 'param', name: 'hasCoupon' }],
  },
  constraints: ['정수만 사용한다.'],
  examples: [{ functionId: 'fare', input: [5], output: 3000 }],
  performanceSpec: {
    metric: 'conditionChecks',
    functionId: 'total',
    datasetId: 'zoo-4',
    datasetSize: 4,
    description: '방문객 4명',
  },
});

const ZOO_GRADING_JSON = JSON.stringify({
  problemId: 'zoo-fare',
  problemVersion: 3,
  tests: [
    ...t('fare', [[[0], 3000], [[10], 3000], [[11], 8000], [[65], 8000]]),
    ...t('coupon', [[[3000, false], 3000], [[3000, true], 2500], [[8000, true], 7500], [[8000, false], 8000]]),
    ...t('total', [[[5, false], 3000], [[5, true], 2500], [[11, false], 8000], [[11, true], 7500]]),
  ],
  performanceData: [{ datasetId: 'zoo-4', functionId: 'total', inputs: [[5, false], [5, true], [30, false], [30, true]] }],
});

const FARE_WRONG = 'def fareByAge(age):\n    if age < 10:\n        return 3000\n    return 8000\n';
const FARE_OK = 'def fareByAge(age):\n    if age <= 10:\n        return 3000\n    return 8000\n';
const COUPON_OK = 'def applyCoupon(fare, hasCoupon):\n    if hasCoupon:\n        return fare - 500\n    return fare\n';

const load = () => ({
  spec: JSON.parse(ZOO_SPEC_JSON) as ProblemSpec,
  grading: JSON.parse(ZOO_GRADING_JSON) as ProblemGradingData,
});

describe('교사 요청 → 생성 문제 연동 흐름(Mock B 출력)', () => {
  it('1~2. 언어·개념 지원 여부와 구조 검증 (서버가 비활성화 판단에 사용)', async () => {
    const { spec, grading } = load();
    const python = getSupportedLanguages().find((l) => l.language === 'python')!;
    expect(python.supportedConcepts).toEqual(expect.arrayContaining(spec.concepts));
    const v = await validateProblemSpec(spec, grading);
    expect(v).toMatchObject({ valid: true, referenceChecked: false, semanticCorrectnessGuaranteed: false });
  });

  it('4. 빈 코드·뼈대 코드: 정답 로직이 없고 신규 함수명·매개변수를 따른다', () => {
    const { spec } = load();
    expect(getProblemStarterCode(spec, 'fare', 'blank')).toBe('');
    const skeleton = getProblemStarterCode(spec, 'coupon', 'skeleton');
    expect(skeleton).toContain('def applyCoupon(fare, hasCoupon):');
    expect(skeleton).toContain('pass');
    expect(skeleton).not.toMatch(/\b(if|return|500|3000|8000)\b/);
    expect(skeleton).not.toContain('agePrice');
  });

  it('공개 명세에는 내부 테스트의 expected가 들어 있지 않다', () => {
    const { spec } = load();
    const text = JSON.stringify(spec);
    expect(text).not.toContain('"expected"');
    expect(text).not.toContain('2500');
  });

  suite('실행·채점·결합·성능', () => {
    it('5~11. 첫 함수 오답→수정 통과, 둘째 함수, 결합, 통합 채점, 성능 측정', async () => {
      const { spec, grading } = load();

      const wrong = await runProblemTests(spec, grading, FARE_WRONG, 'fare');
      expect(wrong).toMatchObject({ status: 'failed', passedCount: 3, totalCount: 4 });
      expect(wrong.failedInputs.map((f) => f.input)).toEqual([[10]]);
      expect(toPublicFailedInputs(wrong)).toEqual([{ input: [10] }]);

      const fixed = await runProblemTests(spec, grading, FARE_OK, 'fare');
      expect(fixed).toMatchObject({ status: 'passed', passedCount: 4, totalCount: 4, failedInputs: [] });

      const second = await runProblemTests(spec, grading, COUPON_OK, 'coupon');
      expect(second.status).toBe('passed');

      const merged = await mergeProblemFunctions(spec, FARE_OK, COUPON_OK);
      expect(typeof merged).toBe('string');
      expect(merged as string).toContain('def zooTotal(age, hasCoupon):');
      expect((merged as string).split('def zooTotal')[1]).not.toMatch(/3000|8000|500/);

      const integ = await runProblemTests(spec, grading, merged as string, 'total');
      expect(integ).toMatchObject({ status: 'passed', passedCount: 4, totalCount: 4 });
      expect(typeof integ.checks).toBe('number');

      const perf = await measureProblemPerformance(spec, grading, merged as string, 'total');
      expect(perf).toMatchObject({ measurable: true, metric: 'conditionChecks', samples: 4, passedCount: 4, reason: null });
      expect(perf.value).toBe(8); // 요금 함수 1회 + 쿠폰 함수 1회, 4명
      expect(perf.breakdown).toEqual({ fare: 4, coupon: 4 });
    });

    it('통합 함수가 한쪽 오류를 그대로 드러낸다(쿠폰 누락)', async () => {
      const { spec, grading } = load();
      const noCoupon = 'def applyCoupon(fare, hasCoupon):\n    return fare\n';
      const merged = (await mergeProblemFunctions(spec, FARE_OK, noCoupon)) as string;
      const r = await runProblemTests(spec, grading, merged, 'total');
      expect(r.status).toBe('failed');
      expect(r.failedInputs.map((f) => f.input)).toEqual([[5, true], [11, true]]);
    });
  });
});

// ── 다양한 문제 유형 ──
const LOOP_SPEC_JSON = {
  problemId: 'multiples-score',
  problemVersion: 1,
  title: '배수 점수',
  description: '1부터 limit까지 step의 배수 개수를 세고 점수를 계산한다.',
  language: 'python',
  concepts: ['loops', 'conditionals', 'functions', 'operators'],
  learningObjectives: ['반복문과 조건문을 함께 사용한다.'],
  functions: [
    fnJson('count', 'countMultiples', 'first', [['limit', 'int'], ['step', 'int']], 'int'),
    fnJson('bonus', 'bonusPoints', 'second', [['count', 'int'], ['perPoint', 'int']], 'int'),
    fnJson('score', 'multipleScore', 'integration', [['limit', 'int'], ['step', 'int'], ['perPoint', 'int']], 'int'),
  ],
  integration: {
    kind: 'chain',
    firstArgs: ['limit', 'step'],
    secondArgs: [{ from: 'firstResult' }, { from: 'param', name: 'perPoint' }],
  },
  constraints: [],
  examples: [],
  performanceSpec: { metric: 'loopIterations', functionId: 'score', datasetId: 'm-1', datasetSize: 1, description: '반복 횟수' },
};
const LOOP_GRADING = {
  problemId: 'multiples-score',
  problemVersion: 1,
  tests: [
    ...t('count', [[[10, 3], 3], [[9, 3], 3], [[1, 5], 0], [[15, 5], 3]]),
    ...t('bonus', [[[3, 10], 30], [[0, 10], 0]]),
    ...t('score', [[[10, 3, 10], 30], [[1, 5, 10], 0], [[15, 5, 2], 6]]),
  ],
  performanceData: [{ datasetId: 'm-1', functionId: 'score', inputs: [[10, 3, 10]] }],
};
const COUNT_OK =
  'def countMultiples(limit, step):\n    n = 0\n    for i in range(1, limit + 1):\n        if i % step == 0:\n            n += 1\n    return n\n';
const BONUS_OK = 'def bonusPoints(count, perPoint):\n    return count * perPoint\n';

describe('다양한 문제 유형', () => {
  it('반복문+조건문+여러 매개변수 문제가 구조 검증을 통과하고 시작 코드가 문제별로 생성된다', async () => {
    const spec = LOOP_SPEC_JSON as unknown as ProblemSpec;
    expect((await validateProblemSpec(spec, LOOP_GRADING as unknown as ProblemGradingData)).valid).toBe(true);
    expect(getProblemStarterCode(spec, 'count', 'skeleton')).toContain('def countMultiples(limit, step):');
  });

  suite('실행', () => {
    it('반복+조건 문제 채점·결합·조건 검사 계측, 반복 횟수 지표 실측', async () => {
      const spec = LOOP_SPEC_JSON as unknown as ProblemSpec;
      const grading = LOOP_GRADING as unknown as ProblemGradingData;
      expect((await runProblemTests(spec, grading, COUNT_OK, 'count')).status).toBe('passed');
      const merged = (await mergeProblemFunctions(spec, COUNT_OK, BONUS_OK)) as string;
      expect(merged).toContain('def multipleScore(limit, step, perPoint):');
      const r = await runProblemTests(spec, grading, merged, 'score');
      expect(r.status).toBe('passed');
      // 조건 검사 계측은 correctness와 독립: 반복 횟수 지표는 정의되지 않았으므로 null
      const perf = await measureProblemPerformance(spec, grading, merged, 'score');
      expect(perf).toMatchObject({ measurable: true, value: 10, reason: null });
    });

    it('성능 규격이 없는 문제(조건 검사가 부적합)는 측정 불가', async () => {
      const spec = { ...(LOOP_SPEC_JSON as unknown as ProblemSpec), performanceSpec: null };
      const grading = LOOP_GRADING as unknown as ProblemGradingData;
      const perf = await measureProblemPerformance(spec, grading, COUNT_OK, 'count');
      expect(perf).toMatchObject({ measurable: false, value: null, reason: 'no_performance_spec' });
    });
  });
});

describe('잘못 생성된 문제 데이터 거절', () => {
  const codesOf = async (spec: unknown, grading: unknown) =>
    (await validateProblemSpec(spec as ProblemSpec, grading as ProblemGradingData)).issues.map((i) => i.code);

  it('테스트 입력 자료형 오류·모순·테스트 누락·미지원 자료형', async () => {
    const { spec, grading } = load();

    const badInput = structuredClone(grading);
    badInput.tests[0]!.input = ['열한 살'];
    expect((await validateProblemSpec(spec, badInput)).valid).toBe(false);

    const contradict = structuredClone(grading);
    contradict.tests.push({ testId: 'fare-x', functionId: 'fare', input: [5], expected: 3000 });
    contradict.tests.push({ testId: 'fare-y', functionId: 'fare', input: [5], expected: 3500 });
    expect((await validateProblemSpec(spec, contradict)).valid).toBe(false);

    const badExpected = structuredClone(grading);
    badExpected.tests[1]!.expected = 'abc';
    expect((await validateProblemSpec(spec, badExpected)).valid).toBe(false);

    const dictType = JSON.parse(ZOO_SPEC_JSON);
    dictType.functions[0].parameters[0].type = 'dict';
    expect((await codesOf(dictType, grading)).length).toBeGreaterThan(0);
  });

  it('미지원 언어(ruby)와 미실행 언어(c) 요청은 거절되고 채점 시 실행하지 않는다', async () => {
    const { spec, grading } = load();
    const ruby = { ...spec, language: 'ruby' };
    expect((await validateProblemSpec(ruby as never, grading)).valid).toBe(false);
    expect(getLanguageAdapter('ruby')).toBeNull();

    const cSpec = { ...spec, language: 'c' as const };
    expect((await validateProblemSpec(cSpec, grading)).valid).toBe(false);
    const r = await runProblemTests(cSpec, grading, 'int fareByAge(int a){return 3000;}', 'fare');
    expect(r).toMatchObject({ status: 'error', errorType: 'UnsupportedLanguage' });
  });

  it('문제와 채점 데이터의 problemId·problemVersion이 다르면 채점하지 않는다', async () => {
    const { spec, grading } = load();
    const other = { ...grading, problemVersion: 2 };
    expect((await validateProblemSpec(spec, other)).valid).toBe(false);
    const r = await runProblemTests(spec, other, FARE_OK, 'fare');
    expect(r.status).toBe('error');
    expect(r.errorType).toBe('InvalidProblemSpec');
  });
});

describe('문제별 데이터 독립성', () => {
  suite('티켓 규칙으로 신규 문제를 채점하지 않는다', () => {
    it('같은 함수명이라도 문제별 expected로만 채점된다', async () => {
      // 기존 티켓 정답 코드는 고정 티켓 문제는 통과하지만, 같은 함수명·다른 요금표의 신규 문제는 통과하지 못한다.
      const AGE_OK = 'def agePrice(age):\n    if age <= 13:\n        return 5000\n    elif age <= 18:\n        return 7000\n    return 10000\n';
      const ticket = await runProblemTests(F.TICKET_SPEC, F.TICKET_GRADING, AGE_OK, 'agePrice');
      expect(ticket.status).toBe('passed');

      const spec = { ...structuredClone(F.TICKET_SPEC), problemId: 'ticket-cheap', problemVersion: 2 };
      const grading = structuredClone(F.TICKET_GRADING);
      grading.problemId = 'ticket-cheap';
      grading.problemVersion = 2;
      grading.tests = grading.tests.map((x) =>
        x.functionId === 'agePrice' ? { ...x, expected: (x.expected as number) / 5 } : x,
      );
      const other = await runProblemTests(spec, grading, AGE_OK, 'agePrice');
      expect(other.status).toBe('failed');
      expect(other.passedCount).toBe(0);

      // 첫 번째 문제의 채점 결과는 영향받지 않는다.
      expect((await runProblemTests(F.TICKET_SPEC, F.TICKET_GRADING, AGE_OK, 'agePrice')).status).toBe('passed');
    });

    it('다른 문제의 함수 ID를 요청하면 거절한다', async () => {
      const { spec, grading } = load();
      await expect(runProblemTests(spec, grading, FARE_OK, 'agePrice')).rejects.toThrow(RangeError);
    });
  });
});
