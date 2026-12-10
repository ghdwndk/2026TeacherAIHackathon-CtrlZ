# ai/ 결정 기록 (B 담당)

> 경로 기준: `shared/CONTRACT.md`, `.github/copilot-instructions.md`, `docs/CtrlZ_기능별_역할분배_통합본.md`.
> **팀 확인 필요** = CONTRACT와 다르거나(또는 CONTRACT에 정의가 없어 새로 정한 것이 C·다른 모듈에 영향을 주는) 항목. 확인 전에는 잠정 결정이다.
> 기술 스택: TypeScript, Node.js, Vitest (확정).

## 1. 공개 함수와 내부 보조 함수
- 공개 함수는 CONTRACT 6장 그대로 camelCase: `makeQuestion`, `validateFeedback`, `rankStuckPairs`.
- 내부 보조 함수 `validateQuestion`을 추가한다(질문 형식·내용 검사). 공개 계약에는 포함하지 않는다.

## 2. check 힌트의 문장 규칙
- `check`는 "질문 1문장 + 안내 1문장"까지 허용한다. `find`/`understand`는 질문 1문장만.
- 물음표는 응답 전체에서 정확히 1개이고, 질문 문장이 물음표로 끝나야 한다.
- `MAX_QUESTION_LENGTH`는 두 문장의 합산 길이에 적용한다.
- 안내 문장은 수정 지시나 결과 예고를 하지 않는다(CONTRACT 6장 "AI 질문 규칙"과 동일).

## 3. LLM 장애 처리 — **팀 확인 필요 (C)**
- LLM 통신 실패·시간 초과는 질문을 반환하지 않고 `AiUnavailableError`를 던진다. C가 이를 받아 "재시도 가능"으로 처리한다(추측을 소비하지 않음).
- 필터를 끝내 통과하지 못한 경우(최초 1회 + 재생성 `AI_MAX_REGENERATIONS`=2회 모두 위반)에만 검증된 fallback 질문을 반환한다(`fallback: true`).
- CONTRACT는 `makeQuestion`의 오류 경로를 정의하지 않았으므로 C가 예외 기반 처리를 수용해야 한다.

## 4. `filtered`
- 생성된 응답 중 하나라도 필터에 걸렸으면 `true`. (최종 질문이 fallback이어도 `true`)

## 5. `errorType`
- 정상 흐름(`run.status=failed`)에서는 항상 null. 값이 들어와도 프롬프트에 쓰지 않는다.
- `error`/`timeout`은 C의 `canUseCoach`가 거절하므로 B가 처리하지 않는다.

## 6. `validateFeedback` 반환
- validateFeedback 반환은 shared/types.ts의 FeedbackValidation({ valid, sanitized })을 따른다. 유효하지 않으면 sanitized=null. errors 필드는 두지 않는다.
- `reason`: 앞뒤 공백 제거 후 1~`MAX_REASON_LENGTH`자. `verificationNote`는 선택이며 값이 있으면 같은 규칙.

## 7. 현재 함수 통과 판정 — **팀 확인 필요 (C)**
- `lastPassedAt`이 null이 아니고 `functionStartedAt` 이후이면 현재 함수를 통과한 것으로 본다.
- 전제: `ProgressSummary.lastPassedAt`은 **현재 함수 기준**이어야 한다. CONTRACT 5장은 이를 명시하지 않았다.
- 참고: 통합본 B-06은 "마지막 통과 이후"를, CONTRACT는 "`now - functionStartedAt`"을 기준으로 적었다. 본 결정은 CONTRACT 기준을 따른다.
- 통합본 B-06과 CONTRACT가 다르면 CONTRACT를 따른다. 막힘 시간은 now - functionStartedAt.

## 8. `stuckSeconds` / `priorityRank`
- `stuckSeconds`: implement 단계에서 현재 함수 미통과이면 실제 경과 초(`now - functionStartedAt`), 그 외에는 0.
- `stuck`: 위 경과 초가 `STUCK_THRESHOLD_SECONDS`(300) 이상일 때 true.
- `priorityRank`: 모든 짝에 1부터 정렬 순서대로 부여한다.
- 정렬: `stuck=true` 우선 → 미통과 시간 내림차순 → 연속 실패 횟수 내림차순 → `pairId` 오름차순(CONTRACT 6장).

## 9. `functionStartedAt`이 null인 경우
- implement 단계인데 null이면 `stuck=false`, `reason="missing_function_started_at"`.

## 10. 정렬 책임 — **팀 확인 필요 (C)**
- 정렬은 B의 `rankStuckPairs`가 수행하고, C는 반환 순서를 그대로 적용한다(재정렬·재계산 금지).

## 11. `StuckResult.reason` 코드값 — **팀 확인 필요 (C, 화면)**
- `stuck_over_threshold`, `under_threshold`, `passed`, `not_implement_stage`, `missing_function_started_at`.
- 한국어 변환은 화면에서 한다. CONTRACT는 `reason:string`으로만 정의했으므로 C/프론트가 이 코드값을 알아야 한다.

## 12. shared 타입·상수 — **팀 확인 필요 (C)**
- shared 타입·상수는 C가 `chore/scaffold`에서 만든다.
- B는 `ai/` 안에 임시 타입·상수 파일을 만들지 않고, shared가 main에 합쳐진 뒤 import해서 쓴다. 그 전에는 B의 구현 착수가 막힌다.
- `package.json`, `tsconfig.json`, Vitest 설정도 같은 scaffold에 포함되는지 확인한다.

## 13. LLM 제공자와 환경변수 — **팀 확인 필요 (.env.example)**
- 제공자: Azure OpenAI 또는 OpenAI. (3단계 변경) 새 npm 패키지를 추가하지 않고 Node.js 내장 `fetch`로 Chat Completions API를 호출하는 어댑터 하나로 두 제공자를 지원한다. `openai` 패키지는 쓰지 않는다.
- OpenAI: `POST https://api.openai.com/v1/chat/completions`, `Authorization: Bearer AI_API_KEY`, 모델은 `AI_MODEL`.
- Azure(`AI_PROVIDER=azure`): `POST {AZURE_OPENAI_ENDPOINT}/openai/deployments/{AI_MODEL}/chat/completions?api-version={AZURE_OPENAI_API_VERSION}`, `api-key` 헤더. 배포 이름은 `AI_MODEL`.
- 환경 변수는 호출 시점에 읽고, 없으면 `LlmConfigError`. 키와 요청 원문은 로그에 남기지 않는다.
- 시간 제한: `AbortController`, 기본 `LLM_DEFAULT_TIMEOUT_MS = 15000`(ai/llm/client.ts). 통신 실패·시간 초과는 `AiUnavailableError`(ai/errors.ts).
- 환경변수: `AI_API_KEY`, `AI_MODEL`(CONTRACT 기본안) + Azure 사용 시 `AI_PROVIDER=azure`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION` 추가.
- CONTRACT 2장은 제공자와 모델을 미확정으로 적었고 Azure용 변수는 정의하지 않았다. `.env.example`(빈 예시)에 위 변수를 추가해야 하며, 누가 추가하는지 확인한다.

## 14. AI 평가 결과
- 경로: `ai/eval/results/YYYY-MM-DD.md`.
- 실제 API 평가는 하루 최대 2회. 결과에 API 호출 횟수와 모델 이름을 기록한다.
- mock 평가 결과를 실제 AI 품질로 표시하지 않는다.

## 15. 5·6단계 구현 해석
- 현재 함수 통과: `lastPassedAt >= functionStartedAt`(같은 시각 포함)이면 통과.
- `verificationNote` 최대 길이는 `MAX_REASON_LENGTH`를 쓴다(별도 상수 없음).
- `rankStuckPairs`의 `now`가 유효한 ISO 시각이 아니면 `RangeError`를 던진다(서버 입력 오류로 간주).
- `functionStartedAt`이 파싱 불가 문자열이면 `missing_function_started_at`으로 처리한다.
- 시작 시각이 `now`보다 미래이면 `stuckSeconds=0`.
- 4단계(의미 검증)는 7단계 실제 API 품질 측정 후 필요 여부를 결정한다. 7단계는 AI 제공자·키 확정 후 진행한다.

## 아직 정해지지 않은 항목
- 평가 결과 문서의 세부 형식(표 구성)과 대회 규칙(사전 개발·AI 도구 허용 범위)은 답변이 없어 미정이다.
