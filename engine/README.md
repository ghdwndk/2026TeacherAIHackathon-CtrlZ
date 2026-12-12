# engine — Python 실행·채점·결합·성능 측정 (팀원 A)

서버(C)가 import 하여 사용하는 엔진 모듈이다. DB·화면·AI 호출은 포함하지 않는다.
엔진은 서버가 전달한 **교사 승인 완료 문제 명세와 채점 데이터만** 사용하며,
문제 ID/버전과 코드 버전의 연결, 승인 여부 확인은 서버(C)가 담당한다.

```ts
import { runProblemTests, validateProblemSpec /* ... */ } from '../engine';
```

## 1. 공개 인터페이스

### 1-1. 기존 고정 티켓 문제 (변경 없음)

| 함수 | 설명 |
| --- | --- |
| `getStarterCode(functionId, startMode)` | agePrice / weekendDiscount 시작 코드 |
| `runTests(code, functionId, tests)` | 함수별 채점, `RunResult` 계산 필드 반환 |
| `mergeFunctions(ageCode, discountCode)` | `finalPrice` 결합 코드 또는 `{errorType, errorMessage}` |
| `countVisitors(code, functionId, datasetId)` | 방문객 1000명 조건 검사 횟수 (finalPrice만) |
| `compareReferenceMethods(datasetId)` | 어린이 우선 / 성인 우선 비교 |

### 1-2. 범용 문제 (신규, 계약 제안 — shared 승격 전까지 `engine/problem/types.ts`)

| 함수 | 설명 |
| --- | --- |
| `validateProblemSpec(spec, grading, { runReference? })` | 구조 검증 (async) → `{ valid, issues, referenceChecked, semanticCorrectnessGuaranteed: false }` |
| `getProblemStarterCode(spec, functionId, startMode)` | 문제별 `blank`/`skeleton` 시작 코드 (학생 함수 2개만 허용) |
| `runProblemTests(spec, grading, code, functionId)` | 문제별 자동 채점 → `RunResult` 계산 필드 + `checks`/`measurable` |
| `toPublicFailedInputs(output)` | 학생/AI 코치 전달용 `{ input }` 만 추출 (expected/actual 제거) |
| `mergeProblemFunctions(spec, firstCode, secondCode)` | 통합 함수 결합 코드 또는 `{ errorType, errorMessage }` |
| `measurePerformance(spec, grading, request)` | **범용 성능 측정**(다중 지표, 언어 어댑터로 분기) → `PerformanceReport` |
| `measureProblemPerformance(spec, grading, code, functionId)` | 단일 지표 측정(호환용 래퍼) |
| `getSupportedLanguages()` | 언어별 지원 상태 (교사 화면의 비활성화 판단용) |
| `getLanguageAdapter(language)` | 언어 어댑터 (알 수 없는 언어는 `null`) |

## 2. 문제 명세 입력 예시

`ProblemSpec`은 학생에게 공개 가능한 데이터, `ProblemGradingData`는 **서버 내부 전용** 비공개 데이터이다.
함수 ID(`functionId`)는 문제 내부 식별자이고 실제 함수 이름(`functionName`)과 구분한다.
함수 역할(`role`)은 `first`, `second`, `integration` 각 1개씩이다.

```jsonc
// ProblemSpec (공개)
{
  "problemId": "zoo-fare", "problemVersion": 3,
  "title": "동물원 입장권", "description": "...", "language": "python",
  "concepts": ["variables", "conditionals", "functions"],
  "learningObjectives": ["조건문으로 요금을 구분한다."],
  "functions": [
    { "functionId": "fare",   "functionName": "fareByAge",   "role": "first",
      "parameters": [{ "name": "age", "type": "int" }], "returnType": "int", "description": "..." },
    { "functionId": "coupon", "functionName": "applyCoupon", "role": "second",
      "parameters": [{ "name": "fare", "type": "int" }, { "name": "hasCoupon", "type": "bool" }],
      "returnType": "int", "description": "..." },
    { "functionId": "total",  "functionName": "zooTotal",    "role": "integration",
      "parameters": [{ "name": "age", "type": "int" }, { "name": "hasCoupon", "type": "bool" }],
      "returnType": "int", "description": "..." }
  ],
  "integration": { "kind": "chain", "firstArgs": ["age"],
    "secondArgs": [{ "from": "firstResult" }, { "from": "param", "name": "hasCoupon" }] },
  "constraints": ["정수만 사용한다."],
  "examples": [{ "functionId": "fare", "input": [5], "output": 3000 }],
  "performanceSpec": { "metric": "conditionChecks", "functionId": "total",
    "datasetId": "zoo-4", "datasetSize": 4, "description": "방문객 4명" }   // 또는 null
}

// ProblemGradingData (비공개)
{
  "problemId": "zoo-fare", "problemVersion": 3,
  "tests": [{ "testId": "...", "functionId": "fare", "input": [5], "expected": 3000 }, ...],
  "performanceData": [{ "datasetId": "zoo-4", "functionId": "total", "inputs": [[5,false],[5,true]] }]
}
```

전체 동작 예시는 `engine/tests/integration.test.ts` (문제 ID `zoo-fare`, `multiples-score`) 참고.

## 3. AI 생성 문제 유효성 검증

B가 반환한 명세·테스트를 저장 전에 `validateProblemSpec(spec, grading)`로 검사한다.
검사 항목: 언어/개념 지원, 함수명·ID·매개변수 유효성 및 중복, 예약 식별자, 입력·expected 자료형,
입력 개수, 동일 입력의 모순 expected, 필수 함수(first/second/integration)·결합 명세,
`problemId`/`problemVersion` 일치, 테스트 수·데이터 크기 제한, 경계값 권고(`PROBLEM_RECOMMENDED_MIN_TESTS`).

- `runReference: true` 와 명세의 `referenceSolutions`를 함께 주면 기준 풀이를 격리 환경에서 실행해 내부 테스트와 대조한다.
- **구조 검증 통과가 정답의 정확성을 보장하지 않는다** (`semanticCorrectnessGuaranteed`는 항상 `false`). 문제 의미와 expected의 정확성은 교사 검토·승인(서버)이 책임진다.
- 무효한 명세는 실행되지 않고 `issues[]`(구조화된 오류)로 반환된다.

## 4. 교사 승인 후 엔진 호출 방법 (서버)

1. 서버가 교사 승인된 `spec`/`grading`을 DB에서 읽어 엔진에 전달한다 (엔진은 DB를 읽지 않는다).
2. 시작 코드: `getProblemStarterCode(spec, functionId, startMode)`.
3. 채점: `runProblemTests(spec, grading, code, functionId)`; 서버가 `runId`, `codeVersion`, `createdAt` 등을 부여한다.
4. 학생·AI 코치 응답에는 `toPublicFailedInputs()` 결과만 사용한다. `grading`, `expected`, `actual`은 브라우저/AI로 보내지 않는다.
5. 두 함수 통과 후 `mergeProblemFunctions` → 결합 코드를 `functionId = integration` 함수로 `runProblemTests` → `measureProblemPerformance`.
6. 엔진은 `problemId`/`problemVersion`이 spec과 grading 사이에 다르면 `InvalidProblemSpec` 오류를 반환한다.

## 5. 지원 언어

`getSupportedLanguages()`가 언어별 `executable`, `autoGrading`, `functionMerging`, `supportedConcepts`,
`supportedMetrics`, 미지원 사유를 반환한다.

| 언어 | 실행 | 채점 | 결합 | 비고 |
| --- | --- | --- | --- | --- |
| `python` | 지원 (Pyodide 격리 Node 자식 프로세스) | 지원 | 지원 | 6개 개념 모두 |
| `c` | **미지원** (`runner_unavailable`) | 미지원 | 미지원 | 안전한 격리 컴파일·실행 환경 확보 전까지 비활성 |

그 외 언어는 거절한다(`UnsupportedLanguage`). C 활성화에는 네트워크 없는 컨테이너/VM(읽기 전용 FS, cgroup 제한, 강제 종료)
또는 WASM 기반 C, 스칼라 전용 테스트 하네스, C 전용 계측이 필요하다.

## 6. 지원 자료형·핵심 개념

- 자료형: `int`, `float`(문제에 `floatTolerance`가 있을 때만), `bool`, `string`(반환 100자 이내), `intArray`(안전한 정수만, 길이 ≤ 1000).
- `bool`은 `int`로 취급하지 않는다. 비정수 반환값은 오답, `None`/직렬화 불가 값의 `actual`은 `null`.
- 개념: `variables`, `operators`, `conditionals`, `loops`, `functions`, `arrays`.
- 그 외 자료형(dict, 중첩 리스트, 객체 등)은 `validateProblemSpec`에서 거절된다.

## 7. 테스트 케이스 전달 방식

`grading.tests[]` = `{ testId, functionId, input[], expected }`. 함수별로 최대 `PROBLEM_MAX_TESTS_PER_FUNCTION`(50)개.
채점은 서버가 전달한 데이터만 사용하며 다른 문제·고정 티켓 규칙을 참조하지 않는다.
오류/타임아웃이 발생한 테스트는 `failedInputs`에 넣지 않고 실행하지 않은 테스트 결과는 만들지 않는다.

## 8. 함수 결합 방식

`integration.kind = "chain"`만 지원한다. 통합 함수는 `first(...)`의 결과를 `second(...)`에 연결하는 호출 래퍼이며
인자는 `param`(통합 함수 매개변수) / `firstResult`로만 구성된다. AI가 생성한 실행 코드·정답 로직은 사용하지 않고,
학생 함수 본문은 수정·교체하지 않는다. 문법 오류, 함수 누락, 시그니처 불일치, 중복 정의, 이름 충돌, 최상위 실행문 등은
`{ errorType, errorMessage }`로 반환된다(`SyntaxError`, `MissingFunction`, `InvalidSignature`, `DuplicateFunction`,
`NameConflict`, `UnsupportedCode`, `MergeError`). 결합 후 정확성은 `runProblemTests`로 별도 판정한다.

## 9. 성능 지표

학생 코드를 실제로 실행해 측정한다(소스의 if/반복문 개수를 세지 않음). 지표는 하나의 점수로 합산하지 않으며 서로 다른 문제의 수치는 비교하지 않는다.

| 지표 | Python | 설명 |
| --- | --- | --- |
| `conditionChecks` | 지원 | AST 계측으로 실제 평가된 `if`/`elif` 조건 1회씩, `else`는 0 |
| `loopIterations` | 지원 | `for`/`while` 본문이 실제 실행된 횟수(중첩 포함, break/continue 반영, 미실행 0) |
| `functionCalls` | 지원 | 학생이 정의한 함수의 실제 호출 횟수(함수별). 하네스가 부르는 진입 함수 호출과 계측·래퍼 함수는 제외 |
| `executionTimeMs` | 지원(참고용) | 함수 호출 구간의 실행 시간 합. 런타임 초기화·준비 시간 제외. 환경에 따라 변동 |
| 메모리 사용량 | 미지원 | 신뢰할 수 있는 측정 환경 없음 |

C 언어는 계측이 없어 모든 지표가 미지원이다(`unsupported_language`, 수치 없음).

### 호출

```ts
const report = await measurePerformance(spec, grading, {
  problemId, problemVersion, language: 'python', code, functionId,
  metrics: ['conditionChecks', 'loopIterations'], // 생략 시 문제 명세의 지표 전체
});
```

- 대상 함수·입력은 승인된 `spec.performanceSpec`(`functionId`, `datasetId`, 선택 `metrics`)와 `grading.performanceData`(입력, 선택 `expected`)에서 가져온다. 하드코딩된 문제 정보 없음.
- `report.metrics[지표]`: `{ measurable, value, breakdown, unit, reference, reason }`. 실제 0은 `0`, 측정 불가는 `value: null` + `reason`.
- `complete: false`(시간 초과·실행 오류 등)이면 모든 지표가 `null`이며 부분 수치를 주지 않는다.
- `comparable`: 공통 채점 테스트 통과 + 성능 입력 반환값이 승인된 기대값(또는 기준 풀이 결과)과 일치 + 계측 전후 반환값 동일일 때만 `true`. 이때만 같은 문제의 프로그램끼리 효율 비교에 쓴다. 오답 프로그램은 수치는 얻되 `comparable: false`(`comparableReason`).
- 거절 사유(`reason`/지표별 `reason`): `invalid_problem_spec`, `problem_mismatch`, `no_performance_spec`, `function_not_measured`, `dataset_not_found`, `unsupported_language`, `unsupported_metric`, `metric_not_in_spec`, `timeout`, `execution_error`, `unsupported_syntax`, `instrumentation_mismatch`.
- 계측이 지원하지 않는 문법: 삼항식(IfExp)·컴프리헨션 `if`·`match`(조건 검사), 컴프리헨션/제너레이터 표현식·async(반복 횟수), 제너레이터·async(함수 호출). 지표별로 독립 처리되어 한 지표가 불가해도 나머지는 측정된다.
- 모듈 최상위(함수 밖) 코드는 계수하지 않는다. 람다는 호출 횟수에 포함되지 않는다.
- 기존 `countVisitors`/`compareReferenceMethods`는 삭제하지 않고 유지한다(티켓 문제 회귀용).
## 10. 오류 처리·제한사항

- `RunResult.status`: `passed | failed | error | timeout`. 문법/실행 오류는 `error`, 시간 초과는 `timeout`. 오류 메시지는 한국어로 정제되며 경로·스택 트레이스를 포함하지 않는다.
- 알 수 없는 `functionId`, 통합 역할 함수의 시작 코드 요청 등 호출자 오류는 `RangeError`를 던진다.
- 샌드박스를 사용할 수 없으면 학생 코드를 실행하지 않고 `SandboxUnavailable`을 반환한다 (HTTP 매핑은 C).
- 제한: Pyodide 자체는 안전 격리가 아니며, 실제 보호는 권한 제한된 Node 자식 프로세스·빈 환경 변수·강제 종료 타이머이다. Windows에서는 WASM 메모리 상한이 적용되지 않으며, 타임아웃 시 부분 stdout은 유실된다.
- 채점 fixture/expected는 브라우저 번들에 포함하지 말 것 (서버 전용).

## 11. 테스트 실행

```powershell
npm.cmd test                                           # 전체 (약 200초)
npm.cmd exec -- vitest run engine/tests/integration.test.ts
npm.cmd exec -- vitest run engine/tests/problem.test.ts -t "언어"
```

모든 범용 문제 테스트는 고정 fixture(Mock B 출력)를 사용하며 실제 AI 모듈·서버와의 통합 테스트가 아니다.
