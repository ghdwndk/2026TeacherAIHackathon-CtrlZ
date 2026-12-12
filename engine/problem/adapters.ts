import { executePython } from '../sandbox/host';
import { gradeCode, runProblemTests } from './grader';
import { getLanguageCapabilities } from './language-capabilities';
import { mergeProblemFunctions } from './merge';
import { measureProblemPerformance, measurePythonPerformance, unmeasurableReport } from './performance';
import { getProblemStarterCode } from './starter';
import { PROBLEM_LANGUAGES } from './types';
import type {
  ProblemFunctionSpec,
  ProblemGradingData,
  ProblemLanguage,
  PerformanceReport,
  PerformanceRequest,
  ProblemPerformanceOutput,
  ProblemRunTestsOutput,
  ProblemSpec,
  ProblemTestCase,
  SupportedLanguageInfo,
} from './types';
import type { StartMode } from '../../shared/types';
import type { MergeResult } from '../merge';

/** 단순 코드 실행 결과(언어 공통 형태). 'unsupported'는 해당 언어 실행기가 없음을 뜻한다. */
export interface LanguageRunResult {
  status: 'ok' | 'syntaxError' | 'runtimeError' | 'timeout' | 'unavailable' | 'unsupported';
  stdout: string;
  errorType: string | null;
  errorMessage: string | null;
}

/** 언어별 실행 모듈 계약. 새 언어는 이 인터페이스를 구현해 레지스트리에 등록한다. */
export interface LanguageAdapter {
  readonly language: ProblemLanguage;
  capabilities(): SupportedLanguageInfo;
  runCode(code: string): Promise<LanguageRunResult>;
  getStarterCode(spec: ProblemSpec, functionId: string, startMode: StartMode): string;
  /** 함수 하나를 지정된 테스트로 채점(명세 검증 없음 — 호출자가 검증 책임). */
  gradeFunction(code: string, fn: ProblemFunctionSpec, tests: ProblemTestCase[]): Promise<ProblemRunTestsOutput>;
  runTests(spec: ProblemSpec, grading: ProblemGradingData, code: string, functionId: string): Promise<ProblemRunTestsOutput>;
  mergeFunctions(spec: ProblemSpec, firstCode: string, secondCode: string): Promise<MergeResult>;
  measurePerformance(
    spec: ProblemSpec,
    grading: ProblemGradingData,
    code: string,
    functionId: string,
  ): Promise<ProblemPerformanceOutput>;
  /** Generic multi-metric measurement. Unsupported metrics are reported per metric, never fabricated. */
  measure(spec: ProblemSpec, grading: ProblemGradingData, request: PerformanceRequest): Promise<PerformanceReport>;
}

const pythonAdapter: LanguageAdapter = {
  language: 'python',
  capabilities: () => getLanguageCapabilities('python'),
  async runCode(code) {
    const r = await executePython(code);
    return {
      status: r.status,
      stdout: r.stdout,
      errorType: r.errorType ?? null,
      errorMessage: r.errorMessage ?? null,
    };
  },
  getStarterCode: getProblemStarterCode,
  gradeFunction: gradeCode,
  runTests: runProblemTests,
  mergeFunctions: mergeProblemFunctions,
  measurePerformance: measureProblemPerformance,
  measure: measurePythonPerformance,
};

const UNSUPPORTED_MESSAGE = '이 프로그래밍 언어는 아직 실행을 지원하지 않습니다.';

/** C: 안전한 격리 실행기가 없어 모든 실행 계열 기능이 지원 불가로 응답한다(코드는 컴파일·실행하지 않는다). */
const cAdapter: LanguageAdapter = {
  language: 'c',
  capabilities: () => getLanguageCapabilities('c'),
  async runCode() {
    return { status: 'unsupported', stdout: '', errorType: 'UnsupportedLanguage', errorMessage: UNSUPPORTED_MESSAGE };
  },
  getStarterCode() {
    throw new RangeError('Unsupported language: c');
  },
  async gradeFunction(_code, _fn, tests) {
    return unsupportedTests(tests.length);
  },
  async runTests(_spec, grading, _code, functionId) {
    return unsupportedTests(grading.tests.filter((t) => t.functionId === functionId).length);
  },
  async mergeFunctions() {
    return { errorType: 'UnsupportedCode', errorMessage: UNSUPPORTED_MESSAGE };
  },
  async measurePerformance() {
    return {
      datasetId: null,
      samples: 0,
      passedCount: 0,
      totalCount: 0,
      metric: null,
      measurable: false,
      value: null,
      breakdown: null,
      reason: 'unsupported_language',
    };
  },
  async measure(_spec, _grading, request) {
    return unmeasurableReport(request, 'unsupported_language');
  },
};

function unsupportedTests(total: number): ProblemRunTestsOutput {
  return {
    status: 'error',
    passedCount: 0,
    totalCount: total,
    failedInputs: [],
    errorType: 'UnsupportedLanguage',
    errorMessage: UNSUPPORTED_MESSAGE,
    stdout: '',
    checks: null,
  };
}

const ADAPTERS: Record<ProblemLanguage, LanguageAdapter> = { python: pythonAdapter, c: cAdapter };

/** 언어 식별자로 어댑터를 선택한다. 알 수 없는 언어는 null(호출자가 거절). */
export function getLanguageAdapter(language: string): LanguageAdapter | null {
  return (PROBLEM_LANGUAGES as readonly string[]).includes(language) ? ADAPTERS[language as ProblemLanguage] : null;
}
