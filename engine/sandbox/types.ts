// Python 실행 환경 공개 타입. 채점·계측은 이후 단계에서 이 결과를 사용한다.

/** 학생 함수 호출에 넘길 수 있는 인자(JSON 안전 값). */
export type PythonArg = number | boolean | string | number[];

export interface PythonCall {
  functionName: string;
  args: PythonArg[];
}

/**
 * Python 반환값. JSON 변환 이전의 Python 타입(type)을 함께 보존한다.
 * - int: 정밀도 손실 없이 표현 불가(안전 정수 범위 밖)이면 value=null
 * - float: 유한한 값만 value, NaN/무한대는 null
 * - bool은 int와 구분된다.
 * - intArray: 안전 정수만 담은 list(최대 1000개). 그 밖의 list/tuple/dict 등은 other
 * - none/other는 value=null
 */
export interface PythonValue {
  type: 'int' | 'bool' | 'float' | 'str' | 'intArray' | 'none' | 'other';
  value: number | boolean | string | number[] | null;
}

export type PythonExecStatus = 'ok' | 'syntaxError' | 'runtimeError' | 'timeout' | 'unavailable';

export interface ExecutePythonOptions {
  /** 순서대로 호출할 학생 함수. 오류가 나면 그 호출에서 중단한다. */
  calls?: PythonCall[];
  /** 실행 시간 제한(ms). 기본값은 shared의 EXEC_TIMEOUT_MS. 엔진 로딩 시간은 제외. */
  timeoutMs?: number;
  /** true면 if/elif 조건식 평가 횟수를 AST 계측으로 센다(프로토타입). */
  countChecks?: boolean;
  /** true면 for/while 본문이 실제로 시작된 횟수를 AST 계측으로 센다. */
  countLoops?: boolean;
  /** true면 학생이 정의한 함수의 실제 호출 횟수를 AST 계측으로 센다(엔진 진입 호출 제외). */
  countCalls?: boolean;
  /** true면 호출별 실행 시간(ms)만 따로 잰다. 런타임 초기화·코드 로딩 시간은 제외한다. */
  timeCalls?: boolean;
  /** true면 호출마다 코드를 새 전역 네임스페이스에서 다시 실행해 호출 간 상태를 분리한다. */
  isolateCalls?: boolean;
  /** true면 코드를 실행하지 않고 구조만 분석한다(함수 결합 검증용). */
  analyzeOnly?: boolean;
  /** analyzeOnly에서 예약 식별자로 검사할 이름. 생략하면 티켓 문제 기본값(finalPrice). */
  reservedNames?: string[];
}

export interface CodeAnalysisItem {
  kind: 'def' | 'docstring' | 'pass' | 'importMath' | 'other';
  name?: string;
  params?: string[];
  /** 기본값·가변 인자·키워드 전용·비동기가 없는 단순 시그니처 */
  simple?: boolean;
  decorated?: boolean;
  usesGlobal?: boolean;
}

export interface CodeAnalysis {
  syntaxError: boolean;
  line: number | null;
  items?: CodeAnalysisItem[];
  /** 엔진 예약 식별자 중 코드에서 사용된 것 */
  reserved?: string[];
}

export interface EventTally {
  total: number | null;
  byFunction: Record<string, number> | null;
  perCall: number[];
  perCallByFunction: Array<Record<string, number>>;
  reason: string | null;
}

export interface ExecutePythonResult {
  status: PythonExecStatus;
  /** 학생이 print()로 출력한 내용(MAX_OUTPUT_BYTES 이내). 타임아웃/비정상 종료 시 빈 문자열. */
  stdout: string;
  /** 오류 전까지 완료한 호출의 반환값. */
  calls: PythonValue[];
  /** 오류가 난 호출의 인덱스(코드 실행 단계 오류면 null). */
  failedCallIndex: number | null;
  /** status가 ok가 아닐 때의 정제된 오류 유형/메시지(한국어). 스택 트레이스·경로 미포함. */
  errorType: string | null;
  errorMessage: string | null;
  errorLine: number | null;
  /** countChecks 요청 시 전체 조건 검사 횟수. 계측하지 않았거나 불가능하면 null(0과 구분). */
  checks: number | null;
  /** 완료된 호출별 조건 검사 횟수. */
  callChecks: number[];
  /** 계측 불가 사유(reserved_identifier | unsupported_syntax | instrumentation_failed | counter_tampered). */
  checksReason: string | null;
  /** 최상위 함수 이름별 조건 검사 횟수(예: agePrice, weekendDiscount). 측정 불가면 null. */
  checksByFunction: Record<string, number> | null;
  /** 호출별 함수 이름별 조건 검사 횟수. */
  callChecksByFunction: Array<Record<string, number>>;
  /** countLoops 요청 결과. 측정하지 않았으면 null. total이 null이면 측정 불가(reason). */
  loops: EventTally | null;
  /** countCalls 요청 결과. 측정하지 않았으면 null. */
  functionCalls: EventTally | null;
  /** timeCalls 요청 시 완료된 호출별 실행 시간(ms). */
  callTimesMs: number[];
  /** analyzeOnly 요청 시의 구조 분석 결과. */
  analysis: CodeAnalysis | null;
  durationMs: number;
}
