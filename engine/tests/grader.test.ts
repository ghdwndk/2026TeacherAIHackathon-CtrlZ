import { describe, expect, it } from 'vitest';
import { getCommonTests } from '../fixtures';
import { runTests } from '../grader';
import { getStarterCode } from '../starter';
import { getSandboxAvailability } from '../sandbox/host';

// pyodide가 없는 환경에서는 실행이 필요한 테스트를 건너뛴다.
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

suite('runTests', () => {
  it('정답 코드는 전체 통과하고 checks는 실제 조건 검사 횟수이다', async () => {
    const age = await runTests(AGE_OK, 'agePrice', getCommonTests('agePrice'));
    expect(age).toEqual({
      status: 'passed', passedCount: 6, totalCount: 6, failedInputs: [],
      errorType: null, errorMessage: null, stdout: '', checks: 10,
    });
    const discount = await runTests(DISCOUNT_OK, 'weekendDiscount', getCommonTests('weekendDiscount'));
    expect(discount.status).toBe('passed');
    expect(discount.totalCount).toBe(6);
  }, 60000);

  it('tests를 생략하면 공통 테스트를 사용한다', async () => {
    expect((await runTests(AGE_OK, 'agePrice')).status).toBe('passed');
  }, 30000);

  it('13세/18세 경계값 오류를 실패 입력으로 보고한다', async () => {
    const wrong = AGE_OK.replace('age <= 13', 'age < 13').replace('age <= 18', 'age < 18');
    const r = await runTests(wrong, 'agePrice');
    expect(r.status).toBe('failed');
    expect(r.passedCount).toBe(4);
    expect(r.failedInputs).toEqual([
      { input: [13], expected: 5000, actual: 7000 },
      { input: [18], expected: 7000, actual: 10000 },
    ]);
  }, 30000);

  it('조건 순서 오류를 오답으로 처리한다', async () => {
    const code = `def agePrice(age):
    if age <= 18:
        return 7000
    elif age <= 13:
        return 5000
    return 10000
`;
    const r = await runTests(code, 'agePrice');
    expect(r.status).toBe('failed');
    expect(r.failedInputs.map((f) => f.input)).toEqual([[0], [13]]);
  }, 30000);

  it('주말 할인 누락과 중복 적용을 구분해 오답 처리한다', async () => {
    const missing = await runTests('def weekendDiscount(price, isWeekend):\n    return price\n', 'weekendDiscount');
    expect(missing.status).toBe('failed');
    expect(missing.passedCount).toBe(3);
    expect(missing.failedInputs.every((f) => f.input[1] === true)).toBe(true);
    const twice = await runTests(
      'def weekendDiscount(price, isWeekend):\n    if isWeekend:\n        price -= 1000\n        price -= 1000\n    return price\n',
      'weekendDiscount',
    );
    expect(twice.failedInputs.map((f) => f.actual)).toEqual([3000, 5000, 8000]);
  }, 60000);

  it('함수 미정의와 잘못된 함수명은 error이며 정답을 노출하지 않는다', async () => {
    for (const code of ['', 'def agePrices(age):\n    return 5000\n', 'x = 1']) {
      const r = await runTests(code, 'agePrice');
      expect(r.status).toBe('error');
      expect(r.errorType).toBe('NameError');
      expect(r.passedCount).toBe(0);
      expect(r.totalCount).toBe(6);
      expect(r.failedInputs).toEqual([]);
    }
  }, 90000);

  it('정수가 아닌 반환값은 오답이며 actual을 안전하게 기록한다', async () => {
    const cases: Array<[string, unknown]> = [
      ['return "5000"', '5000'],
      ['return True', true],
      ['return 5000.0', 5000],
      ['return None', null],
      ['pass', null],
      ['return [5000]', null],
      ['return float("nan")', null],
      ['return 2 ** 80', null],
    ];
    for (const [body, actual] of cases) {
      const r = await runTests(`def agePrice(age):\n    ${body}\n`, 'agePrice', [{ input: [0], expected: 5000 }]);
      expect(r.status, body).toBe('failed');
      expect(r.failedInputs, body).toEqual([{ input: [0], expected: 5000, actual }]);
    }
  }, 180000);

  it('문법 오류와 실행 오류는 error이다', async () => {
    const syn = await runTests('def agePrice(age)\n    return 1', 'agePrice');
    expect(syn.status).toBe('error');
    expect(syn.errorType).toBe('SyntaxError');
    const run = await runTests('def agePrice(age):\n    if age == 14:\n        return 1 / 0\n    return 5000\n', 'agePrice');
    expect(run.status).toBe('error');
    expect(run.errorType).toBe('ZeroDivisionError');
    expect(run.totalCount).toBe(6);
  }, 60000);

  it('오류 발생 전 통과 수만 세고 오류 테스트는 failedInputs에 넣지 않는다', async () => {
    const code = 'def agePrice(age):\n    if age == 14:\n        return 1 / 0\n    return 5000 if age <= 13 else 7000\n';
    const r = await runTests(code, 'agePrice');
    expect(r.status).toBe('error');
    expect(r.passedCount).toBe(2);
    expect(r.failedInputs).toEqual([]);
  }, 30000);

  it('무한 루프는 timeout이며 완료한 테스트 수를 보존한다', async () => {
    const code = 'def agePrice(age):\n    if age >= 14:\n        while True:\n            pass\n    return 5000\n';
    const r = await runTests(code, 'agePrice');
    expect(r.status).toBe('timeout');
    expect(r.passedCount).toBe(2);
    expect(r.totalCount).toBe(6);
    expect(r.failedInputs).toEqual([]);
    expect(r.errorType).toBe('Timeout');
  }, 30000);

  it('테스트 간 전역 상태가 공유되지 않는다', async () => {
    const code = 'calls = 0\ndef agePrice(age):\n    global calls\n    calls += 1\n    return 5000 if calls == 1 else -1\n';
    const r = await runTests(code, 'agePrice', [
      { input: [1], expected: 5000 },
      { input: [2], expected: 5000 },
    ]);
    expect(r.status).toBe('passed');
  }, 30000);

  it('빈 코드와 뼈대 코드는 같은 기준으로 채점된다', async () => {
    const blank = await runTests(getStarterCode('agePrice', 'blank'), 'agePrice');
    const skeleton = await runTests(getStarterCode('agePrice', 'skeleton'), 'agePrice');
    expect(blank.status).toBe('error');
    expect(skeleton.status).toBe('failed');
    expect(skeleton.passedCount).toBe(0);
    expect(skeleton.failedInputs).toHaveLength(6);
    expect(skeleton.failedInputs.every((f) => f.actual === null)).toBe(true);
  }, 60000);

  it('지원하지 않는 functionId와 빈 tests는 거부한다', async () => {
    await expect(runTests('', 'nope' as never)).rejects.toThrow(RangeError);
    await expect(runTests('', 'agePrice', [])).rejects.toThrow(RangeError);
  });
});
