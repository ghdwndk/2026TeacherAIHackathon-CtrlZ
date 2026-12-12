// 범용 문제 함수 결합. 구조화된 연결 명세(IntegrationSpec: chain)만 허용하며 AI가 만든 실행 코드는 쓰지 않는다.
// 학생 코드는 수정하지 않고, 결합 가능 여부만 검증한다. 정확성은 runProblemTests로 별도 판정한다.

import { MAX_CODE_BYTES } from '../../shared/constants';
import { mergeError, validateMergeTarget } from '../merge';
import type { MergeResult } from '../merge';
import { executePython } from '../sandbox/host';
import { findFunction, structureErrors, validateSpecStructure } from './structure';
import type { ProblemSpec } from './types';

const GENERIC_FAIL = '함수를 결합하는 중 문제가 생겼습니다. 잠시 후 다시 시도해 보세요.';

function buildWrapper(spec: ProblemSpec): string | null {
  const first = findFunction(spec, 'first');
  const second = findFunction(spec, 'second');
  const integration = findFunction(spec, 'integration');
  if (!first || !second || !integration) return null;
  const secondArgs = spec.integration.secondArgs.map((arg) => (arg.from === 'firstResult' ? '_first' : arg.name));
  const firstArgs = spec.integration.firstArgs.join(', ');
  const params = integration.parameters.map((p) => p.name).join(', ');
  // 두 함수를 순서대로 호출만 하며 문제 해결 로직은 포함하지 않는다.
  return (
    `def ${integration.functionName}(${params}):\n` +
    `    _first = ${first.functionName}(${firstArgs})\n` +
    `    return ${second.functionName}(${secondArgs.join(', ')})\n`
  );
}

/**
 * 성공: 두 학생 코드(원문 그대로)와 통합 함수 래퍼를 담은 Python 코드 문자열.
 * 실패: { errorType, errorMessage }. 유효하지 않거나 지원하지 않는 명세(언어·연결 방식)도 오류 객체로 반환한다.
 */
export async function mergeProblemFunctions(
  spec: ProblemSpec,
  firstCode: string,
  secondCode: string,
): Promise<MergeResult> {
  if (typeof firstCode !== 'string' || typeof secondCode !== 'string') {
    return mergeError('MergeError', '함수를 결합할 수 없습니다. 코드를 확인해 보세요.');
  }
  const issues = validateSpecStructure(spec);
  if (structureErrors(issues)) {
    return issues.some((issue) => issue.code === 'unsupported_language')
      ? mergeError('UnsupportedCode', '이 문제의 프로그래밍 언어는 아직 결합을 지원하지 않습니다.')
      : mergeError('MergeError', '문제 데이터에 오류가 있어 결합할 수 없습니다. 선생님께 알려 주세요.');
  }
  if (spec.integration.kind !== 'chain') {
    return mergeError('UnsupportedCode', '이 문제의 함수 연결 방식은 아직 지원하지 않습니다.');
  }
  const wrapper = buildWrapper(spec);
  const first = findFunction(spec, 'first');
  const second = findFunction(spec, 'second');
  const integration = findFunction(spec, 'integration');
  if (!wrapper || !first || !second || !integration) {
    return mergeError('MergeError', '문제 데이터에 오류가 있어 결합할 수 없습니다. 선생님께 알려 주세요.');
  }

  try {
    const options = { analyzeOnly: true, reservedNames: [integration.functionName] };
    const [firstRun, secondRun] = await Promise.all([
      executePython(firstCode, options),
      executePython(secondCode, options),
    ]);
    if (!firstRun.analysis || !secondRun.analysis) return mergeError('MergeError', GENERIC_FAIL);

    const problem =
      validateMergeTarget(firstRun.analysis, {
        name: first.functionName,
        params: first.parameters.map((p) => p.name),
        label: '첫 번째 함수',
        peerNames: [second.functionName],
      }) ??
      validateMergeTarget(secondRun.analysis, {
        name: second.functionName,
        params: second.parameters.map((p) => p.name),
        label: '두 번째 함수',
        peerNames: [first.functionName],
      });
    if (problem) return problem;

    const merged = `${firstCode.replace(/\s+$/, '')}\n\n${secondCode.replace(/\s+$/, '')}\n\n${wrapper}`;
    if (Buffer.byteLength(merged, 'utf8') > MAX_CODE_BYTES) {
      return mergeError('UnsupportedCode', '결합한 코드가 너무 깁니다. 코드를 줄여 보세요.');
    }
    return merged;
  } catch {
    return mergeError('MergeError', GENERIC_FAIL);
  }
}
