// 고정 성능 평가 데이터셋 (shared/CONTRACT.md 7장). 정답 fixture·채점 로직이 아니다.
// expectedReferenceChecks는 A의 계측 검증용 기대값이며 학생 코드에 하드코딩하지 않는다.

import { VISITOR_COUNT } from './constants';
import type { ComparisonOrder, DatasetId } from './types';

export type VisitorGroup = 'child' | 'teen' | 'adult';

/** 어린이→청소년→성인 순서로 방문객을 생성한다. */
export const VISITOR_GROUP_ORDER = ['child', 'teen', 'adult'] as const satisfies readonly VisitorGroup[];

export const REPRESENTATIVE_AGES = {
  child: 10,
  teen: 16,
  adult: 25,
} as const satisfies Record<VisitorGroup, number>;

export interface DatasetDefinition {
  datasetId: DatasetId;
  childCount: number;
  teenCount: number;
  adultCount: number;
  isWeekend: boolean;
  expectedReferenceChecks: Record<ComparisonOrder, number>;
}

export const DATASETS = {
  'weekday-600-300-100': {
    datasetId: 'weekday-600-300-100',
    childCount: 600,
    teenCount: 300,
    adultCount: 100,
    isWeekend: false,
    expectedReferenceChecks: { childFirst: 1400, adultFirst: 1900 },
  },
  'weekend-200-200-600': {
    datasetId: 'weekend-200-200-600',
    childCount: 200,
    teenCount: 200,
    adultCount: 600,
    isWeekend: true,
    expectedReferenceChecks: { childFirst: 1800, adultFirst: 1400 },
  },
} as const satisfies Record<DatasetId, DatasetDefinition>;

export interface VisitorSample {
  age: number;
  isWeekend: boolean;
}

/** 데이터셋 정의에 따른 방문객 목록(VISITOR_COUNT명)을 생성한다. */
export function createVisitors(datasetId: DatasetId): VisitorSample[] {
  const dataset: DatasetDefinition = DATASETS[datasetId];
  const counts: Record<VisitorGroup, number> = {
    child: dataset.childCount,
    teen: dataset.teenCount,
    adult: dataset.adultCount,
  };
  const visitors: VisitorSample[] = [];
  for (const group of VISITOR_GROUP_ORDER) {
    for (let i = 0; i < counts[group]; i += 1) {
      visitors.push({ age: REPRESENTATIVE_AGES[group], isWeekend: dataset.isWeekend });
    }
  }
  if (visitors.length !== VISITOR_COUNT) {
    throw new Error(`Dataset ${datasetId} must contain ${VISITOR_COUNT} visitors`);
  }
  return visitors;
}
