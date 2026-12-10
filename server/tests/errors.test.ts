import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { AppError, toApiError } from '../src/errors';
import { createErrorHandler } from '../src/middleware/errorHandler';

describe('AppError', () => {
  it.each([
    [AppError.badRequest('x'), 400, 'bad_request'],
    [AppError.unauthorized('x'), 401, 'unauthorized'],
    [AppError.forbidden('x'), 403, 'forbidden'],
    [AppError.notFound('x'), 404, 'not_found'],
    [AppError.conflict('x'), 409, 'conflict'],
    [AppError.tooManyRequests('x'), 429, 'too_many_requests'],
    [AppError.internal(), 500, 'internal_error'],
  ])('계약의 상태코드를 사용한다 (%#)', (error, status, code) => {
    expect(error).toBeInstanceOf(Error);
    expect(error.status).toBe(status);
    expect(error.code).toBe(code);
  });

  it('toApiError는 { error: { code, message } } 형식을 만든다', () => {
    expect(toApiError('c', 'm')).toEqual({ error: { code: 'c', message: 'm' } });
  });
});

describe('createErrorHandler', () => {
  function buildApp(logger = { error: vi.fn() }) {
    const app = express();
    app.get('/app-error', () => {
      throw AppError.conflict('버전이 충돌했습니다.', 'version_conflict');
    });
    app.get('/unexpected', () => {
      throw new Error('connect ECONNREFUSED postgres://user:pw@db.internal:5432/app SECRET_KEY=abc123');
    });
    app.get('/async-unexpected', async () => {
      throw new Error('internal async failure with token=xyz');
    });
    app.use(createErrorHandler(logger));
    return { app, logger };
  }

  it('AppError를 상태코드와 공통 형식으로 변환한다', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/app-error');
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: { code: 'version_conflict', message: '버전이 충돌했습니다.' },
    });
  });

  it('예상하지 못한 오류는 안전한 500을 반환하고 내부 정보를 노출하지 않는다', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/unexpected');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'internal_error', message: '서버 내부 오류가 발생했습니다.' },
    });
    const text = JSON.stringify(res.body) + JSON.stringify(res.headers);
    expect(text).not.toMatch(/ECONNREFUSED|postgres|SECRET_KEY|abc123|stack|at\s.+\(/);
  });

  it('비동기 핸들러의 예외도 안전한 500으로 처리한다', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/async-unexpected');
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toMatch(/token|xyz|async failure/);
  });

  it('서버 로그에는 오류 이름만 남기고 메시지와 비밀값은 기록하지 않는다', async () => {
    const { app, logger } = buildApp();
    await request(app).get('/unexpected');
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logger.error.mock.calls)).not.toMatch(/SECRET_KEY|abc123|postgres/);
  });
});
