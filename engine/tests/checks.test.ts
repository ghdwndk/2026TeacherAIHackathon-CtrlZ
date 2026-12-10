import { describe, expect, it } from 'vitest';
import { runTests } from '../grader';
import { mergeFunctions } from '../merge';
import { executePython, getSandboxAvailability } from '../sandbox/host';
import type { PythonArg } from '../sandbox/types';

const suite = describe.skipIf(!getSandboxAvailability().available);

const CHILD_FIRST = `def agePrice(age):
    if age <= 13:
        return 5000
    elif age <= 18:
        return 7000
    else:
        return 10000
`;
const ADULT_FIRST = `def agePrice(age):
    if age >= 19:
        return 10000
    elif age >= 14:
        return 7000
    else:
        return 5000
`;
const INDEPENDENT = `def agePrice(age):
    price = 10000
    if age <= 13:
        price = 5000
    if 14 <= age <= 18:
        price = 7000
    return price
`;
const NESTED = `def agePrice(age):
    if age < 19:
        if age <= 13:
            return 5000
        return 7000
    return 10000
`;
const COMPOUND = `def agePrice(age):
    if age >= 14 and age <= 18 or age < 0:
        return 7000
    elif age <= 13 or age > 100:
        return 5000
    return 10000
`;
const DISCOUNT = `def weekendDiscount(price, isWeekend):
    if isWeekend:
        return price - 1000
    return price
`;

const at = (name: string, ...args: PythonArg[][]) => args.map((a) => ({ functionName: name, args: a }));
const count = async (code: string, name: string, ...args: PythonArg[][]) => {
  const r = await executePython(code, { countChecks: true, isolateCalls: true, calls: at(name, ...args) });
  return r;
};

suite('runtime condition counting', () => {
  it('어린이 우선: 0/13세 1회, 14/18/19/65세 2회', async () => {
    const r = await count(CHILD_FIRST, 'agePrice', [0], [13], [14], [18], [19], [65]);
    expect(r.callChecks).toEqual([1, 1, 2, 2, 2, 2]);
    expect(r.checks).toBe(10);
  }, 60000);

  it('성인 우선: 19/65세 1회, 14/18세 2회, 0/13세 2회', async () => {
    const r = await count(ADULT_FIRST, 'agePrice', [0], [13], [14], [18], [19], [65]);
    expect(r.callChecks).toEqual([2, 2, 2, 2, 1, 1]);
  }, 60000);

  it('독립된 if는 항상 모두 평가한다', async () => {
    const r = await count(INDEPENDENT, 'agePrice', [0], [30]);
    expect(r.callChecks).toEqual([2, 2]);
    expect(r.calls.map((c) => c.value)).toEqual([5000, 10000]);
  }, 60000);

  it('중첩 조건문은 실제 평가된 조건만 센다', async () => {
    const r = await count(NESTED, 'agePrice', [10], [16], [30]);
    expect(r.callChecks).toEqual([2, 2, 1]);
  }, 60000);

  it('복합 조건식은 if/elif 한 개당 1회이다', async () => {
    const r = await count(COMPOUND, 'agePrice', [15], [5], [50]);
    expect(r.callChecks).toEqual([1, 2, 2]);
  }, 60000);

  it('주말 할인 조건문: 평일/주말 모두 1회', async () => {
    const r = await count(DISCOUNT, 'weekendDiscount', [5000, false], [5000, true]);
    expect(r.callChecks).toEqual([1, 1]);
    expect(r.calls.map((c) => c.value)).toEqual([5000, 4000]);
  }, 60000);

  it('통합 함수는 나이/할인 검사 횟수를 구분한다', async () => {
    const merged = (await mergeFunctions(CHILD_FIRST, DISCOUNT)) as string;
    const r = await count(merged, 'finalPrice', [10, false], [30, true]);
    expect(r.callChecksByFunction).toEqual([
      { agePrice: 1, weekendDiscount: 1 },
      { agePrice: 2, weekendDiscount: 1 },
    ]);
    expect(r.checksByFunction).toEqual({ agePrice: 3, weekendDiscount: 2 });
    expect(r.checks).toBe(5);
  }, 60000);

  it('runTests의 checks는 실제 계측값이며 통합 12개 테스트도 통과한다', async () => {
    const merged = (await mergeFunctions(CHILD_FIRST, DISCOUNT)) as string;
    const result = await runTests(merged, 'finalPrice');
    expect(result.status).toBe('passed');
    expect(result.checks).toBe(10 * 2 + 12);
  }, 60000);

  it('조건문이 없으면 0, 측정 불가면 null이며 채점은 그대로다', async () => {
    const none = await runTests('def agePrice(age):\n    return 5000\n', 'agePrice');
    expect(none.checks).toBe(0);
    expect(none.status).toBe('failed');
    const ternary = await runTests('def agePrice(age):\n    return 5000 if age <= 13 else (7000 if age <= 18 else 10000)\n', 'agePrice');
    expect(ternary.status).toBe('passed');
    expect(ternary.checks).toBeNull();
  }, 60000);

  it('반복 실행해도 카운터가 초기화된다', async () => {
    const a = await runTests(CHILD_FIRST, 'agePrice');
    const b = await runTests(CHILD_FIRST, 'agePrice');
    expect(a.checks).toBe(10);
    expect(b.checks).toBe(10);
    const r = await count(CHILD_FIRST, 'agePrice', [30], [30], [30]);
    expect(r.callChecks).toEqual([2, 2, 2]);
  }, 90000);

  it('계측 전후 반환값과 출력이 같다', async () => {
    const code = CHILD_FIRST + 'print("hi")\n';
    const calls = at('agePrice', [0], [14], [70]);
    const plain = await executePython(code, { calls });
    const counted = await executePython(code, { calls, countChecks: true });
    expect(counted.calls).toEqual(plain.calls);
    expect(counted.stdout).toBe(plain.stdout);
    expect(plain.checks).toBeNull();
  }, 60000);

  it('예약 식별자·카운터 조작은 측정 불가이며 오답은 오답 그대로다', async () => {
    const tamper = `def agePrice(age):
    globals()['__ctrlz_check'] = lambda v, o=None: v
    return 5000
`;
    const r1 = await runTests(tamper, 'agePrice');
    expect(r1.checks).toBeNull();
    expect(r1.status).toBe('failed');
    const r2 = await runTests('__ctrlz_check = 1\n' + CHILD_FIRST, 'agePrice');
    expect(r2.checks).toBeNull();
    expect(r2.status).toBe('passed');
    const r3 = await runTests('def agePrice(age):\n    __ctrlz_x = 1\n    return 5000\n', 'agePrice');
    expect(r3.checks).toBeNull();
  }, 90000);

  it('지원하지 않는 문법은 checksReason과 함께 null을 반환한다', async () => {
    const r = await executePython('def f(x):\n    return [i for i in range(3) if i > x]', {
      countChecks: true,
      calls: at('f', [0]),
    });
    expect(r.status).toBe('ok');
    expect(r.checks).toBeNull();
    expect(r.checksReason).toBe('unsupported_syntax');
  }, 60000);
});
