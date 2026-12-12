// 문제 명세 검증. 구조 검증은 동기이며, 선택적으로 기준 풀이를 격리 환경에서 실행해 채점 데이터와 대조한다.
// 어떤 검증도 정답의 의미적 정확성을 보장하지 않으므로 교사 검토·승인이 필요하다(semanticCorrectnessGuaranteed: false).

import { mergeProblemFunctions } from './merge';
import { gradeCode } from './grader';
import { findFunction, structureErrors, validateStructure } from './structure';
import type { ProblemGradingData, ProblemSpec, ProblemValidationIssue, ProblemValidationResult } from './types';

export interface ValidateProblemSpecOptions {
  /** true이면 referenceSolutions를 격리 환경에서 실행해 내부 테스트와 일치하는지 확인한다. */
  runReference?: boolean;
}

export async function validateProblemSpec(
  spec: ProblemSpec,
  grading: ProblemGradingData,
  options: ValidateProblemSpecOptions = {},
): Promise<ProblemValidationResult> {
  const issues: ProblemValidationIssue[] = validateStructure(spec, grading);
  let referenceChecked = false;

  if (options.runReference === true && !structureErrors(issues)) {
    const refs = grading.referenceSolutions;
    const first = findFunction(spec, 'first');
    const second = findFunction(spec, 'second');
    const integration = findFunction(spec, 'integration');
    if (!refs || !first || !second || !integration) {
      issues.push({
        severity: 'error',
        code: 'reference_missing',
        path: 'referenceSolutions',
        message: '기준 풀이가 없어 채점 데이터를 대조할 수 없습니다.',
      });
    } else {
      referenceChecked = true;
      for (const fn of [first, second]) {
        const code = refs[fn.functionId];
        if (typeof code !== 'string') {
          issues.push({ severity: 'error', code: 'reference_missing', path: `referenceSolutions.${fn.functionId}`, message: '기준 풀이가 없습니다.' });
          continue;
        }
        const tests = grading.tests.filter((t) => t.functionId === fn.functionId);
        const result = await gradeCode(code, fn, tests);
        if (result.status !== 'passed') {
          issues.push({
            severity: 'error',
            code: 'reference_mismatch',
            path: `referenceSolutions.${fn.functionId}`,
            message: `기준 풀이가 내부 테스트를 통과하지 못했습니다(${result.passedCount}/${result.totalCount}).`,
          });
        }
      }
      const firstRef = refs[first.functionId];
      const secondRef = refs[second.functionId];
      if (typeof firstRef === 'string' && typeof secondRef === 'string') {
        const merged = await mergeProblemFunctions(spec, firstRef, secondRef);
        if (typeof merged !== 'string') {
          issues.push({ severity: 'error', code: 'reference_merge_failed', path: 'referenceSolutions', message: merged.errorMessage });
        } else {
          const tests = grading.tests.filter((t) => t.functionId === integration.functionId);
          const result = await gradeCode(merged, integration, tests);
          if (result.status !== 'passed') {
            issues.push({
              severity: 'error',
              code: 'reference_mismatch',
              path: `referenceSolutions.${integration.functionId}`,
              message: `결합한 기준 풀이가 통합 테스트를 통과하지 못했습니다(${result.passedCount}/${result.totalCount}).`,
            });
          }
        }
      }
    }
  }

  return {
    valid: !structureErrors(issues),
    issues,
    referenceChecked,
    semanticCorrectnessGuaranteed: false,
  };
}
