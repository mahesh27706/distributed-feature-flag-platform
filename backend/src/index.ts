import { createApp } from './app';
import { checkDatabaseHealth, closeDatabase } from './config/database';
import { getEnv } from './config/env';
import { logger } from './common/logger';

async function main(): Promise<void> {
  const env = getEnv();
  const app = createApp({ corsOrigin: env.CORS_ORIGIN });

  const dbHealth = await checkDatabaseHealth();
  if (dbHealth.ok) {
    logger.info(
      { latencyMs: dbHealth.latencyMs, appliedMigrations: dbHealth.appliedMigrations },
      'Connected to MySQL database'
    );
  } else {
    logger.warn({ error: dbHealth.error }, 'MySQL is not reachable at startup; /api/v1/ready will report 503');
  }

  const server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, env: env.NODE_ENV, docsUrl: `http://localhost:${env.PORT}/api/v1/docs` },
      'Feature Flag Backend listening'
    );
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down server gracefully');
    server.close(async () => {
      if (typeof app.locals.cleanupDistribution === 'function') {
        await app.locals.cleanupDistribution();
      }
      await closeDatabase();
      logger.info('Server, distribution clients, and database pool closed');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start backend');
  process.exit(1);
});
