import type { FunctionId, HintType, PublicFailedInput } from '../../shared/types';
import type { QuestionContext } from './filter';

export interface FallbackTemplate {
  /** 실패 입력이 있을 때 쓰는 문장. {input} 자리에 입력 설명이 들어간다. */
  withInput: string;
  /** 실패 입력이 없을 때 쓰는 문장. */
  generic: string;
}

// 정답값·조건식·수정 방향이 없는 일반 질문. check는 질문 1문장 + 실행 안내 1문장.
export const FALLBACK_TEMPLATES: Readonly<Record<HintType, readonly FallbackTemplate[]>> = {
  find: [
    {
      withInput: '{input}일 때 어떤 분기가 실행되는지 어떻게 알아볼 수 있을까요?',
      generic: '실패한 입력을 넣었을 때 어떤 분기가 실행되는지 어떻게 알아볼 수 있을까요?',
    },
    {
      withInput: '{input}일 때 코드가 어디까지 실행되고 어떤 값이 나오는지 따라가 볼 수 있을까요?',
      generic: '실패한 입력을 넣었을 때 코드가 어디까지 실행되는지 따라가 볼 수 있을까요?',
    },
    {
      withInput: '{input}일 때 내가 예상한 흐름과 실제 실행 흐름은 어디서 달라질까요?',
      generic: '실패한 입력에서 내가 예상한 흐름과 실제 실행 흐름은 어디서 달라질까요?',
    },
  ],
  understand: [
    {
      withInput: '{input}일 때 설계지에 적은 계획과 내 코드의 동작을 나란히 비교해 볼까요?',
      generic: '설계지에 적은 계획과 내 코드의 동작을 나란히 비교해 볼까요?',
    },
    {
      withInput: '{input}일 때 내 코드는 이 값을 어떤 경우로 구분하고 있을까요?',
      generic: '내 코드는 입력값을 어떤 경우로 구분하고 있을까요?',
    },
    {
      withInput: '{input}일 때 설계지에서는 이 값을 어느 경우에 넣기로 했는지 다시 확인해 볼까요?',
      generic: '설계지에서는 경계에 있는 값을 어느 경우에 넣기로 했는지 다시 확인해 볼까요?',
    },
  ],
  check: [
    {
      withInput:
        '{input}일 때 코드 중간의 값이 어떻게 변하는지 어떻게 확인할 수 있을까요? 값을 출력해서 직접 실행해 보세요.',
      generic:
        '실패한 입력에서 코드 중간의 값이 어떻게 변하는지 어떻게 확인할 수 있을까요? 값을 출력해서 직접 실행해 보세요.',
    },
    {
      withInput:
        '{input}일 때 어느 분기에 들어가는지 눈으로 확인하려면 어떻게 해야 할까요? 확인하고 싶은 곳에서 값을 출력해 실행해 보세요.',
      generic:
        '어느 분기에 들어가는지 눈으로 확인하려면 어떻게 해야 할까요? 확인하고 싶은 곳에서 값을 출력해 실행해 보세요.',
    },
    {
      withInput:
        '{input}일 때 내 추측이 실제 실행에서도 나타나는지 어떻게 확인할 수 있을까요? 관찰할 값을 출력해 실행해 보세요.',
      generic:
        '내 추측이 실제 실행에서도 나타나는지 어떻게 확인할 수 있을까요? 관찰할 값을 출력해 실행해 보세요.',
    },
  ],
};

function describeValue(value: number | boolean): string {
  return typeof value === 'boolean' ? (value ? '주말' : '평일') : String(value);
}

/** functionId에 맞게 실패 입력을 자연스러운 말로 바꾼다. 알 수 없는 형태면 null. */
export function describeInput(
  functionId: FunctionId,
  failedInputs: PublicFailedInput[],
): string | null {
  const input = failedInputs[0]?.input;
  if (!input || input.length === 0) return null;
  const [first, second] = input;
  switch (functionId) {
    case 'agePrice':
      return typeof first === 'number' ? String(first) : null;
    case 'weekendDiscount':
      return typeof first === 'number' && typeof second === 'boolean'
        ? `요금 ${first}, ${describeValue(second)}`
        : null;
    case 'finalPrice':
      return typeof first === 'number' && typeof second === 'boolean'
        ? `나이 ${first}, ${describeValue(second)}`
        : null;
    default:
      return null;
  }
}

export function renderFallback(
  template: FallbackTemplate,
  functionId: FunctionId,
  failedInputs: PublicFailedInput[],
): string {
  const described = describeInput(functionId, failedInputs);
  return described === null
    ? template.generic
    : template.withInput.replaceAll('{input}', described);
}

// 같은 입력이면 같은 템플릿을 고르는 간단한 문자열 해시(난수 미사용).
function stableIndex(seed: string, size: number): number {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return hash % size;
}

export function getFallbackQuestion(hintType: HintType, context: QuestionContext): string {
  const templates = FALLBACK_TEMPLATES[hintType];
  const seed = `${hintType}|${context.functionId}|${JSON.stringify(context.failedInputs)}`;
  const template = templates[stableIndex(seed, templates.length)] ?? templates[0];
  return renderFallback(template as FallbackTemplate, context.functionId, context.failedInputs);
}
