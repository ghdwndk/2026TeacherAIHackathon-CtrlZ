// 학생 함수 두 개를 결합해 finalPrice(age, isWeekend)를 만든다.
// 결합과 결합 가능 여부 검증만 담당하며, 정확성 판정은 runTests(merged, 'finalPrice')로 별도 수행한다.
// 학생 코드는 수정하지 않고, 예상 가능한 오류는 예외 대신 { errorType, errorMessage }로 반환한다.

import { MAX_CODE_BYTES } from '../shared/constants';
import type { MergeFunctionsError } from '../shared/types';
import { executePython } from './sandbox/host';
import type { CodeAnalysis } from './sandbox/types';

export type MergeErrorType =
  | 'SyntaxError'
  | 'MissingFunction'
  | 'InvalidSignature'
  | 'DuplicateFunction'
  | 'NameConflict'
  | 'UnsupportedCode'
  | 'MergeError';

export type MergeResult = string | MergeFunctionsError;

export interface MergeTarget {
  name: string;
  params: string[];
  label: string;
  /** 같은 코드 안에 함께 정의되면 안 되는 다른 대상 함수 이름 */
  peerNames: string[];
}

const AGE_TARGET: MergeTarget = {
  name: 'agePrice',
  params: ['age'],
  label: '나이별 요금 함수',
  peerNames: ['weekendDiscount'],
};
const DISCOUNT_TARGET: MergeTarget = {
  name: 'weekendDiscount',
  params: ['price', 'isWeekend'],
  label: '주말 할인 함수',
  peerNames: ['agePrice'],
};

// 두 함수를 순서대로 호출만 하며 요금·할인 계산 로직은 포함하지 않는다.
const WRAPPER = 'def finalPrice(age, isWeekend):\n    return weekendDiscount(agePrice(age), isWeekend)\n';

export function mergeError(errorType: MergeErrorType, errorMessage: string): MergeFunctionsError {
  return { errorType, errorMessage };
}

export function validateMergeTarget(analysis: CodeAnalysis, target: MergeTarget): MergeFunctionsError | null {
  const { label, name } = target;
  if (analysis.syntaxError) {
    return mergeError('SyntaxError', `${label}의 코드에 문법 오류가 있습니다. 괄호, 콜론, 들여쓰기를 확인해 보세요.`);
  }
  const items = analysis.items ?? [];
  const defs = items.filter((item) => item.kind === 'def');

  if ((analysis.reserved ?? []).length > 0) {
    return mergeError('NameConflict', `${label}에서 사용할 수 없는 이름(${(analysis.reserved ?? []).join(', ')})이 쓰였습니다. 다른 이름으로 바꿔 보세요.`);
  }
  const otherTarget = defs.find(
    (d) => d.name !== name && d.name !== undefined && target.peerNames.includes(d.name),
  );
  if (otherTarget) {
    return mergeError('NameConflict', `${label}의 코드에 다른 함수(${otherTarget.name})가 함께 정의되어 있습니다.`);
  }

  const matches = defs.filter((d) => d.name === name);
  if (matches.length > 1) {
    return mergeError('DuplicateFunction', `${name} 함수가 여러 번 정의되어 있습니다. 하나만 남겨 보세요.`);
  }
  if (matches.length === 0) {
    return defs.length === 0
      ? mergeError('MissingFunction', `${label}(${name})가 정의되어 있지 않습니다.`)
      : mergeError('InvalidSignature', `${label}의 이름이 ${name}이(가) 아닙니다. 함수 이름을 확인해 보세요.`);
  }

  const fn = matches[0]!;
  const params = fn.params ?? [];
  const sameParams = params.length === target.params.length && params.every((p, i) => p === target.params[i]);
  if (!sameParams || fn.simple === false) {
    return mergeError('InvalidSignature', `${name}의 매개변수는 (${target.params.join(', ')}) 형태여야 합니다.`);
  }
  if (fn.decorated) {
    return mergeError('UnsupportedCode', `${name} 함수에는 데코레이터를 사용할 수 없습니다.`);
  }
  if (fn.usesGlobal) {
    return mergeError('UnsupportedCode', `${name} 함수에서 global/nonlocal을 사용할 수 없습니다.`);
  }
  // 최상위 실행문·전역 상태는 결합 후 의미를 바꿀 수 있어 허용하지 않는다.
  if (items.some((item) => item.kind === 'other')) {
    return mergeError('UnsupportedCode', `${label} 바깥에 실행문이나 전역 변수가 있습니다. 함수 안으로 옮겨 보세요.`);
  }
  return null;
}

/**
 * agePrice 코드와 weekendDiscount 코드를 결합한다.
 * 성공: 두 학생 코드(원문 그대로)와 finalPrice 래퍼를 담은 Python 코드 문자열.
 * 실패: { errorType, errorMessage }. errorType은 SyntaxError | MissingFunction | InvalidSignature |
 * DuplicateFunction | NameConflict | UnsupportedCode | MergeError.
 */
export async function mergeFunctions(ageCode: string, discountCode: string): Promise<MergeResult> {
  if (typeof ageCode !== 'string' || typeof discountCode !== 'string') {
    return mergeError('MergeError', '함수를 결합할 수 없습니다. 코드를 확인해 보세요.');
  }
  try {
    const [ageRun, discountRun] = await Promise.all([
      executePython(ageCode, { analyzeOnly: true }),
      executePython(discountCode, { analyzeOnly: true }),
    ]);
    if (!ageRun.analysis || !discountRun.analysis) {
      return mergeError('MergeError', '함수를 결합하는 중 문제가 생겼습니다. 잠시 후 다시 시도해 보세요.');
    }
    const problem = validateMergeTarget(ageRun.analysis, AGE_TARGET) ??
      validateMergeTarget(discountRun.analysis, DISCOUNT_TARGET);
    if (problem) return problem;

    const merged = `${ageCode.replace(/\s+$/, '')}\n\n${discountCode.replace(/\s+$/, '')}\n\n${WRAPPER}`;
    if (Buffer.byteLength(merged, 'utf8') > MAX_CODE_BYTES) {
      return mergeError('UnsupportedCode', '결합한 코드가 너무 깁니다. 코드를 줄여 보세요.');
    }
    return merged;
  } catch {
    return mergeError('MergeError', '함수를 결합하는 중 문제가 생겼습니다. 잠시 후 다시 시도해 보세요.');
  }
}
