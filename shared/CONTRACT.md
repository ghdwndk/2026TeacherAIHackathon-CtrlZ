# Ctrl+Z 공통 개발 계약 v1.0

> 기준: 최신 `CtrlZ_기능별_역할분배_통합본.md` 3~10장. 이 문서는 개발 시작을 위한 공통 계약 기본안이다. 원문에 없던 함수명·타입·API·한도는 아래와 같이 지정하며 팀이 첫 커밋에서 확인한다. 언어/프레임워크 독립적인 설계 명세로, 실제 소스·테스트 구현은 Copilot으로 작성한다. 계약을 승인하면 모든 모듈이 이를 따른다.

## 1. 역할 및 경계

| 팀원 | 소유 경로 | 책임 | 금지 |
|---|---|---|---|
| A | `engine/` | Python 실행, 테스트, 성능 계측, 테스트 fixture | DB·수업 상태 변경, AI 질문 생성 |
| B | `ai/` | 질문 생성·필터, 피드백 검증, 막힘 판단 및 정렬, AI 평가 | 채점 재계산, 상태 잠금 별도 구현 |
| C | `server/`, `frontend/` | 방·설계·코드·버전·DB, 권한, 단계, API, 모듈 통합 | 엔진·AI 판단 재구현 |
| 전원 | `shared/` | 타입·상수·계약 테스트 및 변경 합의 | 개인별 공통 규격 복제 |

프론트 제작은 Copilot 공동 활용, 각 담당은 자기 모듈의 표시 요구사항을 제공하고 C가 연결한다. `frontend -> server -> engine/ai`; A·B는 입력을 받아 결과를 반환하고 C가 저장한다. DB는 C의 서버에서만 접근한다. 공통 타입/상수 구현 파일은 스택 결정 후 `shared/`에 한 번만 만들고 각 모듈에서 import/참조한다. 서버에서만 쓰는 정답 fixture는 브라우저 번들에 포함하지 않는다.

## 2. 공통 명명 및 값

| 이름 | 타입/허용 값 | 규칙 |
|---|---|---|
| `pairId` | string, 예 `P03` | 짝 식별자, C 발급 |
| `studentId` | string, 예 `P03-A` | 가명 식별자, C 발급 |
| `studentSlot` | `A`, `B` | 학습자 슬롯, 개발자 역할과 무관 |
| `leaderId` | string | 현재 쓰기 권한 학생 |
| `stage` | `design`, `implement`, `evaluate`, `wrapup` | C만 전환; 도입은 design 내 안내 |
| `functionId` / `currentFunctionId` | `agePrice`, `weekendDiscount`, `finalPrice` | 동일 값 집합 사용 |
| `startMode` | `blank`, `skeleton` | 코드 시작 유형 |
| `codeVersion` | integer ≥ 1 | 짝·함수별 서버 단조 증가; 저장된 코드와 실행 연결 |
| `runId`, `coachId`, `requestId` | string | 서버 생성 또는 요청 멱등 키, 중복 금지 |
| `status` (RunResult) | `passed`, `failed`, `error`, `timeout` | failed=정상 실행 후 공통 테스트 불일치; error=문법/실행/정책 오류 |
| `hintType` | `find`, `understand`, `check` | UI에서 찾기/이해/확인으로 번역 |
| `datasetId` | `weekday-600-300-100`, `weekend-200-200-600` | 고정 fixture |
| `comparisonOrder` | `childFirst`, `adultFirst` | 기준 알고리즘 순서 |
| `createdAt`, `updatedAt`, `lastActivityAt`, `functionStartedAt`, `lastPassedAt` | UTC ISO 8601 string; 없는 경우 null | 서버 기준 시각, 화면만 KST 변환 |

JSON은 camelCase, 값은 대소문자 구분, UTF-8. 숫자는 문자열로 전송하지 않는다. boolean은 true/false만 사용한다. 금액은 원 단위 정수, 시간은 `...Ms`/`...Seconds`, 실패나 미측정은 null과 명시적 상태로 표현한다. DB snake_case를 선택하더라도 변환은 C의 경계에서만 수행한다.

### 공통 상수 기본값 (구현 시 단일 관리)

| 상수 이름 | 값 | 근거/용도 |
|---|---:|---|
| `PAIR_SIZE` | 2 | 과정안 |
| `MAX_PAIRS` | 12 | 과정안, 교사 모니터링 |
| `CHILD_MAX_AGE` | 13 | 문제 규칙 |
| `TEEN_MAX_AGE` | 18 | 문제 규칙 |
| `CHILD_PRICE` | 5000 | 원 |
| `TEEN_PRICE` | 7000 | 원 |
| `ADULT_PRICE` | 10000 | 원 |
| `WEEKEND_DISCOUNT` | 1000 | 원 |
| `VISITOR_COUNT` | 1000 | 성능 fixture |
| `PEER_POLL_INTERVAL_MS` | 2500 | 원문 2~3초의 구현 기본값 |
| `TEACHER_POLL_INTERVAL_MS` | 2500 | 제안 기본값 |
| `STUCK_THRESHOLD_SECONDS` | 300 | 원문 제안 5분 |
| `AI_MAX_REGENERATIONS` | 2 | 최초 1회 + 재생성 최대 2회 |
| `EXEC_TIMEOUT_MS` | 3000 | 제안, 엔진 로딩 제외·단일 실행 제한 |
| `PERFORMANCE_TIMEOUT_MS` | 10000 | 제안, 1000명 배치 전체 제한 |
| `MAX_CODE_BYTES` | 16384 | 제안, UTF-8 |
| `MAX_OUTPUT_BYTES` | 4096 | 제안, UTF-8 출력 상한 |
| `MAX_GUESS_LENGTH` | 500 | 제안, 공백 제거 후 1~500자 |
| `MAX_REASON_LENGTH` | 300 | 제안, 공백 제거 후 1~300자 |
| `MAX_QUESTION_LENGTH` | 300 | 제안, 질문/안내 합산 상한 |

제안 한도는 실제 엔진·모델에서 측정 후 전원 합의로 조정한다. 런타임/모델·DB·서버 프레임워크·격리 구현 방식은 확정하지 않는다. 환경변수 이름 기본안: `AI_API_KEY`, `AI_MODEL`, `DATABASE_URL`(필요한 스택인 경우), `PORT`(서버). 비밀은 Git에 커밋하지 않는다. `.env.example`은 Copilot으로 빈 예시만 작성한다.

## 3. 학생 Python 함수 및 테스트 계약 (A 소유)

| 함수 | 매개변수 | 반환 | 단계 |
|---|---|---|---|
| `agePrice(age)` | age: 음이 아닌 정수, bool 제외 | int 요금 | 함수 1 |
| `weekendDiscount(price, isWeekend)` | price: 5000/7000/10000, isWeekend: bool | int 할인 적용 요금 | 함수 2 |
| `finalPrice(age, isWeekend)` | 위와 동일 | int 최종 요금 | 통합 |

Python에서도 이 함수명을 그대로 사용한다(프로젝트 예외로 camelCase). 빈 코드와 뼈대 코드 모두 같은 시그니처를 요구한다. 뼈대는 함수명·매개변수와 `pass`만 제공, 정답 조건문 금지. 통합 단계는 A가 두 학생 함수와 호출 래퍼를 결합한다(결합 로직은 정답 조건문을 구현하지 않음). 통합 실패 시 학생이 해당 함수로 돌아가 수정한다. `finalPrice`는 별도 학생 편집 대상이 아니다. 문제에서 정의하지 않은 음수/문자열/소수 나이는 입력 검증에서 제외 또는 거절하며 공통 채점에는 유효 입력만 사용한다.

### 공통 테스트 fixture (서버/엔진 전용)

- 함수 1: 입력 [0], [13], [14], [18], [19], [65] → 5000, 5000, 7000, 7000, 10000, 10000.
- 함수 2: [5000,false], [5000,true], [7000,false], [7000,true], [10000,false], [10000,true] → 5000, 4000, 7000, 6000, 10000, 9000.
- 통합: 함수 1의 여섯 나이 × 평일/주말 2종, 총 12개. 각 결과는 해당 나이 요금에 주말이면 1000원 차감.
- 학생 설계 테스트는 입력과 예상값을 스스로 작성하는 학습 기록이며 별도 실행 가능. 공통 테스트만 `passedCount/totalCount/status`와 단계 이동 판정에 사용한다. 학생 설계 테스트 통과로 공통 테스트를 대체하지 않는다.
- 각 테스트는 독립 실행 상태에서 결정적으로 측정한다. 자동 채점의 기대값과 실제 반환값은 내부에만 보관. 학생이 직접 입력한 `print` 출력과 구분한다. 문자열/boolean 등 int 아닌 반환은 오답 처리. 정상 테스트가 모두 완료되고 전부 일치해야 `passed`.
- 실행 격리, CPU/메모리/출력/시간 제한, 외부 네트워크·파일·비밀 접근 금지. 학생 코드에 서버 권한 부여 금지. 모듈 차단 목록만으로 안전하다고 간주하지 않는다. 격리 미확보 시 임의 학생 코드의 서버 실행을 활성화하지 않는다.

## 4. 상태 전환 및 코드 버전 (C 소유)

| 현재 | 전환 조건 | 다음 |
|---|---|---|
| design | 두 함수 입력·출력·테스트·예상값·서로 다른 주도 학생 지정 완료 | implement / agePrice |
| implement / agePrice | 최신 저장 코드의 공통 테스트 passed + 역할 교대 요청 | implement / weekendDiscount |
| implement / weekendDiscount | 최신 공통 테스트 passed + merge 요청 | implement / finalPrice |
| implement / finalPrice | 두 함수의 최신 버전 조합에 대한 통합 테스트 passed | evaluate |
| implement / finalPrice 실패 | 짝이 수정할 함수 선택 | implement / 해당 함수, 원래 주도자 복원 |
| evaluate | 성능 정보 확인/수업 운영상 평가 완료 | wrapup |

- `PairState`와 현재 함수의 `leaderId`는 C가 결정한다. 함수 1/2의 리더는 설계에서 서로 다르게 지정. 해당 학생만 저장 가능, 상대는 읽기 전용. 통합 실행/수정 선택은 짝 소속 학생에게 허용하되 서버 상태 검사 필수. 설계 완료 이전 코드는 저장/실행 불가. 평가/정리에서는 코드 수정과 AI 금지.
- 코드 저장은 `baseVersion`을 확인하고 버전을 증가시킨다. 최초 미저장 상태 버전은 0. 빈 코드/뼈대 초기화 후 1. 코드가 변경되면 이전 통과/실패는 최신 판단에서 무효. 각 통합 결과는 `sourceVersions` 두 값을 저장한다. 원본 중 하나 수정 시 통합 코드·통과·성능 결과 무효. 이전 실행 로그는 지우지 않는다.
- 통합 실패 후 복귀 시 기존 다른 함수 코드는 유지하며 해당 최신 통과를 다시 확인한 뒤 통합 가능. 역할 교대/병합은 서버에서 원자적으로 처리. 오래된 화면이나 동시에 들어온 요청은 버전 충돌로 거절. 실행 중 코드 변경 시 결과를 로그에 저장할 수 있지만 최신 상태 갱신/AI 사용/단계 전환에는 쓰지 않는다.

## 5. 공통 데이터 계약

표의 필드는 최소 필수값이다. `?`는 선택 필드, `null`은 값 없음. A/B가 계산한 결과에 C가 서버 발급 ID와 시각을 연결한다.

| 타입 | 필드 |
|---|---|
| `PairState` | pairId:string, studentIds:string[2], stage:Stage, currentFunctionId:FunctionId 또는 null, leaderId:string 또는 null, designCompleted:boolean, functionStartedAt:ISO 또는 null, updatedAt:ISO |
| `Design` | pairId:string, functions: 배열 2개 (functionId, inputs:string, output:string, tests: 배열 {input:array, expected:integer}, leaderId), completedAt:ISO 또는 null |
| `CodeSnapshot` | pairId, functionId, code:string, codeVersion:integer, startMode, updatedBy:string, updatedAt:ISO, sourceVersions?:{agePrice:integer, weekendDiscount:integer} |
| `RunResult` (내부) | runId, pairId, functionId, codeVersion, status, passedCount:integer, totalCount:integer, failedInputs:배열 {input:array, expected:integer, actual:값 또는 null}, errorType:string 또는 null, errorMessage:string 또는 null, stdout:string, checks:integer 또는 null, createdAt:ISO, sourceVersions?:위와 동일 |
| `PublicRunResult` | runId, pairId, functionId, codeVersion, status, passedCount, totalCount, failedInputs:배열 {input:array}, errorType, errorMessage(정답·비밀 없는 정제 문구), stdout(직접 실행 출력만), createdAt |
| `PerformanceResult` | pairId, functionId, codeVersion, sourceVersions?, datasetId, visitors:integer, passedCount, totalCount, measurable:boolean, checks:integer 또는 null, ageChecks:integer 또는 null, discountChecks:integer 또는 null, reason:string 또는 null, createdAt |
| `CoachRequest` | pairId, runId, guess:string, hintType, reason:string, requestId:string |
| `CoachResult` | coachId, pairId, runId, codeVersion, hintType, question:string, filtered:boolean, retries:integer, fallback:boolean, durationMs:integer, createdAt, feedback:Feedback 또는 null |
| `Feedback` | coachId, helpful:boolean, reason:string, createdAt:ISO, verificationNote?:string |
| `ProgressSummary` | pairId, stage, currentFunctionId, leaderId, functionStartedAt, lastActivityAt, lastRunAt:ISO 또는 null, lastPassedAt:ISO 또는 null, latestStatus:RunStatus 또는 null, passedCount, totalCount, consecutiveFailures:integer |
| `StuckResult` | pairId, stuck:boolean, stuckSeconds:integer, consecutiveFailures:integer, priorityRank:integer, reason:string |

`failedInputs` 내부/공개 타입을 분리하고 B에는 공개 실패 입력과 현재 코드만 제공한다. `expected`, 자동 채점 `actual`, 정답 코드는 LLM에도 보내지 않는다. 코드 자체나 직접 출력에 학생이 적은 값은 별개이며 시스템 정답으로 확인하지 않는다. 로그의 학생용/교사용 응답도 비밀·내부 채점값 제외. C의 저장 모델은 `PairState`, `Design`, `CodeSnapshot`, `RunResult`, `PerformanceResult`, AI 요청/결과/피드백을 ID로 연결한다. 피드백은 coachId 기준, AI 비용·필터 로그는 내부 운영/평가용으로 분리한다.

## 6. 모듈 함수 계약

다음은 논리 함수 시그니처(구현 언어 무관)이다. 비동기 가능. 함수 결과에 식별자/시각은 서버가 연결하며 mock도 같은 계약을 사용한다.

| 담당 | 함수 | 입력 | 출력 |
|---|---|---|---|
| A | `getStarterCode(functionId, startMode)` | agePrice/weekendDiscount, blank/skeleton | code:string |
| A | `runTests(code, functionId, tests)` | 코드, 함수 ID, 내부 테스트 배열 {input,expected} | RunResult의 계산 필드(status, counts, failedInputs, errorType/message, stdout, checks) |
| A | `mergeFunctions(ageCode, discountCode)` | 두 함수 코드 | 결합 코드 string 또는 정제 오류 |
| A | `countVisitors(code, functionId, datasetId)` | 코드, 함수 ID, 고정 데이터셋 | PerformanceResult 계산 필드 |
| A | `compareReferenceMethods(datasetId)` | 고정 데이터셋 | {datasetId, visitors, childFirstChecks, adultFirstChecks} |
| B | `makeQuestion(context)` | code, functionId, failedInputs(공개형), guess, hintType, reason, errorType | {question, filtered, retries, fallback, durationMs} |
| B | `validateFeedback(feedback)` | helpful, reason, verificationNote? | 유효 여부 및 정제 데이터 |
| B | `rankStuckPairs(summaries, now)` | ProgressSummary 배열, 서버 시각 | StuckResult 배열 |
| C | `canUseCoach(pairId, runId, requestContext)` | 인증 actorId, guess, hintType, reason, requestId | {allowed:boolean, reason:string 또는 null} |

원문 `canUseCoach(pairId, runId)`는 추측과 요청자 검증에 필요한 컨텍스트를 받도록 확장했다. C가 호출 직전에 상태를 검증·예약하고 허용된 요청에 한해 B를 호출한다. B가 별도 진입점에서 호출된다면 동일 상태 서비스의 승인 결과가 필수(클라이언트 supplied allowed 신뢰 금지). AI 결과 도착 시 코드/단계가 바뀌었으면 표시하지 않고 stale 처리. B는 독립 실행 평가에서만 C를 mock할 수 있다.

### AI 허용 규칙

아래 조건 모두 충족: 인증된 짝 학생, 설계 완료, stage=implement, 현재 함수 및 최신 코드의 최신 run, run.status=failed, guess와 reason 공백 제거 후 유효, hintType 허용 값, 동일 짝에서 마지막 성공 질문에 사용한 추측과 새 추측이 다름(공백 정규화 비교). 중복 requestId는 기존 결과 재사용(새 생성 금지), 병렬 요청 잠금. syntax/runtime error 또는 timeout은 우선 오류 안내 및 직접 수정 경로(원문의 '테스트 실패'를 정상 실행 후 오답으로 좁힌 기본안). 새로운 실제 질문이 반환됐을 때 추측 소비; 통신 실패로 질문을 받지 못하면 재시도 가능. fallback도 실제 질문이면 소비.

거절 reason: `design_required`, `wrong_stage`, `forbidden`, `not_current_function`, `not_latest_run`, `stale_code`, `run_not_failed`, `guess_required`, `reason_required`, `invalid_hint_type`, `new_guess_required`, `request_in_progress`.

### AI 질문 규칙 (B)

| hintType | 목적 | 허용 예시 |
|---|---|---|
| find | 확인할 영역을 탐색 | 13을 넣었을 때 어떤 분기가 실행되는지 어떻게 알아볼 수 있을까요? |
| understand | 현재 코드와 설계의 동작 이해 | 설계지의 나이 범위와 현재 조건식이 경계값을 어떻게 다루는지 비교해 볼까요? |
| check | 직접 확인할 방법 선택 | 13을 입력했을 때 현재 조건식의 결과를 어떻게 확인할 수 있을까요? |

한 질문, 물음표 하나, 코드 수정/정답값/정오 판정 금지. check는 별도 안전 실행 안내 한 문장 예외(정답·수정 코드 금지). 원문 이해 힌트의 두 물음표 예시는 한 질문 규칙에 맞게 정리했다. 최초 생성 + 최대 2회 재생성 후 유형별 검증된 기본 질문. 규칙 검사 및 의미 검증(직접 정답을 자연어로 노출하는 경우 포함), 자동 필터가 완전하다고 주장하지 않는다. 테스트 10개 버그 × 3종 이상, 우회 시도 포함. 원시 응답/최종 응답을 구분하여 정답 노출률, 형식 위반율, 필터 후 위반율, 평균 응답 시간 기록. 사람이 평가 사례 표본을 확인한다.

### 막힘 판단 (B)

현재 구현 함수가 아직 통과하지 못한 시간 = 서버 now - functionStartedAt. `stuck`은 implement 단계에서 현재 함수 미통과이며 300초 이상일 때 true. 통과하면 false. 미통과 시간 내림차순, 연속 실패 횟수 내림차순, pairId 오름차순으로 동률 처리하며 stuck=true 우선. 마지막 활동 시각은 별도로 표시(코드 저장으로 막힘 시계 초기화 금지). 새 함수 진입/복귀 때 functionStartedAt 갱신. 설계/평가/정리 중인 짝은 stuck=false. AI 사용 횟수는 점수·막힘 단독 기준으로 사용하지 않는다.

## 7. 성능 계측 계약 (A 소유)

| datasetId | 어린이 | 청소년 | 성인 | isWeekend | 어린이 우선 | 성인 우선 |
|---|---:|---:|---:|---|---:|---:|
| weekday-600-300-100 | 600 | 300 | 100 | false | 1400 | 1900 |
| weekend-200-200-600 | 200 | 200 | 600 | true | 1800 | 1400 |

대표 나이는 10/16/25세, 각 그룹 수만큼 생성하고 순서는 어린이→청소년→성인으로 고정(대표 나이와 순서는 이번 계약 기본안). 기준 비교는 동일한 요금을 내는 두 if/elif/else 방식만 비교. 방문객 전체에 대해 실제 평가된 if/elif 조건식을 각각 1회로 세며 else는 0회. 복합 조건식은 전체 if/elif 조건 평가 1회(내부 원자 비교 연산별 측정 아님). 미지원 제어 흐름은 명시적으로 측정 불가. 계측은 정답 의미/조건 단락 평가를 변경하지 않아야 한다. 각 방문객 결과를 합산하며 기준 공식(2000-어린이 수/성인 수)은 검증용이지 학생 코드의 계측 구현 대체가 아니다.

- 비교 표의 수치에는 나이 조건만 포함한다. 기준 할인 함수의 if 1회 × 1000명은 +1000. 학생 통합 프로그램은 나이/할인 조건을 실제 계측해 ageChecks/discountChecks/checks로 분리하고, 미지원이면 null 및 이유. 학생 함수가 기준과 다르면 할인 조건 횟수도 다를 수 있다.
- `countVisitors`는 최신 통과 코드만 성능 근거로 사용(C 확인). 모든 방문객 처리 및 정확성 확인이 완료되지 않으면 측정 불가, 부분 합계나 임의 수치를 제공하지 않는다.

## 8. 서버 REST API v1 (C 소유)

기본 경로 `/api/v1`. JSON 요청/응답. 성공 `{ data: ... }`, 오류 `{ error: { code, message } }`. HTTP 400 입력, 401 인증, 403 권한/단계, 404 리소스, 409 버전/상태/중복 충돌, 429 요청 제한, 500 내부 오류. 학생 코드 오답/실행 오류는 정상적으로 완료한 실행 결과이므로 200 및 RunStatus로 표현. ID만으로 권한을 증명하지 않는다. 서버 발급 세션으로 학생/교사 인증, 짝 소속 확인; 방 코드는 입장용이지 교사 권한이 아니다.

| 메서드 및 경로 | 요청 최소 필드 | 응답 data / 제약 |
|---|---|---|
| POST `/rooms` | displayName(가명) | 방 정보, 학생 세션, pairId |
| POST `/rooms/join` | roomCode, displayName | 방 상태, 학생 세션, 2명까지만 |
| GET `/rooms/:pairId` | 없음 | PairState, Design, 현재 공개 CodeSnapshot, 최신 공개 실행 |
| PUT `/rooms/:pairId/design` | functions | Design + PairState; 서버 검증 후 완료/전환 |
| POST `/rooms/:pairId/start-code` | functionId, startMode | CodeSnapshot; 현재 주도자, 최초 초기화만 |
| PUT `/rooms/:pairId/code` | functionId, code, baseVersion | CodeSnapshot; 현재 주도자/버전 검증 |
| POST `/rooms/:pairId/run` | functionId, codeVersion | PublicRunResult; 현재 저장 코드 공통 테스트 |
| POST `/rooms/:pairId/switch` | runId | PairState; 최신 함수 1 통과 확인 |
| POST `/rooms/:pairId/merge` | sourceVersions | PublicRunResult + PairState; 두 함수 통과 후 결합/테스트(통합 재실행 포함) |
| POST `/rooms/:pairId/revise` | functionId | PairState; 통합 실패 시 함수 1/2로 복귀 |
| POST `/rooms/:pairId/hint` | runId, guess, hintType, reason, requestId | CoachResult의 학생 공개 필드; C 승인 후 B 호출 |
| POST `/rooms/:pairId/feedback` | coachId, helpful, reason, verificationNote? | Feedback; 해당 짝만 |
| POST `/rooms/:pairId/performance` | datasetId, codeVersion | PerformanceResult + 기준 비교 표; 최신 통합 통과/평가 단계 |
| POST `/rooms/:pairId/wrapup` | 없음 | PairState; 평가 완료 확인 |
| GET `/rooms/:pairId/logs` | 없음 | 정제한 자기 짝 활동 기록 |
| GET `/teacher/rooms` | 없음 | ProgressSummary + StuckResult; 교사 인증 필수 |

학생 설계 테스트 직접 실행이 필요한 경우 `POST /rooms/:pairId/design-tests/run`(functionId, codeVersion)으로 별도 결과를 제공하고 통과 상태를 바꾸지 않는다. 상호평가/자기평가 디지털화는 선택 기능. 공개 학생 응답에 내부 채점값/모델 원문/서버 비밀 금지. 학생 화면은 이 경로를 사용하고 A/B 내부 함수를 직접 호출하지 않는다.

## 9. 개발 순서 및 병합 조건

1. 전원: 이 계약과 역할을 확인하고 스택 결정. C가 Copilot으로 공통 타입·상수의 실제 파일을 생성, A/B와 공유. 공통 fixture·계약 테스트는 전원 합의. 서버 권한·격리 경계 확정.
2. 병렬: A는 경계값 채점·조건 카운터·실행 격리 시험, B는 3종 질문·정답 필터 시험, C는 동일 계약의 mock으로 방/설계/버전/API 구축.
3. C+A: 실제 엔진 연동, 통과/역할 교대/통합/계측 확인. C+B: 최신 실패→추측→힌트→피드백, 막힘 정렬 연동. 프론트는 C가 공통 API 연결.
4. 전원: 아래 수용 테스트 전부 통과. 단위 테스트/통합 테스트 실행 방법은 스택 선택 후 Copilot으로 작성하고 README에 기록한다. Mock 결과를 실제 실행/AI 품질 성과로 표시하지 않는다.

### 필수 수용 테스트

- [ ] C: 2명 입장, 3번째 거절, 다른 짝 조회/수정 차단, 교사 전용 API 권한 확인.
- [ ] C: 설계 전 저장/실행/AI 차단, 비주도자 저장 차단, 최신 버전 충돌 검증.
- [ ] A: 경계값 13/14/18/19 및 할인 6개, 통합 12개 기대값 검증.
- [ ] A+C: 13/14세 오답은 실패 입력만 공개, 정답/자동 actual/정답 코드 미노출.
- [ ] A: 문법 오류/실행 오류/무한 루프/출력 초과/위험 접근을 정제해 처리.
- [ ] C: 첫 함수 통과 전 역할 교대 불가, 이후 교대, 두 함수 및 통합 최신 통과 후 evaluate.
- [ ] C: 통합 실패 복귀→수정→재검증, 오래된 run과 성능 무효, sourceVersions 확인.
- [ ] C+B: 추측 없음/이유 없음/동일 추측/다른 짝/오래된 run/최신 passed/오류·timeout/평가·정리 단계 AI 거절.
- [ ] C+B: 중복 동시 힌트 요청 1회 생성, AI 도착 전 단계/버전 변경 시 폐기.
- [ ] B: find/understand/check 질문 하나, 수정 코드·정답값·추측 판정·우회 요청 차단; 최대 재생성 및 fallback.
- [ ] B+C: 도움 됨/안 됨 + 이유 저장, AI 장애에도 직접 수정 가능.
- [ ] A: 기준 평일 1400/1900 및 주말 1800/1400 실측, 할인 +1000 분리(기준 구현), 학생 코드 계측·미지원 null 확인.
- [ ] B+C: 300초 경계, 미통과 짝 정렬, 통과/단계 변경 시 막힘 해제.
- [ ] 전원: 빈 코드/뼈대/AI 사용 여부로 점수 차등 없음. 개인정보와 키 미노출.
- [ ] B: 10개 이상 버그×3종 및 우회 입력의 AI 품질 측정 결과 기록.
- [ ] 전원: 실제 모듈로 방 생성→설계→경계값 오류→AI 질문→직접 수정→역할 교대→통합→성능→교사 확인 시연.

## 10. 변경 및 합의 기록

이 계약은 최신 역할 통합본의 A/B/C를 유지한다. 변경/신규 지정: `agePrice`/`weekendDiscount`/`finalPrice` 시그니처, 실행 상태 정의, API 경로 및 payload, 인증 경계, 코드 버전·통합 조합, canUseCoach의 요청 컨텍스트, 질문 하나 예시 정리, 대표 나이, 막힘 기준 및 실행 한도. 최신 문서의 내부 RunResult 예시는 expected/actual을 포함하지만 공개형에서 제거했다. 성능표의 +1000은 기준 할인 구현에만 보장하고 학생 프로그램은 실제 계측한다. 본 계약은 이러한 충돌을 해소하는 기본안으로 승인 전 팀에 확인한다.

미확정: 실제 프레임워크/런타임/DB/LLM 제공자·모델, 대회에서 사전 개발과 AI 도구 사용이 허용되는 범위, 안전한 격리 실행 방식 및 성능 한도 실측. 사용자 제공 통합본의 대회 규칙을 반영했으며 공식 규정 자체는 검증하지 않았다. 실제 서버/엔진/AI 코드 및 테스트는 생성하지 않았다. PR에서 계약 변경 필요 시 A/B/C 합의 후 `CONTRACT.md`, Copilot 지침, 공유 타입/상수 및 테스트를 함께 수정한다.
