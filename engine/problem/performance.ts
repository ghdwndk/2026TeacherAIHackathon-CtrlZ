// 문제별 성능 측정(Python). 지표: conditionChecks, loopIterations, functionCalls, executionTimeMs.
// 모두 학생 코드를 실제로 실행해 얻으며 소스의 if/반복문 개수를 세지 않는다.
// 정확성 판정과 성능 측정은 분리한다: 오답 프로그램도 수치는 얻을 수 있으나 comparable:false로 표시한다.
// 측정하지 않은 값은 null, 실제 0은 0이다. 시간 초과·실행 오류 시 불완전한 수치는 반환하지 않는다.

import { PERFORMANCE_TIMEOUT_MS } from '../../shared/constants';
import { executePython } from '../sandbox/host';
import type { ExecutePythonResult } from '../sandbox/types';
import { gradeCode, isCorrectValue, toProblemActual } from './grader';
import { getLanguageCapabilities } from './language-capabilities';
import { mergeProblemFunctions } from './merge';
import { findFunctionById, structureErrors, validateStructure } from './structure';
import { PERFORMANCE_METRIC_IDS } from './types';
import type {
  PerformanceMetricId,
  PerformanceMetricResult,
  PerformanceReport,
  PerformanceRequest,
  ProblemFunctionId,
  ProblemFunctionSpec,
  ProblemGradingData,
  ProblemPerformanceOutput,
  ProblemSpec,
  ProblemValue,
} from './types';

const UNITS: Record<PerformanceMetricId, 'count' | 'ms'> = {
  conditionChecks: 'count',
  loopIterations: 'count',
  functionCalls: 'count',
  executionTimeMs: 'ms',
};

function metricResult(
  metric: string,
  reason: string | null,
  value: number | null = null,
  breakdown: Record<string, number> | null = null,
): PerformanceMetricResult {
  const known = (PERFORMANCE_METRIC_IDS as readonly string[]).includes(metric);
  return {
    metric,
    measurable: reason === null && value !== null,
    value: reason === null ? value : null,
    breakdown: reason === null ? breakdown : null,
    unit: known ? UNITS[metric as PerformanceMetricId] : 'count',
    reference: metric === 'executionTimeMs',
    reason,
  };
}

function failureReport(
  request: PerformanceRequest,
  metrics: string[],
  reason: string,
  extra: Partial<PerformanceReport> = {},
): PerformanceReport {
  return {
    problemId: request.problemId,
    problemVersion: request.problemVersion,
    language: request.language,
    functionId: request.functionId,
    datasetId: null,
    samples: 0,
    complete: false,
    commonTests: null,
    outputsCorrect: null,
    comparable: false,
    comparableReason: 'incomplete',
    metrics: Object.fromEntries(metrics.map((m) => [m, metricResult(m, reason)])),
    reason,
    ...extra,
  };
}

/** 지원하지 않는 언어 등 실행 자체가 불가능할 때의 보고서. */
export function unmeasurableReport(request: PerformanceRequest, reason: string): PerformanceReport {
  return failureReport(request, request.metrics ?? [], reason);
}

function effectiveMetrics(spec: ProblemSpec): PerformanceMetricId[] {
  const perf = spec.performanceSpec;
  if (perf === null) return [];
  return [...new Set<PerformanceMetricId>([perf.metric, ...(perf.metrics ?? [])])];
}

function breakdownOf(spec: ProblemSpec, perCall: Array<Record<string, number>>): Record<string, number> {
  const nameToId = new Map<string, ProblemFunctionId>(spec.functions.map((f) => [f.functionName, f.functionId]));
  const result: Record<string, number> = {};
  for (const counts of perCall) {
    for (const [name, count] of Object.entries(counts)) {
      const key = nameToId.get(name) ?? `helper:${name}`;
      result[key] = (result[key] ?? 0) + count;
    }
  }
  return result;
}

const sum = (values: number[]): number => values.reduce((total, n) => total + n, 0);

/** 승인된 기대값, 없으면 기준 풀이 실행 결과를 성능 입력의 기대값으로 쓴다. 둘 다 없으면 null. */
async function expectedOutputs(
  spec: ProblemSpec,
  grading: ProblemGradingData,
  fn: ProblemFunctionSpec,
  inputs: ProblemValue[][],
  approved: ProblemValue[] | undefined,
): Promise<ProblemValue[] | null> {
  if (approved !== undefined) return approved;
  const refs = grading.referenceSolutions;
  if (!refs) return null;
  let refCode: string | undefined = refs[fn.functionId];
  if (fn.role === 'integration') {
    const first = spec.functions.find((f) => f.role === 'first');
    const second = spec.functions.find((f) => f.role === 'second');
    const a = first ? refs[first.functionId] : undefined;
    const b = second ? refs[second.functionId] : undefined;
    if (a === undefined || b === undefined) return null;
    const merged = await mergeProblemFunctions(spec, a, b);
    refCode = typeof merged === 'string' ? merged : undefined;
  }
  if (refCode === undefined) return null;
  const run = await executePython(refCode, {
    calls: inputs.map((input) => ({ functionName: fn.functionName, args: input })),
    isolateCalls: true,
    timeoutMs: PERFORMANCE_TIMEOUT_MS,
  });
  if (run.status !== 'ok' || run.calls.length !== inputs.length) return null;
  const values = run.calls.map(toProblemActual);
  return values.some((v) => v === null) ? null : (values as ProblemValue[]);
}

/**
 * Python 학생 코드의 성능을 지표별로 측정한다. 요청의 problemId/problemVersion/language가
 * 문제 명세와 다르면 problem_mismatch로 거절한다(문제 간 결과 혼용 방지).
 */
export async function measurePythonPerformance(
  spec: ProblemSpec,
  grading: ProblemGradingData,
  request: PerformanceRequest,
): Promise<PerformanceReport> {
  const effective = effectiveMetrics(spec);
  const requested = request.metrics ?? effective;
  if (structureErrors(validateStructure(spec, grading))) {
    return failureReport(request, requested, 'invalid_problem_spec');
  }
  if (
    request.problemId !== spec.problemId ||
    request.problemVersion !== spec.problemVersion ||
    request.language !== spec.language
  ) {
    return failureReport(request, requested, 'problem_mismatch');
  }
  const target = findFunctionById(spec, request.functionId);
  if (!target) throw new RangeError(`Unknown functionId: ${String(request.functionId)}`);
  const perf = spec.performanceSpec;
  if (perf === null) return failureReport(request, requested, 'no_performance_spec');
  if (perf.functionId !== request.functionId) return failureReport(request, requested, 'function_not_measured');
  const dataset = grading.performanceData?.find(
    (d) => d.datasetId === perf.datasetId && d.functionId === perf.functionId,
  );
  if (!dataset || (request.datasetId !== undefined && request.datasetId !== perf.datasetId)) {
    return failureReport(request, requested, 'dataset_not_found');
  }

  const supported = new Set<string>(getLanguageCapabilities('python').supportedPerformanceMetrics);
  const rejected: Record<string, PerformanceMetricResult> = {};
  const active = new Set<PerformanceMetricId>();
  for (const metric of requested) {
    if (!(PERFORMANCE_METRIC_IDS as readonly string[]).includes(metric) || !supported.has(metric)) {
      rejected[metric] = metricResult(metric, 'unsupported_metric');
    } else if (!effective.includes(metric)) {
      rejected[metric] = metricResult(metric, 'metric_not_in_spec');
    } else {
      active.add(metric);
    }
  }

  const samples = dataset.inputs.length;
  const calls = dataset.inputs.map((input) => ({ functionName: target.functionName, args: input }));
  const tests = grading.tests.filter((test) => test.functionId === request.functionId);
  const graded = await gradeCode(request.code, target, tests);
  const commonTests = { status: graded.status, passedCount: graded.passedCount, totalCount: graded.totalCount };
  const common = { datasetId: perf.datasetId, samples, commonTests };

  const abort = (reason: string): PerformanceReport => {
    const incomplete = failureReport(request, [...active], reason, common);
    Object.assign(incomplete.metrics, rejected);
    return incomplete;
  };
  if (active.size === 0) {
    return { ...abort('no_supported_metric'), reason: null, comparableReason: 'no_supported_metric' };
  }
  if (graded.status === 'timeout') return abort('timeout');
  if (graded.status === 'error') return abort('execution_error');

  const wantChecks = active.has('conditionChecks');
  const wantLoops = active.has('loopIterations');
  const wantCalls = active.has('functionCalls');
  const wantTime = active.has('executionTimeMs');

  let counted: ExecutePythonResult | null = null;
  if (wantChecks || wantLoops || wantCalls) {
    counted = await executePython(request.code, {
      calls,
      isolateCalls: true,
      countChecks: wantChecks,
      countLoops: wantLoops,
      countCalls: wantCalls,
      timeoutMs: PERFORMANCE_TIMEOUT_MS,
    });
    if (counted.status === 'timeout') return abort('timeout');
    if (counted.status !== 'ok') return abort('execution_error');
  }
  // 계측하지 않은 실행: 실행 시간 측정 및 계측 전후 반환값 비교에 쓴다.
  const plain = await executePython(request.code, {
    calls,
    isolateCalls: true,
    timeCalls: wantTime,
    timeoutMs: PERFORMANCE_TIMEOUT_MS,
  });
  if (plain.status === 'timeout') return abort('timeout');
  if (plain.status !== 'ok') return abort('execution_error');

  const metrics: Record<string, PerformanceMetricResult> = { ...rejected };
  const same = counted === null || JSON.stringify(counted.calls) === JSON.stringify(plain.calls);
  const countReason = (reason: string | null): string | null => (same ? reason : 'instrumentation_mismatch');
  if (counted !== null) {
    if (wantChecks) {
      const reason = countReason(counted.checks === null ? (counted.checksReason ?? 'instrumentation_failed') : null);
      metrics.conditionChecks = metricResult(
        'conditionChecks',
        reason,
        sum(counted.callChecks),
        breakdownOf(spec, counted.callChecksByFunction),
      );
    }
    if (wantLoops) {
      const info = counted.loops;
      const reason = countReason(info === null || info.total === null ? (info?.reason ?? 'instrumentation_failed') : null);
      metrics.loopIterations = metricResult(
        'loopIterations',
        reason,
        sum(info?.perCall ?? []),
        breakdownOf(spec, info?.perCallByFunction ?? []),
      );
    }
    if (wantCalls) {
      const info = counted.functionCalls;
      const reason = countReason(info === null || info.total === null ? (info?.reason ?? 'instrumentation_failed') : null);
      metrics.functionCalls = metricResult(
        'functionCalls',
        reason,
        sum(info?.perCall ?? []),
        breakdownOf(spec, info?.perCallByFunction ?? []),
      );
    }
  }
  if (wantTime) {
    const times = plain.callTimesMs;
    metrics.executionTimeMs = metricResult(
      'executionTimeMs',
      times.length === samples ? null : 'timing_unavailable',
      sum(times),
    );
  }

  const expected = await expectedOutputs(spec, grading, target, dataset.inputs, dataset.expected);
  let outputsCorrect: boolean | null = null;
  if (expected !== null && expected.length === samples && plain.calls.length === samples) {
    outputsCorrect = plain.calls.every((value, i) => isCorrectValue(value, target, expected[i] as ProblemValue));
  }
  let comparableReason: string | null = null;
  if (graded.status !== 'passed') comparableReason = 'common_tests_failed';
  else if (outputsCorrect === null) comparableReason = 'no_expected_values';
  else if (!outputsCorrect) comparableReason = 'wrong_output';
  else if (!same) comparableReason = 'instrumentation_mismatch';

  return {
    problemId: spec.problemId,
    problemVersion: spec.problemVersion,
    language: spec.language,
    functionId: request.functionId,
    datasetId: perf.datasetId,
    samples,
    complete: true,
    commonTests,
    outputsCorrect,
    comparable: comparableReason === null,
    comparableReason,
    metrics,
    reason: null,
  };
}

/**
 * 기존 단일 지표 측정(호환용). 문제 명세의 performanceSpec.metric 하나를 측정해
 * ProblemPerformanceOutput 형태로 돌려준다. 새 코드는 measurePerformance()를 사용한다.
 */
export async function measureProblemPerformance(
  spec: ProblemSpec,
  grading: ProblemGradingData,
  code: string,
  functionId: string,
): Promise<ProblemPerformanceOutput> {
  const perf = spec.performanceSpec;
  const report = await measurePythonPerformance(spec, grading, {
    problemId: spec.problemId,
    problemVersion: spec.problemVersion,
    language: spec.language,
    code,
    functionId,
    metrics: perf === null ? [] : [perf.metric],
  });
  const empty = {
    datasetId: null,
    samples: 0,
    passedCount: 0,
    totalCount: 0,
    metric: null,
    measurable: false,
    value: null,
    breakdown: null,
  };
  if (report.reason === 'invalid_problem_spec' || report.reason === 'no_performance_spec') {
    return { ...empty, reason: report.reason };
  }
  if (perf === null) return { ...empty, reason: 'no_performance_spec' };
  const base = {
    datasetId: report.datasetId,
    samples: report.samples,
    passedCount: report.commonTests?.passedCount ?? 0,
    totalCount: report.commonTests?.totalCount ?? 0,
    metric: perf.metric,
  };
  const result = report.metrics[perf.metric];
  if (report.reason !== null || result === undefined) {
    return { ...empty, ...base, reason: report.reason ?? 'unsupported_metric' };
  }
  return {
    ...base,
    measurable: result.measurable,
    value: result.value,
    breakdown: result.breakdown,
    reason: result.reason,
  };
}
