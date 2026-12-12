// 범용 성능 측정 공개 인터페이스. 언어 어댑터로 분기하며, 지원하지 않는 언어는 수치를 만들지 않는다.

import { getLanguageAdapter } from './adapters';
import { unmeasurableReport } from './performance';
import type { PerformanceReport, PerformanceRequest, ProblemGradingData, ProblemSpec } from './types';

/**
 * 승인된 문제 명세·채점 데이터(서버가 전달)를 기준으로 학생 코드의 성능 지표를 측정한다.
 * - 요청 problemId/problemVersion/language가 명세와 다르면 problem_mismatch.
 * - 지표별 결과는 report.metrics에 있고, 하나의 점수로 합산하지 않는다.
 * - report.comparable이 true일 때만 같은 문제의 다른 프로그램과 효율 비교에 쓴다.
 */
export async function measurePerformance(
  spec: ProblemSpec,
  grading: ProblemGradingData,
  request: PerformanceRequest,
): Promise<PerformanceReport> {
  const adapter = getLanguageAdapter(request.language);
  if (adapter === null) return unmeasurableReport(request, 'unsupported_language');
  return adapter.measure(spec, grading, request);
}
