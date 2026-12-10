import { describe, expect, it } from 'vitest';
import { runTests } from '../grader';
import { mergeFunctions } from '../merge';
import { getSandboxAvailability } from '../sandbox/host';

const suite = describe.skipIf(!getSandboxAvailability().available);

const AGE_OK = `def agePrice(age):
    if age <= 13:
        return 5000
    elif age <= 18:
        return 7000
    else:
        return 10000
`;
const DISCOUNT_OK = `def weekendDiscount(price, isWeekend):
    if isWeekend:
        return price - 1000
    return price
`;
const AGE_BAD = AGE_OK.replace('age <= 13', 'age < 13');
const DISCOUNT_BAD = DISCOUNT_OK.replace('price - 1000', 'price - 2000');

async function mergeOk(a: string, d: string): Promise<string> {
  const merged = await mergeFunctions(a, d);
  expect(typeof merged).toBe('string');
  return merged as string;
}

async function mergeErr(a: string, d: string) {
  const merged = await mergeFunctions(a, d);
  expect(typeof merged).toBe('object');
  return merged as { errorType: string; errorMessage: string };
}

suite('mergeFunctions', () => {
  it('정상 함수 2개를 결합하고 12개 통합 테스트를 통과한다', async () => {
    const merged = await mergeOk(AGE_OK, DISCOUNT_OK);
    expect(merged).toContain(AGE_OK.trim());
    expect(merged).toContain(DISCOUNT_OK.trim());
    expect(merged).toContain('def finalPrice(age, isWeekend):');
    const wrapper = merged.slice(merged.indexOf('def finalPrice'));
    expect(wrapper).not.toMatch(/\b(if|elif|else|5000|7000|10000|1000)\b/);
    const result = await runTests(merged, 'finalPrice');
    expect(result.status).toBe('passed');
    expect(result.totalCount).toBe(12);
    expect(result.passedCount).toBe(12);
  }, 60000);

  it('나이별 요금 함수 오류는 통합 테스트에서 실패한다', async () => {
    const result = await runTests(await mergeOk(AGE_BAD, DISCOUNT_OK), 'finalPrice');
    expect(result.status).toBe('failed');
    expect(result.failedInputs.map((f) => f.input)).toEqual([[13, false], [13, true]]);
  }, 60000);

  it('주말 할인 함수 오류는 통합 테스트에서 실패한다', async () => {
    const result = await runTests(await mergeOk(AGE_OK, DISCOUNT_BAD), 'finalPrice');
    expect(result.status).toBe('failed');
    expect(result.passedCount).toBe(6);
    expect(result.failedInputs.every((f) => f.input[1] === true)).toBe(true);
  }, 60000);

  it('함수 이름/시그니처 불일치를 거절한다', async () => {
    expect((await mergeErr(AGE_OK.replace('agePrice', 'age_price'), DISCOUNT_OK)).errorType).toBe('InvalidSignature');
    expect((await mergeErr(AGE_OK.replace('(age)', '(a)'), DISCOUNT_OK)).errorType).toBe('InvalidSignature');
    expect((await mergeErr(AGE_OK, DISCOUNT_OK.replace('(price, isWeekend)', '(price)'))).errorType).toBe('InvalidSignature');
    expect((await mergeErr(AGE_OK, DISCOUNT_OK.replace('(price, isWeekend)', '(price, isWeekend=False)'))).errorType).toBe('InvalidSignature');
  }, 60000);

  it('문법 오류를 SyntaxError 객체로 반환하며 내부 정보를 노출하지 않는다', async () => {
    const e = await mergeErr('def agePrice(age)\n    return 1\n', DISCOUNT_OK);
    expect(e.errorType).toBe('SyntaxError');
    expect(Object.keys(e).sort()).toEqual(['errorMessage', 'errorType']);
    expect(e.errorMessage).not.toMatch(/Traceback|pyodide|node_modules|[A-Z]:\\/i);
  }, 60000);

  it('필수 함수 누락, 중복, 이름 충돌, 지원하지 않는 코드를 구분한다', async () => {
    expect((await mergeErr('', DISCOUNT_OK)).errorType).toBe('MissingFunction');
    expect((await mergeErr(AGE_OK + AGE_OK, DISCOUNT_OK)).errorType).toBe('DuplicateFunction');
    expect((await mergeErr(AGE_OK + 'def finalPrice(a, b):\n    return 0\n', DISCOUNT_OK)).errorType).toBe('NameConflict');
    expect((await mergeErr(AGE_OK, DISCOUNT_OK + AGE_OK)).errorType).toBe('NameConflict');
    expect((await mergeErr('BASE = 5000\n' + AGE_OK, DISCOUNT_OK)).errorType).toBe('UnsupportedCode');
    expect((await mergeErr(AGE_OK, 'print("hi")\n' + DISCOUNT_OK)).errorType).toBe('UnsupportedCode');
    expect((await mergeErr('@staticmethod\n' + AGE_OK, DISCOUNT_OK)).errorType).toBe('UnsupportedCode');
  }, 90000);

  it('결합 시 학생 코드를 실행하지 않는다', async () => {
    const e = await mergeErr('while True:\n    pass\n' + AGE_OK, DISCOUNT_OK);
    expect(e.errorType).toBe('UnsupportedCode');
  }, 60000);

  it('기존 함수별 채점은 그대로 동작한다', async () => {
    expect((await runTests(AGE_OK, 'agePrice')).status).toBe('passed');
    expect((await runTests(DISCOUNT_OK, 'weekendDiscount')).status).toBe('passed');
  }, 60000);
});
