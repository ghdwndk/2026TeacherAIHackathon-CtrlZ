# WorkStatus — 팀원 A(engine) 작업 현황

브랜치: `feature/engine` / 담당: `engine/` (Python 실행·자동 채점·함수 결합·성능 측정)
상세 사용법은 `engine/README.md`, 설계·계약 변경 요청은 `engine/docs/GENERIC_PROBLEM_DESIGN.md` 참고.

## 1. 지금까지 구현한 것

| 영역 | 내용 | 상태 |
| --- | --- | --- |
| Python 실행 | Pyodide 기반 격리 실행, print 수집, 함수 호출/반환, 문법·실행 오류·시간 초과 구분, 출력·코드 길이 제한, 실행 간 상태 독립 | 완료 |
| 티켓 문제(예시) | `getStarterCode`, `runTests`, `mergeFunctions`, `countVisitors`, `compareReferenceMethods` | 완료 (회귀 테스트용으로 유지) |
| 조건 검사 계측 | AST 기반 if/elif 평가 횟수 (else 제외, 단락 평가 유지) | 완료 |
| 범용 문제 | `validateProblemSpec`, `getProblemStarterCode`, `runProblemTests`, `mergeProblemFunctions` (임의 함수명·매개변수·자료형·동적 테스트) | 완료 (Python) |
| 다중 언어 | 언어 어댑터, `getSupportedLanguages()` | 구조 완료. **C는 미지원**(`runner_unavailable`) |
| 성능 측정 | `measurePerformance`: `conditionChecks`, `loopIterations`, `functionCalls`, `executionTimeMs` | 완료 (Python만) |

테스트: `npm test` → 11개 파일, 152개 통과. 모두 실제 엔진을 실행한다. 단, B/C 실모듈은 없어 **B·C 연동은 mock fixture로만 검증**했다(실통합 아님).

## 2. 팀원 B(AI 문제 생성)가 해야 할 일

- 교사 요청(언어·핵심 개념·요구사항)으로 `ProblemSpec`(학생 공개용)과 `ProblemGradingData`(비공개 테스트·expected·성능 데이터)를 분리해 생성.
- 성능 지표 후보와 성능 입력 데이터를 **기대값(expected)과 함께** 생성. AI가 추정한 성능 수치는 사용 금지.
- 생성물은 반드시 `validateProblemSpec()`을 통과시킨 뒤 서버로 전달(검증 실패 시 재생성/오류 처리).
- 테스트 케이스의 경계값 포함, 중복·모순 방지는 생성 단계에서도 신경 쓸 것(엔진이 모순을 검출하지만 정답의 정확성은 보장하지 못함).

## 3. 팀원 C(서버·화면)가 해야 할 일

- 교사 검토·승인 후 **승인된 명세와 테스트 데이터만** 엔진에 전달. 문제 ID·버전과 코드 버전 연결은 서버가 관리.
- `getSupportedLanguages()`로 미지원 언어·핵심 개념·성능 지표를 교사 화면에서 비활성화.
- 엔진 결과에서 `expected`/`actual`/비공개 채점 데이터를 학생 화면과 AI 코치에 **절대 전달하지 않기**(실패 입력만 노출, 직접 실행 출력은 별도 필드).
- 성능 결과 표시: `comparable`, `complete`, 지표별 `reason`, `null`(측정 불가)과 `0`(실측 0)을 구분. 지표를 하나의 점수로 합산하거나 다른 문제와 비교하지 말 것.
- `runId`, `pairId`, `codeVersion`, `createdAt` 등은 엔진이 만들지 않으므로 서버가 부여.
- 엔진 호출은 비동기(실행 환경 초기화 포함)임을 고려해 타임아웃·동시 실행 수를 서버에서 관리.

## 4. 공통 계약 변경 요청 (합의 필요, shared는 수정하지 않음)

`engine/docs/GENERIC_PROBLEM_DESIGN.md` 6~10장 참고. 요약:
- `PerformanceMetricId` 확장, `PerformanceSpec.metrics?`, 성능 입력 `expected`.
- `PerformanceRequest`/`PerformanceReport`, 공개 함수 `measurePerformance`.
- 범용 문제 타입(`ProblemSpec` 등)과 신규 공개 함수의 shared 승격.

## 5. 유의사항

- `executionTimeMs`는 환경에 따라 변하는 **참고 지표**이며 평가 근거로 쓰지 않는다.
- 계측 불가 문법(IfExp, 컴프리헨션, match, async, yield 등)은 해당 지표만 `null`로 반환. 모듈 최상위 코드와 lambda는 세지 않는다.
- 시간 초과·실행 오류 시 부분 결과를 주지 않는다(`complete:false`, 값 `null`).
- 오답 코드도 수치는 반환하지만 `comparable:false`이므로 효율 비교에 쓰지 말 것.
- C 언어와 메모리 지표는 미구현. 지원한다고 표시하지 말 것.
- 구조 검증은 정답의 정확성을 보장하지 않는다. **교사의 검토·승인이 필수**.
- Pyodide 자체는 완전한 보안 경계가 아니다. 서버는 별도 프로세스/자원 제한 아래에서 엔진을 호출하는 것을 권장.
- 기존 티켓 전용 함수는 팀 합의 전까지 삭제하지 않는다.

## 6. 실행 방법

```
npm install
npm test
```
