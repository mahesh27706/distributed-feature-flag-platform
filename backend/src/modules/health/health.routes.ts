import { Request, Response, Router } from 'express';
import { checkDatabaseHealth, DatabaseHealth } from '../../config/database';
import { CacheHealth } from '../distribution/distribution.types';

export interface HealthRouterDeps {
  checkDb?: () => Promise<DatabaseHealth>;
  checkCache?: () => Promise<CacheHealth>;
}

export function createHealthRouter(deps: HealthRouterDeps = {}): Router {
  const router = Router();
  const checkDb = deps.checkDb ?? checkDatabaseHealth;

  router.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'feature-flag-backend',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString()
    });
  });

  router.get('/ready', async (_req: Request, res: Response) => {
    const [dbHealth, cacheHealth] = await Promise.all([
      checkDb(),
      deps.checkCache ? deps.checkCache() : Promise.resolve<CacheHealth>({ status: 'disabled' })
    ]);
    const isProduction = process.env.NODE_ENV === 'production';

    const dbPayload: Record<string, unknown> = {
      status: dbHealth.ok ? 'up' : 'down',
      latencyMs: dbHealth.latencyMs
    };

    if (dbHealth.appliedMigrations !== undefined) {
      dbPayload.appliedMigrations = dbHealth.appliedMigrations;
    }

    if (!dbHealth.ok && !isProduction && dbHealth.error) {
      dbPayload.error = dbHealth.error;
    }

    const cachePayload: Record<string, unknown> = {
      status: cacheHealth.status
    };
    if (cacheHealth.latencyMs !== undefined) {
      cachePayload.latencyMs = cacheHealth.latencyMs;
    }
    if (cacheHealth.error && !isProduction) {
      cachePayload.error = cacheHealth.error;
    }

    // MySQL is authoritative; Redis degradation does not take readiness down.
    res.status(dbHealth.ok ? 200 : 503).json({
      status: dbHealth.ok ? 'ready' : 'not_ready',
      checks: {
        database: dbPayload,
        cache: cachePayload
      },
      timestamp: new Date().toISOString()
    });
  });

  return router;
}
