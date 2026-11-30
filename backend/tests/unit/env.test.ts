import { describe, expect, it } from 'vitest';
import { DEV_DEFAULT_JWT_SECRET, parseEnv } from '../../src/config/env';

describe('parseEnv', () => {
  it('applies sensible defaults when required values are provided', () => {
    const env = parseEnv({
      DB_USER: 'root'
    });

    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(3000);
    expect(env.DB_HOST).toBe('localhost');
    expect(env.DB_PORT).toBe(3306);
    expect(env.DB_NAME).toBe('feature_flag_platform');
    expect(env.DB_USER).toBe('root');
    expect(env.DB_CONNECTION_LIMIT).toBe(10);
    expect(env.JWT_ACCESS_EXPIRES_IN).toBe('15m');
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(7);
  });

  it('coerces numeric ports and accepts custom values in production with strong secret', () => {
    const env = parseEnv({
      NODE_ENV: 'production',
      PORT: '4000',
      DB_HOST: 'mysql.internal',
      DB_PORT: '3307',
      DB_NAME: 'ff_prod',
      DB_USER: 'ff_user',
      DB_PASSWORD: 'secret',
      DB_CONNECTION_LIMIT: '25',
      JWT_ACCESS_SECRET: 'super-strong-production-secret-key-32-plus-chars'
    });

    expect(env.NODE_ENV).toBe('production');
    expect(env.PORT).toBe(4000);
    expect(env.DB_PORT).toBe(3307);
    expect(env.DB_CONNECTION_LIMIT).toBe(25);
  });

  it('rejects default or short JWT secret in production', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DB_USER: 'ff_user',
        JWT_ACCESS_SECRET: DEV_DEFAULT_JWT_SECRET
      })
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('throws a clear error when DB_USER is missing', () => {
    expect(() => parseEnv({})).toThrow(/DB_USER/);
  });

  it('throws when PORT is out of valid range', () => {
    expect(() =>
      parseEnv({
        DB_USER: 'root',
        PORT: '99999'
      })
    ).toThrow(/PORT/);
  });
});
