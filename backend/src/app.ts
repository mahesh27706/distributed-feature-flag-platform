import cors from 'cors';
import express, { Express, Router } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { DatabaseHealth, getPool } from './config/database';
import { DEV_DEFAULT_JWT_SECRET, getEnv } from './config/env';
import { logger } from './common/logger';
import { createAuthGuards } from './common/middleware/auth';
import { errorHandler, notFoundHandler } from './common/middleware/error-handler';
import { requestIdMiddleware } from './common/middleware/request-id';
import { openApiSpec } from './docs/openapi';
import {
  AnalyticsRepository,
  MySqlAnalyticsRepository
} from './modules/analytics/analytics.repository';
import { createAnalyticsRouter } from './modules/analytics/analytics.routes';
import { AuditRepository, MySqlAuditRepository } from './modules/audit/audit.repository';
import { createAuditRouter } from './modules/audit/audit.routes';
import { AuthRepository, MySqlAuthRepository } from './modules/auth/auth.repository';
import { createAuthRouter } from './modules/auth/auth.routes';
import { AuthService } from './modules/auth/auth.service';
import { NoopConfigCache, RedisConfigCache } from './modules/distribution/config-cache';
import { ConfigChangeNotifier } from './modules/distribution/config-notifier';
import { ConfigCache } from './modules/distribution/distribution.types';
import {
  EvaluationRepository,
  MySqlEvaluationRepository
} from './modules/evaluation/evaluation.repository';
import {
  createDebugEvaluationRouter,
  createSdkConfigRouter,
  createSdkEvaluationRouter
} from './modules/evaluation/evaluation.routes';
import { EvaluationService } from './modules/evaluation/evaluation.service';
import { FlagsRepository, MySqlFlagsRepository } from './modules/flags/flags.repository';
import { createFlagsRouter } from './modules/flags/flags.routes';
import { FlagsService } from './modules/flags/flags.service';
import { GroupsRepository, MySqlGroupsRepository } from './modules/groups/groups.repository';
import { createGroupsRouter } from './modules/groups/groups.routes';
import { GroupsService } from './modules/groups/groups.service';
import {
  createHealthRouter
} from './modules/health/health.routes';
import { GuardrailsService } from './modules/observability/guardrails.service';
import { createMetricsMiddleware, defaultMetrics, PlatformMetrics } from './modules/observability/metrics';
import {
  createGuardrailsRouter,
  createMetricsRouter
} from './modules/observability/observability.routes';
import { traceContextMiddleware } from './modules/observability/tracing';
import {
  MySqlOrganizationsRepository,
  OrganizationsRepository
} from './modules/organizations/organizations.repository';
import { createOrganizationsRouter } from './modules/organizations/organizations.routes';
import { OrganizationsService } from './modules/organizations/organizations.service';
import {
  MySqlProjectsRepository,
  ProjectsRepository
} from './modules/projects/projects.repository';
import { createProjectsRouter } from './modules/projects/projects.routes';
import { ProjectsService } from './modules/projects/projects.service';
import {
  DirectTelemetryTransport,
  KafkaTelemetryTransport,
  TelemetryTransport
} from './modules/telemetry/telemetry-pipeline';
import {
  MySqlTelemetryRepository,
  TelemetryRepository
} from './modules/telemetry/telemetry.repository';
import {
  createTelemetryRetentionRouter,
  createTelemetryRouter
} from './modules/telemetry/telemetry.routes';
import { TelemetryService } from './modules/telemetry/telemetry.service';
import {
  MySqlWebhooksRepository,
  WebhooksRepository
} from './modules/webhooks/webhooks.repository';
import { createWebhooksRouter } from './modules/webhooks/webhooks.routes';
import { WebhooksService } from './modules/webhooks/webhooks.service';

export interface CreateAppOptions {
  corsOrigin?: string;
  checkDb?: () => Promise<DatabaseHealth>;
  enableRequestLogging?: boolean;
  enableRateLimit?: boolean;
  jwtAccessSecret?: string;
  jwtAccessExpiresIn?: string;
  refreshTokenTtlDays?: number;
  bcryptRounds?: number;
  configCache?: ConfigCache;
  configCacheTtlSeconds?: number;
  configNotifier?: ConfigChangeNotifier;
  telemetryTransport?: TelemetryTransport;
  webhookFetchImpl?: typeof fetch;
  metrics?: PlatformMetrics;
  authRepo?: AuthRepository;
  organizationsRepo?: OrganizationsRepository;
  projectsRepo?: ProjectsRepository;
  flagsRepo?: FlagsRepository;
  auditRepo?: AuditRepository;
  groupsRepo?: GroupsRepository;
  evaluationRepo?: EvaluationRepository;
  telemetryRepo?: TelemetryRepository;
  analyticsRepo?: AnalyticsRepository;
  webhooksRepo?: WebhooksRepository;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  app.use(helmet());
  const allowedOrigins = new Set(
    (options.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:5173')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  );
  allowedOrigins.add('http://localhost:5174');
  app.use(
    cors({
      origin: (origin, callback) => {
        callback(null, !origin || allowedOrigins.has('*') || allowedOrigins.has(origin));
      },
      credentials: true
    })
  );
  const metrics = options.metrics ?? defaultMetrics;

  app.use(express.json({ limit: '1mb' }));
  app.use(requestIdMiddleware);
  app.use(traceContextMiddleware);
  app.use(createMetricsMiddleware(metrics));

  if (options.enableRequestLogging !== false && process.env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => (req as express.Request).requestId ?? ''
      })
    );
  }

  let jwtAccessSecret = options.jwtAccessSecret;
  let jwtAccessExpiresIn = options.jwtAccessExpiresIn;
  let refreshTokenTtlDays = options.refreshTokenTtlDays;
  let bcryptRounds = options.bcryptRounds;
  let redisEnabled = false;
  let redisUrl = 'redis://localhost:6379';
  let cacheTtlSeconds = options.configCacheTtlSeconds ?? 60;
  let kafkaEnabled = false;
  let kafkaBrokers = ['localhost:9092'];
  let kafkaTopic = 'ff.telemetry.events';
  let kafkaGroupId = 'ff-telemetry-consumer';
  let telemetryQueueMaxSize = 5000;

  try {
    const env = getEnv();
    jwtAccessSecret ??= env.JWT_ACCESS_SECRET;
    jwtAccessExpiresIn ??= env.JWT_ACCESS_EXPIRES_IN;
    refreshTokenTtlDays ??= env.REFRESH_TOKEN_TTL_DAYS;
    bcryptRounds ??= env.BCRYPT_ROUNDS;
    redisEnabled = env.REDIS_ENABLED;
    redisUrl = env.REDIS_URL;
    cacheTtlSeconds = options.configCacheTtlSeconds ?? env.CONFIG_CACHE_TTL_SECONDS;
    kafkaEnabled = env.KAFKA_ENABLED;
    kafkaBrokers = env.KAFKA_BROKERS.split(',').map((b) => b.trim());
    kafkaTopic = env.KAFKA_TOPIC;
    kafkaGroupId = env.KAFKA_GROUP_ID;
    telemetryQueueMaxSize = env.TELEMETRY_QUEUE_MAX_SIZE;
  } catch {
    jwtAccessSecret ??= DEV_DEFAULT_JWT_SECRET;
    jwtAccessExpiresIn ??= '15m';
    refreshTokenTtlDays ??= 7;
    bcryptRounds ??= 10;
  }

  const configCache: ConfigCache =
    options.configCache ?? (redisEnabled ? new RedisConfigCache(redisUrl) : new NoopConfigCache());
  const configNotifier: ConfigChangeNotifier =
    options.configNotifier ?? new ConfigChangeNotifier(redisEnabled ? redisUrl : undefined);

  const authRepo = options.authRepo ?? new MySqlAuthRepository(getPool());
  const organizationsRepo = options.organizationsRepo ?? new MySqlOrganizationsRepository(getPool());
  const projectsRepo = options.projectsRepo ?? new MySqlProjectsRepository(getPool());
  const flagsRepo = options.flagsRepo ?? new MySqlFlagsRepository(getPool());
  const auditRepo = options.auditRepo ?? new MySqlAuditRepository(getPool());
  const groupsRepo = options.groupsRepo ?? new MySqlGroupsRepository(getPool());
  const evaluationRepo = options.evaluationRepo ?? new MySqlEvaluationRepository(getPool());
  const telemetryRepo = options.telemetryRepo ?? new MySqlTelemetryRepository(getPool());
  const analyticsRepo = options.analyticsRepo ?? new MySqlAnalyticsRepository(getPool());
  const webhooksRepo = options.webhooksRepo ?? new MySqlWebhooksRepository(getPool());

  const directTransport = new DirectTelemetryTransport(telemetryRepo, telemetryQueueMaxSize);
  let telemetryTransport: TelemetryTransport;
  if (options.telemetryTransport) {
    telemetryTransport = options.telemetryTransport;
  } else if (kafkaEnabled) {
    const kafkaTransport = new KafkaTelemetryTransport(telemetryRepo, directTransport, {
      brokers: kafkaBrokers,
      topic: kafkaTopic,
      groupId: kafkaGroupId
    });
    void kafkaTransport.startConsumer();
    telemetryTransport = kafkaTransport;
  } else {
    telemetryTransport = directTransport;
  }

  const authService = new AuthService(authRepo, {
    jwtAccessSecret,
    jwtAccessExpiresIn,
    refreshTokenTtlDays,
    bcryptRounds
  });
  const organizationsService = new OrganizationsService(organizationsRepo, bcryptRounds);
  const projectsService = new ProjectsService(projectsRepo);
  const webhooksService = new WebhooksService(webhooksRepo, options.webhookFetchImpl);
  const flagsService = new FlagsService(
    flagsRepo,
    async (organizationId, environmentId, configVersion) => {
      const event = {
        organizationId,
        environmentId,
        configVersion: configVersion ?? 0,
        timestamp: new Date().toISOString()
      };
      await configCache.invalidateSnapshot(organizationId, environmentId);
      await configNotifier.publish(event);
      void webhooksService.dispatchEnvironmentChange(event);
    }
  );
  const groupsService = new GroupsService(groupsRepo);
  const evaluationService = new EvaluationService(evaluationRepo, {
    cache: configCache,
    cacheTtlSeconds,
    metrics
  });
  const telemetryService = new TelemetryService(telemetryRepo, telemetryTransport);
  const guardrailsService = new GuardrailsService(flagsRepo, evaluationRepo, flagsService);

  const guards = createAuthGuards({
    jwtAccessSecret,
    findMembership: (orgId, userId) => authRepo.findMembership(orgId, userId)
  });

  const v1Router = Router();
  v1Router.use(
    createHealthRouter({
      checkDb: options.checkDb,
      checkCache: () => configCache.checkHealth()
    })
  );
  v1Router.use(
    '/auth',
    createAuthRouter(authService, guards, { enableRateLimit: options.enableRateLimit })
  );
  v1Router.use(
    '/evaluate',
    createSdkEvaluationRouter(evaluationService, { enableRateLimit: options.enableRateLimit })
  );
  v1Router.use('/sdk', createSdkConfigRouter(evaluationService, configNotifier));
  v1Router.use(
    '/telemetry',
    createTelemetryRouter(telemetryService, evaluationService, {
      enableRateLimit: options.enableRateLimit
    })
  );
  v1Router.use('/organizations', createOrganizationsRouter(organizationsService, guards));
  v1Router.use('/organizations/:orgId/projects', createProjectsRouter(projectsService, guards));
  v1Router.use(
    '/organizations/:orgId/projects/:projectId/groups',
    createGroupsRouter(groupsService, guards)
  );
  v1Router.use(
    '/organizations/:orgId/projects/:projectId/environments/:environmentId/webhooks',
    createWebhooksRouter(webhooksService, guards)
  );
  v1Router.use('/organizations/:orgId', createFlagsRouter(flagsService, guards));
  v1Router.use('/organizations/:orgId', createDebugEvaluationRouter(evaluationService, guards));
  v1Router.use('/organizations/:orgId', createGuardrailsRouter(guardrailsService, guards));
  v1Router.use('/organizations/:orgId', createAnalyticsRouter(analyticsRepo, guards));
  v1Router.use('/organizations/:orgId/telemetry', createTelemetryRetentionRouter(telemetryService, guards));
  v1Router.use('/organizations/:orgId/audit-logs', createAuditRouter(auditRepo, guards));
  v1Router.use(createMetricsRouter(metrics));

  v1Router.get('/openapi.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  v1Router.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use(createMetricsRouter(metrics));
  app.use('/api/v1', v1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  app.locals.cleanupDistribution = async () => {
    await Promise.all([configCache.close(), configNotifier.close(), telemetryTransport.close()]);
  };

  return app;
}
