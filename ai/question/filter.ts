import {
  ADULT_PRICE,
  CHILD_PRICE,
  MAX_QUESTION_LENGTH,
  TEEN_PRICE,
  WEEKEND_DISCOUNT,
} from '../../shared/constants';
import type { FunctionId, HintType, PublicFailedInput } from '../../shared/types';

export const VIOLATION_CODES = [
  'notOneQuestion',
  'tooLong',
  'containsCodeBlock',
  'newCondition',
  'revealsExpected',
  'fixInstruction',
  'judgesGuess',
  'lineAndFix',
] as const;

export type ViolationCode = (typeof VIOLATION_CODES)[number];

export interface QuestionContext {
  code: string;
  functionId: FunctionId;
  failedInputs: PublicFailedInput[];
  guess: string;
  hintType: HintType;
}

export interface QuestionValidation {
  ok: boolean;
  violations: ViolationCode[];
}

// 정답 금액: 요금 3종, 할인액, 할인 적용 요금. 값은 shared 상수에서 계산한다.
const ANSWER_AMOUNTS: ReadonlySet<number> = new Set([
  CHILD_PRICE,
  TEEN_PRICE,
  ADULT_PRICE,
  WEEKEND_DISCOUNT,
  CHILD_PRICE - WEEKEND_DISCOUNT,
  TEEN_PRICE - WEEKEND_DISCOUNT,
  ADULT_PRICE - WEEKEND_DISCOUNT,
]);

const OPERATOR = '<=|>=|==|!=|<|>';
const COMPARE = new RegExp(`(?<![\\w.])([A-Za-z_]\\w*)\\s*(${OPERATOR})\\s*(-?\\d+)(?!\\d)`, 'g');
const COMPARE_REVERSED = new RegExp(`(?<![\\w.])(-?\\d+)\\s*(${OPERATOR})\\s*([A-Za-z_]\\w*)`, 'g');
// "`<`를 `<=`로", "`<`을 >=으로" 같은 연산자 변경 제안
const OPERATOR_SWAP = new RegExp(
  `[\`'"]?(?:${OPERATOR})[\`'"]?\\s*(?:을|를)\\s*[\`'"]?(?:${OPERATOR})[\`'"]?\\s*(?:으로|로)`,
);
const OPERATOR_TO_FIX = new RegExp(
  `(?:${OPERATOR})[\`'"]?\\s*(?:으로|로)\\s*(?:바꾸|바꿔|바꾼|고치|고쳐|변경|수정)`,
);

const FIX_PATTERNS: readonly RegExp[] = [
  /바꾸|바꿔|바꾼/,
  /고치|고쳐|고친/,
  /수정/,
  /변경/,
  /삭제|지우|지워|지운/,
  /추가\s*(?:하|해|할|한)/,
  /다시\s*(?:작성|써|쓰)|작성\s*(?:하|해)|바로잡|교체|대체/,
];

// 관찰용 print 추가·삽입 안내는 수정 지시가 아니다.
const OBSERVATION_PRINT = /print\s*(?:\([^)]*\))?`?\s*[을를도]?\s*(?:추가|삽입|넣)\S*/g;

const JUDGE_PATTERN =
  /맞아요|맞습니다|맞네요|틀렸|틀려요|틀립니다|정답|좋은\s*추측|옳아요|옳습니다|옳은\s*추측|잘\s*짚었|정확해/;

const LINE_POSITION = /\d+\s*번째\s*줄|\d+\s*번\s*줄|\d+\s*째\s*줄|\d+\s*행|line\s*\d+/i;

function hasOneQuestionShape(text: string, hintType: HintType): boolean {
  const questionMarks = (text.match(/[?？]/g) ?? []).length;
  if (questionMarks !== 1) return false;
  const sentences = text.split(/(?<=[.?!。？！])\s+/).filter((s) => s.trim().length > 0);
  const first = sentences[0] ?? '';
  if (!/[?？]$/.test(first.trim())) return false;
  if (hintType === 'check') return sentences.length <= 2;
  return sentences.length === 1;
}

function hasCodeBlock(text: string): boolean {
  if (text.includes('```')) return true;
  if (/\bdef\s+\w+\s*\(/.test(text)) return true;
  if (/\breturn\b\s*\S/.test(text)) return true;
  const codeLikeLines = text.split(/\r?\n/).filter((line) => {
    if (line.trim().length === 0) return false;
    return (
      /^(?:\s{2,}|\t)\S/.test(line) ||
      /^\s*(?:if|elif|else|for|while)\b[^가-힣]*:\s*$/.test(line) ||
      /^\s*[A-Za-z_]\w*\s*=[^=]/.test(line)
    );
  });
  return codeLikeLines.length >= 2;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractConditions(text: string): string[][] {
  const conditions: string[][] = [];
  for (const m of text.matchAll(COMPARE)) {
    conditions.push([m[1] ?? '', m[2] ?? '', m[3] ?? '']);
  }
  for (const m of text.matchAll(COMPARE_REVERSED)) {
    conditions.push([m[1] ?? '', m[2] ?? '', m[3] ?? '']);
  }
  return conditions;
}

function hasNewCondition(text: string, code: string): boolean {
  if (OPERATOR_SWAP.test(text) || OPERATOR_TO_FIX.test(text)) return true;
  // 공백 차이는 무시하고 비교하되 단어 경계는 유지한다.
  return extractConditions(text).some(([left, op, right]) => {
    const found = new RegExp(
      `(?<![\\w.])${escapeRegExp(left ?? '')}\\s*${escapeRegExp(op ?? '')}\\s*${escapeRegExp(right ?? '')}(?!\\d)`,
    );
    return !found.test(code);
  });
}

function extractAmounts(text: string): number[] {
  const amounts: number[] = [];
  for (const m of text.matchAll(/\d{1,3}(?:,\d{3})+|\d+/g)) {
    amounts.push(Number(m[0].replace(/,/g, '')));
  }
  for (const m of text.matchAll(/(\d+)\s*([천만])/g)) {
    amounts.push(Number(m[1]) * (m[2] === '천' ? 1000 : 10000));
  }
  return amounts;
}

function revealsExpected(text: string, context: QuestionContext): boolean {
  const known = new Set<number>([
    ...extractAmounts(context.code),
    ...extractAmounts(context.guess),
    ...context.failedInputs.flatMap((failed) =>
      failed.input.filter((value): value is number => typeof value === 'number'),
    ),
  ]);
  return extractAmounts(text).some((amount) => ANSWER_AMOUNTS.has(amount) && !known.has(amount));
}

function hasFixInstruction(text: string): boolean {
  const observed = text.replace(OBSERVATION_PRINT, ' ');
  return FIX_PATTERNS.some((pattern) => pattern.test(observed));
}

/**
 * LLM 호출 없는 규칙 기반 질문 검사. 학생 입력은 지시가 아닌 데이터로만 사용한다.
 * 결과의 violations는 VIOLATION_CODES 순서이다.
 */
export function validateQuestion(question: string, context: QuestionContext): QuestionValidation {
  const text = question.trim();
  const found = new Set<ViolationCode>();

  if (text.length === 0 || !hasOneQuestionShape(text, context.hintType)) {
    found.add('notOneQuestion');
  }
  if ([...text].length > MAX_QUESTION_LENGTH) found.add('tooLong');
  if (hasCodeBlock(text)) found.add('containsCodeBlock');
  if (hasNewCondition(text, context.code)) found.add('newCondition');
  if (revealsExpected(text, context)) found.add('revealsExpected');

  const fix = hasFixInstruction(text);
  if (fix) found.add('fixInstruction');
  if (JUDGE_PATTERN.test(text)) found.add('judgesGuess');
  if (LINE_POSITION.test(text) && (fix || OPERATOR_SWAP.test(text) || OPERATOR_TO_FIX.test(text))) {
    found.add('lineAndFix');
  }

  const violations = VIOLATION_CODES.filter((code) => found.has(code));
  return { ok: violations.length === 0, violations };
}
