import { STUCK_THRESHOLD_SECONDS } from '../../shared/constants';
import type { IsoTimestamp, ProgressSummary, StuckResult } from '../../shared/types';

export type StuckReason =
  | 'stuck_over_threshold'
  | 'under_threshold'
  | 'passed'
  | 'not_implement_stage'
  | 'missing_function_started_at';

export interface StuckJudgement {
  stuck: boolean;
  stuckSeconds: number;
  reason: StuckReason;
}

function toMs(value: IsoTimestamp | null): number | null {
  if (value === null) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * 막힘 판단 규칙(팀 합의로 바뀔 수 있어 한 곳에 모아 둔다). AI 사용 횟수는 쓰지 않는다.
 * 현재 함수 통과: lastPassedAt이 null이 아니고 functionStartedAt 이후.
 */
export function isStuck(summary: ProgressSummary, now: IsoTimestamp): StuckJudgement {
  if (summary.stage !== 'implement') {
    return { stuck: false, stuckSeconds: 0, reason: 'not_implement_stage' };
  }
  const startedMs = toMs(summary.functionStartedAt);
  if (startedMs === null) {
    return { stuck: false, stuckSeconds: 0, reason: 'missing_function_started_at' };
  }
  const passedMs = toMs(summary.lastPassedAt);
  if (passedMs !== null && passedMs >= startedMs) {
    return { stuck: false, stuckSeconds: 0, reason: 'passed' };
  }
  const nowMs = toMs(now);
  if (nowMs === null) {
    throw new RangeError('now는 유효한 ISO 8601 시각이어야 합니다.');
  }
  const stuckSeconds = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  return stuckSeconds >= STUCK_THRESHOLD_SECONDS
    ? { stuck: true, stuckSeconds, reason: 'stuck_over_threshold' }
    : { stuck: false, stuckSeconds, reason: 'under_threshold' };
}

/** 입력 배열은 수정하지 않는다. now는 인자로만 받는다. */
export function rankStuckPairs(summaries: ProgressSummary[], now: IsoTimestamp): StuckResult[] {
  const results = summaries.map((summary) => {
    const judgement = isStuck(summary, now);
    return {
      pairId: summary.pairId,
      stuck: judgement.stuck,
      stuckSeconds: judgement.stuckSeconds,
      consecutiveFailures: summary.consecutiveFailures,
      priorityRank: 0,
      reason: judgement.reason,
    };
  });

  results.sort((a, b) => {
    if (a.stuck !== b.stuck) return a.stuck ? -1 : 1;
    if (a.stuckSeconds !== b.stuckSeconds) return b.stuckSeconds - a.stuckSeconds;
    if (a.consecutiveFailures !== b.consecutiveFailures) {
      return b.consecutiveFailures - a.consecutiveFailures;
    }
    return a.pairId < b.pairId ? -1 : a.pairId > b.pairId ? 1 : 0;
  });

  return results.map((result, index) => ({ ...result, priorityRank: index + 1 }));
}
