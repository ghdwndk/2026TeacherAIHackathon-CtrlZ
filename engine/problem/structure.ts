// 범용 문제 명세·채점 데이터의 구조 검증(동기, 코드 실행 없음).
// 통과(valid)해도 문제 의미나 expected의 정확성은 보증되지 않으며 교사 검토가 필요하다.

import { isLanguageExecutable, unsupportedConcepts } from './language-capabilities';
import {
  PROBLEM_MAX_GRADING_BYTES,
  PROBLEM_MAX_ID_LENGTH,
  PROBLEM_MAX_LIST_ITEMS,
  PROBLEM_MAX_PARAMETERS,
  PROBLEM_MAX_PERFORMANCE_SAMPLES,
  PROBLEM_MAX_STRING_LENGTH,
  PROBLEM_MAX_TESTS_PER_FUNCTION,
  PROBLEM_MAX_TEST_ARRAY_LENGTH,
  PROBLEM_MAX_TEXT_LENGTH,
  PROBLEM_MAX_TITLE_LENGTH,
  PROBLEM_RECOMMENDED_MIN_TESTS,
} from './limits';
import type {
  ProblemFunctionRole,
  ProblemFunctionSpec,
  ProblemGradingData,
  ProblemSpec,
  ProblemValidationIssue,
  ProblemValueType,
} from './types';
import {
  PERFORMANCE_METRIC_IDS,
  PROBLEM_CONCEPTS,
  PROBLEM_FUNCTION_ROLES,
  PROBLEM_LANGUAGES,
  PROBLEM_VALUE_TYPES,
} from './types';

const IDENTIFIER = /^[a-z][A-Za-z0-9]{0,31}$/;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

// 함수·매개변수 이름으로 쓸 수 없는 Python 예약어와 학생 코드가 가리면 안 되는 내장 이름.
const PYTHON_KEYWORDS = new Set([
  'false', 'none', 'true', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def',
  'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is',
  'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield',
  'match', 'case', 'type',
]);
const PYTHON_BUILTINS = new Set([
  'abs', 'all', 'any', 'bool', 'chr', 'dict', 'divmod', 'enumerate', 'filter', 'float', 'format', 'int',
  'isinstance', 'len', 'list', 'map', 'max', 'min', 'next', 'ord', 'pow', 'print', 'range', 'repr',
  'reversed', 'round', 'set', 'sorted', 'str', 'sum', 'tuple', 'zip', 'math', 'object', 'input',
  'open', 'eval', 'exec', 'compile', 'getattr', 'setattr', 'globals', 'locals', 'vars', 'dir', 'id',
  'iter', 'hash', 'bytes', 'callable', 'super', 'property', 'slice', 'frozenset',
]);

export function isReservedIdentifier(name: string): boolean {
  const lower = name.toLowerCase();
  return PYTHON_KEYWORDS.has(lower) || PYTHON_BUILTINS.has(name) || name.startsWith('__ctrlz');
}

export function isNonEmptyString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

/** 값이 선언된 유형으로 안전하게 실행·직렬화·비교될 수 있는지 확인한다. 문제가 없으면 null. */
export function checkValueType(type: ProblemValueType, value: unknown): string | null {
  switch (type) {
    case 'int':
      return typeof value === 'number' && Number.isSafeInteger(value) ? null : '정수(int)여야 합니다.';
    case 'float':
      return typeof value === 'number' && Number.isFinite(value) ? null : '유한한 실수(float)여야 합니다.';
    case 'bool':
      return typeof value === 'boolean' ? null : '참/거짓(bool)이어야 합니다.';
    case 'string':
      return typeof value === 'string' && value.length <= PROBLEM_MAX_STRING_LENGTH
        ? null
        : `문자열(string)이어야 하며 ${PROBLEM_MAX_STRING_LENGTH}자 이하여야 합니다.`;
    case 'intArray':
      return Array.isArray(value) &&
        value.length <= PROBLEM_MAX_TEST_ARRAY_LENGTH &&
        value.every((item) => typeof item === 'number' && Number.isSafeInteger(item))
        ? null
        : `정수 리스트(intArray)여야 하며 ${PROBLEM_MAX_TEST_ARRAY_LENGTH}개 이하여야 합니다.`;
    default:
      return '지원하지 않는 자료형입니다.';
  }
}

export function findFunction(spec: ProblemSpec, role: ProblemFunctionRole): ProblemFunctionSpec | undefined {
  return spec.functions.find((fn) => fn.role === role);
}

export function findFunctionById(spec: ProblemSpec, functionId: string): ProblemFunctionSpec | undefined {
  return spec.functions.find((fn) => fn.functionId === functionId);
}

export function structureErrors(issues: ProblemValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkSpecFields(spec: ProblemSpec, add: Adder): void {
  if (!isNonEmptyString(spec.problemId, PROBLEM_MAX_ID_LENGTH) || !SAFE_ID.test(spec.problemId)) {
    add('error', 'invalid_problem_id', 'problemId', '문제 ID 형식이 올바르지 않습니다.');
  }
  if (!Number.isSafeInteger(spec.problemVersion) || spec.problemVersion < 1) {
    add('error', 'invalid_problem_version', 'problemVersion', '문제 버전은 1 이상의 정수여야 합니다.');
  }
  if (!isNonEmptyString(spec.title, PROBLEM_MAX_TITLE_LENGTH)) {
    add('error', 'invalid_title', 'title', `문제 제목은 1~${PROBLEM_MAX_TITLE_LENGTH}자여야 합니다.`);
  }
  if (!isNonEmptyString(spec.description, PROBLEM_MAX_TEXT_LENGTH)) {
    add('error', 'invalid_description', 'description', `문제 설명은 1~${PROBLEM_MAX_TEXT_LENGTH}자여야 합니다.`);
  }
  if (!PROBLEM_LANGUAGES.includes(spec.language)) {
    add('error', 'invalid_language', 'language', '알 수 없는 프로그래밍 언어입니다.');
  } else if (!isLanguageExecutable(spec.language)) {
    add('error', 'unsupported_language', 'language', '이 언어는 아직 안전하게 실행할 수 없어 지원하지 않습니다.');
  }
  if (isLanguageExecutable(spec.language) && Array.isArray(spec.concepts)) {
    const unsupported = unsupportedConcepts(spec.language, spec.concepts.filter((c) => PROBLEM_CONCEPTS.includes(c)));
    if (unsupported.length > 0) {
      add('error', 'unsupported_concept', 'concepts', '선택한 언어에서 지원하지 않는 핵심 개념이 있습니다: ' + unsupported.join(', '));
    }
  }
  const conceptsOk =
    Array.isArray(spec.concepts) &&
    spec.concepts.length > 0 &&
    spec.concepts.every((c) => PROBLEM_CONCEPTS.includes(c)) &&
    new Set(spec.concepts).size === spec.concepts.length;
  if (!conceptsOk) {
    add('error', 'invalid_concepts', 'concepts', '핵심 개념은 허용된 값을 중복 없이 1개 이상 선택해야 합니다.');
  }
  for (const key of ['learningObjectives', 'constraints'] as const) {
    const list = spec[key];
    const min = key === 'learningObjectives' ? 1 : 0;
    const ok =
      Array.isArray(list) &&
      list.length >= min &&
      list.length <= PROBLEM_MAX_LIST_ITEMS &&
      list.every((item) => isNonEmptyString(item, PROBLEM_MAX_TEXT_LENGTH));
    if (!ok) add('error', `invalid_${key}`, key, `${key} 항목 수나 길이가 올바르지 않습니다.`);
  }
}

function checkFunctions(spec: ProblemSpec, add: Adder): boolean {
  if (!Array.isArray(spec.functions) || spec.functions.length !== 3) {
    add('error', 'invalid_function_set', 'functions', '함수 명세는 first, second, integration 3개여야 합니다.');
    return false;
  }
  let shapeOk = true;
  const roles = spec.functions.map((fn) => fn?.role);
  if (!PROBLEM_FUNCTION_ROLES.every((role) => roles.filter((r) => r === role).length === 1)) {
    add('error', 'invalid_function_roles', 'functions', '역할(first, second, integration)이 각각 1개씩 있어야 합니다.');
    shapeOk = false;
  }

  const ids = new Set<string>();
  const names = new Set<string>();
  spec.functions.forEach((fn, i) => {
    const path = `functions[${i}]`;
    if (!isRecord(fn)) {
      add('error', 'invalid_function', path, '함수 명세 형식이 올바르지 않습니다.');
      shapeOk = false;
      return;
    }
    if (typeof fn.functionId !== 'string' || !IDENTIFIER.test(fn.functionId)) {
      add('error', 'invalid_function_id', `${path}.functionId`, '함수 ID는 영문 소문자로 시작하는 영숫자여야 합니다.');
      shapeOk = false;
    } else if (ids.has(fn.functionId)) {
      add('error', 'duplicate_function_id', `${path}.functionId`, '함수 ID가 중복되었습니다.');
      shapeOk = false;
    } else {
      ids.add(fn.functionId);
    }
    if (typeof fn.functionName !== 'string' || !IDENTIFIER.test(fn.functionName)) {
      add('error', 'invalid_function_name', `${path}.functionName`, '함수 이름은 영문 소문자로 시작하는 영숫자(32자 이하)여야 합니다.');
      shapeOk = false;
    } else if (isReservedIdentifier(fn.functionName)) {
      add('error', 'reserved_identifier', `${path}.functionName`, '예약어나 내장 이름은 함수 이름으로 쓸 수 없습니다.');
      shapeOk = false;
    } else if (names.has(fn.functionName)) {
      add('error', 'duplicate_function_name', `${path}.functionName`, '함수 이름이 중복되었습니다.');
      shapeOk = false;
    } else {
      names.add(fn.functionName);
    }
    if (!PROBLEM_VALUE_TYPES.includes(fn.returnType)) {
      add('error', 'invalid_return_type', `${path}.returnType`, '반환 자료형이 올바르지 않습니다.');
      shapeOk = false;
    }
    if (!isNonEmptyString(fn.description, PROBLEM_MAX_TEXT_LENGTH)) {
      add('error', 'invalid_function_description', `${path}.description`, '함수 설명이 필요합니다.');
    }
    if (fn.floatTolerance !== undefined) {
      const ok =
        fn.returnType === 'float' &&
        typeof fn.floatTolerance === 'number' &&
        Number.isFinite(fn.floatTolerance) &&
        fn.floatTolerance >= 0;
      if (!ok) {
        add('error', 'invalid_float_tolerance', `${path}.floatTolerance`, '허용오차는 반환 자료형이 float일 때만 0 이상의 유한한 수로 지정할 수 있습니다.');
      }
    }
    if (
      !Array.isArray(fn.parameters) ||
      fn.parameters.length < 1 ||
      fn.parameters.length > PROBLEM_MAX_PARAMETERS
    ) {
      add('error', 'invalid_parameter_count', `${path}.parameters`, `매개변수는 1~${PROBLEM_MAX_PARAMETERS}개여야 합니다.`);
      shapeOk = false;
      return;
    }
    const seen = new Set<string>();
    fn.parameters.forEach((param, j) => {
      const ppath = `${path}.parameters[${j}]`;
      if (!isRecord(param) || typeof param.name !== 'string' || !IDENTIFIER.test(param.name)) {
        add('error', 'invalid_parameter_name', ppath, '매개변수 이름은 영문 소문자로 시작하는 영숫자여야 합니다.');
        shapeOk = false;
        return;
      }
      if (isReservedIdentifier(param.name)) {
        add('error', 'reserved_identifier', ppath, '예약어나 내장 이름은 매개변수 이름으로 쓸 수 없습니다.');
        shapeOk = false;
      }
      if (seen.has(param.name)) {
        add('error', 'duplicate_parameter_name', ppath, '매개변수 이름이 중복되었습니다.');
        shapeOk = false;
      }
      seen.add(param.name);
      if (!PROBLEM_VALUE_TYPES.includes(param.type)) {
        add('error', 'invalid_parameter_type', ppath, '매개변수 자료형이 올바르지 않습니다.');
        shapeOk = false;
      }
    });
  });

  // 매개변수가 함수 이름을 가리면 통합 래퍼 호출이 깨질 수 있어 금지한다.
  if (shapeOk) {
    for (const fn of spec.functions) {
      if (fn.parameters.some((p) => names.has(p.name))) {
        add('error', 'identifier_collision', `functions.${fn.functionId}`, '매개변수 이름이 함수 이름과 같을 수 없습니다.');
        shapeOk = false;
      }
    }
  }
  return shapeOk;
}

function checkIntegration(spec: ProblemSpec, add: Adder): void {
  const first = findFunction(spec, 'first');
  const second = findFunction(spec, 'second');
  const integration = findFunction(spec, 'integration');
  const link = spec.integration;
  if (!first || !second || !integration) return;
  if (!isRecord(link) || link.kind !== 'chain') {
    add('error', 'unsupported_integration', 'integration', '지원하지 않는 함수 연결 방식입니다. 현재는 chain(first → second)만 지원합니다.');
    return;
  }
  const paramType = new Map(integration.parameters.map((p) => [p.name, p.type]));
  if (!Array.isArray(link.firstArgs) || link.firstArgs.length !== first.parameters.length) {
    add('error', 'invalid_integration_first_args', 'integration.firstArgs', 'first 함수에 넘길 인자 수가 매개변수 수와 같아야 합니다.');
  } else {
    link.firstArgs.forEach((name, i) => {
      if (paramType.get(name) !== first.parameters[i]!.type) {
        add('error', 'integration_type_mismatch', `integration.firstArgs[${i}]`, '통합 함수 매개변수가 없거나 first 함수의 자료형과 맞지 않습니다.');
      }
    });
  }
  let usesFirst = false;
  if (!Array.isArray(link.secondArgs) || link.secondArgs.length !== second.parameters.length) {
    add('error', 'invalid_integration_second_args', 'integration.secondArgs', 'second 함수에 넘길 인자 수가 매개변수 수와 같아야 합니다.');
  } else {
    link.secondArgs.forEach((arg, i) => {
      const expected = second.parameters[i]!.type;
      const path = `integration.secondArgs[${i}]`;
      if (isRecord(arg) && arg.from === 'firstResult') {
        usesFirst = true;
        if (first.returnType !== expected) {
          add('error', 'integration_type_mismatch', path, 'first의 반환 자료형이 second 매개변수와 맞지 않습니다.');
        }
      } else if (isRecord(arg) && arg.from === 'param' && typeof arg.name === 'string') {
        if (paramType.get(arg.name) !== expected) {
          add('error', 'integration_type_mismatch', path, '통합 함수 매개변수가 없거나 자료형이 맞지 않습니다.');
        }
      } else {
        add('error', 'invalid_integration_second_args', path, '허용되지 않은 연결 인자입니다.');
      }
    });
    if (!usesFirst) {
      add('error', 'integration_unused_first_result', 'integration.secondArgs', 'second 함수는 first 함수의 반환값을 사용해야 합니다.');
    }
  }
  if (integration.returnType !== second.returnType) {
    add('error', 'integration_type_mismatch', 'integration', '통합 함수의 반환 자료형은 second 함수와 같아야 합니다.');
  }
}

function checkExamples(spec: ProblemSpec, add: Adder): void {
  if (!Array.isArray(spec.examples) || spec.examples.length > PROBLEM_MAX_LIST_ITEMS) {
    add('error', 'invalid_examples', 'examples', '예제 개수가 올바르지 않습니다.');
    return;
  }
  spec.examples.forEach((ex, i) => {
    const fn = isRecord(ex) ? findFunctionById(spec, String(ex.functionId)) : undefined;
    const path = `examples[${i}]`;
    if (!fn || !Array.isArray(ex.input) || ex.input.length !== fn.parameters.length) {
      add('error', 'invalid_example', path, '예제의 함수 또는 입력 개수가 올바르지 않습니다.');
      return;
    }
    const bad =
      ex.input.some((v, j) => checkValueType(fn.parameters[j]!.type, v) !== null) ||
      checkValueType(fn.returnType, ex.output) !== null;
    if (bad) add('error', 'invalid_example', path, '예제 값의 자료형이 함수 명세와 맞지 않습니다.');
  });
}

function checkPerformance(spec: ProblemSpec, grading: ProblemGradingData, add: Adder): void {
  const perf = spec.performanceSpec;
  if (perf === null) return;
  if (!isRecord(perf) || !PERFORMANCE_METRIC_IDS.includes(perf.metric)) {
    add('error', 'invalid_performance_spec', 'performanceSpec', '성능 측정 지표가 올바르지 않습니다.');
    return;
  }
  const fn = findFunctionById(spec, perf.functionId);
  if (!fn) {
    add('error', 'invalid_performance_spec', 'performanceSpec.functionId', '성능 측정 대상 함수가 없습니다.');
    return;
  }
  if (perf.metrics !== undefined && (!Array.isArray(perf.metrics) || perf.metrics.some((m) => !PERFORMANCE_METRIC_IDS.includes(m)))) {
    add('error', 'invalid_performance_spec', 'performanceSpec.metrics', '추가 성능 지표가 올바르지 않습니다.');
    return;
  }
  const data = (grading.performanceData ?? []).find(
    (d) => d.datasetId === perf.datasetId && d.functionId === perf.functionId,
  );
  if (!data) {
    add('error', 'missing_performance_dataset', 'performanceSpec.datasetId', '성능 측정용 데이터셋이 없습니다.');
    return;
  }
  const size = data.inputs?.length;
  if (
    !Array.isArray(data.inputs) ||
    size === 0 ||
    size > PROBLEM_MAX_PERFORMANCE_SAMPLES ||
    perf.datasetSize !== size
  ) {
    add('error', 'invalid_performance_dataset', 'performanceSpec.datasetSize', `데이터셋 크기가 올바르지 않습니다(1~${PROBLEM_MAX_PERFORMANCE_SAMPLES}, datasetSize와 일치).`);
    return;
  }
  const bad = data.inputs.some(
    (input) =>
      !Array.isArray(input) ||
      input.length !== fn.parameters.length ||
      input.some((v, j) => checkValueType(fn.parameters[j]!.type, v) !== null),
  );
  if (bad) add('error', 'invalid_performance_dataset', 'performanceData', '데이터셋 입력의 개수나 자료형이 맞지 않습니다.');
  if (data.expected !== undefined) {
    const badExpected =
      !Array.isArray(data.expected) ||
      data.expected.length !== size ||
      data.expected.some((v) => checkValueType(fn.returnType, v) !== null);
    if (badExpected) add('error', 'invalid_performance_dataset', 'performanceData.expected', '데이터셋 기대값의 개수나 자료형이 맞지 않습니다.');
  }
}

function checkTests(spec: ProblemSpec, grading: ProblemGradingData, add: Adder): void {
  const tests = grading.tests;
  if (!Array.isArray(tests)) {
    add('error', 'invalid_tests', 'tests', '테스트 목록이 올바르지 않습니다.');
    return;
  }
  if (grading.problemId !== spec.problemId || grading.problemVersion !== spec.problemVersion) {
    add('error', 'grading_spec_mismatch', 'problemId', '채점 데이터의 문제 ID·버전이 문제 명세와 다릅니다.');
  }
  const byFunction = new Map<string, number>();
  const testIds = new Set<string>();
  const seen = new Map<string, { expected: string; index: number }>();

  tests.forEach((test, i) => {
    const path = `tests[${i}]`;
    if (!isRecord(test)) {
      add('error', 'invalid_test', path, '테스트 형식이 올바르지 않습니다.');
      return;
    }
    if (!isNonEmptyString(test.testId, PROBLEM_MAX_ID_LENGTH) || testIds.has(test.testId)) {
      add('error', 'invalid_test_id', path, '테스트 ID가 없거나 중복되었습니다.');
    } else {
      testIds.add(test.testId);
    }
    const fn = findFunctionById(spec, String(test.functionId));
    if (!fn) {
      add('error', 'unknown_test_function', path, '테스트의 함수 ID가 문제 명세에 없습니다.');
      return;
    }
    byFunction.set(fn.functionId, (byFunction.get(fn.functionId) ?? 0) + 1);
    if (!Array.isArray(test.input) || test.input.length !== fn.parameters.length) {
      add('error', 'test_input_count_mismatch', path, '테스트 입력 개수가 함수 매개변수 개수와 다릅니다.');
      return;
    }
    const inputBad = test.input.some((v, j) => checkValueType(fn.parameters[j]!.type, v) !== null);
    if (inputBad) {
      add('error', 'test_type_mismatch', path, '테스트 입력의 자료형이 매개변수 명세와 다릅니다.');
      return;
    }
    if (checkValueType(fn.returnType, test.expected) !== null) {
      add('error', 'expected_type_mismatch', path, '기대값의 자료형이 반환 자료형과 다릅니다.');
      return;
    }
    const key = `${fn.functionId}:${JSON.stringify(test.input)}`;
    const expected = JSON.stringify(test.expected);
    const prior = seen.get(key);
    if (!prior) {
      seen.set(key, { expected, index: i });
    } else if (prior.expected !== expected) {
      add('error', 'conflicting_tests', path, `같은 입력에 서로 다른 기대값이 있습니다(tests[${prior.index}]와 모순).`);
    } else {
      add('warning', 'duplicate_test', path, `tests[${prior.index}]와 동일한 테스트입니다.`);
    }
  });

  for (const fn of spec.functions) {
    const count = byFunction.get(fn.functionId) ?? 0;
    const path = `tests(${fn.functionId})`;
    if (count === 0) {
      add('error', 'missing_tests', path, '이 함수의 채점 테스트가 없습니다.');
    } else if (count > PROBLEM_MAX_TESTS_PER_FUNCTION) {
      add('error', 'too_many_tests', path, `함수당 테스트는 ${PROBLEM_MAX_TESTS_PER_FUNCTION}개 이하여야 합니다.`);
    } else if (count < PROBLEM_RECOMMENDED_MIN_TESTS) {
      add('warning', 'few_tests', path, `테스트가 ${PROBLEM_RECOMMENDED_MIN_TESTS}개보다 적습니다.`);
    }
    const needsBoundary =
      spec.concepts?.includes('conditionals') && fn.role !== 'integration' && count > 0;
    const hasBoundary = tests.some(
      (t) => isRecord(t) && t.functionId === fn.functionId && Array.isArray(t.tags) && t.tags.includes('boundary'),
    );
    if (needsBoundary && !hasBoundary) {
      add('warning', 'missing_boundary_case', path, '조건문 문제인데 경계값 테스트(tags: boundary)가 표시되어 있지 않습니다.');
    }
  }
}

type Adder = (severity: 'error' | 'warning', code: string, path: string, message: string) => void;

/** 명세만 검사한다(테스트·성능 데이터 제외). 시작 코드 생성처럼 채점 데이터가 필요 없는 경로에서 쓴다. */
export function validateSpecStructure(spec: ProblemSpec): ProblemValidationIssue[] {
  const issues: ProblemValidationIssue[] = [];
  const add: Adder = (severity, code, path, message) => issues.push({ severity, code, path, message });
  if (!isRecord(spec)) {
    add('error', 'invalid_input', '', '문제 명세 형식이 올바르지 않습니다.');
    return issues;
  }
  checkSpecFields(spec, add);
  if (checkFunctions(spec, add)) {
    checkIntegration(spec, add);
    checkExamples(spec, add);
  }
  return issues;
}

/** 구조·식별자·자료형·테스트 모순·한도를 검사한다. 입력이 AI 생성물일 수 있으므로 방어적으로 검사한다. */
export function validateStructure(spec: ProblemSpec, grading: ProblemGradingData): ProblemValidationIssue[] {
  const issues: ProblemValidationIssue[] = validateSpecStructure(spec);
  const add: Adder = (severity, code, path, message) => issues.push({ severity, code, path, message });

  if (!isRecord(spec) || !isRecord(grading)) {
    if (isRecord(spec)) add('error', 'invalid_input', '', '채점 데이터 형식이 올바르지 않습니다.');
    return issues;
  }
  let size = Number.POSITIVE_INFINITY;
  try {
    size = Buffer.byteLength(JSON.stringify(grading), 'utf8');
  } catch {
    add('error', 'invalid_input', '', '채점 데이터를 직렬화할 수 없습니다.');
    return issues;
  }
  if (size > PROBLEM_MAX_GRADING_BYTES) {
    add('error', 'grading_data_too_large', '', '채점 데이터 크기가 한도를 넘었습니다.');
    return issues;
  }
  // 함수 명세가 깨졌다면 테스트·성능 검사는 의미가 없다.
  if (structureErrors(issues)) return issues;

  checkTests(spec, grading, add);
  checkPerformance(spec, grading, add);
  return issues;
}
