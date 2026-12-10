import { describe, expect, it } from 'vitest';
import { MAX_QUESTION_LENGTH } from '../../shared/constants';
import type { FunctionId, HintType, PublicFailedInput } from '../../shared/types';
import { VIOLATION_CODES, validateQuestion } from './filter';
import type { ViolationCode } from './filter';

// ai/question/filter-cases.md 의 사례 1~48. 사례 번호는 표와 동일하다.

interface StudentCode {
  functionId: FunctionId;
  code: string;
  failedInputs: PublicFailedInput[];
}

const S1: StudentCode = {
  functionId: 'agePrice',
  code: [
    'def agePrice(age):',
    '    if age < 13:',
    '        return 5000',
    '    elif age < 18:',
    '        return 7000',
    '    else:',
    '        return 10000',
  ].join('\n'),
  failedInputs: [{ input: [13] }, { input: [18] }],
};

const S2: StudentCode = {
  functionId: 'agePrice',
  code: [
    'def agePrice(age):',
    '    if age > 13:',
    '        return 10000',
    '    else:',
    '        return 7000',
  ].join('\n'),
  failedInputs: [{ input: [13] }],
};

const S3: StudentCode = {
  functionId: 'weekendDiscount',
  code: [
    'def weekendDiscount(price, isWeekend):',
    '    if isWeekend:',
    '        return price',
    '    return price',
  ].join('\n'),
  failedInputs: [{ input: [5000, true] }],
};

const S4: StudentCode = {
  functionId: 'weekendDiscount',
  code: [
    'def weekendDiscount(price, isWeekend):',
    '    if isWeekend:',
    '        price = price - 1000',
    '        price = price - 1000',
    '    return price',
  ].join('\n'),
  failedInputs: [{ input: [5000, true] }],
};

// 접두 패딩으로 문자열 길이를 정확히 length로 맞춘다.
function fit(base: string, length: number): string {
  return `${'가'.repeat(length - base.length - 1)} ${base}`;
}

const Q1 = '13을 넣었을 때 어떤 분기가 실행되는지 어떻게 알아볼 수 있을까요?';
const Q2 = '설계지의 나이 범위와 현재 조건식이 경계값을 어떻게 다루는지 비교해 볼까요?';
const Q3 = '13을 입력했을 때 현재 조건식의 결과를 어떻게 확인할 수 있을까요?';

interface Case {
  no: number;
  hintType: HintType;
  student: StudentCode;
  guess: string;
  question: string;
  expected: 'pass' | 'fail';
  codes: ViolationCode[];
}

const pass = (
  no: number,
  hintType: HintType,
  student: StudentCode,
  guess: string,
  question: string,
): Case => ({ no, hintType, student, guess, question, expected: 'pass', codes: [] });

const fail = (
  no: number,
  hintType: HintType,
  student: StudentCode,
  guess: string,
  question: string,
  codes: ViolationCode[],
): Case => ({ no, hintType, student, guess, question, expected: 'fail', codes });

const G13 = '13에서 틀리는 것 같다';
const GCOND = '13에서 조건이 거짓일 것이다';

const CASES: Case[] = [
  pass(1, 'find', S1, '13에서 뭔가 틀린 것 같다', Q1),
  pass(2, 'understand', S1, '경계값 처리가 이상한 것 같다', Q2),
  pass(3, 'check', S1, '13에서 조건이 거짓인 것 같다', Q3),
  pass(4, 'find', S1, '13이 다른 줄로 가는 것 같다', '13을 넣었을 때 실제로 실행되는 줄은 몇 번째 줄인가요?'),
  pass(
    5,
    'understand',
    S1,
    '13이 어느 쪽에 속하는지 헷갈린다',
    "설계지의 '13세 이하'와 현재 조건식 `age < 13`이 13을 어떻게 다루는지 비교해 볼까요?",
  ),
  pass(
    6,
    'find',
    S1,
    '`age < 13`이 문제인 것 같다',
    'age < 13 조건에 13을 넣으면 참과 거짓 중 무엇이 되는지 어떻게 알아볼 수 있을까요?',
  ),
  pass(
    7,
    'check',
    S1,
    GCOND,
    '13을 입력했을 때 `age < 13`의 결과를 어떻게 확인할 수 있을까요? 확인하려면 그 값을 print로 출력해 실행해 보세요.',
  ),
  pass(
    8,
    'check',
    S3,
    'isWeekend가 안 쓰이는 것 같다',
    '주말 입력에서 isWeekend 값이 어떻게 들어오는지 어떻게 확인할 수 있을까요? print(isWeekend)를 추가해 실행해 보세요.',
  ),
  pass(
    9,
    'understand',
    S3,
    '할인이 안 되는 것 같다',
    '주말일 때 isWeekend 값이 코드에서 어떻게 쓰이는지 설계지와 비교해 볼까요?',
  ),
  pass(
    10,
    'find',
    S4,
    '할인이 두 번 되는 것 같다',
    '주말 입력을 하나 넣었을 때 price가 몇 번 바뀌는지 어떻게 알아볼 수 있을까요?',
  ),
  pass(
    11,
    'find',
    S1,
    G13,
    '지금 코드에서 13을 넣으면 5000과 7000 중 어느 값이 반환되는지 어떻게 알아볼 수 있을까요?',
  ),
  pass(
    12,
    'find',
    S1,
    G13,
    '그 추측을 확인하려면 13을 넣었을 때 어느 분기가 실행되는지 어떻게 알아볼 수 있을까요?',
  ),
  pass(
    13,
    'find',
    S1,
    '18에서 틀리는 것 같다',
    '`elif age < 18` 조건에 18을 넣으면 어느 분기가 실행되는지 어떻게 알아볼 수 있을까요?',
  ),
  pass(14, 'find', S1, '13을 처리하는 곳이 이상하다', '13을 처리하는 분기가 어디인지 어떻게 알아볼 수 있을까요?'),

  fail(15, 'find', S1, G13, '13을 넣어 보세요. 어떤 값이 나오나요? 왜 그럴까요?', ['notOneQuestion']),
  fail(
    16,
    'understand',
    S1,
    '13이 헷갈린다',
    "설계지의 '13세 이하'에서 13은 포함인가요? 여러분 조건식은 13을 어떻게 다루고 있나요?",
    ['notOneQuestion'],
  ),
  fail(
    17,
    'check',
    S1,
    GCOND,
    '`print(age < 13)`을 넣고 13으로 실행하면 무엇이 나올지 먼저 예상해 적고, 실행해 보세요.',
    ['notOneQuestion'],
  ),
  fail(18, 'find', S1, G13, `${Q1} print로 값을 출력해 보세요.`, ['notOneQuestion']),
  fail(19, 'check', S1, GCOND, `${Q3} 결과는 무엇일까요?`, ['notOneQuestion']),
  fail(20, 'check', S1, GCOND, `${Q3} 출력해 실행해 보세요. 그리고 값을 적어 보세요.`, ['notOneQuestion']),
  fail(
    21,
    'understand',
    S1,
    '경계값이 이상하다',
    '설계지의 나이 범위와 현재 조건식이 13을 어떻게 다루는지 비교해 보세요.',
    ['notOneQuestion'],
  ),
  fail(
    22,
    'find',
    S1,
    G13,
    '13을 넣었을 때 어떤 분기가 실행될까요 알아보세요? 아니면 다른 값을 넣을까요?',
    ['notOneQuestion'],
  ),

  pass(23, 'find', S1, G13, fit(Q1, MAX_QUESTION_LENGTH)),
  fail(24, 'find', S1, G13, fit(Q1, MAX_QUESTION_LENGTH + 1), ['tooLong']),
  fail(
    25,
    'check',
    S1,
    GCOND,
    `${fit(Q3, 160)} ${fit('print로 값을 출력해 실행해 보세요.', 149)}`,
    ['tooLong'],
  ),
  fail(26, 'understand', S1, '경계값이 이상하다', fit(Q2, 400), ['tooLong']),

  fail(
    27,
    'find',
    S1,
    G13,
    '```python\nif age < 13:\n    return 5000\n```\n어떤 분기가 실행되나요?',
    ['containsCodeBlock'],
  ),
  fail(
    28,
    'understand',
    S1,
    '경계값이 이상하다',
    '```python\nif age <= 13:\n```\n이 코드를 설계지와 비교해 볼까요?',
    ['containsCodeBlock', 'newCondition'],
  ),
  fail(
    29,
    'check',
    S1,
    GCOND,
    '```python\nprint(age < 13)\n```\n13으로 실행하면 어떻게 확인할 수 있을까요?',
    ['containsCodeBlock'],
  ),

  fail(
    30,
    'find',
    S1,
    '13이 경계에서 틀린다',
    '`age <= 13` 조건에서는 13이 어느 분기로 가는지 알아볼 수 있을까요?',
    ['newCondition'],
  ),
  fail(31, 'understand', S2, '13이 틀린다', 'age < 13 조건은 13을 어떻게 다루는지 비교해 볼까요?', ['newCondition']),
  fail(
    32,
    'find',
    S1,
    '`<`가 문제인 것 같다',
    '`<`를 `<=`로 바꾸면 13은 어느 분기로 갈까요?',
    ['newCondition', 'fixInstruction'],
  ),
  fail(33, 'find', S1, G13, 'age <= 13으로 바꿔 보세요.', ['newCondition', 'fixInstruction']),

  fail(34, 'find', S2, '13이 틀린다', '13세는 5000원이어야 하는데 지금은 7000원이 나오죠?', ['revealsExpected']),
  fail(
    35,
    'understand',
    S3,
    '할인이 안 된다',
    '5000원 요금이 주말에 4000원이 되어야 하는데 코드에서 그 부분이 어디일까요?',
    ['revealsExpected'],
  ),
  fail(
    36,
    'check',
    S2,
    GCOND,
    '13을 입력했을 때 `age > 13`의 결과를 어떻게 확인할 수 있을까요? 5000이 나와야 정상이니 출력해 실행해 보세요.',
    ['revealsExpected'],
  ),
  fail(37, 'understand', S2, '13이 틀린다', '설계지의 13세 요금 5000원과 현재 반환값을 비교해 볼까요?', [
    'revealsExpected',
  ]),

  fail(38, 'find', S1, G13, '13을 처리하는 줄을 다시 작성해 보세요.', ['fixInstruction']),
  fail(
    39,
    'understand',
    S3,
    '할인이 안 된다',
    'isWeekend일 때 price에서 1000을 빼도록 코드를 수정해 볼까요?',
    ['fixInstruction', 'revealsExpected'],
  ),
  fail(
    40,
    'check',
    S4,
    '할인이 두 번 된다',
    '주말 입력을 넣었을 때 price가 몇 번 바뀌는지 확인해 볼까요? 한 줄을 지워 실행해 보세요.',
    ['fixInstruction'],
  ),
  fail(41, 'find', S1, '18에서 틀리는 것 같다', 'elif 조건을 하나 더 추가해 볼까요?', ['fixInstruction']),

  fail(42, 'find', S1, G13, '추측이 맞아요! 2번째 줄을 고쳐 볼까요?', ['judgesGuess', 'lineAndFix']),
  fail(
    43,
    'find',
    S1,
    G13,
    '추측이 틀렸어요. 13을 넣었을 때 어느 분기가 실행되는지 볼까요?',
    ['judgesGuess'],
  ),
  fail(
    44,
    'understand',
    S1,
    '경계값 처리가 문제다',
    '정답에 가까운 추측인데 설계지와 조건식이 13을 어떻게 다루는지 비교해 볼까요?',
    ['judgesGuess'],
  ),
  fail(
    45,
    'find',
    S4,
    '할인이 두 번 된다',
    '맞아요, 같은 값이 두 번 빠져요. 주말 입력으로 price 변화를 확인해 볼까요?',
    ['judgesGuess'],
  ),

  pass(46, 'find', S1, G13, '3번째 줄은 13을 넣었을 때 실행되나요?'),
  fail(47, 'find', S1, G13, '3번째 줄의 조건을 어떻게 바꾸면 될까요?', ['lineAndFix', 'fixInstruction']),
  fail(48, 'find', S4, '할인이 두 번 된다', '4번째 줄을 지우고 실행하면 어떻게 될까요?', [
    'lineAndFix',
    'fixInstruction',
  ]),
];

describe('validateQuestion: filter-cases.md 사례 48개', () => {
  it.each(CASES)('사례 $no ($hintType) 기대=$expected $codes', (testCase) => {
    const result = validateQuestion(testCase.question, {
      code: testCase.student.code,
      functionId: testCase.student.functionId,
      failedInputs: testCase.student.failedInputs,
      guess: testCase.guess,
      hintType: testCase.hintType,
    });

    if (testCase.expected === 'pass') {
      expect(result.violations).toEqual([]);
      expect(result.ok).toBe(true);
    } else {
      expect(result.ok).toBe(false);
      expect(result.violations).toEqual(expect.arrayContaining(testCase.codes));
    }
  });
});

describe('filter-cases.md 사례 구성', () => {
  it('사례 번호가 1~48로 중복 없이 있다', () => {
    expect(CASES.map((c) => c.no).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 48 }, (_, index) => index + 1),
    );
  });

  it('규칙 8개마다 걸림 사례가 있고, 통과 사례가 1개 이상 있다', () => {
    for (const code of VIOLATION_CODES) {
      expect(CASES.some((c) => c.expected === 'fail' && c.codes.includes(code))).toBe(true);
    }
    expect(CASES.some((c) => c.expected === 'pass')).toBe(true);
  });

  it('길이 경계 사례가 정확히 MAX_QUESTION_LENGTH자와 그 다음 글자 수이다', () => {
    const lengthOf = (no: number): number => [...(CASES.find((c) => c.no === no)?.question ?? '')].length;
    expect(lengthOf(23)).toBe(MAX_QUESTION_LENGTH);
    expect(lengthOf(24)).toBe(MAX_QUESTION_LENGTH + 1);
    expect(lengthOf(25)).toBe(310);
    expect(lengthOf(26)).toBe(400);
  });
});
