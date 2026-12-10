// 공통 테스트 자동 채점(runTests). 서버/엔진 전용 모듈이며 브라우저 번들에 포함하지 않는다.
// expected/actual은 내부 전용 데이터로, 학생·AI에게 전달하기 전에 서버가 입력만 남겨야 한다.

import type {
  FunctionId,
  InternalFailedInput,
  InternalTestCase,
  RunTestsOutput,
} from '../shared/types';
import { FUNCTION_IDS } from '../shared/types';
import { getCommonTests } from './fixtures';
import { executePython } from './sandbox/host';
import type { PythonValue } from './sandbox/types';

type Actual = InternalFailedInput['actual'];

function isCorrect(value: PythonValue, expected: number): boolean {
  // bool은 int의 하위 타입이지만 런타임이 JSON 변환 전 type()으로 구분해 준다.
  return value.type === 'int' && value.value === expected;
}

/** 정수가 아닌 값도 안전하게 표현 가능하면 기록하고, 그렇지 않으면 null. */
function toActual(value: PythonValue): Actual {
  switch (value.type) {
    case 'int':
    case 'float':
    case 'bool':
    case 'str':
      return value.value;
    default:
      return null;
  }
}

/**
 * 학생 코드를 지정한 테스트로 채점한다. 테스트마다 코드를 새 전역 상태에서 실행하며,
 * 오류/시간 초과가 나면 그 지점에서 중단한다(실행하지 않은 테스트 결과는 만들지 않는다).
 * tests를 생략하면 공통 채점 테스트를 사용한다. 학생 설계 테스트는 단계 통과 판정에 쓰지 않는다.
 * runId, pairId, codeVersion, createdAt은 서버가 붙인다.
 */
export async function runTests(
  code: string,
  functionId: FunctionId,
  tests: InternalTestCase[] = getCommonTests(functionId),
): Promise<RunTestsOutput> {
  if (!FUNCTION_IDS.includes(functionId)) {
    throw new RangeError(`Unsupported functionId: ${String(functionId)}`);
  }
  if (!Array.isArray(tests) || tests.length === 0) {
    throw new RangeError('tests must be a non-empty array');
  }

  const exec = await executePython(code, {
    calls: tests.map((test) => ({ functionName: functionId, args: test.input })),
    isolateCalls: true,
    countChecks: true,
  });

  let passedCount = 0;
  const failedInputs: InternalFailedInput[] = [];
  exec.calls.forEach((value, index) => {
    const test = tests[index];
    if (test === undefined) return;
    if (isCorrect(value, test.expected)) {
      passedCount += 1;
    } else {
      failedInputs.push({ input: [...test.input], expected: test.expected, actual: toActual(value) });
    }
  });

  const base = {
    passedCount,
    totalCount: tests.length,
    failedInputs,
    stdout: exec.stdout,
    // 계측이 불가능하면 null이며, 정확성 판정에는 영향을 주지 않는다.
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
