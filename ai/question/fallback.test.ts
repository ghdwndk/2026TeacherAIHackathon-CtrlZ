import { describe, expect, it } from 'vitest';
import type { HintType, PublicFailedInput } from '../../shared/types';
import { FALLBACK_TEMPLATES, getFallbackQuestion, renderFallback } from './fallback';
import type { QuestionContext } from './filter';
import { validateQuestion } from './filter';

const HINTS: HintType[] = ['find', 'understand', 'check'];

const CODE = ['def agePrice(age):', '    if age < 13:', '        return 5000', '    return 7000'].join('\n');

const SCENARIOS: Array<{
  name: string;
  functionId: QuestionContext['functionId'];
  failedInputs: PublicFailedInput[];
}> = [
  { name: 'agePrice([13])', functionId: 'agePrice', failedInputs: [{ input: [13] }] },
  {
    name: 'weekendDiscount([7000, true])',
    functionId: 'weekendDiscount',
    failedInputs: [{ input: [7000, true] }],
  },
  { name: 'finalPrice([15, false])', functionId: 'finalPrice', failedInputs: [{ input: [15, false] }] },
  { name: '실패 입력 없음', functionId: 'agePrice', failedInputs: [] },
];

function contextOf(
  scenario: (typeof SCENARIOS)[number],
  hintType: HintType,
): QuestionContext {
  return {
    code: CODE,
    functionId: scenario.functionId,
    failedInputs: scenario.failedInputs,
    guess: '경계에서 이상한 것 같다',
    hintType,
  };
}

describe('기본 질문 템플릿 전체가 validateQuestion을 통과한다', () => {
  for (const hintType of HINTS) {
    FALLBACK_TEMPLATES[hintType].forEach((template, index) => {
      for (const scenario of SCENARIOS) {
        it(`${hintType} #${index + 1} / ${scenario.name}`, () => {
          const question = renderFallback(template, scenario.functionId, scenario.failedInputs);
          const result = validateQuestion(question, contextOf(scenario, hintType));
          expect(result.violations, question).toEqual([]);
          expect(question).not.toContain('{input}');
        });
      }
    });
  }

  it('hintType마다 템플릿이 3개 이상이다', () => {
    for (const hintType of HINTS) {
      expect(FALLBACK_TEMPLATES[hintType].length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('getFallbackQuestion', () => {
  it('같은 입력이면 항상 같은 질문을 돌려준다', () => {
    for (const hintType of HINTS) {
      for (const scenario of SCENARIOS) {
        const context = contextOf(scenario, hintType);
        expect(getFallbackQuestion(hintType, context)).toBe(getFallbackQuestion(hintType, context));
      }
    }
  });

  it('실제 반환 질문도 필터를 통과하고, 입력이 말로 풀려 들어간다', () => {
    const age = contextOf(SCENARIOS[0]!, 'find');
    const weekend = contextOf(SCENARIOS[1]!, 'find');
    for (const hintType of HINTS) {
      for (const scenario of SCENARIOS) {
        const context = contextOf(scenario, hintType);
        expect(validateQuestion(getFallbackQuestion(hintType, context), context).ok).toBe(true);
      }
    }
    const ageQuestion = renderFallback(FALLBACK_TEMPLATES.find[0]!, 'agePrice', age.failedInputs);
    expect(ageQuestion).toBe('13일 때 어떤 분기가 실행되는지 어떻게 알아볼 수 있을까요?');
    expect(renderFallback(FALLBACK_TEMPLATES.find[0]!, 'weekendDiscount', weekend.failedInputs)).toContain(
      '요금 7000, 주말',
    );
  });
});
