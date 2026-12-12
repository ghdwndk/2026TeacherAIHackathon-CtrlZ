import { getSandboxAvailability } from '../sandbox/host';
import { PROBLEM_CONCEPTS, PROBLEM_VALUE_TYPES } from './types';
import type { ProblemConcept, ProblemLanguage, SupportedLanguageInfo } from './types';

/**
 * 언어별 지원 상태의 단일 출처(다른 problem 모듈에 의존하지 않는 말단 모듈).
 * 구현·검증하지 않은 기능은 true로 표시하지 않는다.
 */
export function getLanguageCapabilities(language: ProblemLanguage): SupportedLanguageInfo {
  if (language === 'python') {
    const sandbox = getSandboxAvailability();
    return {
      language: 'python',
      executable: sandbox.available,
      autoGrading: sandbox.available,
      functionMerging: sandbox.available,
      supportedConcepts: [...PROBLEM_CONCEPTS],
      supportedValueTypes: [...PROBLEM_VALUE_TYPES],
      // if/elif 조건, for/while 반복 본문, 학생 정의 함수 호출은 AST 계측, 실행 시간은 호출 구간 실측(참고용). 메모리는 미지원.
      supportedPerformanceMetrics: ['conditionChecks', 'loopIterations', 'functionCalls', 'executionTimeMs'],
      reason: sandbox.available ? null : sandbox.reason,
    };
  }
  // C: 컴파일러와 격리·자원 제한 실행 환경이 검증되지 않아 비활성.
  return {
    language,
    executable: false,
    autoGrading: false,
    functionMerging: false,
    supportedConcepts: [],
    supportedValueTypes: [],
    supportedPerformanceMetrics: [],
    reason: 'runner_unavailable',
  };
}

export function isLanguageExecutable(language: ProblemLanguage): boolean {
  return language === 'python';
}

/** 언어가 지원하지 않는 핵심 개념 목록(미지원 언어면 전부). */
export function unsupportedConcepts(language: ProblemLanguage, concepts: readonly ProblemConcept[]): ProblemConcept[] {
  const supported = getLanguageCapabilities(language).supportedConcepts;
  return concepts.filter((c) => !supported.includes(c));
}
