import pino from 'pino';
import { getEnv } from '../config/env';

function resolveLogLevel(): string {
  try {
    return getEnv().LOG_LEVEL;
  } catch {
    return process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info');
  }
}

export const logger = pino({
  level: resolveLogLevel(),
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-sdk-key"]',
      'req.body.password',
      'req.body.passwordHash',
      'req.body.refreshToken',
      'password',
      'token'
    ],
    censor: '[REDACTED]'
  },
  base: {
    service: 'feature-flag-backend'
  }
});
