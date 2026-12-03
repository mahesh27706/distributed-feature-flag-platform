import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';

describe('Health & OpenAPI endpoints', () => {
  it('GET /api/v1/health returns 200 ok with X-Request-Id header', async () => {
    const app = createApp({ enableRequestLogging: false });
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('feature-flag-backend');
    expect(typeof res.body.uptimeSeconds).toBe('number');
  });

  it('allows the ShopSphere storefront origin through CORS', async () => {
    const app = createApp({
      enableRequestLogging: false,
      corsOrigin: 'http://localhost:5173'
    });
    const res = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5174');

    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5174');
  });

  it('GET /api/v1/ready returns 200 ready when MySQL check succeeds', async () => {
    const app = createApp({
      enableRequestLogging: false,
      checkDb: async () => ({
        ok: true,
        latencyMs: 2.4,
        appliedMigrations: 4
      })
    });

    const res = await request(app).get('/api/v1/ready');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
    expect(res.body.checks.database).toEqual({
      status: 'up',
      latencyMs: 2.4,
      appliedMigrations: 4
    });
  });

  it('GET /api/v1/ready returns 503 not_ready when MySQL check fails', async () => {
    const app = createApp({
      enableRequestLogging: false,
      checkDb: async () => ({
        ok: false,
        latencyMs: 12.1,
        error: 'ECONNREFUSED'
      })
    });

    const res = await request(app).get('/api/v1/ready');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('not_ready');
    expect(res.body.checks.database.status).toBe('down');
  });

  it('GET /api/v1/openapi.json returns the OpenAPI 3.0 spec', async () => {
    const app = createApp({ enableRequestLogging: false });
    const res = await request(app).get('/api/v1/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.paths['/health']).toBeDefined();
    expect(res.body.paths['/ready']).toBeDefined();
  });

  it('returns consistent 404 JSON for unknown routes', async () => {
    const app = createApp({ enableRequestLogging: false });
    const res = await request(app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
