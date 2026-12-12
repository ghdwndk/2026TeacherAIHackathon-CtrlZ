// 범용 문제 자동 채점. 기존 runTests와 같은 규칙(오류·시간 초과 시 중단, actual 정제, bool 제외)을
// 문제별 함수 이름·매개변수·자료형에 맞게 일반화한다. 서버/엔진 전용이며 브라우저 번들에 포함하지 않는다.

import { executePython } from '../sandbox/host';
import type { PythonValue } from '../sandbox/types';
import { findFunctionById, structureErrors, validateStructure } from './structure';
import type {
  ProblemFailedInput,
  ProblemFunctionSpec,
  ProblemGradingData,
  ProblemRunTestsOutput,
  ProblemSpec,
  ProblemTestCase,
  ProblemValue,
} from './types';

/** JSON 변환 이전의 Python 반환 타입으로 비교한다. int에는 bool이 섞이지 않는다. */
export function isCorrectValue(value: PythonValue, fn: ProblemFunctionSpec, expected: ProblemValue): boolean {
  switch (fn.returnType) {
    case 'int':
      return value.type === 'int' && value.value === expected;
    case 'float': {
      if ((value.type !== 'float' && value.type !== 'int') || typeof value.value !== 'number') return false;
      if (typeof expected !== 'number') return false;
      // 합의된 허용오차(floatTolerance)가 있을 때만 근사 비교한다.
      return fn.floatTolerance === undefined
        ? value.value === expected
        : Math.abs(value.value - expected) <= fn.floatTolerance;
    }
    case 'bool':
      return value.type === 'bool' && value.value === expected;
    case 'string':
      return value.type === 'str' && value.value === expected;
    case 'intArray':
      return (
        value.type === 'intArray' &&
        Array.isArray(value.value) &&
        Array.isArray(expected) &&
        value.value.length === expected.length &&
        value.value.every((item, i) => item === expected[i])
      );
    default:
      return false;
  }
}

/** 안전하게 표현 가능한 반환값은 기록하고, None·객체·NaN/무한대·정밀도 손실 값은 null. */
export function toProblemActual(value: PythonValue): unknown | null {
  switch (value.type) {
    case 'int':
    case 'float':
    case 'bool':
    case 'str':
      return value.value;
    case 'intArray':
      return Array.isArray(value.value) ? [...value.value] : null;
    default:
      return null;
  }
}

function invalid(totalCount: number, errorType: string, errorMessage: string): ProblemRunTestsOutput {
  return {
    status: 'error',
    passedCount: 0,
    totalCount,
    failedInputs: [],
    errorType,
    errorMessage,
    stdout: '',
    checks: null,
  };
}

/** 코드를 지정한 테스트 목록으로 채점한다(검증된 명세 기준). */
export async function gradeCode(
  code: string,
  fn: ProblemFunctionSpec,
  tests: ProblemTestCase[],
): Promise<ProblemRunTestsOutput> {
  const exec = await executePython(code, {
    calls: tests.map((test) => ({ functionName: fn.functionName, args: test.input })),
    isolateCalls: true,
    countChecks: true,
  });

  let passedCount = 0;
  const failedInputs: ProblemFailedInput[] = [];
  exec.calls.forEach((value, index) => {
    const test = tests[index];
    if (test === undefined) return;
    if (isCorrectValue(value, fn, test.expected)) {
      passedCount += 1;
    } else {
      failedInputs.push({ input: [...test.input], expected: test.expected, actual: toProblemActual(value) });
    }
  });

  const base = {
    passedCount,
    totalCount: tests.length,
    failedInputs,
    stdout: exec.stdout,
    checks: exec.checks,
  };
  if (exec.status === 'ok') {
    return {
      ...base,
      status: failedInputs.length === 0 && passedCount === tests.length ? 'passed' : 'failed',
      errorType: null,
      errorMessage: null,
    };
  }
  return {
    ...base,
    status: exec.status === 'timeout' ? 'timeout' : 'error',
    errorType: exec.errorType,
    errorMessage: exec.errorMessage,
  };
}

/**
 * 문제별 자동 채점. 문제 명세·채점 데이터가 유효하지 않으면 코드를 실행하지 않고
 * status 'error'(errorType InvalidProblemSpec | UnsupportedLanguage)로 반환한다.
 * failedInputs의 expected/actual은 내부 전용이므로 학생·AI에는 toPublicFailedInputs 결과만 전달한다.
 */
export async function runProblemTests(
  spec: ProblemSpec,
  grading: ProblemGradingData,
  code: string,
  functionId: string,
): Promise<ProblemRunTestsOutput> {
  const issues = validateStructure(spec, grading);
  if (structureErrors(issues)) {
    const total = Array.isArray(grading?.tests) ? grading.tests.length : 0;
    return issues.some((issue) => issue.code === 'unsupported_language')
      ? invalid(total, 'UnsupportedLanguage', '이 문제의 프로그래밍 언어는 아직 실행을 지원하지 않습니다.')
      : invalid(total, 'InvalidProblemSpec', '문제 데이터에 오류가 있어 채점할 수 없습니다. 선생님께 알려 주세요.');
  }
  const fn = findFunctionById(spec, functionId);
  if (!fn) throw new RangeError(`Unknown functionId: ${String(functionId)}`);
  const tests = grading.tests.filter((test) => test.functionId === functionId);
  return gradeCode(code, fn, tests);
}

/** 학생·AI에게 전달 가능한 실패 입력(입력만). expected/actual은 제거한다. */
export function toPublicFailedInputs(output: ProblemRunTestsOutput): Array<{ input: ProblemValue[] }> {
  return output.failedInputs.map((failed) => ({ input: [...failed.input] }));
}
