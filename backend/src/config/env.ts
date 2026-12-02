import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

export const DEV_DEFAULT_JWT_SECRET = 'dev-only-change-me-jwt-access-secret-key';

const booleanFromEnv = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((val) => val === true || val === 'true' || val === '1');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    DB_HOST: z.string().min(1).default('localhost'),
    DB_PORT: z.coerce.number().int().min(1).max(65535).default(3306),
    DB_NAME: z.string().min(1).default('feature_flag_platform'),
    DB_USER: z.string().min(1, 'DB_USER is required'),
    DB_PASSWORD: z.string().default(''),
    DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(100).default(10),
    JWT_ACCESS_SECRET: z.string().min(16).default(DEV_DEFAULT_JWT_SECRET),
    JWT_ACCESS_EXPIRES_IN: z.string().min(2).default('15m'),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(14).default(10),
    REDIS_ENABLED: booleanFromEnv.default(false),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
    CONFIG_CACHE_TTL_SECONDS: z.coerce.number().int().min(1).max(86400).default(60),
    KAFKA_ENABLED: booleanFromEnv.default(false),
    KAFKA_BROKERS: z.string().min(1).default('localhost:9092'),
    KAFKA_TOPIC: z.string().min(1).default('ff.telemetry.events'),
    KAFKA_GROUP_ID: z.string().min(1).default('ff-telemetry-consumer'),
    TELEMETRY_QUEUE_MAX_SIZE: z.coerce.number().int().min(100).max(100000).default(5000)
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (data.JWT_ACCESS_SECRET === DEV_DEFAULT_JWT_SECRET || data.JWT_ACCESS_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET must be at least 32 characters and non-default in production'
        });
      }
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Loads `.env` from backend/ or repository root when present (never overriding existing env vars).
 */
export function loadEnvFiles(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '..', '.env'),
    path.resolve(__dirname, '..', '..', '..', '.env')
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
    }
  }
}

/**
 * Validates raw environment variables against the runtime schema.
 */
export function parseEnv(rawEnv: Record<string, string | undefined>): AppEnv {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

let cachedEnv: AppEnv | null = null;

/**
 * Returns cached validated environment configuration, loading `.env` files on first access.
 */
export function getEnv(): AppEnv {
  if (!cachedEnv) {
    loadEnvFiles();
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

/**
 * Clears cached env (intended for tests).
 */
export function resetEnvCache(): void {
  cachedEnv = null;
}
