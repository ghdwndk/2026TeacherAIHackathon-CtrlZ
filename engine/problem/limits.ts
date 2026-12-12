// 범용 문제 검증 한도(엔진 로컬 제안값). shared 상수로 합의되면 교체한다.
// 시간·코드·출력 길이 제한은 shared/constants의 값을 그대로 사용한다.

export const PROBLEM_MAX_TESTS_PER_FUNCTION = 50;
export const PROBLEM_RECOMMENDED_MIN_TESTS = 4;
export const PROBLEM_MAX_PARAMETERS = 5;
export const PROBLEM_MAX_TEST_ARRAY_LENGTH = 100;
export const PROBLEM_MAX_STRING_LENGTH = 100; // 런타임 문자열 반환 보존 한도(200) 이내
export const PROBLEM_MAX_PERFORMANCE_SAMPLES = 1000;
export const PROBLEM_MAX_TITLE_LENGTH = 100;
export const PROBLEM_MAX_TEXT_LENGTH = 2000;
export const PROBLEM_MAX_LIST_ITEMS = 10;
export const PROBLEM_MAX_ID_LENGTH = 64;
export const PROBLEM_MAX_GRADING_BYTES = 262144;
