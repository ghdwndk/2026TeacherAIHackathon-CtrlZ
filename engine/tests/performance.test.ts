import { describe, expect, it, vi } from 'vitest';
import { getSandboxAvailability } from '../sandbox/host';
import { measurePerformance, mergeProblemFunctions } from '../problem';
import type { PerformanceMetricId, PerformanceRequest, ProblemGradingData, ProblemSpec } from '../problem';
import * as F from './problem-fixtures';

vi.setConfig({ testTimeout: 180000 });
const suite = describe.skipIf(!getSandboxAvailability().available);

const clone = <T>(v: T): T => structuredClone(v);

// 합의된 고정 fixture 기반 테스트이며 AI 응답을 정답 근거로 쓰지 않는다.
function loopCase(
  metrics: PerformanceMetricId[],
  inputs: number[][] = [[1, 10], [3, 5]],
  expected: number[] = [55, 12],
): { spec: ProblemSpec; grading: ProblemGradingData } {
  const spec = clone(F.SUM_SPEC);
  spec.performanceSpec = {
    metric: metrics[0]!,
    metrics,
    functionId: 'rangeSum',
    datasetId: 'sum-perf',
    datasetSize: inputs.length,
    description: '구간 합계 성능',
  };
  const grading = clone(F.SUM_GRADING);
  grading.performanceData = [{ datasetId: 'sum-perf', functionId: 'rangeSum', inputs, expected }];
  return { spec, grading };
}

const ALL: PerformanceMetricId[] = ['conditionChecks', 'loopIterations', 'functionCalls', 'executionTimeMs'];

function req(spec: ProblemSpec, code: string, functionId: string, metrics?: string[]): PerformanceRequest {
  return {
    problemId: spec.problemId,
    problemVersion: spec.problemVersion,
    language: spec.language,
    code,
    functionId,
    ...(metrics ? { metrics: metrics as PerformanceMetricId[] } : {}),
  };
}

const run = (c: { spec: ProblemSpec; grading: ProblemGradingData }, code: string, metrics?: string[]) =>
  measurePerformance(c.spec, c.grading, req(c.spec, code, 'rangeSum', metrics));

const FORMULA =
  'def rangeSum(start, end):\n    if end < start:\n        return 0\n    return (start + end) * (end - start + 1) // 2\n';

suite('범용 성능 측정', () => {
  it('반복문 중심: 반복 횟수·호출 횟수·실행 시간을 실측한다', async () => {
    const c = loopCase(ALL);
    const r = await run(c, F.SUM_FIRST);
    expect(r.complete).toBe(true);
    expect(r.comparable).toBe(true);
    expect(r.metrics.loopIterations).toMatchObject({ measurable: true, value: 13, breakdown: { rangeSum: 13 } });
    expect(r.metrics.conditionChecks).toMatchObject({ measurable: true, value: 0 });
    // 하네스가 호출하는 진입 함수 자체는 세지 않는다(학생 코드 내부 호출만 계산).
    expect(r.metrics.functionCalls).toMatchObject({ measurable: true, value: 0 });
    expect(r.metrics.executionTimeMs).toMatchObject({ measurable: true, reference: true, unit: 'ms' });
    expect(r.metrics.executionTimeMs!.value!).toBeGreaterThanOrEqual(0);
  });

  it('조건문 중심: 통합 함수의 조건 검사·호출 횟수를 함수별로 구분한다', async () => {
    const spec = clone(F.SHOP_SPEC);
    spec.performanceSpec!.metrics = ['conditionChecks', 'functionCalls'];
    const grading = clone(F.SHOP_GRADING);
    grading.performanceData![0]!.expected = [13000, 45000, 75000];
    const merged = (await mergeProblemFunctions(spec, F.SHOP_FIRST, F.SHOP_SECOND)) as string;
    const r = await measurePerformance(spec, grading, req(spec, merged, 'payAmount'));
    expect(r.comparable).toBe(true);
    expect(r.metrics.conditionChecks).toMatchObject({
      value: 6,
      breakdown: { discounted: 3, shipping: 3 },
    });
    expect(r.metrics.functionCalls).toMatchObject({
      value: 6,
      breakdown: { discounted: 3, shipping: 3 },
    });
  });

  it('중첩 반복문과 continue: 실제 실행된 본문 횟수를 센다', async () => {
    const code =
      'def rangeSum(start, end):\n    total = 0\n    for i in range(start, end + 1):\n        for j in range(2):\n            if j == 1:\n                continue\n            total += i\n    return total\n';
    const r = await run(loopCase(['loopIterations', 'conditionChecks'], [[1, 3]], [6]), code);
    expect(r.comparable).toBe(true);
    expect(r.metrics.loopIterations!.value).toBe(9);
    expect(r.metrics.conditionChecks!.value).toBe(6);
  });

  it('break가 있으면 실행되지 않은 반복은 세지 않는다', async () => {
    const code =
      'def rangeSum(start, end):\n    total = 0\n    i = start\n    while i <= end:\n        if i > 4:\n            break\n        total += i\n        i += 1\n    return total\n';
    const c = loopCase(['loopIterations', 'conditionChecks'], [[1, 10]], [10]);
    const r = await run(c, code);
    // i=1..4 본문 실행 + i=5에서 break 직전까지 본문 진입: 5회, 조건 검사 5회
    expect(r.metrics.loopIterations!.value).toBe(5);
    expect(r.metrics.conditionChecks!.value).toBe(5);
    expect(r.outputsCorrect).toBe(true);
  });

  it('학생 정의 보조 함수 호출을 함수별로 구분한다', async () => {
    const code =
      'def add(a, b):\n    return a + b\n\ndef rangeSum(start, end):\n    total = 0\n    for i in range(start, end + 1):\n        total = add(total, i)\n    return total\n';
    const r = await run(loopCase(['functionCalls']), code);
    expect(r.metrics.functionCalls).toMatchObject({ value: 13, breakdown: { 'helper:add': 13 } });
  });

  it('같은 정답이지만 성능이 다른 두 프로그램을 같은 입력으로 비교한다', async () => {
    const c = loopCase(['conditionChecks', 'loopIterations']);
    const loop = await run(c, F.SUM_FIRST);
    const formula = await run(c, FORMULA);
    expect(loop.comparable && formula.comparable).toBe(true);
    expect(loop.metrics.loopIterations!.value).toBeGreaterThan(formula.metrics.loopIterations!.value!);
    expect(formula.metrics.loopIterations!.value).toBe(0);
    expect(formula.metrics.conditionChecks!.value).toBe(2);
    expect(loop.metrics.conditionChecks!.value).toBe(0);
  });

  it('조건문·반복문이 없으면 0, 측정 불가는 null로 구분한다', async () => {
    const code = 'def rangeSum(start, end):\n    return (start + end) * (end - start + 1) // 2\n';
    const r = await run(loopCase(['conditionChecks', 'loopIterations']), code);
    expect(r.metrics.conditionChecks).toMatchObject({ measurable: true, value: 0 });
    expect(r.metrics.loopIterations).toMatchObject({ measurable: true, value: 0 });
    const ternary =
      'def rangeSum(start, end):\n    total = 0\n    for i in range(start, end + 1):\n        total += i\n    return total if end >= start else 0\n';
    const t = await run(loopCase(['conditionChecks', 'loopIterations']), ternary);
    expect(t.metrics.conditionChecks).toMatchObject({ measurable: false, value: null, breakdown: null });
    expect(t.metrics.conditionChecks!.reason).not.toBeNull();
    expect(t.metrics.loopIterations).toMatchObject({ measurable: true, value: 13 });
  });

  it('잘못된 반환값은 수치는 얻되 효율 비교 대상에서 제외한다', async () => {
    const r = await run(loopCase(['loopIterations']), 'def rangeSum(start, end):\n    return 0\n');
    expect(r.complete).toBe(true);
    expect(r.comparable).toBe(false);
    expect(r.comparableReason).toBe('common_tests_failed');
    expect(r.outputsCorrect).toBe(false);
    expect(r.metrics.loopIterations).toMatchObject({ measurable: true, value: 0 });
  });

  it('실행 시간 초과는 불완전한 수치를 정상 값으로 주지 않는다', async () => {
    const r = await run(loopCase(ALL), 'def rangeSum(start, end):\n    while True:\n        pass\n');
    expect(r.complete).toBe(false);
    expect(r.reason).toBe('timeout');
    expect(r.comparable).toBe(false);
    for (const m of Object.values(r.metrics)) expect(m).toMatchObject({ measurable: false, value: null });
  });

  it('실행 오류도 수치를 만들지 않는다', async () => {
    const r = await run(loopCase(['loopIterations']), 'def rangeSum(start, end):\n    return 1 / 0\n');
    expect(r.complete).toBe(false);
    expect(r.reason).toBe('execution_error');
    expect(r.metrics.loopIterations!.value).toBeNull();
  });

  it('미지원 지표·명세에 없는 지표는 지표별로 거절하고 나머지는 측정한다', async () => {
    const c = loopCase(['loopIterations']);
    const r = await run(c, F.SUM_FIRST, ['loopIterations', 'memoryUsage', 'conditionChecks']);
    expect(r.metrics.memoryUsage).toMatchObject({ measurable: false, value: null, reason: 'unsupported_metric' });
    expect(r.metrics.conditionChecks).toMatchObject({ measurable: false, value: null, reason: 'metric_not_in_spec' });
    expect(r.metrics.loopIterations).toMatchObject({ measurable: true, value: 13 });
    const none = await run(c, F.SUM_FIRST, ['memoryUsage']);
    expect(none.metrics.memoryUsage!.value).toBeNull();
    expect(none.comparable).toBe(false);
  });

  it('계측 전후 반환값이 같고 반복 호출 시 카운터가 누적되지 않는다', async () => {
    const c = loopCase(['loopIterations', 'conditionChecks', 'functionCalls']);
    const a = await run(c, F.SUM_FIRST);
    const b = await run(c, F.SUM_FIRST);
    expect(a.comparable).toBe(true);
    expect(a.comparableReason).toBeNull();
    expect(b.metrics.loopIterations!.value).toBe(a.metrics.loopIterations!.value);
    expect(b.metrics.functionCalls!.value).toBe(a.metrics.functionCalls!.value);
  });

  it('문제 ID·버전·언어 불일치와 미지원 언어(C)는 측정하지 않는다', async () => {
    const c = loopCase(['loopIterations']);
    const base = req(c.spec, F.SUM_FIRST, 'rangeSum');
    const other = await measurePerformance(c.spec, c.grading, { ...base, problemId: 'other' });
    expect(other).toMatchObject({ complete: false, reason: 'problem_mismatch' });
    const ver = await measurePerformance(c.spec, c.grading, { ...base, problemVersion: 2 });
    expect(ver.reason).toBe('problem_mismatch');
    const cLang = await measurePerformance(c.spec, c.grading, { ...base, language: 'c', metrics: ['loopIterations'] });
    expect(cLang).toMatchObject({ complete: false, reason: 'unsupported_language' });
    expect(cLang.metrics.loopIterations).toMatchObject({ measurable: false, value: null });
    const fake = await measurePerformance(c.spec, c.grading, { ...base, language: 'ruby' });
    expect(fake.reason).toBe('unsupported_language');
  });

  it('성능 규격이 없거나 대상 함수가 다르면 측정하지 않는다', async () => {
    const c = loopCase(['loopIterations']);
    c.spec.performanceSpec = null;
    expect((await run(c, F.SUM_FIRST, ['loopIterations'])).reason).toBe('no_performance_spec');
    const d = loopCase(['loopIterations']);
    const r = await measurePerformance(d.spec, d.grading, req(d.spec, F.SUM_SECOND, 'doubleIt', ['loopIterations']));
    expect(r.reason).toBe('function_not_measured');
  });

  it('티켓 문제 회귀: 어린이 우선/성인 우선을 같은 입력으로 비교한다', async () => {
    const spec = clone(F.TICKET_SPEC);
    spec.performanceSpec!.metrics = ['conditionChecks', 'loopIterations'];
    const grading = clone(F.TICKET_GRADING);
    const measure = async (age: string) => {
      const merged = (await mergeProblemFunctions(spec, age, F.TICKET_DISCOUNT)) as string;
      return measurePerformance(spec, grading, req(spec, merged, 'finalPrice'));
    };
    const child = await measure(F.TICKET_CHILD_FIRST);
    const adult = await measure(F.TICKET_ADULT_FIRST);
    expect(child.comparable && adult.comparable).toBe(true);
    expect(child.metrics.conditionChecks).toMatchObject({ value: 9, breakdown: { agePrice: 5, weekendDiscount: 4 } });
    expect(adult.metrics.conditionChecks).toMatchObject({ value: 11, breakdown: { agePrice: 7, weekendDiscount: 4 } });
    expect(child.metrics.loopIterations!.value).toBe(0);
  });
});
