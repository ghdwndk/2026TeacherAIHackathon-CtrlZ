# 범용 문제 지원 설계안 및 계약 변경 요청 (초안 v0.1)

> 작성: 팀원 A (`engine/`) / 대상: 팀원 B(`ai/`), 팀원 C(`server/`, `frontend/`)
> 상태: **제안(미합의)**. 설계 문서이며 `shared/`·타 팀원 디렉터리는 수정하지 않았다.
> 합의 전에는 아래 타입과 함수를 구현하지 않는다. 합의 후 `shared/CONTRACT.md` → `shared/types.ts` 순으로 먼저 갱신한다.

## 0. 호환성 원칙

1. 기존 `FunctionId('agePrice'|'weekendDiscount'|'finalPrice')`, `EditableFunctionId`, `EngineModule` 5개 함수, `RunResult`, `PerformanceResult`는 **변경하지 않는다.**
2. 기존 `FunctionId`에 임의 문자열을 추가하지 않는다(타입 검증 무력화 방지). 범용 문제는 **별도 타입**(`ProblemFunctionId`)과 **`*Problem*` 접두 함수**로 분리한다.
3. 기존 티켓 문제는 내장 프리셋 `ticket-v1`(`ProblemSpec`)로 표현 가능하지만, 기존 5개 함수는 그대로 동작한다. 두 경로는 같은 샌드박스·채점 코어를 공유한다.
4. 학생 화면·AI 코치에는 공개 타입(`ProblemSpec`)만 전달한다. 내부 채점 데이터(`ProblemGradingData`)는 서버·엔진 전용이다.
5. 서버가 상태·권한·기록의 단일 진실 공급원이다. 엔진은 DB·화면·수업 단계·코드 버전을 다루지 않는다.

## 1. 문제 생성 요청 (교사 → B)

```ts
export const PROBLEM_LANGUAGES = ['python', 'c'] as const;
export type ProblemLanguage = (typeof PROBLEM_LANGUAGES)[number];

export const PROBLEM_CONCEPTS = [
  'variables', 'operators', 'conditionals', 'loops', 'functions', 'arrays',
] as const;
export type ProblemConcept = (typeof PROBLEM_CONCEPTS)[number];

export const PROBLEM_DIFFICULTIES = ['easy', 'medium', 'hard'] as const; // 선택, 기본안
export type ProblemDifficulty = (typeof PROBLEM_DIFFICULTIES)[number];

export interface ProblemGenerationRequest {
  language: ProblemLanguage;      // 문제당 1개
  concepts: ProblemConcept[];     // 1개 이상 복수 선택, 중복 불가
  teacherComment: string;         // 상한: 신규 상수 MAX_TEACHER_COMMENT_LENGTH(기본안 1000)
  difficulty?: ProblemDifficulty;
}
```

- 요청에 교사·학생 실명 등 개인정보를 넣지 않는다(LLM 요청 포함).
- `teacherComment`는 지시가 아니라 데이터로 취급한다(프롬프트 인젝션 방어는 B 담당).

## 2. 생성 문제 명세 (공개 영역)

```ts
export type ProblemId = string;        // 서버 발급
export type ProblemVersion = number;   // 1부터 증가하는 정수, 승인본은 불변

// 기존 FunctionId와 분리. 문제 내부 유일 식별자(/^[a-z][A-Za-z0-9]{0,31}$/)
export type ProblemFunctionId = string;

export const PROBLEM_FUNCTION_ROLES = ['first', 'second', 'integration'] as const;
export type ProblemFunctionRole = (typeof PROBLEM_FUNCTION_ROLES)[number];

export const PROBLEM_VALUE_TYPES = ['int', 'float', 'bool', 'string', 'intArray'] as const;
export type ProblemValueType = (typeof PROBLEM_VALUE_TYPES)[number];

export type ProblemValue = number | boolean | string | number[];

export interface ProblemParameter {
  name: string;               // 언어 식별자 규칙 만족
  type: ProblemValueType;
  description: string;        // 학생 공개
}

export interface ProblemFunctionSpec {
  functionId: ProblemFunctionId;   // 불변 키
  functionName: string;            // 실제 언어 함수 이름(영문)
  role: ProblemFunctionRole;
  parameters: ProblemParameter[];
  returnType: ProblemValueType;
  description: string;             // 학생 공개 설명
  floatTolerance?: number;         // returnType==='float'일 때만. 합의 필요
}

export interface ProblemExample {
  functionId: ProblemFunctionId;
  input: ProblemValue[];           // 공개 예제. 내부 채점 테스트와 별도
  output: ProblemValue;
  note?: string;
}

export interface IntegrationSpec {
  kind: 'chain';                   // first → second (초기 지원 1종)
  firstArgs: string[];             // first에 넘길 통합 함수 파라미터 이름
  secondArgs: Array<{ from: 'firstResult' } | { from: 'param'; name: string }>;
}

export interface ProblemSpec {
  problemId: ProblemId;
  problemVersion: ProblemVersion;
  title: string;
  description: string;
  language: ProblemLanguage;
  concepts: ProblemConcept[];
  learningObjectives: string[];
  /** first 1개, second 1개, integration 1개 */
  functions: [ProblemFunctionSpec, ProblemFunctionSpec, ProblemFunctionSpec];
  integration: IntegrationSpec;
  constraints: string[];
  examples: ProblemExample[];
  performanceSpec: PerformanceSpec | null;
}
```

설계 결정:

- 세 함수(first, second, integration)는 기존 짝 프로그래밍 구조(학생 슬롯이 각자 주도 + 통합)를 유지한다. 티켓: first=`agePrice`, second=`weekendDiscount`, integration=`finalPrice`.
- `functionId`(서버·UI 키)와 `functionName`(언어 함수명)을 분리한다. 같아도 무방하다.
- `concepts`는 학습 분류일 뿐 함수 구조를 바꾸지 않는다.
- 학생은 함수 이름을 바꿀 수 없다(`functionName`이 계약).

## 3. 내부 채점 데이터 (비공개 영역)

```ts
export interface ProblemTestCase {
  testId: string;                  // 문제 내 유일
  functionId: ProblemFunctionId;
  input: ProblemValue[];
  expected: ProblemValue;
  tags?: Array<'boundary' | 'typical' | 'negative' | 'zero' | 'large'>; // 검증 보조(선택)
}

export interface ProblemGradingData {
  problemId: ProblemId;
  problemVersion: ProblemVersion;
  tests: ProblemTestCase[];                               // 3개 함수 모두
  referenceSolutions: Record<ProblemFunctionId, string>;  // 교사 검토·자체 검증용
  performanceData?: PerformanceDataSet[];
}
```

- **서버/엔진 전용**. `shared/`의 별도 파일(예: `shared/problemInternal.ts`)로 분리하여 브라우저 번들에 import되지 않게 한다.
- 학생·AI 코치에는 `ProblemSpec`과 `PublicFailedInput`(입력만)만 전달. 기존 `expected`/`actual` 비노출 규칙 동일 적용.
- 참조 풀이와 `expected`는 AI 생성 후보이며 정답 보증이 아니다.

### 3.1 AI 생성 테스트 검증 방안 (구조 검증 ≠ 정답 보증)

| 구분 | 검증 | 방식 |
| --- | --- | --- |
| 구조 | 필수 필드·길이·허용값, role 구성(3개) | 스키마 |
| 식별자 | 함수/파라미터 이름 형식, 언어 예약어, 중복, 엔진 예약 식별자(`__ctrlz_*` 등) 충돌 | 규칙 |
| 타입 | 테스트 입력 개수·타입이 `parameters`와 일치, `expected`가 `returnType`과 일치, 정수 안전범위, NaN/Infinity 금지 | 규칙 |
| 중복·모순 | 같은 `functionId`+`input`에 다른 `expected` → 오류(모순), 완전 동일 케이스 → 경고(중복) | 정규화 비교 |
| 경계값 | 비교·분기 개념 포함 시 경계 태그 또는 근접 케이스 존재 여부(0, 음수, 최대/최소 등)를 **경고**로 보고 | 휴리스틱 |
| 개수 | 함수별 최소(기본안 4)·최대(기본안 50) | 상수 |
| 정합성 | 통합 함수 테스트가 first→second 체인의 참조 풀이 실행 결과와 일치 | 참조 풀이 실행 |
| 참조 풀이 | 격리 환경에서 실행하여 자체 테스트 전부 통과. 불일치 시 어느 쪽이 틀린지 판정하지 않고 `reference_mismatch`로 교사에게 보고 | 실행 |
| 실행 호환 | 언어 지원 여부, 코드 크기, 시간 제한, 지원 문법 | 엔진 |
| 노출 | 공개 영역(description, examples, constraints)에 정답 코드·내부 expected가 노출됐는지 | 규칙(경고, 완전 판정 불가) |

- `valid=true`여도 **정답 정확성 보증이 아니다**. 문제 의미·정답은 교사 검토·승인 후에만 배포한다.
- 교사 화면(C)은 테스트 표(입력→기대값)와 참조 풀이 실행 결과를 보여주고 교사가 수정할 수 있어야 한다.

```ts
export interface ProblemValidationIssue {
  severity: 'error' | 'warning';
  code: string;     // 'duplicate_function_name' | 'test_type_mismatch' | 'conflicting_tests'
                    // | 'missing_boundary_case' | 'reference_mismatch' | 'unsupported_language' ...
  path: string;     // 'functions[1].parameters[0]', 'tests[3]'
  message: string;  // 교사용 한국어. 내부 경로·스택 미포함
}

export interface ProblemValidationResult {
  valid: boolean;                 // error 0개
  issues: ProblemValidationIssue[];
  referenceChecked: boolean;      // 참조 풀이 실행 검증 수행 여부
  semanticCorrectnessGuaranteed: false; // 항상 false
}
```

## 4. 범용 엔진 공개 인터페이스 (신규 제안)

기존 shared에 동일 목적 인터페이스가 없어 별도 `ProblemEngineModule`을 추가한다. `EngineModule`은 변경하지 않는다.

```ts
export interface ProblemEngineModule {
  validateProblemSpec(
    spec: ProblemSpec, grading: ProblemGradingData, options?: { runReference?: boolean },
  ): MaybePromise<ProblemValidationResult>;

  getProblemStarterCode(
    spec: ProblemSpec, functionId: ProblemFunctionId, // role first/second만
    startMode: StartMode,                              // 기존 타입 재사용
  ): MaybePromise<string>;

  runProblemTests(
    spec: ProblemSpec, grading: ProblemGradingData, code: string,
    functionId: ProblemFunctionId,                     // integration 포함
  ): MaybePromise<RunTestsOutput>;                     // 기존 타입 재사용

  mergeProblemFunctions(
    spec: ProblemSpec, firstCode: string, secondCode: string,
  ): MaybePromise<string | MergeFunctionsError>;       // 기존 타입 재사용

  getSupportedLanguages(): MaybePromise<SupportedLanguageInfo[]>;

  measureProblemPerformance(
    spec: ProblemSpec, grading: ProblemGradingData, code: string, functionId: ProblemFunctionId,
  ): MaybePromise<ProblemPerformanceOutput>;
}

export interface SupportedLanguageInfo {
  language: ProblemLanguage;
  executable: boolean;                       // 이 서버에서 격리 실행 가능한지
  supportedValueTypes: ProblemValueType[];
  supportedPerformanceMetrics: PerformanceMetricId[];
  reason: string | null;                     // 불가 사유(예: 'runner_unavailable')
}
```

동작 규칙:

- **`getProblemStarterCode`**: `blank`는 빈 문자열, `skeleton`은 언어별 시그니처와 `pass`(Python)/빈 본문(C)만 생성한다. 조건문·계산식·정답 불포함. 설명 주석을 넣지 않는다.
- **`runProblemTests`**: 기존 `runTests` 규칙(오류·시간초과 시 중단, `actual` 정제·null 규칙, `failedInputs`는 정상 실행 후 오답만, Python `bool` 명시 제외)을 그대로 따르고 비교기만 `returnType` 기반으로 일반화한다: `int` 정확 일치(bool 제외), `float` 허용오차, `bool`/`string` 정확 일치, `intArray` 길이·원소 일치(변환 전 타입 기준). 호출 이름은 `functionName`. `expected`/참조 코드는 학생 오류 메시지에 노출하지 않는다.
- **`mergeProblemFunctions`**: `IntegrationSpec`(chain)으로 호출 전용 래퍼를 생성한다(정답 로직 없음). 현 `mergeFunctions`와 동일한 검증(문법, 이름·시그니처, 중복·예약 충돌, 최상위 실행문 거절)을 spec 기반으로 일반화하며, 학생 본문은 수정하지 않는다. 정확성은 `runProblemTests`(integration)로 판정.
- **`getSupportedLanguages`**: Python(Pyodide)만 실행 가능. C는 격리 실행 수단이 합의·구현되기 전에는 `executable:false`. `validateProblemSpec`은 이런 언어를 `unsupported_language` 오류로 막고 서버는 배포하지 않는다. **안전한 격리가 없으면 임의 코드 실행을 활성화하지 않는다.**
- 예상 가능한 오류는 정의된 결과 객체로 반환하고, 호출자 계약 위반만 예외로 던진다(기존 원칙).

### 4.1 기존 인터페이스와의 관계

| 기존 | 관계 |
| --- | --- |
| `getStarterCode` / `runTests` / `mergeFunctions` | 그대로 유지. 일반화된 코어를 쓰는 얇은 래퍼로 두고 `ticket-v1` 결과와 동일함을 회귀 테스트로 보장 |
| `countVisitors` / `compareReferenceMethods` | 티켓 전용(STEP 7). 범용 성능은 §5의 별도 인터페이스 |

## 5. 성능 측정 확장

- **티켓 전용**: `countVisitors`, `compareReferenceMethods`, 방문객 1000명 고정 데이터셋. 변경 없음.
- **범용**: `performanceSpec`이 지표·데이터셋·대상 함수를 명시한다. `null`이면 측정하지 않는다.

```ts
export const PERFORMANCE_METRIC_IDS = ['conditionChecks', 'loopIterations'] as const;
export type PerformanceMetricId = (typeof PERFORMANCE_METRIC_IDS)[number];

export interface PerformanceSpec {
  metric: PerformanceMetricId;
  functionId: ProblemFunctionId;     // 대개 integration
  datasetId: string;                 // 문제 내 데이터셋 ID(고정 DatasetId와 별개)
  datasetSize: number;               // 기본안 최대 1000
  description: string;               // 학생 공개: 측정 대상 설명
}

export interface PerformanceDataSet {   // 비공개
  datasetId: string;
  functionId: ProblemFunctionId;
  inputs: ProblemValue[][];
}

export interface ProblemPerformanceOutput {
  datasetId: string;
  samples: number;
  passedCount: number;
  totalCount: number;
  metric: PerformanceMetricId;
  measurable: boolean;
  value: number | null;              // 측정 불가면 null (0과 구분)
  breakdown: Record<ProblemFunctionId, number> | null;
  reason: string | null;             // 'unsupported_metric' | 'unsupported_syntax' | 'unsupported_language' ...
}
```

| 지표 | 정의 | 현재 |
| --- | --- | --- |
| `conditionChecks` | 실제 평가된 `if`/`elif` 조건식 수(`else` 0, 복합 조건 1회). 기존 STEP 6 계측 | Python 지원. IfExp·컴프리헨션 `if`·`match`는 `unsupported_syntax`, C 미지원 |
| `loopIterations` | `for`/`while` **본문 진입 횟수** 합. `if/elif` 검사 횟수와 별개 | **미구현**. 중첩 합산, `break`/`continue`, `while` 조건 평가 포함 여부 등 별도 규격 합의 필요 |

- 지원하지 않는 지표·언어·문법은 `measurable:false`, `value:null`, `reason` 명시. 측정 불가가 정확성 판정을 바꾸지 않는다.
- 기존 `checks`는 `if/elif`만 의미하며 반복 횟수와 같은 필드로 섞지 않는다.
- 데이터셋 크기·타입도 §3.1 검증 대상이다. AI 사용 여부·횟수는 평가 점수에 반영하지 않는다(기존 유지).

## 6. 역할 분담

| 영역 | A (engine) | B (ai) | C (server/frontend) |
| --- | --- | --- | --- |
| 생성 | 구조·실행 호환·참조 풀이 검증 | 프롬프트, 문제·테스트·참조 풀이·성능 데이터 생성, 응답 형식 검증, 안전 필터, 재생성(최대 2회)·fallback | 교사 화면, 요청 수신, 권한 검사 |
| 저장·승인 | — | — | 저장·버전, 승인/반려, 불변 승인본, 학생 배포 |
| 채점 | `runProblemTests`, 비교기 | — | 호출, 실행 레코드화(ID·시각·버전), 공개 변환 |
| 시작 코드·결합 | `getProblemStarterCode`, `mergeProblemFunctions` | — | 단계 전환, 코드 버전·`sourceVersions` |
| 성능 | `measureProblemPerformance` | — | 저장·교사 표시 |

- **권한 분리**: 학생 AI 코치 제한(`canUseCoach`)과 교사의 AI 문제 생성 권한은 별개다. 문제 생성은 서버의 교사 인증/역할 확인으로 판단하고 `canUseCoach`와 상태·상수를 공유하지 않는다. 문제 생성 요청 횟수·길이 제한은 서버에서 별도로 둔다.
- B는 정답 정확성을 보증하지 않는다("AI 생성 후보"). A는 구조·실행 검증만 한다. 최종 의미 검증은 교사 승인이다.

## 7. 변경 요청 정리 (B, C 전달용)

### 7.1 신규 데이터 타입 (대상: `shared/types.ts`, 내부 전용은 `shared/problemInternal.ts`)

- 기존 정의: 없음(추가만). 기존 타입 변경 없음.
- 변경할 정의: `ProblemLanguage`, `ProblemConcept`, `ProblemDifficulty`, `ProblemGenerationRequest`, `ProblemId`, `ProblemVersion`, `ProblemFunctionId`, `ProblemFunctionRole`, `ProblemValueType`, `ProblemValue`, `ProblemParameter`, `ProblemFunctionSpec`, `IntegrationSpec`, `ProblemExample`, `ProblemSpec`, `ProblemTestCase`·`ProblemGradingData`(내부 전용 파일), `PerformanceMetricId`, `PerformanceSpec`, `PerformanceDataSet`, `ProblemPerformanceOutput`, `ProblemValidationIssue`, `ProblemValidationResult`, `SupportedLanguageInfo`, `ProblemEngineModule`.
- 이유: 고정 `FunctionId`로는 임의 문제를 표현할 수 없고, 기존 유니온을 확장하면 타입 검증이 약해진다.
- 영향: B는 생성 출력 타입, C는 저장·API 타입으로 사용. 기존 모듈 영향 없음.

### 7.2 신규 공통 상수와 허용값 (대상: `shared/constants.ts`, `shared/types.ts`)

| 이름 | 기본안 |
| --- | --- |
| `PROBLEM_LANGUAGES` | `['python','c']` |
| `PROBLEM_CONCEPTS` | `['variables','operators','conditionals','loops','functions','arrays']` |
| `PROBLEM_DIFFICULTIES` | `['easy','medium','hard']` |
| `PROBLEM_FUNCTION_ROLES` | `['first','second','integration']` |
| `PROBLEM_VALUE_TYPES` | `['int','float','bool','string','intArray']` |
| `PERFORMANCE_METRIC_IDS` | `['conditionChecks','loopIterations']` |
| `MAX_TEACHER_COMMENT_LENGTH` | 1000 |
| 함수별 테스트 수 최소/최대 | 4 / 50 |
| 제목·설명 등 길이 상한 | 팀 합의 |

기존 `EXEC_TIMEOUT_MS`, `MAX_CODE_BYTES`, `MAX_OUTPUT_BYTES`, `PERFORMANCE_TIMEOUT_MS`는 그대로 사용한다.

### 7.3 신규 엔진 공개 함수 (대상: `shared/types.ts`의 `ProblemEngineModule`)

`validateProblemSpec`, `getProblemStarterCode`, `runProblemTests`, `mergeProblemFunctions`, `getSupportedLanguages`, `measureProblemPerformance`. `EngineModule`은 변경 없음. 영향: 서버가 승인 시 `validateProblemSpec`, 학생 실행 시 `runProblemTests`를 호출하는 경로가 추가된다.

### 7.4 AI 문제 생성 모듈 입출력 (대상: B의 `ai/`, `AiModule`)

```ts
generateProblem(request: ProblemGenerationRequest): MaybePromise<ProblemDraftResult>;

export type ProblemDraftResult =
  | { ok: true;
      spec: ProblemSpec;               // problemId/problemVersion은 서버가 부여
      grading: ProblemGradingData;     // 내부 전용
      usedFallback: boolean;           // 안전 fallback 사용 여부 기록
    }
  | { ok: false; errorType: 'AiUnavailable' | 'InvalidResponse' | 'UnsafeContent'; errorMessage: string };
```

- JSON 스키마를 엄수하고 응답 원문 오류는 교사에게 반환하지 않는다. 재생성은 최대 `AI_MAX_REGENERATIONS`(2).
- 개인정보를 요청에 넣지 않으며 API 키는 서버 환경 변수에만 둔다.
- 서버는 draft를 `validateProblemSpec`에 통과시킨 뒤 교사 검토 화면으로 보낸다. 엔진 검증 실패 시 재생성 여부는 B·C가 정한다.
- 학생 AI 코치(`makeQuestion` 등)는 공개 `ProblemSpec`과 `PublicFailedInput`만 입력으로 받는다. `functionId: FunctionId` 파라미터의 범용 대응은 버전이 구분된 별도 인터페이스로 합의한다.

### 7.5 서버에서 검증할 항목 (C)

- 요청자가 교사 권한이며 해당 학급·수업 소속인지(AI 코치 제한과 무관)
- `ProblemGenerationRequest`: 허용값, `concepts` 비어있지 않음·중복 없음, 길이 제한, 문제당 언어 1개
- 저장 전 `validateProblemSpec` 결과 `valid`, `executable=false` 언어는 배포 차단
- 승인 상태: `draft → validated → approved → published`. 수정·반려 시 새 `problemVersion`, 승인본 불변, 수업 중 버전 고정
- `ProblemGradingData`(expected·참조 풀이·성능 데이터)는 학생·AI·브라우저 응답에 포함 금지(별도 테이블·접근 제어 권장)
- 학생 응답 변환: 내부 결과 → 입력만 담은 공개 결과
- 학생 함수 접근: 해당 문제·함수 소속, 주도 학생 여부, 최신 코드 버전
- 엔진 호출 시 코드 길이·타임아웃은 공통 상수 사용, 결과에 서버 ID·시각 부여

### 7.6 수업 단계·코드 버전 영향 (C)

- 단계(`design | implement | evaluate | wrapup`)와 시작(`blank | skeleton`)은 변경 없음. 범용 문제도 동일 전이와 `canUseCoach` 규칙을 따른다.
- `CodeSnapshot.functionId`가 고정 유니온이므로 범용 문제는 `problemId`, `problemVersion`, `problemFunctionId`를 가진 **별도 레코드**(또는 버전 구분 필드)가 필요하다. 기존 레코드·API는 유지.
- `sourceVersions`(`{agePrice, weekendDiscount}`)는 범용 문제에서 `Record<ProblemFunctionId, CodeVersion>` 별도 필드로 일반화한다. 엔진은 생성하지 않는다.
- 학생 설계(`Design`)도 `EditableFunctionId` 기반이라 문제용 별도 구조가 필요하다.
- 문제 재배포·수정 시 진행 중 수업의 코드·실행 기록은 해당 `problemVersion`에 귀속한다.

### 7.7 호환성 유지 방법

1. 기존 API 경로, `EngineModule` 5개 함수, `RunResult`, `PerformanceResult`는 그대로 둔다.
2. 범용 기능은 `problemId`가 있는 신규 경로·필드로만 진입한다. `problemId` 없음 = 티켓 문제.
3. 엔진은 `ticket-v1`을 `ProblemSpec` 형태로 내부 보유하고 두 경로의 동일 결과를 회귀 테스트로 보장한다(비공개 fixture는 기존대로 `engine/`에만 둔다).
4. 타입은 추가만 하고 기존 이름·시그니처는 변경하지 않는다. 확장은 버전이 구분된 인터페이스로 한다.

## 8. 한계와 미결정 사항

1. **C 언어**: 격리 실행·컴파일 방식(권한 제한 WASM, 컨테이너 등) 미정. 합의 전 `executable:false`, 구현하지 않음.
2. **자료형**: 초기 `int/float/bool/string/intArray`. `stringArray`, 2차원 배열, stdout 기반 채점은 후속. 현 샌드박스는 입력 `number|boolean|string`, 반환 `int/float/bool/str`만 지원하므로 `intArray`에는 샌드박스 확장(engine 내부)이 필요.
3. **결합 방식**: `chain` 1종. 그 외는 신규 `kind`로 후속.
4. **반복 횟수 계측**: 규격 미정, 합의 전 구현 금지.
5. **`while` 조건**: `conditionChecks`에 포함하지 않는 기존 한계 유지.
6. **참조 풀이 보안**: AI 생성 코드이므로 학생 코드와 동일한 격리 환경에서만 실행.
7. **Python 샌드박스 기존 한계**: WASM 메모리 상한 미적용, 타임아웃 시 부분 stdout 손실 등 유지.
8. **함수 개수**: 초기 3개 고정. 다른 구조는 신규 버전 필요.
9. `floatTolerance`·경계값 휴리스틱 상세는 합의 후 확정.

## 9. 합의 후 구현 순서(제안)

1. B·C와 §7 합의 → `shared/CONTRACT.md` 갱신 → `shared/types.ts`·`constants.ts` 반영
2. A: `engine/problem/` — `validateProblemSpec`, 비교기 일반화, `getProblemStarterCode`, `runProblemTests`, `mergeProblemFunctions`, `getSupportedLanguages`, 티켓 회귀 테스트
3. A: `measureProblemPerformance`(`conditionChecks`) → `loopIterations` 규격 합의 후 구현
4. STEP 7(티켓 전용 `countVisitors`/`compareReferenceMethods`)은 위와 독립적으로 진행 가능

## 10. 범용 성능 측정 — B·C 변경 요청 (STEP 6-5)

엔진 구현은 `engine/problem/`(`measurePerformance`)에 있으며 shared는 수정하지 않았다. 아래는 합의 후 shared로 승격할 제안이다.

1. **`PerformanceMetricId`** (shared/types.ts): 기존 `conditionChecks` 외에 `loopIterations | functionCalls | executionTimeMs` 추가. 영향: B(지표 후보 생성), C(허용값 검증·표시).
2. **`PerformanceSpec.metrics?: PerformanceMetricId[]`**: 기존 단일 `metric`을 유지하면서 다중 지표 선택. 입력 데이터는 제안된 인라인 `inputs`가 아니라 비공개 `ProblemGradingData.performanceData`(datasetId 참조)에 둔다(학생 응답에 입력·expected가 노출되지 않도록). 영향: 기존 API 호환.
3. **`PerformanceDataSet.expected?`**: 성능 입력의 승인된 기대값. 없으면 기준 풀이 결과를 쓰고, 둘 다 없으면 `comparable:false`. B는 입력 후보와 기대값을 함께 생성하고 C는 교사 승인 대상에 포함한다.
4. **`PerformanceRequest`/`PerformanceReport` 타입과 공개 함수 `measurePerformance(spec, grading, request)`** (`ProblemEngineModule`에 추가). 기존 `countVisitors`/`compareReferenceMethods`/`measureProblemPerformance`는 삭제하지 않는다.
5. **표시 규칙(C)**: `executionTimeMs`는 환경 의존 참고 지표(`reference:true`)이므로 평가·비교 근거로 쓰지 않는다. `complete:false`·`comparable:false`·지표별 `reason`을 화면에서 처리한다. 지표를 하나의 점수로 합산하거나 다른 문제와 비교하지 않는다. AI 코치 호출 제한/점수와 무관.
6. **서버 검증(C)**: 요청의 `problemId/problemVersion/language`는 서버가 보관한 승인 명세에서 가져온다(엔진은 불일치 시 `problem_mismatch`로 거절). 성능 입력 개수·크기는 `validateProblemSpec` 제한을 따른다.
7. **미지원**: 메모리 지표, C 언어 계측. `getSupportedLanguages()`의 `supportedPerformanceMetrics`로 교사 화면에서 비활성화한다.