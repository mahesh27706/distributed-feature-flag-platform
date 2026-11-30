import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ConflictError, ForbiddenError, NotFoundError } from '../../src/common/errors/app-error';
import { errorHandler } from '../../src/common/middleware/error-handler';
import { requestIdMiddleware } from '../../src/common/middleware/request-id';

function createErrorTestApp() {
  const app = express();
  app.use(express.json());
  app.use(requestIdMiddleware);

  app.get('/not-found', () => {
    throw new NotFoundError('Flag missing');
  });

  app.get('/conflict', () => {
    throw new ConflictError('Duplicate flag key');
  });

  app.get('/forbidden', () => {
    throw new ForbiddenError('Cross-tenant access denied');
  });

  app.get('/crash', () => {
    throw new Error('Sensitive internal stack detail');
  });

  app.post('/json', (req, res) => {
    res.json(req.body);
  });

  app.use(errorHandler);
  return app;
}

describe('errorHandler', () => {
  it('serializes AppError subclasses with proper HTTP status codes', async () => {
    const app = createErrorTestApp();

    const r1 = await request(app).get('/not-found');
    expect(r1.status).toBe(404);
    expect(r1.body.error.code).toBe('NOT_FOUND');

    const r2 = await request(app).get('/conflict');
    expect(r2.status).toBe(409);
    expect(r2.body.error.code).toBe('CONFLICT');

    const r3 = await request(app).get('/forbidden');
    expect(r3.status).toBe(403);
    expect(r3.body.error.code).toBe('FORBIDDEN');
  });

  it('masks unexpected Error messages and never leaks internals', async () => {
    const app = createErrorTestApp();
    const res = await request(app).get('/crash');

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.body.error.message).toBe('An unexpected error occurred');
    expect(JSON.stringify(res.body)).not.toContain('Sensitive internal stack detail');
  });

  it('returns 400 INVALID_JSON on malformed JSON payload', async () => {
    const app = createErrorTestApp();
    const res = await request(app)
      .post('/json')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
});
