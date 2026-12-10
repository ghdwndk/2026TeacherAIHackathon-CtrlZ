// 공통 타입. shared/CONTRACT.md 2, 5, 6, 8장 기준. 이름 변경·중복 정의 금지(변경은 전원 합의 후 문서 먼저).
// JSON 필드는 camelCase, 시각은 UTC ISO 8601 문자열이다.

// ---------------------------------------------------------------- 값 집합

export const STAGES = ['design', 'implement', 'evaluate', 'wrapup'] as const;
export type Stage = (typeof STAGES)[number];

export const FUNCTION_IDS = ['agePrice', 'weekendDiscount', 'finalPrice'] as const;
export type FunctionId = (typeof FUNCTION_IDS)[number];

// 학생이 직접 편집·설계하는 함수. finalPrice는 A가 결합하는 통합 대상이다.
export type EditableFunctionId = Exclude<FunctionId, 'finalPrice'>;

export const START_MODES = ['blank', 'skeleton'] as const;
export type StartMode = (typeof START_MODES)[number];

export const RUN_STATUSES = ['passed', 'failed', 'error', 'timeout'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const HINT_TYPES = ['find', 'understand', 'check'] as const;
export type HintType = (typeof HINT_TYPES)[number];

export const DATASET_IDS = ['weekday-600-300-100', 'weekend-200-200-600'] as const;
export type DatasetId = (typeof DATASET_IDS)[number];

export const COMPARISON_ORDERS = ['childFirst', 'adultFirst'] as const;
export type ComparisonOrder = (typeof COMPARISON_ORDERS)[number];

// 학습자 슬롯 A/B. 개발 팀원 A/B와 무관하다.
export const STUDENT_SLOTS = ['A', 'B'] as const;
export type StudentSlot = (typeof STUDENT_SLOTS)[number];

// canUseCoach 거절 사유 (계약 6장).
export const COACH_REJECT_REASONS = [
  'design_required',
  'wrong_stage',
  'forbidden',
  'not_current_function',
  'not_latest_run',
  'stale_code',
  'run_not_failed',
  'guess_required',
  'reason_required',
  'invalid_hint_type',
  'new_guess_required',
  'request_in_progress',
] as const;
export type CoachRejectReason = (typeof COACH_REJECT_REASONS)[number];

// ---------------------------------------------------------------- 식별자·기본 별칭

/** UTC ISO 8601 문자열 */
export type IsoTimestamp = string;
export type PairId = string;
export type StudentId = string;
export type RunId = string;
export type CoachId = string;
export type RequestId = string;

/** 짝·함수별 서버 단조 증가 정수(>= 1). 미저장 상태는 0. */
export type CodeVersion = number;

/** 학생 함수 호출 입력 인자 목록. 예: [13, false] */
export type TestInput = Array<number | boolean>;

// ---------------------------------------------------------------- 공통 데이터 (계약 5장)

export interface SourceVersions {
  agePrice: CodeVersion;
  weekendDiscount: CodeVersion;
}

export interface PairState {
  pairId: PairId;
  studentIds: [StudentId, StudentId];
  stage: Stage;
  currentFunctionId: FunctionId | null;
  leaderId: StudentId | null;
  designCompleted: boolean;
  functionStartedAt: IsoTimestamp | null;
  updatedAt: IsoTimestamp;
}

export interface DesignTest {
  input: TestInput;
  expected: number;
}

export interface DesignFunction {
  functionId: EditableFunctionId;
  inputs: string;
  output: string;
  tests: DesignTest[];
  leaderId: StudentId;
}

export interface Design {
  pairId: PairId;
  functions: [DesignFunction, DesignFunction];
  completedAt: IsoTimestamp | null;
}

export interface CodeSnapshot {
  pairId: PairId;
  functionId: FunctionId;
  code: string;
  codeVersion: CodeVersion;
  startMode: StartMode;
  updatedBy: StudentId;
  updatedAt: IsoTimestamp;
  sourceVersions?: SourceVersions;
}

/** 내부 전용. 학생·LLM에게 노출 금지. */
export interface InternalFailedInput {
  input: TestInput;
  expected: number;
  actual: unknown | null;
}

/** 학생·B에게 제공 가능한 실패 입력(입력만). */
export interface PublicFailedInput {
  input: TestInput;
}

/** 내부 전용 실행 결과. */
export interface RunResult {
  runId: RunId;
  pairId: PairId;
  functionId: FunctionId;
  codeVersion: CodeVersion;
  status: RunStatus;
  passedCount: number;
  totalCount: number;
  failedInputs: InternalFailedInput[];
  errorType: string | null;
  errorMessage: string | null;
  stdout: string;
  checks: number | null;
  createdAt: IsoTimestamp;
  sourceVersions?: SourceVersions;
}

/** 학생 공개 실행 결과. expected/actual/정답 코드 금지. */
export interface PublicRunResult {
  runId: RunId;
  pairId: PairId;
  functionId: FunctionId;
  codeVersion: CodeVersion;
  status: RunStatus;
  passedCount: number;
  totalCount: number;
  failedInputs: PublicFailedInput[];
  errorType: string | null;
  errorMessage: string | null;
  stdout: string;
  createdAt: IsoTimestamp;
}

export interface PerformanceResult {
  pairId: PairId;
  functionId: FunctionId;
  codeVersion: CodeVersion;
  sourceVersions?: SourceVersions;
  datasetId: DatasetId;
  visitors: number;
  passedCount: number;
  totalCount: number;
  /** false이면 checks는 null이며 0회와 구분한다. */
  measurable: boolean;
  checks: number | null;
  ageChecks: number | null;
  discountChecks: number | null;
  reason: string | null;
  createdAt: IsoTimestamp;
}

export interface Feedback {
  coachId: CoachId;
  helpful: boolean;
  reason: string;
  createdAt: IsoTimestamp;
  verificationNote?: string;
}

export interface CoachRequest {
  pairId: PairId;
  runId: RunId;
  guess: string;
  hintType: HintType;
  reason: string;
  requestId: RequestId;
}

export interface CoachResult {
  coachId: CoachId;
  pairId: PairId;
  runId: RunId;
  codeVersion: CodeVersion;
  hintType: HintType;
  question: string;
  filtered: boolean;
  retries: number;
  fallback: boolean;
  durationMs: number;
  createdAt: IsoTimestamp;
  feedback: Feedback | null;
}

export interface ProgressSummary {
  pairId: PairId;
  stage: Stage;
  currentFunctionId: FunctionId | null;
  leaderId: StudentId | null;
  functionStartedAt: IsoTimestamp | null;
  lastActivityAt: IsoTimestamp;
  lastRunAt: IsoTimestamp | null;
  lastPassedAt: IsoTimestamp | null;
  latestStatus: RunStatus | null;
  passedCount: number;
  totalCount: number;
  consecutiveFailures: number;
}

export interface StuckResult {
  pairId: PairId;
  stuck: boolean;
  stuckSeconds: number;
  consecutiveFailures: number;
  priorityRank: number;
  reason: string;
}

// ---------------------------------------------------------------- 모듈 함수 계약 (계약 6장)

export type MaybePromise<T> = T | Promise<T>;

/** 내부 테스트 케이스 (서버/엔진 전용). */
export interface InternalTestCase {
  input: TestInput;
  expected: number;
}

/** A runTests 반환: 서버가 ID·시각을 붙이기 전의 계산 필드. */
export type RunTestsOutput = Pick<
  RunResult,
  | 'status'
  | 'passedCount'
  | 'totalCount'
  | 'failedInputs'
  | 'errorType'
  | 'errorMessage'
  | 'stdout'
  | 'checks'
>;

/** A mergeFunctions 오류: 정제된 오류만 포함. */
export interface MergeFunctionsError {
  errorType: string | null;
  errorMessage: string;
}

/** A countVisitors 반환: 서버가 ID·시각·소스 버전을 붙이기 전의 계산 필드. */
export type CountVisitorsOutput = Omit<
  PerformanceResult,
  'pairId' | 'functionId' | 'codeVersion' | 'sourceVersions' | 'createdAt'
>;

/** A compareReferenceMethods 반환. */
export interface ReferenceComparison {
  datasetId: DatasetId;
  visitors: number;
  childFirstChecks: number;
  adultFirstChecks: number;
}

export interface EngineModule {
  getStarterCode(functionId: EditableFunctionId, startMode: StartMode): MaybePromise<string>;
  runTests(
    code: string,
    functionId: FunctionId,
    tests: InternalTestCase[],
  ): MaybePromise<RunTestsOutput>;
  mergeFunctions(
    ageCode: string,
    discountCode: string,
  ): MaybePromise<string | MergeFunctionsError>;
  countVisitors(
    code: string,
    functionId: FunctionId,
    datasetId: DatasetId,
  ): MaybePromise<CountVisitorsOutput>;
  compareReferenceMethods(datasetId: DatasetId): MaybePromise<ReferenceComparison>;
}

/** B makeQuestion 입력: 공개 실패 입력만 사용한다. */
export interface MakeQuestionContext {
  code: string;
  functionId: FunctionId;
  failedInputs: PublicFailedInput[];
  guess: string;
  hintType: HintType;
  reason: string;
  errorType: string | null;
}

export interface MakeQuestionOutput {
  question: string;
  filtered: boolean;
  retries: number;
  fallback: boolean;
  durationMs: number;
}

export interface FeedbackInput {
  helpful: boolean;
  reason: string;
  verificationNote?: string;
}

export interface FeedbackValidation {
  valid: boolean;
  /** valid가 true일 때 정제된 데이터 */
  sanitized: FeedbackInput | null;
}

export interface AiModule {
  makeQuestion(context: MakeQuestionContext): MaybePromise<MakeQuestionOutput>;
  validateFeedback(feedback: FeedbackInput): MaybePromise<FeedbackValidation>;
  rankStuckPairs(summaries: ProgressSummary[], now: IsoTimestamp): MaybePromise<StuckResult[]>;
}

export interface CanUseCoachRequestContext {
  /** 서버 인증으로 확인된 요청자 ID. 클라이언트 값 신뢰 금지. */
  actorId: StudentId;
  guess: string;
  hintType: HintType;
  reason: string;
  requestId: RequestId;
}

export interface CanUseCoachResult {
  allowed: boolean;
  reason: CoachRejectReason | null;
}

export interface ServerModule {
  canUseCoach(
    pairId: PairId,
    runId: RunId,
    requestContext: CanUseCoachRequestContext,
  ): MaybePromise<CanUseCoachResult>;
}

// ---------------------------------------------------------------- REST API v1 (계약 8장)

export interface ApiSuccess<T> {
  data: T;
}

export interface ApiErrorBody {
  code: string;
  message: string;
}

export interface ApiError {
  error: ApiErrorBody;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export interface CreateRoomRequest {
  displayName: string;
}

export interface JoinRoomRequest {
  roomCode: string;
  displayName: string;
}

export interface SaveDesignRequest {
  functions: Design['functions'];
}

export interface StartCodeRequest {
  functionId: EditableFunctionId;
  startMode: StartMode;
}

export interface SaveCodeRequest {
  functionId: EditableFunctionId;
  code: string;
  baseVersion: CodeVersion;
}

export interface RunRequest {
  functionId: FunctionId;
  codeVersion: CodeVersion;
}

export interface SwitchRequest {
  runId: RunId;
}

export interface MergeRequest {
  sourceVersions: SourceVersions;
}

export interface ReviseRequest {
  functionId: EditableFunctionId;
}

export type HintRequest = CoachRequest;

export interface FeedbackRequest {
  coachId: CoachId;
  helpful: boolean;
  reason: string;
  verificationNote?: string;
}

export interface PerformanceRequest {
  datasetId: DatasetId;
  codeVersion: CodeVersion;
}

/** POST /rooms/:pairId/design-tests/run. 통과 상태를 바꾸지 않는다. */
export interface DesignTestRunRequest {
  functionId: EditableFunctionId;
  codeVersion: CodeVersion;
}

export interface GetRoomResponse {
  pairState: PairState;
  design: Design | null;
  codeSnapshot: CodeSnapshot | null;
  latestRun: PublicRunResult | null;
}

export interface SaveDesignResponse {
  design: Design;
  pairState: PairState;
}

export interface MergeResponse {
  run: PublicRunResult;
  pairState: PairState;
}

export interface PerformanceResponse {
  performance: PerformanceResult;
  comparison: ReferenceComparison;
}

export interface TeacherRoomItem {
  summary: ProgressSummary;
  stuck: StuckResult;
}
