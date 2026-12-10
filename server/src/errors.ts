import type { ApiError } from '../../shared/types';

// 계약 8장의 HTTP 상태코드: 400 입력, 401 인증, 403 권한/단계, 404 리소스, 409 충돌, 429 제한, 500 내부 오류.
export type AppErrorStatus = 400 | 401 | 403 | 404 | 409 | 429 | 500;

export class AppError extends Error {
  readonly status: AppErrorStatus;
  readonly code: string;

  constructor(status: AppErrorStatus, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }

  static badRequest(message: string, code = 'bad_request'): AppError {
    return new AppError(400, code, message);
  }

  static unauthorized(message: string, code = 'unauthorized'): AppError {
    return new AppError(401, code, message);
  }

  static forbidden(message: string, code = 'forbidden'): AppError {
    return new AppError(403, code, message);
  }

  static notFound(message: string, code = 'not_found'): AppError {
    return new AppError(404, code, message);
  }

  static conflict(message: string, code = 'conflict'): AppError {
    return new AppError(409, code, message);
  }

  static tooManyRequests(message: string, code = 'too_many_requests'): AppError {
    return new AppError(429, code, message);
  }

  static internal(message = '서버 내부 오류가 발생했습니다.', code = 'internal_error'): AppError {
    return new AppError(500, code, message);
  }
}

export function toApiError(code: string, message: string): ApiError {
  return { error: { code, message } };
}
