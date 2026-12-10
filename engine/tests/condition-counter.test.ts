import { describe, expect, it } from 'vitest';
import { executePython, getSandboxAvailability } from '../sandbox/host';

const availability = getSandboxAvailability();
// pyodide가 설치되지 않은 환경에서는 실행이 필요한 테스트를 건너뛴다.
const suite = describe.skipIf(!availability.available);

const AGE = `
def agePrice(age):
    if age <= 13:
        return 5000
    elif age <= 18:
        return 7000
    else:
        return 10000
`;

const calls = (name: string, ...args: number[]) =>
  args.map((a) => ({ functionName: name, args: [a] }));

suite('AST condition counter (prototype)', () => {
  it('if가 참이면 1회, elif가 참이면 2회, else 진입도 2회', async () => {
    const r = await executePython(AGE, { countChecks: true, calls: calls('agePrice', 10, 15, 30) });
    expect(r.status).toBe('ok');
    expect(r.callChecks).toEqual([1, 2, 2]);
    expect(r.checks).toBe(5);
  }, 40000);

  it('중첩된 if는 실제 평가된 조건만 센다', async () => {
    const code = `
def f(a, b):
    if a > 0:
        if b > 0:
            return 1
        return 2
    return 3
`;
    const r = await executePython(code, {
      countChecks: true,
      calls: [
        { functionName: 'f', args: [1, 1] },
        { functionName: 'f', args: [1, -1] },
        { functionName: 'f', args: [-1, 1] },
      ],
    });
    expect(r.callChecks).toEqual([2, 2, 1]);
    expect(r.calls.map((c) => c.value)).toEqual([1, 2, 3]);
  }, 40000);

  it('and/or 복합 조건식은 if 하나당 1회이며 단락 평가가 유지된다', async () => {
    const code = `
def probe(name, value):
    print(name)
    return value
def f(x):
    if probe('a', x > 0) and probe('b', x > 10):
        return 1
    elif probe('c', x < -5) or probe('d', x == 0):
        return 2
    return 3
`;
    const r = await executePython(code, {
      countChecks: true,
      calls: [{ functionName: 'f', args: [-1] }],
    });
    expect(r.callChecks).toEqual([2]);
    expect(r.stdout).toBe('a\nc\nd\n');
    expect(r.calls[0]?.value).toBe(3);
  }, 40000);

  it('조건문이 없으면 0회(null과 구분)', async () => {
    const r = await executePython('def f(x):\n    return x + 1', {
      countChecks: true,
      calls: calls('f', 1),
    });
    expect(r.checks).toBe(0);
    expect(r.callChecks).toEqual([0]);
  }, 40000);

  it('조건식은 한 번만 평가된다(부작용 횟수 일치)', async () => {
    const code = `
def tick(v):
    print('t')
    return v
def f(x):
    if tick(x > 5):
        return 1
    elif tick(x > 2):
        return 2
    return 3
`;
    const r = await executePython(code, { countChecks: true, calls: calls('f', 3) });
    expect(r.stdout).toBe('t\nt\n');
    expect(r.checks).toBe(2);
  }, 40000);

  it('계측 전후 반환값·출력이 동일하다', async () => {
    const code = `${AGE}
def g(x):
    total = 0
    for i in range(x):
        if i % 2 == 0:
            total += i
        elif i % 3 == 0:
            total -= 1
    print(total)
    return total
`;
    const specs = [...calls('agePrice', 1, 13, 14, 18, 19, 100), ...calls('g', 0, 7)];
    const plain = await executePython(code, { calls: specs });
    const counted = await executePython(code, { calls: specs, countChecks: true });
    expect(counted.calls).toEqual(plain.calls);
    expect(counted.stdout).toBe(plain.stdout);
    expect(plain.checks).toBeNull();
    expect(counted.checks).toBe(counted.callChecks.reduce((a, b) => a + b, 0));
  }, 80000);

  it('while은 계산하지 않고, 삼항·컴프리헨션 if는 측정 불가로 처리한다', async () => {
    const loop = await executePython('def f(x):\n    n = 0\n    while n < 3:\n        n += 1\n    return n', {
      countChecks: true,
      calls: calls('f', 1),
    });
    expect(loop.calls[0]?.value).toBe(3);
    expect(loop.checks).toBe(0);
    const ternary = await executePython('def f(x):\n    return 1 if x else 2', {
      countChecks: true,
      calls: calls('f', 1),
    });
    expect(ternary.calls[0]?.value).toBe(1);
    expect(ternary.checks).toBeNull();
    expect(ternary.checksReason).toBe('unsupported_syntax');
  }, 60000);

  it('예약 이름을 쓰면 계측 불가(null)로 두고 코드는 그대로 실행한다', async () => {
    const r = await executePython('__ctrlz_check = 1\ndef f(x):\n    if x:\n        return 1\n    return 0', {
      countChecks: true,
      calls: calls('f', 1),
    });
    expect(r.status).toBe('ok');
    expect(r.checks).toBeNull();
    expect(r.calls[0]?.value).toBe(1);
  }, 40000);

  it('문법 오류와 실행 오류는 기존대로 보고하며 오류 전 검사 횟수를 보존한다', async () => {
    const syn = await executePython('if x\n  pass', { countChecks: true });
    expect(syn.status).toBe('syntaxError');
    expect(syn.checks).toBeNull();
    const err = await executePython('def f(x):\n    if x:\n        return 1 / 0\n    return 0', {
      countChecks: true,
      calls: calls('f', 1),
    });
    expect(err.status).toBe('runtimeError');
    expect(err.errorType).toBe('ZeroDivisionError');
    expect(err.checks).toBe(1);
  }, 80000);
});
