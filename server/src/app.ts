import express from 'express';
import type { Express } from 'express';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler';
import type { ErrorLogger } from './middleware/errorHandler';
import { createHealthRouter } from './routes/health';

export interface AppOptions {
  logger?: ErrorLogger;
  now?: () => Date;
}

/** 서버 실행과 분리된 Express 앱 팩토리. 테스트에서 포트 없이 재사용한다. */
export function createApp(options: AppOptions = {}): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.use(createHealthRouter(options.now));

  app.use(notFoundHandler);
  app.use(createErrorHandler(options.logger));
  return app;
}
