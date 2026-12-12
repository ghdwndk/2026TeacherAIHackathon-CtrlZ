// 범용 문제 타입(엔진 로컬 제안). shared에 동일 정의가 합의·반영되면 이 파일을 shared import로 교체한다.
// 기존 고정 FunctionId('agePrice' 등)는 건드리지 않고, 범용 문제는 별도의 ProblemFunctionId 문자열을 쓴다.
// 설계: engine/docs/GENERIC_PROBLEM_DESIGN.md

import type { RunTestsOutput } from '../../shared/types';

export const PROBLEM_LANGUAGES = ['python', 'c'] as const;
export type ProblemLanguage = (typeof PROBLEM_LANGUAGES)[number];

export const PROBLEM_CONCEPTS = [
  'variables',
  'operators',
  'conditionals',
  'loops',
  'functions',
  'arrays',
] as const;
export type ProblemConcept = (typeof PROBLEM_CONCEPTS)[number];

export const PROBLEM_FUNCTION_ROLES = ['first', 'second', 'integration'] as const;
export type ProblemFunctionRole = (typeof PROBLEM_FUNCTION_ROLES)[number];

/**
 * 실행·직렬화가 검증된 값 유형. 이 밖의 유형(객체, 튜플, None, 중첩 리스트 등)은 지원하지 않는다.
 * - int: 안전 정수(±(2^53-1)). bool은 int가 아니다.
 * - float: 유한한 실수. 허용오차(floatTolerance)가 있을 때만 근사 비교한다.
 * - bool, string
 * - intArray: 안전 정수만 담은 1차원 리스트
 */
export const PROBLEM_VALUE_TYPES = ['int', 'float', 'bool', 'string', 'intArray'] as const;
export type ProblemValueType = (typeof PROBLEM_VALUE_TYPES)[number];
export type ProblemValue = number | boolean | string | number[];

export type ProblemFunctionId = string;

export interface ProblemParameter {
  name: string;
  type: ProblemValueType;
  description: string;
}

export interface ProblemFunctionSpec {
  functionId: ProblemFunctionId;
  functionName: string;
  role: ProblemFunctionRole;
  parameters: ProblemParameter[];
  returnType: ProblemValueType;
  description: string;
  floatTolerance?: number;
}

export interface ProblemExample {
  functionId: ProblemFunctionId;
  input: ProblemValue[];
  output: ProblemValue;
  note?: string;
}

/** first → second 연결 명세. 실행 코드가 아니라 데이터이며, 래퍼는 엔진이 이 명세로만 생성한다. */
export interface IntegrationSpec {
  kind: 'chain';
  /** first에 넘길 통합 함수 매개변수 이름(순서대로) */
  firstArgs: string[];
  /** second에 넘길 인자: first의 반환값 또는 통합 함수 매개변수 */
  secondArgs: Array<{ from: 'firstResult' } | { from: 'param'; name: string }>;
}

export const PERFORMANCE_METRIC_IDS = [
  'conditionChecks',
  'loopIterations',
  'functionCalls',
  'executionTimeMs',
] as const;
export type PerformanceMetricId = (typeof PERFORMANCE_METRIC_IDS)[number];

export interface PerformanceSpec {
  /** 기본(주) 지표. 추가 지표는 metrics에 적는다. */
  metric: PerformanceMetricId;
  /** 추가로 측정할 지표(선택). 유효 지표 목록은 [metric, ...metrics]의 중복 제거. */
  metrics?: PerformanceMetricId[];
  functionId: ProblemFunctionId;
  datasetId: string;
  datasetSize: number;
  description: string;
}

/** 학생에게 공개 가능한 문제 명세. 내부 테스트·정답은 포함하지 않는다. */
export interface ProblemSpec {
  problemId: string;
  problemVersion: number;
  title: string;
  description: string;
  language: ProblemLanguage;
  concepts: ProblemConcept[];
  learningObjectives: string[];
  /** first, second, integration 역할 각 1개 */
  functions: ProblemFunctionSpec[];
  integration: IntegrationSpec;
  constraints: string[];
  examples: ProblemExample[];
  performanceSpec: PerformanceSpec | null;
}

export interface ProblemTestCase {
  testId: string;
  functionId: ProblemFunctionId;
  input: ProblemValue[];
  expected: ProblemValue;
  tags?: Array<'boundary' | 'typical' | 'negative' | 'zero' | 'large'>;
}

export interface PerformanceDataSet {
  datasetId: string;
  functionId: ProblemFunctionId;
  inputs: ProblemValue[][];
  /** 교사가 승인한 inputs별 기대값(선택). 없으면 기준 풀이로 대신하고, 둘 다 없으면 비교 불가. 내부 전용. */
  expected?: ProblemValue[];
}

/** 비공개 채점 데이터. 학생 화면, AI 코치, 브라우저 번들에 전달하지 않는다. */
export interface ProblemGradingData {
  problemId: string;
  problemVersion: number;
  tests: ProblemTestCase[];
  referenceSolutions?: Record<ProblemFunctionId, string>;
  performanceData?: PerformanceDataSet[];
}

export interface ProblemValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
}

export interface ProblemValidationResult {
  valid: boolean;
  issues: ProblemValidationIssue[];
  referenceChecked: boolean;
  /** 구조 검증만으로 정답 정확성은 보증되지 않는다. 항상 false. */
  semanticCorrectnessGuaranteed: false;
}

/** 내부 전용 실패 항목. expected/actual은 학생·AI에게 전달하지 않는다. */
export interface ProblemFailedInput {
  input: ProblemValue[];
  expected: ProblemValue;
  actual: unknown | null;
}

export type ProblemRunTestsOutput = Omit<RunTestsOutput, 'failedInputs'> & {
  failedInputs: ProblemFailedInput[];
};

export interface SupportedLanguageInfo {
  language: ProblemLanguage;
  executable: boolean;
  autoGrading: boolean;
  functionMerging: boolean;
  supportedConcepts: ProblemConcept[];
  supportedValueTypes: ProblemValueType[];
  supportedPerformanceMetrics: PerformanceMetricId[];
  reason: string | null;
}

export interface ProblemPerformanceOutput {
  datasetId: string | null;
  samples: number;
  passedCount: number;
  totalCount: number;
  metric: PerformanceMetricId | null;
  measurable: boolean;
  /** 측정 불가면 null. 조건문이 없어 실제 0회이면 0. */
  value: number | null;
  /** 함수 이름별 조건 검사 횟수(ProblemFunctionId 기준). 측정 불가면 null. */
  breakdown: Record<ProblemFunctionId, number> | null;
  reason: string | null;
}

/** measurePerformance ��û. problemId��problemVersion��language�� ���ε� ���� ����� ��ġ�ؾ� �Ѵ�. */
export interface PerformanceRequest {
  problemId: string;
  problemVersion: number;
  language: string;
  code: string;
  functionId: ProblemFunctionId;
  /** �����ϸ� ���� ����� ������ ��� ��ǥ. */
  metrics?: PerformanceMetricId[];
  /** �����ϸ� performanceSpec.datasetId. ����� �����ͼ¸� ����Ѵ�. */
  datasetId?: string;
}

export interface PerformanceMetricResult {
  metric: string;
  measurable: boolean;
  /** ���� �Ұ��� null. ���� 0ȸ/0ms�� 0. */
  value: number | null;
  /** functionId(�Ǵ� helper:�̸�)�� ��. ���� �Ұ��� null. */
  breakdown: Record<string, number> | null;
  unit: 'count' | 'ms';
  /** true�� ȯ�濡 ���� �޶����� ���� ��ǥ(�� �ٰŷ� ���� �ʴ´�). */
  reference: boolean;
  reason: string | null;
}

/** ��ǥ�� ��� ����. ��ǥ�� �ϳ��� ������ �ջ����� ������ �ٸ� ������ ����� ������ �ʴ´�. */
export interface PerformanceReport {
  problemId: string;
  problemVersion: number;
  language: string;
  functionId: string;
  datasetId: string | null;
  samples: number;
  /** false�� �ð� �ʰ������� ���� ������ ��ġ�� �ҿ����Ͽ� ��� ��ǥ�� ���� �Ұ�. */
  complete: boolean;
  commonTests: { status: string; passedCount: number; totalCount: number } | null;
  /** ���� �Է��� ��ȯ���� ���ε� ��밪�� ��� ��ġ�ϴ���. ��밪�� ������ null. */
  outputsCorrect: boolean | null;
  /** ���� �׽�Ʈ�� ���� �Է� ��� ������ ���� true(ȿ�� �� ���). */
  comparable: boolean;
  comparableReason: string | null;
  metrics: Record<string, PerformanceMetricResult>;
  /** ����� ��ü ������ ���� ����(������ null). */
  reason: string | null;
}
