import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

const silentLogger = { error: () => undefined };
const fixedNow = () => new Date('2026-12-10T00:00:00.000Z');

describe('GET /health', () => {
  const app = createApp({ logger: silentLogger, now: fixedNow });

  it('200과 공통 성공 형식 { data }를 반환한다', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({
      data: { status: 'ok', checkedAt: '2026-12-10T00:00:00.000Z' },
    });
  });

  it('DB·AI 연결 상태를 표시하지 않는다', async () => {
    const res = await request(app).get('/health');
    expect(JSON.stringify(res.body)).not.toMatch(/database|supabase|\bdb\b|\bai\b/i);
  });

  it('x-powered-by 헤더를 노출하지 않는다', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('공통 오류 응답', () => {
  const app = createApp({ logger: silentLogger });

  it('존재하지 않는 경로는 404와 { error: { code, message } }를 반환한다', async () => {
    const res = await request(app).get('/api/v1/unknown');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'not_found', message: '요청한 경로를 찾을 수 없습니다.' },
    });
  });

  it('잘못된 JSON 본문은 400 invalid_json을 반환하고 내부 정보를 노출하지 않는다', async () => {
    const res = await request(app)
      .post('/anything')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'invalid_json', message: '요청 JSON 형식이 올바르지 않습니다.' },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/stack|SyntaxError|node_modules/);
  });
});
