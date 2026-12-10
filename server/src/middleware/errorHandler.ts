import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError, toApiError } from '../errors';

export interface ErrorLogger {
  error: (...args: unknown[]) => void;
}

interface BodyParserError {
  type: string;
  status: number;
}

function isBodyParserError(err: unknown): err is BodyParserError {
  if (typeof err !== 'object' || err === null) return false;
  const candidate = err as Partial<BodyParserError>;
  return (
    typeof candidate.type === 'string' &&
    typeof candidate.status === 'number' &&
    candidate.status >= 400 &&
    candidate.status < 500
  );
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(AppError.notFound('요청한 경로를 찾을 수 없습니다.'));
};

/** 모든 오류를 { error: { code, message } }로 변환한다. 내부 정보(스택, 원본 메시지)는 응답에 포함하지 않는다. */
export function createErrorHandler(logger: ErrorLogger = console): ErrorRequestHandler {
  return (err, _req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    if (err instanceof AppError) {
      res.status(err.status).json(toApiError(err.code, err.message));
      return;
    }

    if (isBodyParserError(err)) {
      if (err.type === 'entity.parse.failed') {
        res.status(400).json(toApiError('invalid_json', '요청 JSON 형식이 올바르지 않습니다.'));
      } else if (err.type === 'entity.too.large') {
        res.status(400).json(toApiError('payload_too_large', '요청 본문이 너무 큽니다.'));
      } else {
        res.status(400).json(toApiError('bad_request', '요청을 처리할 수 없습니다.'));
      }
      return;
    }

    logger.error('Unhandled server error:', err instanceof Error ? err.name : typeof err);
    const internal = AppError.internal();
    res.status(internal.status).json(toApiError(internal.code, internal.message));
  };
}
