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
import { unsupportedConcepts } from '../problem';
import { gradeCode } from '../problem/grader';
import type { ProblemGradingData, ProblemSpec } from '../problem';
import { getSandboxAvailability } from '../sandbox/host';
import * as F from './problem-fixtures';

// 격리 실행(Node 자식 프로세스)을 여러 번 띄우므로 기본 5초로는 부족하다.
vi.setConfig({ testTimeout: 120000 });

const suite = describe.skipIf(!getSandboxAvailability().available);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('validateProblemSpec (구조 검증)', () => {
  it('유효한 고정 fixture를 통과시키되 의미 정확성은 보장하지 않는다', async () => {
    for (const [spec, grading] of [
      [F.TICKET_SPEC, F.TICKET_GRADING],
      [F.SHOP_SPEC, F.SHOP_GRADING],
      [F.SUM_SPEC, F.SUM_GRADING],
      [F.LIST_SPEC, F.LIST_GRADING],
      [F.STRING_SPEC, F.STRING_GRADING],
      [F.FLOAT_SPEC, F.FLOAT_GRADING],
    ] as Array<[ProblemSpec, ProblemGradingData]>) {
      const result = await validateProblemSpec(spec, grading);
      expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
      expect(result.valid).toBe(true);
      expect(result.semanticCorrectnessGuaranteed).toBe(false);
    }
  });

  const codes = async (spec: ProblemSpec, grading: ProblemGradingData) =>
    (await validateProblemSpec(spec, grading)).issues.filter((i) => i.severity === 'error').map((i) => i.code);

  it('C 언어는 지원하지 않는 언어로 거절한다', async () => {
    const spec = clone(F.SUM_SPEC);
    spec.language = 'c';
    expect(await codes(spec, F.SUM_GRADING)).toContain('unsupported_language');
  });

  it('알 수 없는 언어·개념, 함수명 중복·예약 식별자·잘못된 이름을 거절한다', async () => {
    const spec = clone(F.SHOP_SPEC);
    (spec as unknown as { language: string }).language = 'ruby';
    (spec.concepts as string[]).push('magic');
    spec.functions[1]!.functionName = 'discountedAmount';
    spec.functions[2]!.functionName = 'print';
    const result = await codes(spec, F.SHOP_GRADING);
    expect(result).toEqual(expect.arrayContaining(['invalid_language', 'invalid_concepts', 'duplicate_function_name', 'reserved_identifier']));
    const bad = clone(F.SHOP_SPEC);
    bad.functions[0]!.functionName = '1bad name';
    expect(await codes(bad, F.SHOP_GRADING)).toContain('invalid_function_name');
  });

  it('매개변수 이름 중복·함수 이름 충돌·개수 초과를 거절한다', async () => {
    const spec = clone(F.SUM_SPEC);
    spec.functions[0]!.parameters[1]!.name = 'start';
    expect(await codes(spec, F.SUM_GRADING)).toContain('duplicate_parameter_name');
    const spec2 = clone(F.SUM_SPEC);
    spec2.functions[1]!.parameters[0]!.name = 'rangeSum';
    expect(await codes(spec2, F.SUM_GRADING)).toContain('identifier_collision');
  });

  it('잘못된 테스트 입력 자료형·개수·기대값 자료형을 거절한다', async () => {
    const g1 = clone(F.SHOP_GRADING);
    g1.tests[0]!.input = ['10000'];
    expect(await codes(F.SHOP_SPEC, g1)).toContain('test_type_mismatch');
    const g2 = clone(F.SHOP_GRADING);
    g2.tests[0]!.input = [1, 2];
    expect(await codes(F.SHOP_SPEC, g2)).toContain('test_input_count_mismatch');
    const g3 = clone(F.SHOP_GRADING);
    g3.tests[0]!.expected = true;
    expect(await codes(F.SHOP_SPEC, g3)).toContain('expected_type_mismatch');
    const g4 = clone(F.SHOP_GRADING);
    g4.tests[0]!.input = [1.5];
    expect(await codes(F.SHOP_SPEC, g4)).toContain('test_type_mismatch');
  });

  it('같은 입력에 모순된 expected를 거절하고 중복은 경고한다', async () => {
    const g = clone(F.SHOP_GRADING);
    g.tests.push({ testId: 'dup-1', functionId: 'discounted', input: [10000], expected: 9999 });
    expect(await codes(F.SHOP_SPEC, g)).toContain('conflicting_tests');
    const g2 = clone(F.SHOP_GRADING);
    g2.tests.push({ testId: 'dup-2', functionId: 'discounted', input: [10000], expected: 10000 });
    const result = await validateProblemSpec(F.SHOP_SPEC, g2);
    expect(result.valid).toBe(true);
    expect(result.issues.some((i) => i.code === 'duplicate_test')).toBe(true);
  });

  it('통합 연결 명세 오류와 테스트 개수·크기 한도를 거절한다', async () => {
    const spec = clone(F.SHOP_SPEC);
    spec.integration = { kind: 'chain', firstArgs: ['amount'], secondArgs: [{ from: 'param', name: 'amount' }] };
    expect(await codes(spec, F.SHOP_GRADING)).toContain('integration_unused_first_result');
    const g = clone(F.SHOP_GRADING);
    for (let i = 0; i < 60; i++) {
      g.tests.push({ testId: `x${i}`, functionId: 'discounted', input: [i], expected: i });
    }
    expect(await codes(F.SHOP_SPEC, g)).toContain('too_many_tests');
    const missing = clone(F.SHOP_GRADING);
    missing.tests = missing.tests.filter((t) => t.functionId !== 'payAmount');
    expect(await codes(F.SHOP_SPEC, missing)).toContain('missing_tests');
  });

  it('성능 명세: 데이터셋 누락·크기 불일치를 거절하고 loopIterations도 유효하다', async () => {
    const g = clone(F.SHOP_GRADING);
    g.performanceData = [];
    expect(await codes(F.SHOP_SPEC, g)).toContain('missing_performance_dataset');
    const spec = clone(F.SHOP_SPEC);
    spec.performanceSpec!.datasetSize = 99;
    expect(await codes(spec, F.SHOP_GRADING)).toContain('invalid_performance_dataset');
    const loop = clone(F.SHOP_SPEC);
    loop.performanceSpec!.metric = 'loopIterations';
    const result = await validateProblemSpec(loop, F.SHOP_GRADING);
    expect(result.valid).toBe(true);
    expect(result.issues.some((i) => i.code === 'metric_not_implemented')).toBe(false);
  });

  it('문제 ID·버전이 채점 데이터와 다르면 거절하고 형식이 깨진 입력도 예외 없이 처리한다', async () => {
    const g = clone(F.SHOP_GRADING);
    g.problemVersion = 2;
    expect(await codes(F.SHOP_SPEC, g)).toContain('grading_spec_mismatch');
    const garbage = await validateProblemSpec(null as never, undefined as never);
    expect(garbage.valid).toBe(false);
  });
});

suite('validateProblemSpec (기준 풀이 대조)', () => {
  it('기준 풀이가 내부 테스트와 일치하면 referenceChecked', async () => {
    const result = await validateProblemSpec(F.TICKET_SPEC, F.TICKET_GRADING, { runReference: true });
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(result.referenceChecked).toBe(true);
    expect(result.valid).toBe(true);
  });

  it('기대값이 틀린 채점 데이터는 reference_mismatch로 드러난다', async () => {
    const g = clone(F.TICKET_GRADING);
    g.tests.find((t) => t.functionId === 'agePrice' && t.input[0] === 18)!.expected = 9999;
    const result = await validateProblemSpec(F.TICKET_SPEC, g, { runReference: true });
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.code === 'reference_mismatch')).toBe(true);
  });

  it('기준 풀이가 없으면 오류', async () => {
    const result = await validateProblemSpec(F.SHOP_SPEC, F.SHOP_GRADING, { runReference: true });
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.code === 'reference_missing')).toBe(true);
  });
});

describe('getProblemStarterCode', () => {
  it('blank는 빈 문자열, skeleton은 문제별 시그니처와 pass만 반환한다', () => {
    expect(getProblemStarterCode(F.SUM_SPEC, 'rangeSum', 'blank')).toBe('');
    expect(getProblemStarterCode(F.SUM_SPEC, 'rangeSum', 'skeleton')).toBe('def rangeSum(start, end):\n    pass\n');
    expect(getProblemStarterCode(F.SHOP_SPEC, 'shipping', 'skeleton')).toBe('def addShipping(amount):\n    pass\n');
    const code = getProblemStarterCode(F.TICKET_SPEC, 'weekendDiscount', 'skeleton');
    expect(code).not.toMatch(/\b(if|return|\d)/);
  });

  it('통합 함수·알 수 없는 ID·잘못된 모드·미지원 언어는 RangeError', () => {
    expect(() => getProblemStarterCode(F.SUM_SPEC, 'doubleRange', 'skeleton')).toThrow(RangeError);
    expect(() => getProblemStarterCode(F.SUM_SPEC, 'nope', 'skeleton')).toThrow(RangeError);
    expect(() => getProblemStarterCode(F.SUM_SPEC, 'rangeSum', 'full' as never)).toThrow(RangeError);
    const c = clone(F.SUM_SPEC);
    c.language = 'c';
    expect(() => getProblemStarterCode(c, 'rangeSum', 'skeleton')).toThrow(RangeError);
  });
});

suite('runProblemTests (범용 자동 채점)', () => {
  it('티켓 문제를 범용 명세로 채점해도 기존 결과와 같다', async () => {
    const age = await runProblemTests(F.TICKET_SPEC, F.TICKET_GRADING, F.TICKET_CHILD_FIRST, 'agePrice');
    expect(age).toMatchObject({ status: 'passed', passedCount: 6, totalCount: 6, failedInputs: [] });
    const wrong = await runProblemTests(
      F.TICKET_SPEC,
      F.TICKET_GRADING,
      'def agePrice(age):\n    if age < 13:\n        return 5000\n    elif age < 18:\n        return 7000\n    return 10000\n',
      'agePrice',
    );
    expect(wrong.status).toBe('failed');
    expect(wrong.failedInputs.map((f) => f.input[0])).toEqual([13, 18]);
  });

  it('구매 금액 할인 문제: 정답 통과, 경계값 오류는 failed', async () => {
    const ok = await runProblemTests(F.SHOP_SPEC, F.SHOP_GRADING, F.SHOP_FIRST, 'discounted');
    expect(ok.status).toBe('passed');
    const off = await runProblemTests(
      F.SHOP_SPEC,
      F.SHOP_GRADING,
      F.SHOP_FIRST.replace('>=', '>'),
      'discounted',
    );
    expect(off.status).toBe('failed');
    expect(off.failedInputs).toEqual([{ input: [50000], expected: 45000, actual: 50000 }]);
  });

  it('반복문 문제와 다중 매개변수·다른 함수명을 채점한다', async () => {
    const ok = await runProblemTests(F.SUM_SPEC, F.SUM_GRADING, F.SUM_FIRST, 'rangeSum');
    expect(ok).toMatchObject({ status: 'passed', passedCount: 4 });
    const wrong = await runProblemTests(
      F.SUM_SPEC,
      F.SUM_GRADING,
      F.SUM_FIRST.replace('end + 1', 'end'),
      'rangeSum',
    );
    expect(wrong.status).toBe('failed');
  });

  it('잘못된 반환 자료형: 문자열·bool·None·float는 오답이고 actual은 안전하게 기록한다', async () => {
    const run = (body: string) =>
      runProblemTests(F.SHOP_SPEC, F.SHOP_GRADING, `def discountedAmount(amount):\n    return ${body}\n`, 'discounted');
    const str = await run('"10000"');
    expect(str.status).toBe('failed');
    expect(str.failedInputs[0]!.actual).toBe('10000');
    const bool = await run('True');
    expect(bool.status).toBe('failed');
    expect(bool.failedInputs[0]!.actual).toBe(true);
    const none = await run('None');
    expect(none.status).toBe('failed');
    expect(none.failedInputs[0]!.actual).toBeNull();
    const flt = await run('amount * 1.0');
    expect(flt.status).toBe('failed');
    expect(flt.passedCount).toBe(0);
    const bad = await run('[amount, {}]');
    expect(bad.failedInputs[0]!.actual).toBeNull();
  });

  it('bool 반환은 1/0과 혼동하지 않는다', async () => {
    const fn = { ...clone(F.SHOP_SPEC).functions[0]!, returnType: 'bool' as const };
    const tests = clone(F.SHOP_GRADING).tests.filter((t) => t.functionId === 'discounted').map((t) => ({ ...t, expected: t.input[0] === 50000 }));
    const asInt = await gradeCode('def discountedAmount(amount):\n    return 1 if amount == 50000 else 0\n', fn, tests);
    expect(asInt.errorMessage).toBeNull();
    expect(asInt.status).toBe('failed');
    const asBool = await gradeCode('def discountedAmount(amount):\n    return amount == 50000\n', fn, tests);
    expect(asBool.status).toBe('passed');
  });

  it('리스트·문자열·실수 자료형을 채점한다', async () => {
    const list = await runProblemTests(
      F.LIST_SPEC,
      F.LIST_GRADING,
      'def makeList(count):\n    return [i + 1 for i in range(count)]\n',
      'makeList',
    );
    expect(list).toMatchObject({ status: 'passed', passedCount: 4 });
    const listWrong = await runProblemTests(
      F.LIST_SPEC,
      F.LIST_GRADING,
      'def makeList(count):\n    return list(range(count))\n',
      'makeList',
    );
    expect(listWrong.status).toBe('failed');
    expect(listWrong.failedInputs.find((f) => f.input[0] === 3)).toMatchObject({ expected: [1, 2, 3], actual: [0, 1, 2] });
    const listIn = await runProblemTests(
      F.LIST_SPEC,
      F.LIST_GRADING,
      'def listSum(values):\n    return sum(values)\n',
      'listSum',
    );
    expect(listIn.status).toBe('passed');
    const str = await runProblemTests(F.STRING_SPEC, F.STRING_GRADING, "def greet(name):\n    return 'Hi ' + name\n", 'greet');
    expect(str.status).toBe('passed');
    const flt = await runProblemTests(F.FLOAT_SPEC, F.FLOAT_GRADING, 'def average(a, b):\n    return (a + b) / 2\n', 'average');
    expect(flt.status).toBe('passed');
    const fltBad = await runProblemTests(F.FLOAT_SPEC, F.FLOAT_GRADING, 'def average(a, b):\n    return (a + b) / 2 + 0.01\n', 'average');
    expect(fltBad.status).toBe('failed');
  });

  it('floatTolerance가 없으면 실수는 정확히 같아야 한다', async () => {
    const spec = clone(F.FLOAT_SPEC);
    delete spec.functions[0]!.floatTolerance;
    const out = await runProblemTests(spec, F.FLOAT_GRADING, 'def average(a, b):\n    return (a + b) / 2 + 1e-9\n', 'average');
    expect(out.status).toBe('failed');
  });

  it('함수 미정의·잘못된 함수명·문법 오류·실행 오류는 error', async () => {
    const run = (code: string) => runProblemTests(F.SHOP_SPEC, F.SHOP_GRADING, code, 'discounted');
    expect((await run('')).status).toBe('error');
    expect((await run('def other(amount):\n    return amount\n')).status).toBe('error');
    const syntax = await run('def discountedAmount(amount)\n    return amount\n');
    expect(syntax).toMatchObject({ status: 'error', errorType: 'SyntaxError', passedCount: 0, failedInputs: [] });
    const runtime = await run('def discountedAmount(amount):\n    return amount / 0\n');
    expect(runtime).toMatchObject({ status: 'error', errorType: 'ZeroDivisionError', failedInputs: [] });
  });

  it('무한 루프는 timeout', async () => {
    const out = await runProblemTests(
      F.SUM_SPEC,
      F.SUM_GRADING,
      'def rangeSum(start, end):\n    while True:\n        pass\n',
      'rangeSum',
    );
    expect(out.status).toBe('timeout');
    expect(out.failedInputs).toEqual([]);
  });

  it('빈 코드와 뼈대 코드는 같은 기준으로 채점된다', async () => {
    const blank = await runProblemTests(F.SUM_SPEC, F.SUM_GRADING, getProblemStarterCode(F.SUM_SPEC, 'rangeSum', 'blank'), 'rangeSum');
    const skeleton = await runProblemTests(F.SUM_SPEC, F.SUM_GRADING, getProblemStarterCode(F.SUM_SPEC, 'rangeSum', 'skeleton'), 'rangeSum');
    expect(blank.status).toBe('error');
    expect(skeleton.status).toBe('failed');
    expect(skeleton.passedCount).toBe(0);
  });

  it('유효하지 않은 명세·미지원 언어는 실행하지 않고 error, 모르는 functionId는 RangeError', async () => {
    const c = clone(F.SUM_SPEC);
    c.language = 'c';
    expect(await runProblemTests(c, F.SUM_GRADING, F.SUM_FIRST, 'rangeSum')).toMatchObject({
      status: 'error',
      errorType: 'UnsupportedLanguage',
      stdout: '',
    });
    const g = clone(F.SUM_GRADING);
    g.tests[0]!.input = ['x'];
    expect(await runProblemTests(F.SUM_SPEC, g, F.SUM_FIRST, 'rangeSum')).toMatchObject({
      status: 'error',
      errorType: 'InvalidProblemSpec',
    });
    await expect(runProblemTests(F.SUM_SPEC, F.SUM_GRADING, F.SUM_FIRST, 'nope')).rejects.toThrow(RangeError);
  });

  it('학생·AI용 실패 입력에는 expected/actual이 없다', async () => {
    const out = await runProblemTests(F.SHOP_SPEC, F.SHOP_GRADING, 'def discountedAmount(amount):\n    return amount\n', 'discounted');
    const publicInputs = toPublicFailedInputs(out);
    expect(publicInputs.length).toBeGreaterThan(0);
    expect(JSON.stringify(publicInputs)).not.toMatch(/expected|actual/);
  });

  it('조건 검사 횟수를 문제별로 측정한다(조건문 없으면 0, 문법 미지원은 null)', async () => {
    const shop = await runProblemTests(F.SHOP_SPEC, F.SHOP_GRADING, F.SHOP_FIRST, 'discounted');
    expect(shop.checks).toBe(4);
    const noCond = await runProblemTests(F.SUM_SPEC, F.SUM_GRADING, F.SUM_FIRST, 'rangeSum');
    expect(noCond.checks).toBe(0);
    const unsupported = await runProblemTests(
      F.SHOP_SPEC,
      F.SHOP_GRADING,
      'def discountedAmount(amount):\n    return amount - 5000 if amount >= 50000 else amount\n',
      'discounted',
    );
    expect(unsupported.checks).toBeNull();
    expect(unsupported.status).toBe('passed');
  });
});

suite('mergeProblemFunctions (범용 함수 결합)', () => {
  it('티켓·할인·합계 문제의 두 함수를 구조화된 연결 명세로 결합하고 통합 채점한다', async () => {
    const cases: Array<[ProblemSpec, ProblemGradingData, string, string, string]> = [
      [F.TICKET_SPEC, F.TICKET_GRADING, F.TICKET_CHILD_FIRST, F.TICKET_DISCOUNT, 'finalPrice'],
      [F.SHOP_SPEC, F.SHOP_GRADING, F.SHOP_FIRST, F.SHOP_SECOND, 'payAmount'],
      [F.SUM_SPEC, F.SUM_GRADING, F.SUM_FIRST, F.SUM_SECOND, 'doubleRange'],
    ];
    for (const [spec, grading, first, second, integrationId] of cases) {
      const merged = await mergeProblemFunctions(spec, first, second);
      expect(typeof merged).toBe('string');
      const code = merged as string;
      expect(code.startsWith(first.trimEnd())).toBe(true);
      expect(code).toContain(first.trimEnd());
      expect(code).toContain(second.trimEnd());
      const graded = await runProblemTests(spec, grading, code, integrationId);
      expect(graded.status).toBe('passed');
    }
  });

  it('래퍼는 호출만 하며 문제 해결 로직·숫자를 포함하지 않는다', async () => {
    const merged = (await mergeProblemFunctions(F.SUM_SPEC, F.SUM_FIRST, F.SUM_SECOND)) as string;
    const wrapper = merged.slice(merged.indexOf('def doubleRange'));
    expect(wrapper).toBe('def doubleRange(start, end):\n    _first = rangeSum(start, end)\n    return doubleIt(_first)\n');
  });

  it('학생 함수 오류는 결합 후 통합 채점에서 failed로 드러난다', async () => {
    const merged = (await mergeProblemFunctions(F.SHOP_SPEC, F.SHOP_FIRST.replace('>=', '>'), F.SHOP_SECOND)) as string;
    const graded = await runProblemTests(F.SHOP_SPEC, F.SHOP_GRADING, merged, 'payAmount');
    expect(graded.status).toBe('failed');
  });

  it('실패 유형: 누락·이름 불일치·매개변수 불일치·중복·충돌·문법·최상위 실행문', async () => {
    const type = async (a: string, b: string) => {
      const r = await mergeProblemFunctions(F.SHOP_SPEC, a, b);
      return typeof r === 'string' ? 'ok' : r.errorType;
    };
    expect(await type('', F.SHOP_SECOND)).toBe('MissingFunction');
    expect(await type('def discount(amount):\n    return amount\n', F.SHOP_SECOND)).toBe('InvalidSignature');
    expect(await type('def discountedAmount(a, b):\n    return a\n', F.SHOP_SECOND)).toBe('InvalidSignature');
    expect(await type(F.SHOP_FIRST + F.SHOP_FIRST, F.SHOP_SECOND)).toBe('DuplicateFunction');
    expect(await type(F.SHOP_FIRST + '\ndef payAmount(amount):\n    return amount\n', F.SHOP_SECOND)).toBe('NameConflict');
    expect(await type(F.SHOP_FIRST + '\n' + F.SHOP_SECOND, F.SHOP_SECOND)).toBe('NameConflict');
    expect(await type('def discountedAmount(amount)\n    return amount\n', F.SHOP_SECOND)).toBe('SyntaxError');
    expect(await type('rate = 5\n' + F.SHOP_FIRST, F.SHOP_SECOND)).toBe('UnsupportedCode');
    expect(await type(F.SHOP_FIRST, 'print(payAmount)\n' + F.SHOP_SECOND)).toBe('NameConflict');
  });

  it('오류 메시지에 경로·스택·정답이 없고, 지원하지 않는 명세는 오류 객체로 거절한다', async () => {
    const r = await mergeProblemFunctions(F.SHOP_SPEC, 'x = (', F.SHOP_SECOND);
    expect(typeof r).toBe('object');
    expect(JSON.stringify(r)).not.toMatch(/Traceback|\\\\|node_modules|File "/);
    const c = clone(F.SHOP_SPEC);
    c.language = 'c';
    expect(await mergeProblemFunctions(c, F.SHOP_FIRST, F.SHOP_SECOND)).toMatchObject({ errorType: 'UnsupportedCode' });
    const link = clone(F.SHOP_SPEC) as unknown as { integration: { kind: string } };
    link.integration.kind = 'script';
    expect(await mergeProblemFunctions(link as unknown as ProblemSpec, F.SHOP_FIRST, F.SHOP_SECOND)).toMatchObject({
      errorType: 'MergeError',
    });
  });
});

suite('measureProblemPerformance (문제별 성능 측정)', () => {
  it('티켓 문제: 어린이 우선이 성인 우선보다 적게 검사하고 함수별 횟수를 구분한다', async () => {
    const merge = async (age: string) => (await mergeProblemFunctions(F.TICKET_SPEC, age, F.TICKET_DISCOUNT)) as string;
    const child = await measureProblemPerformance(F.TICKET_SPEC, F.TICKET_GRADING, await merge(F.TICKET_CHILD_FIRST), 'finalPrice');
    const adult = await measureProblemPerformance(F.TICKET_SPEC, F.TICKET_GRADING, await merge(F.TICKET_ADULT_FIRST), 'finalPrice');
    expect(child).toMatchObject({ measurable: true, metric: 'conditionChecks', value: 9, samples: 4, passedCount: 7, totalCount: 7, reason: null });
    expect(child.breakdown).toEqual({ agePrice: 5, weekendDiscount: 4 });
    expect(adult).toMatchObject({ measurable: true, value: 11 });
    expect(adult.breakdown).toEqual({ agePrice: 7, weekendDiscount: 4 });
  });

  it('성능 측정은 정확성 판정을 바꾸지 않는다(오답 코드도 측정되지만 passedCount는 낮다)', async () => {
    const merged = (await mergeProblemFunctions(F.SHOP_SPEC, F.SHOP_FIRST.replace('>=', '>'), F.SHOP_SECOND)) as string;
    const out = await measureProblemPerformance(F.SHOP_SPEC, F.SHOP_GRADING, merged, 'payAmount');
    expect(out.measurable).toBe(true);
    expect(out.passedCount).toBeLessThan(out.totalCount);
  });

  it('조건문이 없으면 실제 0회, 측정 불가와 구분된다', async () => {
    const spec = clone(F.SHOP_SPEC);
    const out = await measureProblemPerformance(
      spec,
      F.SHOP_GRADING,
      'def payAmount(amount):\n    return amount\n',
      'payAmount',
    );
    expect(out).toMatchObject({ measurable: true, value: 0 });
  });

  it('미지원 문법은 measurable:false, value:null', async () => {
    const out = await measureProblemPerformance(
      F.SHOP_SPEC,
      F.SHOP_GRADING,
      'def payAmount(amount):\n    return amount if amount > 0 else 0\n',
      'payAmount',
    );
    expect(out).toMatchObject({ measurable: false, value: null, breakdown: null });
    expect(out.reason).not.toBeNull();
  });

  it('performanceSpec이 null이거나 다른 함수 대상이면 측정 불가', async () => {
    expect(await measureProblemPerformance(F.SUM_SPEC, F.SUM_GRADING, F.SUM_FIRST, 'rangeSum')).toMatchObject({
      measurable: false,
      value: null,
      reason: 'no_performance_spec',
    });
    const loop = clone(F.SHOP_SPEC);
    loop.performanceSpec!.metric = 'loopIterations';
    expect(await measureProblemPerformance(loop, F.SHOP_GRADING, 'def payAmount(amount):\n    return amount\n', 'payAmount')).toMatchObject({
      measurable: true,
      value: 0,
      reason: null,
    });
    expect(await measureProblemPerformance(F.SHOP_SPEC, F.SHOP_GRADING, F.SHOP_FIRST, 'discounted')).toMatchObject({
      measurable: false,
      reason: 'function_not_measured',
    });
  });

  it('무한 루프는 timeout으로 측정 불가', async () => {
    const out = await measureProblemPerformance(
      F.SHOP_SPEC,
      F.SHOP_GRADING,
      'def payAmount(amount):\n    while True:\n        pass\n',
      'payAmount',
    );
    expect(out).toMatchObject({ measurable: false, value: null, reason: 'timeout' });
  });
});

describe('getSupportedLanguages', () => {
  it('python은 실행 가능 여부를 반영하고 c는 실행 불가', () => {
    const langs = getSupportedLanguages();
    const python = langs.find((l) => l.language === 'python')!;
    const c = langs.find((l) => l.language === 'c')!;
    expect(python.executable).toBe(getSandboxAvailability().available);
    expect(python.supportedPerformanceMetrics).toEqual(['conditionChecks', 'loopIterations', 'functionCalls', 'executionTimeMs']);
    expect(python.supportedValueTypes).toContain('intArray');
    expect(c).toMatchObject({ executable: false, autoGrading: false, functionMerging: false, supportedConcepts: [], reason: 'runner_unavailable', supportedPerformanceMetrics: [] });
    expect(python.supportedConcepts).toHaveLength(6);
    expect(python.autoGrading).toBe(python.executable);
  });
});

describe('언어 어댑터 선택', () => {
  it('python은 python 어댑터, c는 지원 불가 어댑터, 알 수 없는 언어는 null', async () => {
    expect(getLanguageAdapter('python')?.language).toBe('python');
    expect(getLanguageAdapter('ruby')).toBeNull();
    const c = getLanguageAdapter('c')!;
    expect(c.language).toBe('c');
    expect((await c.runCode('int main(){return 0;}')).status).toBe('unsupported');
    expect((await c.runTests(F.SHOP_SPEC, F.SHOP_GRADING, '', 'discounted')).errorType).toBe('UnsupportedLanguage');
    expect(await c.mergeFunctions(F.SHOP_SPEC, '', '')).toMatchObject({ errorType: 'UnsupportedCode' });
    expect((await c.measurePerformance(F.SHOP_SPEC, F.SHOP_GRADING, '', 'payAmount')).measurable).toBe(false);
    expect(() => c.getStarterCode(F.SHOP_SPEC, 'discounted', 'skeleton')).toThrow(RangeError);
  });

  it('C 문제는 공개 함수에서도 실행 없이 구조화된 거절을 받는다', async () => {
    const spec = { ...clone(F.SHOP_SPEC), language: 'c' as const };
    const r = await runProblemTests(spec, F.SHOP_GRADING, 'int discountedAmount(int a){return a;}', 'discounted');
    expect(r).toMatchObject({ status: 'error', errorType: 'UnsupportedLanguage', checks: null });
    expect(() => getProblemStarterCode(spec, 'discounted', 'skeleton')).toThrow(RangeError);
    expect(await mergeProblemFunctions(spec, '', '')).toMatchObject({ errorType: expect.any(String) });
    expect((await measureProblemPerformance(spec, F.SHOP_GRADING, '', 'payAmount')).measurable).toBe(false);
  });

  it('언어-개념 호환성: python은 전부, c는 어떤 개념도 지원하지 않는다', () => {
    expect(unsupportedConcepts('python', ['loops', 'arrays'])).toEqual([]);
    expect(unsupportedConcepts('c', ['loops', 'arrays'])).toEqual(['loops', 'arrays']);
  });

  suite('python 어댑터 실행', () => {
    it('python 어댑터로 코드 실행·채점이 동작한다', async () => {
      const a = getLanguageAdapter('python')!;
      expect((await a.runCode('print(1)')).stdout.trim()).toBe('1');
      const r = await a.runTests(F.SHOP_SPEC, F.SHOP_GRADING, F.SHOP_FIRST, 'discounted');
      expect(r.status).toBe('passed');
    });
  });
});
