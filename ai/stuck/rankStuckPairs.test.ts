import { describe, expect, it } from 'vitest';
import { STUCK_THRESHOLD_SECONDS } from '../../shared/constants';
import type { ProgressSummary } from '../../shared/types';
import { isStuck, rankStuckPairs } from './rankStuckPairs';

const NOW = '2026-12-10T10:10:00.000Z';
const secondsAgo = (s: number): string => new Date(Date.parse(NOW) - s * 1000).toISOString();

function summary(overrides: Partial<ProgressSummary> = {}): ProgressSummary {
  return {
    pairId: 'pair-1',
    stage: 'implement',
    currentFunctionId: 'agePrice',
    leaderId: 'student-a',
    functionStartedAt: secondsAgo(100),
    lastActivityAt: secondsAgo(10),
    lastRunAt: null,
    lastPassedAt: null,
    latestStatus: null,
    passedCount: 0,
    totalCount: 5,
    consecutiveFailures: 0,
    ...overrides,
  } as ProgressSummary;
}

describe('isStuck', () => {
  it('경계: 299초는 아님, 300초는 막힘', () => {
    expect(STUCK_THRESHOLD_SECONDS).toBe(300);
    expect(isStuck(summary({ functionStartedAt: secondsAgo(299) }), NOW)).toEqual({
      stuck: false,
      stuckSeconds: 299,
      reason: 'under_threshold',
    });
    expect(isStuck(summary({ functionStartedAt: secondsAgo(300) }), NOW)).toEqual({
      stuck: true,
      stuckSeconds: 300,
      reason: 'stuck_over_threshold',
    });
  });

  it('초 단위는 내림한다', () => {
    const started = new Date(Date.parse(NOW) - 299_900).toISOString();
    expect(isStuck(summary({ functionStartedAt: started }), NOW).stuckSeconds).toBe(299);
  });

  it('현재 함수 통과 시 해제된다(functionStartedAt 이후 통과)', () => {
    const passed = isStuck(
      summary({ functionStartedAt: secondsAgo(600), lastPassedAt: secondsAgo(100) }),
      NOW,
    );
    expect(passed).toEqual({ stuck: false, stuckSeconds: 0, reason: 'passed' });
  });

  it('이전 함수의 통과 기록(functionStartedAt 이전)은 통과로 보지 않는다', () => {
    const result = isStuck(
      summary({ functionStartedAt: secondsAgo(600), lastPassedAt: secondsAgo(900) }),
      NOW,
    );
    expect(result).toMatchObject({ stuck: true, stuckSeconds: 600 });
  });

  it.each(['design', 'evaluate', 'wrapup'] as const)('%s 단계는 항상 false', (stage) => {
    expect(isStuck(summary({ stage, functionStartedAt: secondsAgo(9999) }), NOW)).toEqual({
      stuck: false,
      stuckSeconds: 0,
      reason: 'not_implement_stage',
    });
  });

  it('implement인데 functionStartedAt이 null이면 missing_function_started_at', () => {
    expect(isStuck(summary({ functionStartedAt: null }), NOW)).toEqual({
      stuck: false,
      stuckSeconds: 0,
      reason: 'missing_function_started_at',
    });
  });

  it('시작 시각이 now보다 미래면 0초', () => {
    expect(isStuck(summary({ functionStartedAt: secondsAgo(-50) }), NOW).stuckSeconds).toBe(0);
  });
});

describe('rankStuckPairs', () => {
  it('빈 배열은 빈 배열', () => {
    expect(rankStuckPairs([], NOW)).toEqual([]);
  });

  it('stuck 우선 → stuckSeconds 내림차순, priorityRank는 모든 짝에 1부터', () => {
    const result = rankStuckPairs(
      [
        summary({ pairId: 'p-under', functionStartedAt: secondsAgo(200) }),
        summary({ pairId: 'p-stuck-short', functionStartedAt: secondsAgo(400) }),
        summary({ pairId: 'p-stuck-long', functionStartedAt: secondsAgo(900) }),
        summary({ pairId: 'p-design', stage: 'design', functionStartedAt: null }),
      ],
      NOW,
    );
    expect(result.map((r) => [r.pairId, r.priorityRank, r.stuck])).toEqual([
      ['p-stuck-long', 1, true],
      ['p-stuck-short', 2, true],
      ['p-under', 3, false],
      ['p-design', 4, false],
    ]);
  });

  it('stuckSeconds가 같으면 consecutiveFailures 내림차순, 그것도 같으면 pairId 오름차순', () => {
    const result = rankStuckPairs(
      [
        summary({ pairId: 'p-c', functionStartedAt: secondsAgo(400), consecutiveFailures: 1 }),
        summary({ pairId: 'p-b', functionStartedAt: secondsAgo(400), consecutiveFailures: 3 }),
        summary({ pairId: 'p-a', functionStartedAt: secondsAgo(400), consecutiveFailures: 1 }),
      ],
      NOW,
    );
    expect(result.map((r) => r.pairId)).toEqual(['p-b', 'p-a', 'p-c']);
    expect(result.map((r) => r.consecutiveFailures)).toEqual([3, 1, 1]);
  });

  it('통과한 짝은 stuck이 풀려 뒤로 간다', () => {
    const result = rankStuckPairs(
      [
        summary({ pairId: 'p-pass', functionStartedAt: secondsAgo(900), lastPassedAt: secondsAgo(10) }),
        summary({ pairId: 'p-stuck', functionStartedAt: secondsAgo(310) }),
      ],
      NOW,
    );
    expect(result.map((r) => [r.pairId, r.reason])).toEqual([
      ['p-stuck', 'stuck_over_threshold'],
      ['p-pass', 'passed'],
    ]);
  });

  it('입력 배열과 요소를 수정하지 않는다', () => {
    const input = [
      summary({ pairId: 'p-2', functionStartedAt: secondsAgo(100) }),
      summary({ pairId: 'p-1', functionStartedAt: secondsAgo(500) }),
    ];
    const snapshot = JSON.parse(JSON.stringify(input));
    rankStuckPairs(input, NOW);
    expect(input).toEqual(snapshot);
    expect(input.map((s) => s.pairId)).toEqual(['p-2', 'p-1']);
  });
});
