# C 서버 DB 설계 (Supabase / PostgreSQL)

> **문서 상태: 팀 검토용 초안**
> - 현재 테이블 설계: 15개
> - 실제 Supabase에는 아직 적용하지 않음 (SQL 마이그레이션 미작성·미실행)
> - 공통 계약 변경(11.2) 및 추가 팀 합의(11.1) 필요
>
> 설계 2차(팀 합의 8개 반영). 합의되지 않은 항목은 아래 11장에 남아 있다.
> 합의된 운영 방식 중 `shared/CONTRACT.md`와 충돌하는 세부사항은 계약을 고치지 않고 11.2절 "공통 계약 변경 요청"으로 분리했다.
> 기준: `shared/CONTRACT.md`, `shared/types.ts`, `shared/constants.ts`, `docs/CtrlZ_기능별_역할분배_통합본.md`, `ai/DECISIONS.md`.
> 공통 계약의 이름과 구조를 그대로 사용한다. 계약에 없는 것은 **(제안)** 으로 표시하며 합의 전에는 확정으로 취급하지 않는다.
> 표기: `*` = 제안값/임시 해석 → 11장 합의 항목과 연결.

## 0. 범위와 원칙

- DB는 Express 서버에서만 접근한다(CONTRACT 1장). 브라우저·anon·authenticated 직접 접근은 없다.
- JSON은 camelCase, DB는 snake_case. 변환은 Repository 경계(`server/src/db/repositories/`)에서만 한다.
- 시각은 `timestamptz`(UTC)이며 API에서 ISO 8601 문자열로 직렬화한다.
- 같은 정보를 두 곳에 저장하지 않는다. 계산 가능한 값(`stuck`, `stuckSeconds`, `priorityRank`, 무효화 여부, `designCompleted`)은 조회 시 계산한다.
- 내부 채점 정보(`expected`, 자동 `actual`)는 별도 테이블에 두고 공개 타입에서 구조적으로 분리한다.
- SQL의 한도 숫자(12, 16384, 300 등)는 `shared/constants.ts`와 중복된다. 마이그레이션 구현 시 **상수 일치 테스트**를 함께 만든다.

## 1. 운영 방식 (합의 현황)

| # | 항목 | 상태 | 설계상 영향 | 계약 충돌 |
|---|---|---|---|---|
| 1 | 한 번에 한 수업, 최대 24명·12짝 | **합의** | `pairs.pair_no` 1..12 UNIQUE, `students` UNIQUE(pair_id, slot) | 없음 |
| 2 | 교사는 별도 로그인 | **합의** (방식 세부는 M2) | `teachers`, `auth_sessions(role='teacher')` | 계약에 교사 로그인 API 없음 → 11.2 |
| 3 | 학생은 짝 코드 + A/B 선택 + 닉네임 입장 | **합의** | `students.slot` 저장 | **충돌**: `JoinRoomRequest`에 A/B 필드 없음 → 11.2 |
| 4 | 학생 재접속은 세션 토큰 | **합의** | `auth_sessions` | 없음 |
| 5 | `finalPrice` 단계는 주도자 구분 없음 | **합의** | `pairs.leader_id IS NULL`, 두 학생 모두 실행·질문 가능 | 없음 (`PairState.leaderId: StudentId \| null` 확인) |
| 6 | AI 호출 실패·stale 응답은 추측 미차감 | **합의** | 추측 소비는 `status='answered'`로만 판단 | 없음 |
| 7 | AI 질문당 피드백 1회 | **합의** | `feedback.coach_id` PK | 없음 |
| 8 | Node.js 24.x | **합의** | `package.json` engines | 없음 |
| 9 | SQL Editor로 마이그레이션 적용 | **미합의** (이번 합의 목록에 없음) | 8.1절의 "파일 하나 = 한 트랜잭션" 규칙 | 없음 (M11) |

> 사용자 안내는 "7개 항목"이었으나 실제 목록은 8개였다. 9번은 목록에 없어 미합의로 둔다.

### 2.1 학생 입장 방식과 CONTRACT의 충돌 검토 (A/B 선택은 합의됨 → 계약 변경 요청 필요)

**프론트 전달 사항(필수)**: 학생 입장 화면(방 생성·입장)에 안내 문구 **"실명 대신 별명을 입력해 주세요."** 를 표시한다. 서버는 `displayName`을 가명으로 취급하며 1~20자 외에 실명 여부를 판별하지 않는다. 지금은 프론트를 구현하지 않는다.


| 항목 | CONTRACT / 통합본 | 제안 | 충돌 |
|---|---|---|---|
| 방 생성 | `POST /rooms {displayName}` → 방·세션·`pairId` (학생이 호출) | 짝 코드로 입장 | 누가 짝 코드를 만드는지 미정 |
| 입장 | `POST /rooms/join {roomCode, displayName}` | 짝 코드 + A/B 선택 + 닉네임 | **A/B 선택 필드가 계약에 없음** (`JoinRoomRequest`에 `studentSlot` 없음) |
| 통합본 C-01 | "짝 코드와 학생 A/B 선택" | 동일 | CONTRACT와 통합본이 서로 다름 |
| 재접속 | 세션 토큰 (서버 발급) | 기존 토큰 | 충돌 없음 |

선택지:

- **옵션 1 (계약 호환, 최소 변경)**: 슬롯을 서버가 배정한다(방 생성자 = A, 입장자 = B). 계약 변경 없음. 학생이 A/B를 고를 수 없다.
- **옵션 2 (계약 확장)**: `CreateRoomRequest`/`JoinRoomRequest`에 선택 필드 `studentSlot?: StudentSlot`을 추가한다. 이미 사용 중이면 409 `slot_taken`. **`shared/types.ts`와 CONTRACT.md 변경이 필요하므로 전원 합의 후 문서를 먼저 수정한다.**
- **옵션 3 (교사가 짝 사전 생성)**: 교사가 P01~P12와 코드를 만들어 배포한다. 계약에 없는 교사 API가 필요하고 `POST /rooms`의 의미가 바뀐다.

DB 스키마는 세 옵션 모두를 수용한다(`students.slot`은 항상 저장). **A/B 선택이 합의되었으므로 옵션 2가 합의 취지에 맞다.** 그러나 `shared/types.ts`의 `CreateRoomRequest`/`JoinRoomRequest`에는 슬롯 필드가 없으므로 공통 계약 변경 요청(11.2 R1)이 승인되기 전에는 옵션 1(서버 배정)을 임시 동작으로 둔다. 이 경우 학생은 A/B를 고를 수 없다.
- 입장 시 `studentId`는 서버가 `{pairId}-{slot}`으로 만든다. 요청 본문의 학생 ID는 받지 않는다.
- 토큰을 분실하면 재접속 경로가 없다. 교사가 세션을 해제하는 복구 기능(계약에 없는 API)이 필요한지 합의한다(M3).

## 2. 테이블 목록과 관계

`rooms`와 `pairs`는 별개 개념이 아니다. CONTRACT의 모든 경로가 `:pairId`이고 `/rooms/join`은 한 짝(2명)에 입장하므로 `pairs`가 방 코드(`room_code`)를 가진다.

| 영역 | 테이블 / 뷰 |
|---|---|
| 교사·학생·인증 | `teachers`, `students`, `auth_sessions` |
| 방·짝·학습 상태 | `pairs` |
| 설계지 | `design_functions` |
| 코드·실행·성능 | `code_versions`, `runs`, `run_failed_inputs`, `performance_results` |
| AI | `coach_requests`, `coach_results`, `feedback`, `coach_attempts`(내부 전용) |
| 활동 기록 | `learning_events` |
| 수업 운영 | `class_resets` (교사 전용 리셋 실행 기록) |
| 파생 뷰 | `code_heads_v`, `pair_progress_v` |

**최종 테이블 15개**: teachers, students, auth_sessions, pairs, design_functions, code_versions, runs, run_failed_inputs, performance_results, coach_requests, coach_results, feedback, coach_attempts, learning_events, class_resets. (이번 합의로 `coach_attempts`, `class_resets` 2개 추가)

```mermaid
erDiagram
  teachers ||--o{ auth_sessions : has
  teachers ||--o{ class_resets : executes
  pairs ||--|{ students : "max 2 (slot A/B)"
  students ||--o{ auth_sessions : has
  pairs ||--o{ design_functions : "2 rows"
  pairs ||--o{ code_versions : history
  code_versions ||--o{ code_versions : "finalPrice sources (FK x2)"
  code_versions ||--o{ runs : "pair,function,version"
  students ||--o{ runs : "actor_id"
  runs ||--o{ run_failed_inputs : internal
  code_versions ||--o{ performance_results : finalPrice
  students ||--o{ performance_results : "actor_id"
  runs ||--o{ coach_requests : "run_id,pair_id"
  students ||--o{ coach_requests : "actor_id"
  coach_requests ||--o| coach_results : answered
  coach_requests ||--o{ coach_attempts : "internal only"
  coach_results ||--o| feedback : "1 per coach"
  students ||--o{ feedback : "actor_id"
  pairs ||--o{ learning_events : log
  students ||--o{ learning_events : "student_id"
```

## 3. 공통 규칙

- 시각 컬럼: `timestamptz NOT NULL DEFAULT now()`. 가변 테이블은 `created_at`·`updated_at`(트리거 `set_updated_at()`), 불변 기록은 `created_at`만.
- 서버 기준 시각은 RPC 안에서 **락을 얻은 뒤** `clock_timestamp()`로 찍는다. `now()`는 트랜잭션 시작 시각이라 락 대기 중이던 요청이 더 늦게 커밋되어도 더 이른 시각이 될 수 있다.
- 모든 문자열 길이 CHECK는 `char_length(btrim(x))` 기준(공백 제거 후).
- **NULL 안전**: 부록 A의 체크리스트를 따른다. CHECK가 NULL(unknown)이면 통과하므로 CHECK에 쓰는 컬럼은 NOT NULL로 하거나 `IS NULL / IS NOT NULL`을 명시한다.

## 4. 테이블 상세

### 4.1 teachers (교사 계정 · 인증 방식은 합의 필요 M2)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| teacher_id | uuid | NOT NULL | PK, `gen_random_uuid()` |
| login_id | text | NOT NULL | UNIQUE, 길이 3~32* |
| password_hash | text | NOT NULL | scrypt/argon2 해시. 평문 금지 |
| display_name | text | NOT NULL | 가명 |
| disabled_at | timestamptz | NULL | |
| created_at, updated_at | timestamptz | NOT NULL | now() |

### 4.2 pairs (방 + 짝 + 학습 상태)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| pair_id | text | NOT NULL | PK, CHECK `~ '^P(0[1-9]|1[0-2])$'` |
| pair_no | smallint | NOT NULL | UNIQUE, CHECK 1..12(`MAX_PAIRS`) |
| room_code | text | NOT NULL | UNIQUE, CHECK `~ '^[A-Z0-9]{6}$'`* |
| stage | text | NOT NULL | 'design', CHECK IN (design, implement, evaluate, wrapup) |
| current_function_id | text | NULL | CHECK IN (agePrice, weekendDiscount, finalPrice) |
| leader_id | text | NULL | composite FK `(pair_id, leader_id)` → `students(pair_id, student_id)` |
| design_completed_at | timestamptz | NULL | `designCompleted` = NOT NULL 여부로 계산 |
| function_started_at | timestamptz | NULL | |
| last_activity_at | timestamptz | NOT NULL | now() |
| created_at, updated_at | timestamptz | NOT NULL | now() |

- **pair_no ↔ pair_id 일관성**: CHECK `pair_id = 'P' || lpad(pair_no::text, 2, '0')`을 추가한다. `pair_id`를 `pair_no`의 생성 컬럼으로 만드는 방안은 PK·FK 참조 제약 지원을 실제 PostgreSQL에서 확인한 뒤 결정한다(구현 시 검증 항목).
- **상태 CHECK** (NULL 함정을 피해 모든 항을 명시):
  - `stage='design'` → `current_function_id`, `leader_id`, `design_completed_at`, `function_started_at` 모두 NULL
  - `stage='implement'` → `design_completed_at`, `current_function_id`, `function_started_at` NOT NULL, 그리고 `(current_function_id='finalPrice') = (leader_id IS NULL)`*
  - `stage IN ('evaluate','wrapup')` → `design_completed_at` NOT NULL, `leader_id` NULL*
- 인덱스: PK, UNIQUE(pair_no), UNIQUE(room_code), `(stage)`.

### 4.3 students
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| student_id | text | NOT NULL | PK, CHECK `~ '^P(0[1-9]|1[0-2])-[AB]$'` |
| pair_id | text | NOT NULL | FK → pairs ON DELETE CASCADE |
| slot | text | NOT NULL | CHECK IN ('A','B') |
| display_name | text | NOT NULL | 닉네임(가명), 길이 1~20* |
| created_at | timestamptz | NOT NULL | now() |
- UNIQUE(pair_id, slot): 3번째 입장과 같은 슬롯 중복을 구조적으로 차단(`PAIR_SIZE=2`). UNIQUE(pair_id, student_id): composite FK 대상.
- CHECK `student_id = pair_id || '-' || slot`.
- 순환 참조(`pairs.leader_id` → `students`)는 `leader_id`가 NULL 허용이므로 생성 순서(pairs → students → leader 갱신)로 해결한다.

### 4.4 auth_sessions
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| session_id | uuid | NOT NULL | PK |
| token_hash | text | NOT NULL | UNIQUE, SHA-256. 원문 토큰 저장 금지 |
| role | text | NOT NULL | CHECK IN (student, teacher) |
| student_id | text | NULL | FK → students ON DELETE CASCADE |
| teacher_id | uuid | NULL | FK → teachers |
| expires_at | timestamptz | NOT NULL | 수업 종료 기준* |
| revoked_at, last_seen_at | timestamptz | NULL | `last_seen_at`은 60초 이상 지났을 때만 갱신(폴링 쓰기 부하 방지) |
| created_at | timestamptz | NOT NULL | now() |
- CHECK `(role='student' AND student_id IS NOT NULL AND teacher_id IS NULL) OR (role='teacher' AND teacher_id IS NOT NULL AND student_id IS NULL)`.
- 인덱스: UNIQUE(token_hash), `(student_id)`, `(expires_at)`. `pair_id`는 `students`를 통해 얻는다(저장하지 않음).

### 4.5 design_functions (`Design.functions[2]`를 2행으로)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| pair_id | text | NOT NULL | FK → pairs CASCADE |
| function_id | text | NOT NULL | CHECK IN (agePrice, weekendDiscount) |
| inputs | text | NOT NULL | 최대 500자* |
| output | text | NOT NULL | 최대 500자* |
| tests | jsonb | NOT NULL | '[]', CHECK `jsonb_typeof(tests)='array'`. 요소 `{input, expected}`는 zod 검증 |
| leader_id | text | NOT NULL | composite FK → students(pair_id, student_id) |
| created_at, updated_at | timestamptz | NOT NULL | now() |
- PK(pair_id, function_id), **UNIQUE(pair_id, leader_id)**: 두 함수의 주도 학생이 서로 달라야 함을 DB가 강제.
- 설계 완료 판정(입력·출력·테스트·예상값·주도자 지정 완료)은 `save_design` RPC에서 하고 결과를 `pairs.design_completed_at`에 반영.

### 4.6 code_versions (append-only, 현재 버전 = 최대 `code_version`, 미저장 = 0)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| pair_id | text | NOT NULL | FK → pairs CASCADE |
| function_id | text | NOT NULL | CHECK IN (agePrice, weekendDiscount, finalPrice) |
| code_version | integer | NOT NULL | CHECK >= 1 |
| code | text | NOT NULL | CHECK `octet_length(code) <= 16384`(`MAX_CODE_BYTES`) |
| start_mode | text | NOT NULL | CHECK IN (blank, skeleton). `finalPrice`는 agePrice 값을 복사* |
| updated_by | text | NOT NULL | composite FK → students(pair_id, student_id) |
| source_age_function_id | text | NULL | CHECK `= 'agePrice'` |
| source_age_version | integer | NULL | |
| source_weekend_function_id | text | NULL | CHECK `= 'weekendDiscount'` |
| source_weekend_version | integer | NULL | |
| created_at | timestamptz | NOT NULL | `CodeSnapshot.updatedAt` |
- PK(pair_id, function_id, code_version). 인덱스는 PK로 충분(역순 조회 포함).
- **sourceVersions FK** (4.6.1): 
  - FK `(pair_id, source_age_function_id, source_age_version)` → `code_versions(pair_id, function_id, code_version)`
  - FK `(pair_id, source_weekend_function_id, source_weekend_version)` → 같은 PK
  - ON DELETE NO ACTION(이력 불변)
  - CHECK `(function_id='finalPrice') = (num_nonnulls(source_age_function_id, source_age_version, source_weekend_function_id, source_weekend_version) = 4)` 그리고 `function_id<>'finalPrice'` 이면 4개 모두 NULL (`num_nonnulls = 0`).
- 4.6.1 **가능 여부 결론**: FK에는 상수를 쓸 수 없으므로 "고정 값 컬럼(`source_*_function_id`)"을 두고 CHECK로 상수를 강제하면 **일반 컬럼 FK만으로 구현 가능**하다. FK는 MATCH SIMPLE이라 일부가 NULL이면 검사를 건너뛰므로 반드시 위 `num_nonnulls` CHECK와 함께 쓴다. FK가 보장하는 것은 "그 짝의 해당 함수에 그 버전이 실제 존재함"까지이며, "그 버전이 통과 상태였음"은 `begin_merge` RPC가 검증한다.

### 4.7 runs (내부 `RunResult` 스칼라 필드)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| run_id | text | NOT NULL | PK, 기본 `'R-' || gen_random_uuid()` |
| pair_id, function_id, code_version | | NOT NULL | composite FK → code_versions(pair_id, function_id, code_version) |
| actor_id | text | NOT NULL | **실행한 학생.** composite FK `(pair_id, actor_id)` → students(pair_id, student_id). 인증 세션에서 결정 |
| status | text | NOT NULL | CHECK IN (passed, failed, error, timeout) |
| passed_count, total_count | integer | NOT NULL | CHECK >= 0, `passed_count <= total_count` |
| error_type, error_message | text | NULL | |
| stdout | text | NOT NULL | '', CHECK `octet_length(stdout) <= 4096`(`MAX_OUTPUT_BYTES`) |
| checks | integer | NULL | CHECK >= 0 |
| stale_on_arrival | boolean | NOT NULL | 5.2절. 기록 시점에 최신 코드/현재 함수가 아니었으면 true |
| created_at | timestamptz | NOT NULL | 락 획득 후 `clock_timestamp()` |
- UNIQUE(run_id, pair_id): `coach_requests` composite FK 대상.
- 상태 CHECK: `status='passed'` → `total_count > 0 AND passed_count = total_count`, `status='failed'` → `passed_count < total_count` (모두 NOT NULL 컬럼이라 NULL 함정 없음).
- `sourceVersions`는 `code_versions`를 JOIN해 얻는다(저장 안 함).
- 인덱스: `(pair_id, function_id, created_at DESC)`, `(pair_id, created_at DESC)`.
- 이전 실행 로그는 삭제·수정하지 않는다.

### 4.8 run_failed_inputs (내부 채점 정보 분리)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| run_id | text | NOT NULL | FK → runs ON DELETE CASCADE |
| seq | smallint | NOT NULL | PK(run_id, seq) |
| input | jsonb | NOT NULL | CHECK array. **공개 가능** |
| expected | integer | NOT NULL | **내부 전용** |
| actual | jsonb | NULL | **내부 전용** |
- 공개 응답용 Repository 함수는 `input`만 select한다. `PublicRunResult`/`RunResult` 타입을 분리하고 응답은 공개 매퍼만 거친다.

### 4.9 performance_results
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| perf_id | bigint | NOT NULL | PK, identity |
| pair_id, function_id, code_version | | NOT NULL | function_id CHECK = 'finalPrice', composite FK → code_versions |
| actor_id | text | NOT NULL | **성능 평가를 실행한 학생.** composite FK `(pair_id, actor_id)` → students |
| dataset_id | text | NOT NULL | CHECK IN (weekday-600-300-100, weekend-200-200-600) |
| visitors | integer | NOT NULL | CHECK > 0 |
| passed_count, total_count | integer | NOT NULL | |
| measurable | boolean | NOT NULL | |
| checks, age_checks, discount_checks | integer | NULL | CHECK >= 0 |
| reason | text | NULL | |
| created_at | timestamptz | NOT NULL | |
- CHECK `(measurable AND checks IS NOT NULL) OR (NOT measurable AND checks IS NULL AND age_checks IS NULL AND discount_checks IS NULL AND reason IS NOT NULL)`. 0회와 측정 불가를 구분.
- 인덱스 `(pair_id, dataset_id, created_at DESC)`. 기준 비교표는 A가 계산하므로 저장하지 않는다.

### 4.10 coach_requests (AI 질문 요청)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| coach_id | text | NOT NULL | PK, `'C-' || gen_random_uuid()` |
| pair_id | text | NOT NULL | |
| request_id | text | NOT NULL | CHECK 길이 1~64 |
| run_id | text | NOT NULL | composite FK `(run_id, pair_id)` → runs(run_id, pair_id) |
| actor_id | text | NOT NULL | **질문을 요청한 학생.** composite FK → students(pair_id, student_id). 인증 세션에서 결정(요청 본문의 값은 무시) |
| guess | text | NOT NULL | 공백 제거 후 1~500자 |
| guess_normalized | text | NOT NULL | 공백 정규화 값. 락 안에서 `new_guess_required` 비교 |
| hint_type | text | NOT NULL | CHECK IN (find, understand, check) |
| reason | text | NOT NULL | 공백 제거 후 1~300자 |
| status | text | NOT NULL | 'pending', CHECK IN (pending, answered, unavailable, failed, stale, expired) |
| error_kind | text | NULL | CHECK IN (timeout, network, http, invalid_response, config, internal) |
| attempt_count | smallint | NOT NULL | 1. **늦은 응답 차단용 펜싱 토큰** |
| lease_expires_at | timestamptz | NOT NULL | pending 만료 시각 (약 60초*) |
| requested_at | timestamptz | NOT NULL | now() |
| completed_at | timestamptz | NULL | |
- **UNIQUE(pair_id, request_id)** (중복 요청 방지), **부분 UNIQUE `(pair_id) WHERE status='pending'`** (병렬 요청 잠금 → `request_in_progress`).
- 인덱스 `(pair_id, requested_at DESC) WHERE status='answered'` (마지막 소비 추측).
- CHECK: `status IN ('unavailable','failed')` → `error_kind IS NOT NULL`; `status='answered'` → `error_kind IS NULL`. (`expired`/`stale`은 error_kind NULL 허용)
- 대상 함수·코드 버전·공개 실패 입력은 `run_id`로 얻는다(중복 저장 안 함). 재시도 가능 여부는 status로 표현한다(`unavailable`/`expired` = 재시도 가능, `failed` = 불가).

### 4.11 coach_results (answered일 때만 생성, 1:1)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| coach_id | text | NOT NULL | PK, FK → coach_requests ON DELETE CASCADE |
| question | text | NOT NULL | CHECK 길이 <= 300(`MAX_QUESTION_LENGTH`) |
| filtered | boolean | NOT NULL | |
| retries | smallint | NOT NULL | CHECK 0..2(`AI_MAX_REGENERATIONS`) |
| fallback | boolean | NOT NULL | |
| duration_ms | integer | NOT NULL | CHECK >= 0 |
| created_at | timestamptz | NOT NULL | |
- 필터로 제거된 원문(`makeQuestionDetailed().attempts[].raw`)과 정답은 **이 테이블에 저장하지 않는다.** 마스킹된 원문은 내부 전용 `coach_attempts`(4.14)에만 저장한다. Repository는 `MakeQuestionOutput` 형태만 받는다.
- `pairId`, `runId`, `hintType`, `codeVersion`은 요청·run으로 얻는다.

### 4.12 feedback
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| coach_id | text | NOT NULL | PK, FK → coach_results ON DELETE CASCADE |
| actor_id | text | NOT NULL | **피드백을 제출한 학생.** FK → students(student_id). 같은 짝 소속은 `submit_feedback`이 coach_requests.pair_id와 비교해 확인 |
| helpful | boolean | NOT NULL | |
| reason | text | NOT NULL | 공백 제거 후 1~300자 |
| verification_note | text | NULL | 공백 제거 후 1~300자 |
| created_at | timestamptz | NOT NULL | 제출 시각 |
- `validateFeedback`이 `valid=true`로 돌려준 `sanitized` 값만 저장. 검증 실패는 저장하지 않는다(다음 질문 차단 유지, 7.8절). 재제출은 PK 충돌 → 409*.
- 제출 가능 주체는 해당 짝의 **어느 학생이든**(요청자 한정 아님, 계약 `Feedback`은 "해당 짝만") → 7.8절, M15.

### 4.13 learning_events (append-only 활동 기록)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| event_id | bigint | NOT NULL | PK, identity |
| pair_id | text | NOT NULL | FK → pairs CASCADE |
| student_id | text | NULL | composite FK `(pair_id, student_id)`. **학생 행동 이벤트는 NOT NULL** (CHECK, 아래). 서버 자동 전환은 NULL |
| event_type | text | NOT NULL | CHECK IN (room_created, student_joined, design_saved, design_completed, code_started, code_saved, run_completed, role_switched, merged, revised, hint_requested, hint_answered, hint_failed, hint_stale, feedback_submitted, feedback_rejected, performance_measured, stage_changed) |
| function_id | text | NULL | |
| code_version | integer | NULL | 관련 코드 버전(run·hint·performance 이벤트는 NOT NULL) |
| ref_id | text | NULL | run_id 또는 coach_id |
| payload | jsonb | NOT NULL | '{}'. 단계 전환값 등 작은 값만. **코드·추측·질문 본문 금지** |
| created_at | timestamptz | NOT NULL | 활동 시각 |
- CHECK: `event_type IN (student_joined, design_saved, code_started, code_saved, run_completed, role_switched, merged, revised, hint_requested, feedback_submitted, feedback_rejected, performance_measured) → student_id IS NOT NULL`. (`hint_answered/failed/stale`의 `student_id`는 요청자를 복사)
- 이 테이블은 **활동 시각 + 학생 + 코드 버전의 통합 타임라인**이며 본문은 원 테이블(`runs`, `coach_requests` 등)에 둔다. 값 중복 저장 방지.
- 인덱스 `(pair_id, created_at DESC)`. `GET /rooms/:pairId/logs`는 이 테이블에서 정제해 반환한다.
- **상태 변경과 이벤트는 반드시 같은 RPC(같은 트랜잭션)에서 기록한다**(9.3절).

### 4.14 coach_attempts (AI 품질 측정용 **내부 전용** 로그)
B의 `makeQuestionDetailed().attempts[]`(`{raw, violations}`)를 시도별로 1행 저장한다. `coach_requests`/`coach_results`와 분리되어 있으며 **학생 API, 교사 진행 현황 API, 학습 로그 API는 이 테이블을 읽지 않는다.**

| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| attempt_id | bigint | NOT NULL | PK, identity |
| coach_id | text | NOT NULL | FK → coach_requests ON DELETE CASCADE. `requestId`는 JOIN으로 얻는다(중복 저장 안 함) |
| request_attempt | smallint | NOT NULL | 요청 재시도 번호 = `coach_requests.attempt_count` 값(펜싱 토큰), >= 1 |
| try_no | smallint | NOT NULL | B 내부 시도 번호 1..`AI_MAX_REGENERATIONS + 1`(=3) |
| raw_masked | text | NULL | **마스킹된** 모델 원문(길이 상한 2000자*). 보존 기간 후 NULL |
| raw_purged_at | timestamptz | NULL | 원문 삭제 시각 |
| redaction_count | smallint | NOT NULL | 0. 마스킹으로 치환한 횟수 |
| violations | text[] | NOT NULL | '{}'. B의 `ViolationCode` 목록 |
| passed_filter | boolean | NOT NULL | **생성 컬럼** `cardinality(violations) = 0` (저장값과 어긋날 수 없음) |
| duration_ms | integer | NULL | CHECK >= 0. **현재 B가 시도별 시간을 주지 않음 → NULL** (협업 요청 B1) |
| discard_reason | text | NULL | CHECK IN (filter_violation, stale_code, stale_state, late_attempt, lease_expired). NULL = 폐기되지 않음 |
| discarded | boolean | NOT NULL | **생성 컬럼** `discard_reason IS NOT NULL` |
| created_at | timestamptz | NOT NULL | 락 획득 후 `clock_timestamp()` |

- UNIQUE(coach_id, request_attempt, try_no).
- 인덱스: `(coach_id)`, `(created_at)`(보존 기간 삭제용), 부분 인덱스 `(discard_reason) WHERE discarded`.
- CHECK (NULL 안전하게 `IS [NOT] DISTINCT FROM` 사용):
  - `passed_filter OR discard_reason IS NOT DISTINCT FROM 'filter_violation'` — 필터 위반 시도는 반드시 `filter_violation`으로 폐기.
  - `discard_reason IS DISTINCT FROM 'filter_violation' OR NOT passed_filter` — `filter_violation`은 위반이 있는 시도에만.
  - `(raw_masked IS NULL) = (raw_purged_at IS NOT NULL)`.
  - `octet_length(raw_masked) <= 8000`.
- **두 종류의 폐기를 구분한다.**

| 구분 | `discard_reason` | 의미 | 학생 응답 | 추측 소비 |
|---|---|---|---|---|
| 필터 위반 | `filter_violation` | 정답·수정 지시 등으로 필터에 걸린 시도. B가 재생성하거나 `fallback`으로 대체 | 시도 원문은 노출 안 함. 최종 질문(재생성/fallback)만 `coach_results`에 | 최종이 answered이면 소비 |
| stale 폐기 | `stale_code`(코드 변경), `stale_state`(단계·현재 함수 변경) | 필터를 통과했으나 응답 도착 전 상태가 바뀌어 버려짐 | **반환 안 함**. `coach_requests.status='stale'` | **미소비** |
| 늦은 응답 | `late_attempt`, `lease_expired` | 이전 시도·만료 후 도착 | 반환 안 함 | 미소비 |

- stale 폐기는 `coach_results`를 만들지 않으며 `coach_attempts`에만 남는다(통과한 시도 원문도 내부 보관).
- 기록 경로: `complete_coach_request`/`fail_coach_request`/`discard_coach_response` RPC가 상태 판정과 같은 트랜잭션에서 `attempts jsonb`를 INSERT한다. 리셋 후 도착한 응답은 `coach_requests`가 없어 FK로 **저장되지 않고 버려진다**.
- `AiUnavailableError`가 재시도 도중 발생하면 B가 이미 필터링한 시도들이 호출자에게 전달되지 않는다(현재 코드, 협업 요청 B2).

**원문 마스킹(저장 전, 서버 `maskInternalLog()` 순수 함수 — 구현 예정, 단위 테스트 필수)**
1. 패턴 치환: 이메일, 전화번호(`01x-xxxx-xxxx` 등), 주민등록번호 형식, `Bearer ...`/`sk-`/JWT(`eyJ`) 형태 토큰, 32자 이상 연속 영숫자 문자열, URL의 query/credential 부분.
2. 서버가 아는 값 치환: 해당 짝 학생의 `display_name`, `room_code`.
3. 치환은 `[REDACTED:종류]`로 하고 치환 횟수를 `redaction_count`에 저장. 마스킹 전 원문은 어디에도 저장·로그하지 않는다.
4. 길이 상한 초과분은 자른다. 마스킹은 **보조 수단**이며 완벽하지 않으므로 접근 통제와 보존 기간 삭제가 주 방어다.

**접근 제한**: `service_role`의 테이블 권한은 SELECT만이고, 이 테이블을 읽는 코드는 `internalAiLogRepository` 하나로 제한한다(공개 Repository가 import하지 못하도록 import 규칙 테스트). 교사 API도 읽지 않는다. 정답이 포함될 수 있으므로 export 시에도 서버 로컬 스크립트로만 한다.

**보존·삭제 정책 (제안 M12)**
- `raw_masked`: **14일*** 후 NULL 처리(`raw_purged_at` 기록) 또는 수업 종료/리셋 시 즉시 삭제. 메타 컬럼(violations, passed_filter, duration_ms, discard_reason)은 수업 리셋 전까지 유지(원문 없는 집계용).
- 스케줄러가 없으므로 `purge_coach_attempt_raw(older_than interval)` RPC를 서버 시작 시와 `reset_class`에서 실행하고 수동 `npm run` 스크립트도 둔다(구현 예정).
- 발표용 품질 지표(필터 비율, 재시도 분포 등)는 마스킹된 메타 컬럼만으로 계산한다.

### 4.15 class_resets (교사 전용 수업 리셋 실행 기록)
| 컬럼 | 타입 | NULL | 기본값·제약 |
|---|---|---|---|
| reset_id | uuid | NOT NULL | PK |
| teacher_id | uuid | NOT NULL | FK → teachers (RESTRICT) |
| mode | text | NOT NULL | CHECK IN (purge) — 방식 A만 구현, 확장 시 값 추가* |
| pairs_deleted, students_deleted, sessions_revoked, events_deleted | integer | NOT NULL | CHECK >= 0 |
| pending_ai_cancelled | integer | NOT NULL | 리셋 시 진행 중이던 AI 요청 수 |
| reason | text | NULL | 길이 <= 200 |
| created_at | timestamptz | NOT NULL | `clock_timestamp()` |
- 학습 데이터와 FK가 없으므로 리셋으로 삭제되지 않는다. 학생 식별 정보·코드·원문은 담지 않는다(개수만).

## 5. 파생 규칙과 뷰


### 5.1 코드 head와 유효성 (`code_heads_v`)
- `head_version(pair, function) = max(code_version)`, 없으면 0.
- **finalPrice head가 현재 유효 = `source_age_version = agePrice head` AND `source_weekend_version = weekendDiscount head`.** 원본 중 하나가 새 버전을 저장하면 기존 finalPrice 버전은 자동으로 무효가 되고 통합 통과·성능 결과도 함께 무효가 된다(별도 무효화 컬럼 없음, 행은 삭제하지 않음).
- run이 **유효**하려면 `run.code_version = head_version`, 그리고 `finalPrice`이면 위 유효 조건, 그리고 `stale_on_arrival = false`.
- 성능 결과는 같은 규칙으로 `performance_results.code_version`이 유효한 finalPrice head일 때만 유효.

### 5.2 늦게 도착한 run 보호
A 실행은 트랜잭션 밖에서 최대 수 초 걸린다. 그 사이 코드가 저장되거나 단계가 바뀔 수 있다.
- `record_run` RPC는 짝 행 락을 얻은 뒤 `code_version = head`, `stage='implement'`, `function_id = current_function_id`를 확인한다. 하나라도 어긋나면 `stale_on_arrival = true`로 **로그에는 저장**하되:
  - `pairs.last_activity_at`을 갱신하지 않고
  - `pair_progress_v`의 `lastRunAt`·`consecutiveFailures`·`latestStatus` 계산에서 제외하며
  - 역할 교대·병합·AI·단계 전환의 근거로 쓰지 않는다(CONTRACT 4장).
- 최신 버전 판단은 항상 "run의 버전 = 현재 head"로 하므로 도착 순서와 무관하게 안전하다.

### 5.3 `pair_progress_v` (`ProgressSummary` 재료, `rankStuckPairs` 입력)
`stuck`, `stuckSeconds`, `priorityRank`는 저장하지 않는다. 서버가 `now`를 한 번 만들고 `rankStuckPairs(summaries, now)` 반환 순서를 그대로 쓴다.

| 필드 | 계산 |
|---|---|
| pairId, stage, currentFunctionId, leaderId, functionStartedAt, lastActivityAt | `pairs` 그대로 |
| lastRunAt | 현재 함수의 `stale_on_arrival=false` run 중 최신 `created_at` (코드 버전 무관) |
| latestStatus | 현재 함수의 유효 run 중 최신 run의 status. 없으면 NULL* |
| passedCount / totalCount | 위 run 값. 없으면 0 / 0* |
| lastPassedAt | 현재 함수의 **유효한 통과 run** 중 `created_at >= function_started_at`인 최신 시각. 통과 후 코드가 바뀌면 NULL* (B의 DECISIONS §7 전제) |
| consecutiveFailures | 마지막 통과(또는 `function_started_at`) 이후 현재 함수의 비통과(`stale_on_arrival=false`) run 수 |

## 6. 학습 단계별 데이터 저장 흐름

| 단계 / API | 저장 |
|---|---|
| `POST /rooms`, `/rooms/join` | `pairs`(빈 `pair_no`, `room_code`), `students`, `auth_sessions`, 이벤트. 3번째 입장은 `UNIQUE(pair_id, slot)` + 락으로 거절 |
| `PUT /design` | `design_functions` 2행 upsert. 완료 시 같은 트랜잭션에서 `pairs`를 `implement / agePrice / leader=함수1 주도자 / function_started_at=now`로 변경 |
| `POST /start-code` | 현재 함수·주도자 확인 후 `code_versions` v1 (이미 있으면 409) |
| `PUT /code` | `baseVersion = head` 확인 후 v+1 append. 비주도자·설계 미완료는 403 |
| `POST /run` | A 실행(트랜잭션 밖) → `runs` + `run_failed_inputs` (`record_run`) |
| `POST /switch` | 함수 1의 유효한 통과 run 확인 → `weekendDiscount`, 함수 2 주도자, `function_started_at` 갱신 |
| `POST /merge` | `begin_merge`로 sourceVersions = 현재 head + 두 함수 유효 통과 확인, A의 `mergeFunctions` 결과를 `finalPrice` 버전(소스 FK 2개)으로 저장 → 통합 실행 → `complete_integration`이 통과 시 `evaluate`로 전환 |
| `POST /revise` | 통합 실패 상태 확인 후 선택 함수로 복귀, 원래 주도자 복원, `function_started_at` 갱신. 다른 함수 코드 유지 |
| `POST /hint` | 7장 |
| `POST /feedback` | `submit_feedback` RPC |
| `POST /performance` | `record_performance` RPC (evaluate, 유효한 finalPrice head) |
| `POST /wrapup` | `wrapup` RPC (`stage='evaluate'`에서만) |

모든 단계에서 이벤트를 같은 RPC 안에서 기록하고 `pairs.last_activity_at`을 갱신한다(stale run 제외).

### 6.1 학생별 활동 기록 (개인 평가용)
`finalPrice`에서 주도자를 구분하지 않아도 개인별 평가가 가능하도록 아래를 **필수 저장**한다. 학생 ID는 요청 본문·URL이 아니라 **인증 세션에서만** 결정한다.

| 활동 | 학생 ID 컬럼 | 활동 시각 | 관련 코드 버전 |
|---|---|---|---|
| 코드 실행 | `runs.actor_id` | `runs.created_at` | `runs.code_version` (+`function_id`) |
| AI 질문 요청 | `coach_requests.actor_id` | `requested_at` (응답은 `coach_results.created_at`) | `run_id → runs.code_version` |
| 피드백 제출 | `feedback.actor_id` | `feedback.created_at` | `coach_id → run_id → runs.code_version` |
| 성능 평가 실행 | `performance_results.actor_id` | `created_at` | `performance_results.code_version` |
| 코드 저장 | `code_versions.updated_by` | `created_at` | `code_version` |
| 전체 타임라인 | `learning_events.student_id` | `created_at` | `code_version` |

- **인증 → 학생 ID 흐름**: 인증 미들웨어가 `Authorization` 토큰 해시로 `auth_sessions`를 조회해 `req.auth = { role, studentId, pairId }`를 만든다. 핸들러는 요청 본문의 `studentId`/`actorId`/`pairId`를 **무시**(zod 스키마에서 제외)하고 `req.auth`의 값만 RPC 인자로 넘긴다. RPC는 `(pair_id, actor_id)`가 `students`에 존재하고 URL의 `pairId`와 같은지 다시 확인한다(composite FK가 마지막 방어).
- `finalPrice`에서는 짝의 두 학생이 모두 실행·질문·성능 평가를 할 수 있다(`forbidden`은 짝 소속 여부로만 판단). 누가 했는지는 위 컬럼으로 구분된다.
- 일시적 컬럼 중복 방지: 주도자 정보는 `design_functions.leader_id`(함수별 고정)에서 얻을 수 있으므로 활동 행에 주도자 여부를 복사하지 않는다.
- 교사용 학생별 요약은 읽기 전용 뷰/쿼리로 계산한다(구현 시 결정, 저장 안 함).

## 7. AI 모듈 연동 구조

```
POST /hint
 1) zod 입력 검증 → guess_normalized 계산
 2) reserve_coach_request (짝 락 안에서 canUseCoach 판단 전체를 재검증 + pending 예약)
 3) makeQuestion (트랜잭션 밖, 최대 3회 × 15초)
 4) complete_coach_request (짝 락, 재검증, 결과 저장) 또는 fail_coach_request
```

### 7.1 canUseCoach 판단의 단일화 (재검증)
- 판단 구현은 SQL 함수 `coach_eligibility(...)` **한 곳**에 둔다. TS `canUseCoach`는 이 함수를 호출하는 얇은 래퍼이고, `reserve_coach_request`는 **같은 함수를 짝 락 안에서** 다시 호출한다. TS와 SQL에 규칙이 중복되지 않는다.
- 락 안에서 확인하는 조건: 요청자가 짝 소속(`forbidden`), 설계 완료, `stage='implement'`, run의 함수 = 현재 함수, `run.code_version = head`, run이 그 함수의 최신 유효 run(`not_latest_run`), `run.status='failed'`, guess/reason 유효(공백 제거), hintType 유효, **이전에 제공된 질문의 피드백 제출 완료(7.8, 계약에 사유 없음 → R2)**, 마지막 `answered` 요청의 `guess_normalized`와 다름(`new_guess_required`), 진행 중 pending 없음(`request_in_progress`).
- 거절 사유 우선순위(제안*): forbidden → design_required → wrong_stage → not_current_function → stale_code → not_latest_run → run_not_failed → guess_required → reason_required → invalid_hint_type → **(feedback 미제출)** → new_guess_required → request_in_progress. 계약은 우선순위를 정의하지 않는다(M9).
- 같은 `request_id`가 이미 있으면 새로 만들지 않는다: `answered`이면 기존 결과 반환, `pending`이면 진행 중 응답, `unavailable`/`expired`이면 재시도 경로. 저장된 guess/hint/reason/run이 다른 값과 함께 재사용되면 409(`idempotency_mismatch`).

### 7.2 재시도와 늦은 응답 차단 (펜싱)
- 같은 `request_id`로 재시도하면 같은 행을 `pending`으로 되돌리고 `attempt_count + 1`, `lease_expires_at` 갱신. 새 번호가 이번 호출의 토큰이다.
- `complete_coach_request(coach_id, attempt, ...)`는 `status='pending' AND attempt_count = attempt AND lease_expires_at > clock_timestamp()`일 때만 결과를 저장한다. 이전 시도의 늦은 응답은 조건 불일치로 **저장하지 않고 폐기**한다.

### 7.3 응답 도착 전 코드 변경 (stale)
`complete_coach_request`가 락 안에서 `run.code_version = head`, `stage='implement'`, 현재 함수가 그대로인지 재검증한다. 아니면 `status='stale'`로 기록하고 질문은 **저장·표시하지 않으며** 추측을 소비하지 않는다*.

### 7.4 만료와 복구
- lease는 B의 최악 호출 시간(3회 × 15초 = 45초) + 여유 = 약 60초*.
- 서버가 비정상 종료되어 `pending`이 남으면, 다음 `reserve_coach_request`/`coach_eligibility` 시 **지연 만료**(`status='expired'`, `completed_at` 기록)로 처리한다. 최대 약 60초간 같은 짝은 `request_in_progress`. 별도 스케줄러는 필요 없다.
- `expired`/`unavailable`은 추측을 소비하지 않으며 같은 `request_id` 또는 같은 추측으로 재요청할 수 있다. 만료 후 도착한 늦은 응답은 7.2에 의해 폐기된다.

### 7.5 오류 매핑과 추측 소비
| B 결과 | status | 추측 소비 |
|---|---|---|
| 질문 반환(`fallback` 포함) | answered | 소비 |
| `AiUnavailableError` | unavailable (`error_kind` = reason) | 미소비, 재시도 가능 |
| `LlmConfigError`, 기타 예외 | failed (`config`/`internal`) | 미소비, 학생에게는 안전한 500 안내 |
| 응답 폐기 | stale | 미소비 |
추측 소비 = "해당 짝의 마지막 `answered` 요청"으로만 판단한다. 계약에 503이 없어 HTTP 상태는 합의가 필요하다(M9). 피드백 요구도 같은 기준이다: `coach_results`가 있는(=질문이 실제로 학생에게 제공된) 요청에만 생긴다. 따라서 `unavailable`·`failed`·`stale`·`expired`에는 피드백을 요구하지 않고, `fallback` 질문은 `answered`이므로 요구한다.

### 7.6 데이터 보호
- B 호출에는 `code`와 공개 실패 입력(`input`만)만 전달. `expected`, 자동 `actual`, 정답 코드, 학생 이름·세션 정보는 전달하지 않는다.
- **학생에게 반환·저장되는 질문**(`coach_results`)은 `MakeQuestionOutput`만. 필터 전 원문은 `coach_results`·`learning_events`·로그에 넣지 않는다. 원문은 **마스킹 후 `coach_attempts`에만** 저장한다(4.14). 프롬프트, API 오류 본문은 저장·로그하지 않는다.
- 교사 모니터링: `pair_progress_v` → `rankStuckPairs(summaries, nowIso)` → 반환 순서 그대로 `TeacherRoomItem[]`.

### 7.7 AI 활동 기록 ↔ 저장 위치 대응 (중복 저장 없음)
| 항목 | 저장 위치 |
|---|---|
| 학생 ID | `coach_requests.actor_id` (피드백은 `feedback.actor_id`) |
| guess / hintType / reason | `coach_requests.guess`·`hint_type`·`reason` (`guess_normalized`는 비교용 파생값으로 의도적 저장) |
| question / filtered / retries / fallback / durationMs | `coach_results` |
| 피드백 helpful / reason / verificationNote | `feedback` |
| 요청 시각 / 응답 시각 | `coach_requests.requested_at`·`completed_at` / `coach_results.created_at` |
| 내부 시도 기록 attempts | `coach_attempts` (마스킹 원문, violations, 폐기 사유) |
| pairId, runId, codeVersion, 실패 입력 | `coach_requests.run_id` → `runs` / `run_failed_inputs.input` |
| 오류 분류·재시도 가능 여부 | `coach_requests.status`, `error_kind` |
- 위 항목은 모두 저장 가능하다. `coach_results.created_at`과 `coach_requests.completed_at`은 같은 RPC에서 같은 값을 쓰므로 `completed_at`을 상태 전이 시각으로만 사용한다(필요 시 한쪽 제거 가능, 구현 시 결정).
- 단, `attempts`의 **시도별 소요 시간**은 B 인터페이스가 제공하지 않아 NULL로 둔다(B1).

### 7.8 피드백 제출 후 다음 AI 질문 허용 (피드백 필수 정책 · 합의 전 확정 아님)

**PR #3·계약 확인 결과**
- PR #3(`feature/ai`, **OPEN, 문서만**, `ai/UI_REQUIREMENTS.md` 1.7절)은 정반대로 적혀 있다: "평가는 필수가 아니다(다음 질문 요청을 막지 않는다). 막을지는 팀 합의 사항 (제안: 막지 않음)". 즉 **PR #3에는 "피드백 필수" 제안이 없다.** 이번 요청의 "필수" 방향은 PR #3 문구와 다르므로 B와 UI 문서의 수정이 필요하다(B3).
- 계약에는 `POST /feedback`(해당 짝만, coachId 기준)만 있고 선행 조건이 없다. `CoachRejectReason` 12종에 피드백 관련 사유가 없다. **짝 단위인지 개인 단위인지도 정의되어 있지 않다** → 팀 합의(M15).

**제안 규칙 (짝 단위)**
1. 해당 짝에 `coach_results`가 있고 `feedback`이 없는 질문이 하나라도 있으면 새 AI 요청을 거절한다.
2. 이유: 추측 소비·`request_in_progress`·진행 상태가 모두 짝 단위이고, 개인 단위로 하면 짝이 대신 요청해 우회할 수 있다. 피드백 제출자는 짝의 아무 학생이나 가능하며 `feedback.actor_id`로 기록한다(개인 평가는 6.1).
3. `validateFeedback`이 `valid=false`이면 저장하지 않으므로 규칙 1이 그대로 유지된다(차단 유지). 거절 횟수는 `feedback_rejected` 이벤트(본문 없음)로만 센다.
4. 정상 제출 시 `feedback` 행이 생겨 다음 요청이 허용된다. 질문당 1회는 PK로 보장한다.
5. **기존 `requestId` 재조회는 새 질문이 아니다**: `reserve_coach_request`는 `(pair_id, request_id)` 조회를 **먼저** 하고, 이미 `answered`이면 규칙 1을 평가하지 않은 채 저장된 결과를 반환한다.
6. 동시 요청 우회 방지: `reserve_coach_request`·`complete_coach_request`·`submit_feedback`이 모두 **같은 짝 락** 안에서 실행되고, 규칙 1은 락 안에서 `coach_eligibility`가 평가한다. pending 1개 부분 UNIQUE가 병렬 예약을 막는다. 질문 A가 answered가 되는 순간 이후의 예약은 피드백 없이는 모두 거절된다.
7. 피드백은 단계·현재 함수와 무관하게 제출 가능해야 한다(함수 전환 후에도 이전 질문의 피드백으로 잠금 해제).
8. 새 거절 사유가 필요하다: 이번에는 **`shared/types.ts`를 수정하지 않고** 11.2 R2로 요청한다. 계약이 확정되기 전의 임시 동작은 DB 함수가 내부 코드 `feedback_required`를 반환하고 서버는 구현을 보류한다(기존 사유에 끼워 넣지 않는다).

### 7.9 stale 응답과 내부 기록
- stale/`late_attempt` 응답은 `coach_results`를 만들지 않고 `coach_requests.status='stale'`(또는 fence 불일치 시 상태 불변)와 `coach_attempts`만 남긴다. 학생에게 반환하지 않고 추측·피드백 요구도 생기지 않는다.

## 8. RLS 및 DB 접근 권한

- 15개 테이블 모두 `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`를 **명시**한다(자동 RLS에 의존하지 않음). `anon`/`authenticated` 정책은 만들지 않는다(기본 거부).
- 각 객체(테이블·시퀀스·뷰·함수)에 `REVOKE ALL ... FROM PUBLIC, anon, authenticated`를 명시한다.
- Secret Key(`service_role`)는 RLS를 우회하므로 **Express의 권한 검사가 유일한 접근 통제**다: 모든 요청에서 세션 토큰 해시를 조회해 역할과 `pair_id`를 정하고, URL/본문의 `pairId`는 세션의 pair와 비교한다. 교사 API는 `role='teacher'`만 허용.
- **쓰기는 RPC로만(변경)**: `service_role`에 테이블 직접 INSERT/UPDATE/DELETE 권한을 주지 않고 `SELECT`만 준다. 모든 변경은 `SECURITY DEFINER`, `SET search_path = ''`, `EXECUTE`는 `service_role`에만 부여한 RPC가 수행한다. 이렇게 하면 "상태만 바뀌고 이벤트가 없는" 경로가 존재할 수 없다. (DEFINER 함수는 입력 검증을 함수 안에서 모두 해야 한다는 부담이 있다. 대안은 INVOKER + 테이블별 최소 권한이며 합의 시 선택 — M11)
- 불변 테이블(`code_versions`, `runs`, `run_failed_inputs`, `performance_results`, `coach_results`, `learning_events`)은 어떤 역할에도 UPDATE/DELETE를 부여하지 않는다(교사 초기화는 별도 RPC).
- 뷰는 `security_invoker = true`, `service_role`에만 SELECT.
- Data API 설정(Enable ON / 자동 노출 OFF / 자동 RLS ON)과 프로젝트 기본 권한(`ALTER DEFAULT PRIVILEGES`)은 변경하지 않는다. 객체별 REVOKE로 처리한다.
- 세션 토큰은 32바이트 난수 → 해시만 저장. 비밀번호는 솔트 포함 scrypt/argon2. 비밀값·토큰·URL은 로그 금지.
- 학생 추측과 `stdout`에는 실명이 들어갈 수 있으므로 시연은 가명만 사용하고 보존 기간을 합의한다(M12). 학생 입장 화면은 "실명 대신 별명을 입력해 주세요." 안내를 표시한다(2.1).
- **내부 AI 로그(`coach_attempts`)와 정답 정보(`run_failed_inputs.expected/actual`)**: 공개 응답 Repository와 코드 경로를 분리한다. 공개 Repository는 해당 테이블·컬럼을 select하지 않으며, 테스트가 공개 응답 JSON에 `expected`, `actual`, `raw`, `violations` 키가 없음을 확인한다. 학생 세션 토큰은 로그·응답 본문에 출력하지 않는다(발급 응답 1회만).

### 8.1 생성과 보안 설정의 원자적 적용 (일시 노출 방지)
- 마이그레이션 파일 하나 = `BEGIN; ... COMMIT;` 한 트랜잭션. SQL Editor에는 한 파일 전체를 한 번에 실행해 중간 실패 시 전부 롤백되게 한다.
- **각 파일은 자체 완결**: 테이블 생성 직후 같은 파일에서 `ENABLE ROW LEVEL SECURITY` + `REVOKE` + 필요한 `GRANT`까지 수행한다. "마지막에 보안 파일을 따로 적용"하는 방식은 쓰지 않는다. 어느 시점에 중단돼도 보호 없는 테이블이 남지 않는다.
- 적용 후 **읽기 전용 검증 SQL**로 확인한다: `pg_class.relrowsecurity = true`, `has_table_privilege('anon'/'authenticated', 테이블, ...) = false`, `has_function_privilege(...)` 확인, 정책 0개 확인.

## 9. 트랜잭션·RPC 설계와 동시성

PostgREST는 요청당 단일 문장이므로 여러 테이블을 바꾸는 작업은 RPC가 필요하다. 아래 RPC는 모두 `SELECT ... FROM pairs WHERE pair_id = $1 FOR UPDATE`로 시작하고, 락 순서는 `pairs` → 하위 테이블로 고정해 교착을 피한다.

| RPC | 동시성 문제 | 방지 |
|---|---|---|
| `create_room` | 12짝 초과, `room_code`/`pair_no` 충돌 | 빈 `pair_no` 선택 + UNIQUE 충돌 시 재시도, 실패 시 409 |
| `join_room` | 같은 방 동시 입장 | 짝 락, 빈 slot 선택(또는 지정 slot 확인), `UNIQUE(pair_id, slot)`. 패자는 `room_full`/`slot_taken` 409 |
| `save_design` | 두 학생 동시 저장 | 락 안에서 upsert + 완료 판정 + 단계 전환 |
| `start_code`, `save_code` | 동시 수정 | `baseVersion = head` 비교 후 v+1. PK가 최종 방어 |
| `record_run` | 실행 중 코드 변경, 늦은 run | 5.2절 |
| `switch_role` | 중복 교대 | 락 안에서 현재 함수·유효 통과 run 재확인, 두 번째 요청은 409 |
| `begin_merge`, `complete_integration` | 병합 중 원본 수정 | sourceVersions = head 재확인, 통과 시에만 evaluate 전환 |
| `revise` | 복귀 중복 | stage·finalPrice 실패 상태 재확인 |
| `reserve/complete/fail/discard_coach_request` | AI 중복·늦은 응답·피드백 우회 | 7장. `discard`는 stale 응답을 `coach_attempts`에 기록 |
| `submit_feedback` | 중복 제출, 타 짝, 피드백 잠금 | PK, 요청자 짝 소속 확인, 짝 락 |
| `record_performance`, `wrapup` | 평가 단계 외, 오래된 코드 | stage·유효 head 확인 |
| `reset_class` | 리셋 중 진행되는 요청·입장·늦은 응답 | 10.2절 |
| `purge_coach_attempt_raw` | 보존 기간 삭제 | `raw_masked`를 NULL로, 락 불필요 |

### 9.3 활동 기록과 상태 변경의 원자성
- 모든 RPC는 상태 변경과 `learning_events` INSERT를 **같은 함수 본문**에서 수행한다. 서버 코드가 별도 호출로 이벤트를 쓰지 않는다.
- 8장의 "쓰기는 RPC로만" 정책이 우회 경로를 막는다.
- A/B 같은 외부 모듈 호출(수 초)은 절대 트랜잭션 안에서 하지 않는다. 호출 전후 두 RPC로 나누고 두 번째 RPC에서 상태를 재검증한다.

## 10. 추가 설계 검토 결과 요약

| # | 검토 항목 | 결론 | 반영 위치 |
|---|---|---|---|
| 1 | 학생 입장 방식 vs CONTRACT | `studentSlot` 필드가 계약에 없음. 옵션 1~3 제시, 합의 전 확정 아님 | 2.1 |
| 2 | pair_no ↔ pair_id | CHECK로 일치 강제, 생성 컬럼은 구현 시 검증 | 4.2 |
| 3 | 새 수업 시작 시 기록 보존 | 아래 10.1 | 10.1 |
| 4 | sourceVersions FK | 고정 값 컬럼 + 일반 composite FK 2개 + `num_nonnulls` CHECK로 가능 | 4.6 |
| 5 | 원본 변경 시 finalPrice 무효화 | head 비교로 파생(컬럼 없음), 이력 보존 | 5.1 |
| 6 | 늦은 run | `stale_on_arrival` + head 비교 | 5.2 |
| 7 | canUseCoach 재검증 | 단일 SQL 함수를 락 안에서 재실행 | 7.1 |
| 8 | 재시도 중 이전 응답 | `attempt_count` 펜싱 토큰 | 7.2 |
| 9 | 요청 만료 복구 | lease + 지연 만료, 재시도 가능 | 7.4 |
| 10 | CHECK의 NULL 처리 | 부록 A | 부록 A |
| 11 | 기록과 상태의 원자성 | RPC 안에서 함께 기록, 직접 쓰기 권한 제거 | 8, 9.3 |
| 12 | 생성 + RLS 원자 적용 | 파일 단위 자체 완결, 단일 트랜잭션, 사후 검증 SQL | 8.1 |
| 13 | 학생별 활동 기록 | runs·coach_requests·feedback·performance_results·learning_events에 `actor_id`, 값은 인증 세션에서만 결정 | 6.1 |
| 14 | 내부 AI 로그 | `coach_attempts`(서버 전용, 마스킹, 보존 14일*), filter 위반과 stale 구분 | 4.14 |
| 15 | 피드백 필수 정책 | 짝 단위 `feedback_required` 제안, PR #3은 "비필수" 제안이라 충돌 → 합의 필요 | 7.8, M15 |
| 16 | 수업 리셋 | 방식 A(삭제) 권장, `class_resets` 기록, 늦은 응답은 coach_id 미존재로 폐기 | 10.2 |

### 10.1 새 수업 시작 시 기존 기록 보존
문제: `pairId`는 전역 유일(`P01`~`P12`)이고 CONTRACT 예시 형식이라, 같은 값으로 이전 수업 기록을 남긴 채 새 수업을 만들 수 없다.

| 방안 | 내용 | 장단점 |
|---|---|---|
| **A (권장 · 해커톤 범위)** | 수업 종료 시 교사가 데이터를 JSON으로 내보낸 뒤 `end_class` RPC가 학습 데이터를 비움(`teachers` 유지) | 스키마 단순, 계약 호환. 내보내기 API는 계약에 없는 추가 기능 |
| B | `classes` 테이블 + `pairs.class_id`, `pair_id`를 `P03` 대신 수업별로 유일한 값으로 발급 | DB에 모두 보존. `pairId` 형식 변경(계약 예시 이탈)과 모든 CHECK 수정 필요 |
| C | 보존 안 함(초기화만) | 가장 단순. 발표 근거 데이터가 남지 않음 |

A를 기본안으로 하되, DB 안에 이전 수업 기록이 남아야 하면 B로 전환한다(`class_id` 추가는 이후 마이그레이션으로 가능하나 PK/FK 형식 변경 비용이 크므로 **첫 마이그레이션 전에 결정**하는 편이 안전하다). → M1.

### 10.2 교사 전용 수업 리셋 (`reset_class`) — 설계만, 실행하지 않음

목적: 해커톤 시연·리허설 후 같은 DB를 깨끗한 상태로 되돌린다. 교사 계정과 테이블 구조는 유지한다.

**방식 비교**
| 방식 | 내용 | 기록 보존 | 비용 |
|---|---|---|---|
| **A. 삭제형 초기화 (권장)** | `pairs`를 삭제(CASCADE로 학생·세션·설계·코드·실행·AI·활동 전부 삭제). 필요하면 사전에 서버 로컬 스크립트로 JSON 내보내기 | 내보낸 파일에만 | 가장 단순, 계약·`pairId` 형식 유지 |
| B. 수업 단위 분리 | `classes` 테이블 + `class_id` 추가, `pairId`를 수업별 유일값으로 발급 | DB에 모두 보존 | `pairId` 형식(`P01`) 변경, 모든 PK/FK/CHECK 변경 |
| C. 아카이브 테이블로 이동 | 리셋 시 `*_archive`로 복사 후 삭제 | DB 보존 | 테이블 2배, 복사 RPC 복잡 |
한 번에 한 수업·12짝이라는 합의와 계약의 `pairId` 형식을 고려해 **A를 권장**한다. 기록 보존이 필요하면 B이며 첫 마이그레이션 전에 결정해야 한다(M1).

**A의 절차 (`POST /teacher/reset` 같은 교사 전용 API — 계약에 없는 추가 API → R3, 구현 보류)**
1. **인증·권한**: 인증 미들웨어가 `role='teacher'` 세션과 `teachers.disabled_at IS NULL`을 확인. 학생 세션은 403.
2. **명시적 확인**: 요청 본문 `{confirm: "수업 초기화"}`(고정 문구*)가 정확히 일치해야 한다. 서버는 먼저 `dry_run`(삭제 대상 개수만 반환)을 제공하고 실제 삭제는 확인 문구가 있어야 한다.
3. **단일 트랜잭션 RPC** `reset_class(teacher_id, reason)`:
   - `pg_advisory_xact_lock(<class 키>)`를 얻는다. `create_room`/`join_room`도 같은 락을 먼저 얻으므로 리셋 중 입장이 끼어들 수 없다.
   - 모든 `pairs`를 `pair_no` 순으로 `FOR UPDATE`(교착 방지용 고정 순서).
   - 진행 중 `coach_requests`(`pending`) 개수를 센다(`pending_ai_cancelled`).
   - `DELETE FROM pairs` → CASCADE로 하위 데이터 전부 삭제. `students` 삭제로 **학생 세션(`auth_sessions`)도 함께 삭제**(무효화). 교사 세션과 `teachers`는 유지.
   - `coach_attempts`(내부 AI 로그)도 CASCADE로 삭제된다. 보존이 필요하면 리셋 전에 내보낸다(내부 원문이라 API로 내보내지 않음).
   - `class_resets`에 실행 기록(개수만) INSERT. 모두 같은 트랜잭션이라 중간 실패 시 전체 롤백.
4. **늦은 응답 차단**: 리셋 후 도착한 AI 응답은 `complete_coach_request`가 `coach_id`를 찾지 못하므로 저장하지 않는다(`coach_attempts`도 FK 위반이므로 저장 불가). 늦은 run·코드 저장도 `pairs` 부재로 404. `coach_id`/`run_id`는 UUID 기반이라 새 수업의 ID와 충돌하지 않는다.
5. **학생 영향**: 학생 토큰은 즉시 무효(401). 새로 입장하려면 새 짝을 만든다.
6. 외부 모듈(A 실행, B 호출)은 트랜잭션 밖이므로 리셋과 동시에 진행 중이어도 결과 저장 단계에서 버려진다.
- **자동 실행 금지**: 구현 후에도 시연용 명시 호출로만 동작하며 이번 단계에서는 실행하지 않았다.
- 구현 시 확인할 항목: ① 자기참조 FK(`code_versions`)와 composite FK가 있는 상태에서 `DELETE FROM pairs`의 CASCADE가 한 문장으로 제약 위반 없이 끝나는지(실제 PostgreSQL 검증 필요), ② `TRUNCATE ... CASCADE`는 권한·락이 강해 사용하지 않는다.

## 11. 팀 합의가 필요한 사항

### 11.1 합의 현황과 남은 항목
이미 합의됨(8개): 한 번에 한 수업·24명·12짝 / 교사 별도 로그인 / 학생 짝 코드+A/B+닉네임 / 세션 토큰 재접속 / `finalPrice` 주도자 없음 / AI 실패·stale 미차감 / 질문당 피드백 1회 / Node 24.x. 아래는 **그 합의의 세부 사항**과 아직 합의되지 않은 항목이다.

| ID | 항목 | 기본 제안 |
|---|---|---|
| M1 | 이전 수업 기록 보존 방법(10.1·10.2: 방식 A 내보내기 후 삭제 / B 수업 분리) | A |
| M2 | 교사 인증 세부(계정 생성 방식, 비밀번호 정책, 교사 조회 범위) | 사전 생성 교사 계정 |
| M3 | 토큰 분실 시 복구(교사가 세션 해제 API 필요 여부), A/B 슬롯 충돌 시 응답 | 복구는 교사 리셋 |
| M4 | 방 생성·입장 응답 구조, 세션 토큰 전달(헤더/쿠키)·만료 | 헤더 Bearer, 수업 종료 기준 |
| M5 | `lastPassedAt`/`latestStatus`/`passedCount`의 "현재 함수·유효 run" 정의 (5.3) | 5.3 그대로 |
| M6 | 통과 후 코드 변경 시 `ProgressSummary`와 `stuck` 해제 | 통과 후 수정 시 미통과로 복귀 |
| M7 | `finalPrice`·evaluate·wrapup의 `currentFunctionId` 값(`leaderId`는 NULL로 합의됨) | `finalPrice` 유지 |
| M8 | `PublicRunResult.errorMessage`가 A에서 이미 정제되는지 | 서버가 한 번 더 정제 |
| M9 | AI 실패 HTTP 상태(계약에 503 없음), 거절 사유 우선순위, 재시도 시 같은 `requestId` | 5.5·7.1 |
| M10 | 피드백 재제출 응답(409), 설계 문자열 길이 한도 | 409, 500자 |
| M11 | 마이그레이션 적용(SQL Editor, **미합의**), 쓰기 RPC DEFINER 방식 | 8·8.1 |
| M12 | 추측·stdout·내부 AI 원문 보존 기간(원문 14일*), 수업 후 삭제 | 4.14 |
| M13 | `HOST` 환경변수 이름, `package.json` engines 표기(24.x 자체는 합의) | 24.x |
| M14 | `finalPrice` 코드 버전의 `start_mode` 임시값 | agePrice 값 복사 |
| M15 | **피드백 필수 정책**: 짝 단위인지 개인 단위인지, 필수 여부(PR #3은 "비필수·막지 않음"을 제안) | 필수, 짝 단위, 짝의 아무 학생이나 제출 |
| M16 | 내부 AI 로그 저장 범위(통과한 stale 원문 포함), 마스킹 규칙, 접근 주체 | 4.14 |
| M17 | 교사 리셋 API 존재 여부, 확인 문구, 방식 A(삭제) | 10.2 |

### 11.2 공통 계약 변경 요청 (`shared/types.ts`·CONTRACT.md는 수정하지 않았다)
| ID | 요청 | 이유 |
|---|---|---|
| R1 | `CreateRoomRequest`/`JoinRoomRequest`에 선택 필드 `studentSlot?: StudentSlot` 추가, 슬롯 충돌 시 409(예: `slot_taken`), 통합본 C-01과의 불일치 해소 | A/B 선택이 합의되었으나 계약 요청 본문에 필드가 없음 |
| R2 | `COACH_REJECT_REASONS`에 `feedback_required` 추가(필수 정책 합의 시) + 우선순위 문서화 | 현재 12종에 피드백 미제출 사유가 없음 |
| R3 | 교사 로그인·수업 리셋·교사용 세션 해제 API와 응답 타입 정의 | 계약에 없음 |
| R4 | AI 실패 시 HTTP 상태(예: 503) 및 오류 코드 | 계약에 없음 |
이 요청들은 합의 후 계약 문서를 먼저 고친 다음 `shared/types.ts`를 바꾼다.

### 11.3 팀원 B에게 추가 요청할 사항 (B의 코드를 수정하지 않았다)
확인한 현재 상태: `ai/question/makeQuestion.ts`의 `makeQuestionDetailed()`는 `{ output, attempts }`를 반환하며 `attempts`는 `{ raw, violations }[]`(시도 순서, 최대 `AI_MAX_REGENERATIONS + 1`회)이다. 그러나 `ai/index.ts`는 `makeQuestion`만 내보내며 `makeQuestionDetailed`를 export하지 않는다.

| ID | 요청 | 이유 |
|---|---|---|
| B1 | `QuestionAttempt`에 시도별 `durationMs` 추가 | 현재 전체 `durationMs`만 있음 |
| B2 | `AiUnavailableError`가 재시도 중 발생해도 지금까지의 `attempts`를 오류 객체로 전달 | 현재는 중간 시도 원문이 소실됨 |
| B3 | `makeQuestionDetailed`와 `ViolationCode`/`QuestionAttempt` 타입을 `ai/index.ts`에서 export(깊은 import 방지) | C가 `ai/index.ts`로만 접근하기 위해 |
| B4 | `ai/UI_REQUIREMENTS.md` 1.7절을 합의 결과(필수 여부)에 맞게 수정 | PR #3은 "비필수"를 제안 |
임시 방편: 위 요청 전에는 `makeQuestion`만 사용하고 `coach_attempts` 기록 구현은 보류한다.

계약에 없어 임시로 둔 요소: `room_code`, `auth_sessions`, `learning_events.event_type`, `error_kind`, `stale_on_arrival`, `coach_attempts`, `class_resets`, 거절 사유 우선순위, 슬롯 선택 필드, 교사 API. 확정 시 `shared/`에 타입으로 올릴지 서버 내부 타입으로 둘지 함께 결정한다.

## 12. SQL 마이그레이션 구현 계획 (아직 구현하지 않음)

| 순서 | 파일(제안) | 내용 (각 파일에 자체 RLS/REVOKE 포함) |
|---|---|---|
| 1 | `0001_helpers` | `set_updated_at()` 등 |
| 2 | `0002_core` | teachers, pairs, students, auth_sessions, class_resets |
| 3 | `0003_design_code` | design_functions, code_versions (+소스 FK) |
| 4 | `0004_runs_perf` | runs, run_failed_inputs, performance_results |
| 5 | `0005_ai` | coach_requests, coach_results, feedback, coach_attempts |
| 6 | `0006_events` | learning_events |
| 7 | `0007_views` | code_heads_v, pair_progress_v |
| 8 | `0008_rpc` | RPC 전체(reset_class 포함) + EXECUTE 권한 |
| 9 | `verify.sql` | 읽기 전용 RLS·권한 점검 |

구현 전 선행: M1~M4, M7, M11, M15, R1~R3 처리. 구현 시 함께 작성: (a) 마이그레이션 SQL ↔ `shared/constants.ts` 일치 테스트, (b) Repository 매퍼 단위 테스트(DB 없이), (c) `maskInternalLog` 단위 테스트, (d) 공개 응답에 내부 키가 없는지 확인하는 테스트, (e) 로컬 PostgreSQL 또는 별도 테스트 프로젝트에서 제약조건·RPC·리셋 CASCADE 검증(일반 `npm test`는 실제 DB에 의존하지 않음).


## 부록 A. CHECK / 제약조건 NULL 체크리스트

1. CHECK는 결과가 **NULL(unknown)이면 통과**한다. CHECK에 쓰는 컬럼은 가능한 NOT NULL로 한다.
2. 조건부 규칙은 `NOT(조건) OR 결과`가 아니라, 항마다 `IS NULL` / `IS NOT NULL`을 명시한다. 예: `stage='design'` 규칙에서 `stage`가 NOT NULL이므로 안전하다.
3. `a AND b`에서 한 항이 NULL이고 다른 항이 true이면 결과가 NULL이 되어 통과한다 → NULL 가능 컬럼을 CHECK에 넣을 때는 `COALESCE`나 `IS [NOT] NULL`로 감싼다.
4. **복합 FK는 기본 MATCH SIMPLE**이라 컬럼 하나라도 NULL이면 검사를 건너뛴다. NULL 허용 복합 FK(`leader_id`, `source_*`)는 "전부 NULL 또는 전부 NOT NULL"을 `num_nonnulls` CHECK로 함께 강제한다.
5. UNIQUE는 NULL을 서로 다른 값으로 취급한다. UNIQUE 컬럼은 NOT NULL로 하거나 부분 UNIQUE 인덱스를 쓴다(`coach_requests`의 pending 인덱스는 `status` NOT NULL 조건이라 안전).
6. `jsonb_typeof(NULL)`은 NULL이므로 jsonb CHECK 컬럼은 NOT NULL.
7. 문자열 길이 CHECK는 `char_length(btrim(x)) BETWEEN a AND b` (NULL이면 통과하므로 NOT NULL 컬럼에만).
