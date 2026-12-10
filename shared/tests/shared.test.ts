import { describe, expect, expectTypeOf, it } from 'vitest';
import * as constants from '../constants';
import { DATASETS, REPRESENTATIVE_AGES, createVisitors } from '../datasets';
import {
  COACH_REJECT_REASONS,
  COMPARISON_ORDERS,
  DATASET_IDS,
  FUNCTION_IDS,
  HINT_TYPES,
  RUN_STATUSES,
  STAGES,
  START_MODES,
  STUDENT_SLOTS,
} from '../types';
import type {
  AiModule,
  EngineModule,
  InternalFailedInput,
  MakeQuestionContext,
  PublicFailedInput,
  PublicRunResult,
  RunResult,
  ServerModule,
} from '../types';

describe('공통 상수 (CONTRACT 2장)', () => {
  it('이름과 값이 계약과 정확히 일치한다', () => {
    expect({ ...constants }).toEqual({
      PAIR_SIZE: 2,
      MAX_PAIRS: 12,
      CHILD_MAX_AGE: 13,
      TEEN_MAX_AGE: 18,
      CHILD_PRICE: 5000,
      TEEN_PRICE: 7000,
      ADULT_PRICE: 10000,
      WEEKEND_DISCOUNT: 1000,
      VISITOR_COUNT: 1000,
      PEER_POLL_INTERVAL_MS: 2500,
      TEACHER_POLL_INTERVAL_MS: 2500,
      STUCK_THRESHOLD_SECONDS: 300,
      AI_MAX_REGENERATIONS: 2,
      EXEC_TIMEOUT_MS: 3000,
      PERFORMANCE_TIMEOUT_MS: 10000,
      MAX_CODE_BYTES: 16384,
      MAX_OUTPUT_BYTES: 4096,
      MAX_GUESS_LENGTH: 500,
      MAX_REASON_LENGTH: 300,
      MAX_QUESTION_LENGTH: 300,
    });
  });
});

describe('공통 값 집합 (CONTRACT 2장, 6장)', () => {
  it('허용 값이 계약과 일치한다', () => {
    expect(STAGES).toEqual(['design', 'implement', 'evaluate', 'wrapup']);
    expect(FUNCTION_IDS).toEqual(['agePrice', 'weekendDiscount', 'finalPrice']);
    expect(START_MODES).toEqual(['blank', 'skeleton']);
    expect(RUN_STATUSES).toEqual(['passed', 'failed', 'error', 'timeout']);
    expect(HINT_TYPES).toEqual(['find', 'understand', 'check']);
    expect(DATASET_IDS).toEqual(['weekday-600-300-100', 'weekend-200-200-600']);
    expect(COMPARISON_ORDERS).toEqual(['childFirst', 'adultFirst']);
    expect(STUDENT_SLOTS).toEqual(['A', 'B']);
  });

  it('canUseCoach 거절 사유 12종이 중복 없이 정의된다', () => {
    expect(COACH_REJECT_REASONS).toHaveLength(12);
    expect(new Set(COACH_REJECT_REASONS).size).toBe(12);
    expect(COACH_REJECT_REASONS).toContain('new_guess_required');
    expect(COACH_REJECT_REASONS).toContain('request_in_progress');
  });
});

describe('고정 성능 데이터셋 (CONTRACT 7장)', () => {
  it('데이터셋 ID와 정의가 1:1로 대응한다', () => {
    expect(Object.keys(DATASETS).sort()).toEqual([...DATASET_IDS].sort());
    for (const id of DATASET_IDS) {
      expect(DATASETS[id].datasetId).toBe(id);
    }
  });

  it('평일/주말 분포, 요일, 기준 기대값이 계약과 일치한다', () => {
    expect(DATASETS['weekday-600-300-100']).toEqual({
      datasetId: 'weekday-600-300-100',
      childCount: 600,
      teenCount: 300,
      adultCount: 100,
      isWeekend: false,
      expectedReferenceChecks: { childFirst: 1400, adultFirst: 1900 },
    });
    expect(DATASETS['weekend-200-200-600']).toEqual({
      datasetId: 'weekend-200-200-600',
      childCount: 200,
      teenCount: 200,
      adultCount: 600,
      isWeekend: true,
      expectedReferenceChecks: { childFirst: 1800, adultFirst: 1400 },
    });
  });

  it('각 데이터셋의 방문객 수가 VISITOR_COUNT이다', () => {
    for (const id of DATASET_IDS) {
      const d = DATASETS[id];
      expect(d.childCount + d.teenCount + d.adultCount).toBe(constants.VISITOR_COUNT);
      expect(createVisitors(id)).toHaveLength(constants.VISITOR_COUNT);
    }
  });

  it('대표 나이 10/16/25를 어린이→청소년→성인 순서로 생성한다', () => {
    expect(REPRESENTATIVE_AGES).toEqual({ child: 10, teen: 16, adult: 25 });
    const visitors = createVisitors('weekday-600-300-100');
    expect(visitors[0]).toEqual({ age: 10, isWeekend: false });
    expect(visitors[599]?.age).toBe(10);
    expect(visitors[600]?.age).toBe(16);
    expect(visitors[899]?.age).toBe(16);
    expect(visitors[900]?.age).toBe(25);
    expect(visitors[999]?.age).toBe(25);
    expect(createVisitors('weekend-200-200-600').every((v) => v.isWeekend)).toBe(true);
  });

  it('대표 나이가 요금 구간 상수와 맞는다', () => {
    expect(REPRESENTATIVE_AGES.child).toBeLessThanOrEqual(constants.CHILD_MAX_AGE);
    expect(REPRESENTATIVE_AGES.teen).toBeGreaterThan(constants.CHILD_MAX_AGE);
    expect(REPRESENTATIVE_AGES.teen).toBeLessThanOrEqual(constants.TEEN_MAX_AGE);
    expect(REPRESENTATIVE_AGES.adult).toBeGreaterThan(constants.TEEN_MAX_AGE);
  });
});

describe('모듈 인터페이스 (컴파일 타임 계약)', () => {
  it('A/B/C 인터페이스를 계약 시그니처대로 구현할 수 있다', async () => {
    const engine: EngineModule = {
      getStarterCode: () => 'def agePrice(age):\n    pass\n',
      runTests: () => ({
        status: 'passed',
        passedCount: 6,
        totalCount: 6,
        failedInputs: [],
        errorType: null,
        errorMessage: null,
        stdout: '',
        checks: null,
      }),
      mergeFunctions: () => 'merged',
      countVisitors: (_code, _fn, datasetId) => ({
        datasetId,
        visitors: 1000,
        passedCount: 12,
        totalCount: 12,
        measurable: false,
        checks: null,
        ageChecks: null,
        discountChecks: null,
        reason: 'unsupported',
      }),
      compareReferenceMethods: (datasetId) => ({
        datasetId,
        visitors: 1000,
        childFirstChecks: DATASETS[datasetId].expectedReferenceChecks.childFirst,
        adultFirstChecks: DATASETS[datasetId].expectedReferenceChecks.adultFirst,
      }),
    };
    const ai: AiModule = {
      makeQuestion: () => ({ question: '?', filtered: false, retries: 0, fallback: true, durationMs: 1 }),
      validateFeedback: (f) => ({ valid: true, sanitized: f }),
      rankStuckPairs: () => [],
    };
    const server: ServerModule = {
      canUseCoach: () => ({ allowed: false, reason: 'design_required' }),
    };

    expect((await engine.compareReferenceMethods('weekday-600-300-100')).childFirstChecks).toBe(1400);
    expect((await ai.validateFeedback({ helpful: true, reason: '도움됨' })).valid).toBe(true);
    const gate = await server.canUseCoach('P01', 'R1', {
      actorId: 'P01-A',
      guess: 'g',
      hintType: 'find',
      reason: 'r',
      requestId: 'q1',
    });
    expect(gate.reason).toBe('design_required');
  });

  it('공개 타입에는 내부 채점 필드가 타입 수준에서 존재하지 않는다', () => {
    expectTypeOf<keyof PublicFailedInput>().toEqualTypeOf<'input'>();
    expectTypeOf<Extract<keyof PublicRunResult, 'expected' | 'actual' | 'checks'>>().toEqualTypeOf<never>();
    expectTypeOf<keyof InternalFailedInput>().toEqualTypeOf<'input' | 'expected' | 'actual'>();
    expectTypeOf<MakeQuestionContext['failedInputs']>().toEqualTypeOf<PublicFailedInput[]>();
  });

  it('공개 실행 결과에는 expected/actual이 없다', () => {
    const internal: RunResult = {
      runId: 'R1',
      pairId: 'P01',
      functionId: 'agePrice',
      codeVersion: 1,
      status: 'failed',
      passedCount: 5,
      totalCount: 6,
      failedInputs: [{ input: [13], expected: 5000, actual: 7000 }],
      errorType: null,
      errorMessage: null,
      stdout: '',
      checks: null,
      createdAt: '2026-12-10T00:00:00.000Z',
    };
    const publicResult: PublicRunResult = {
      runId: internal.runId,
      pairId: internal.pairId,
      functionId: internal.functionId,
      codeVersion: internal.codeVersion,
      status: internal.status,
      passedCount: internal.passedCount,
      totalCount: internal.totalCount,
      failedInputs: internal.failedInputs.map(({ input }) => ({ input })),
      errorType: internal.errorType,
      errorMessage: internal.errorMessage,
      stdout: internal.stdout,
      createdAt: internal.createdAt,
    };
    expect(JSON.stringify(publicResult)).not.toMatch(/expected|actual/);
  });
});
