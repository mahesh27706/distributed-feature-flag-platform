import cors from 'cors';
import express, { Express, Router } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { DatabaseHealth } from './config/database';
import { logger } from './common/logger';
import { errorHandler, notFoundHandler } from './common/middleware/error-handler';
import { requestIdMiddleware } from './common/middleware/request-id';
import { openApiSpec } from './docs/openapi';
import { createHealthRouter } from './modules/health/health.routes';

export interface CreateAppOptions {
  corsOrigin?: string;
  checkDb?: () => Promise<DatabaseHealth>;
  enableRequestLogging?: boolean;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: options.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:5173',
      credentials: true
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestIdMiddleware);

  if (options.enableRequestLogging !== false && process.env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => (req as express.Request).requestId ?? ''
      })
    );
  }

  const v1Router = Router();
  v1Router.use(createHealthRouter({ checkDb: options.checkDb }));
  v1Router.get('/openapi.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  v1Router.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use('/api/v1', v1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
