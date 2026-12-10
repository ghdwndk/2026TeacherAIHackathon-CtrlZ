import { Router } from 'express';
import type { ApiSuccess, IsoTimestamp } from '../../../shared/types';

export interface HealthData {
  status: 'ok';
  checkedAt: IsoTimestamp;
}

/** 개발용 헬스체크. 서버 프로세스 동작만 알리며 DB·AI 연결 상태는 표시하지 않는다. */
export function createHealthRouter(now: () => Date = () => new Date()): Router {
  const router = Router();
  router.get('/health', (_req, res) => {
    const body: ApiSuccess<HealthData> = {
      data: { status: 'ok', checkedAt: now().toISOString() },
    };
    res.status(200).json(body);
  });
  return router;
}
