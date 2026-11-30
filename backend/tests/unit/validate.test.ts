import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { errorHandler } from '../../src/common/middleware/error-handler';
import { requestIdMiddleware } from '../../src/common/middleware/request-id';
import { validate } from '../../src/common/middleware/validate';

function createValidationTestApp() {
  const app = express();
  app.use(express.json());
  app.use(requestIdMiddleware);

  app.post(
    '/items/:id',
    validate({
      params: z.object({ id: z.coerce.number().int().positive() }),
      query: z.object({ dryRun: z.enum(['true', 'false']).optional() }),
      body: z.object({
        name: z.string().min(2),
        rollout: z.number().min(0).max(100)
      })
    }),
    (req, res) => {
      res.status(200).json({
        params: req.params,
        query: req.query,
        body: req.body
      });
    }
  );

  app.use(errorHandler);
  return app;
}

describe('validate middleware', () => {
  it('passes parsed params, query, and body when valid', async () => {
    const app = createValidationTestApp();
    const res = await request(app)
      .post('/items/42?dryRun=true')
      .send({ name: 'new_checkout', rollout: 25 });

    expect(res.status).toBe(200);
    expect(res.body.params).toEqual({ id: 42 });
    expect(res.body.query).toEqual({ dryRun: 'true' });
    expect(res.body.body).toEqual({ name: 'new_checkout', rollout: 25 });
  });

  it('returns 400 VALIDATION_ERROR with field details on invalid input', async () => {
    const app = createValidationTestApp();
    const res = await request(app)
      .post('/items/abc')
      .send({ name: 'x', rollout: 150 });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.requestId).toBeTruthy();
    expect(Array.isArray(res.body.error.details)).toBe(true);
    expect(res.body.error.details.length).toBeGreaterThanOrEqual(3);
  });
});
