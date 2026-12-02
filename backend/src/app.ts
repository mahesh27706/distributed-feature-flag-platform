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
import { createHealthRouter } from './modules/health/health.routes';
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
  authRepo?: AuthRepository;
  organizationsRepo?: OrganizationsRepository;
  projectsRepo?: ProjectsRepository;
  flagsRepo?: FlagsRepository;
  auditRepo?: AuditRepository;
  groupsRepo?: GroupsRepository;
  evaluationRepo?: EvaluationRepository;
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

  let jwtAccessSecret = options.jwtAccessSecret;
  let jwtAccessExpiresIn = options.jwtAccessExpiresIn;
  let refreshTokenTtlDays = options.refreshTokenTtlDays;
  let bcryptRounds = options.bcryptRounds;
  let redisEnabled = false;
  let redisUrl = 'redis://localhost:6379';
  let cacheTtlSeconds = options.configCacheTtlSeconds ?? 60;

  try {
    const env = getEnv();
    jwtAccessSecret ??= env.JWT_ACCESS_SECRET;
    jwtAccessExpiresIn ??= env.JWT_ACCESS_EXPIRES_IN;
    refreshTokenTtlDays ??= env.REFRESH_TOKEN_TTL_DAYS;
    bcryptRounds ??= env.BCRYPT_ROUNDS;
    redisEnabled = env.REDIS_ENABLED;
    redisUrl = env.REDIS_URL;
    cacheTtlSeconds = options.configCacheTtlSeconds ?? env.CONFIG_CACHE_TTL_SECONDS;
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

  const authService = new AuthService(authRepo, {
    jwtAccessSecret,
    jwtAccessExpiresIn,
    refreshTokenTtlDays,
    bcryptRounds
  });
  const organizationsService = new OrganizationsService(organizationsRepo, bcryptRounds);
  const projectsService = new ProjectsService(projectsRepo);
  const flagsService = new FlagsService(
    flagsRepo,
    async (organizationId, environmentId, configVersion) => {
      await configCache.invalidateSnapshot(organizationId, environmentId);
      await configNotifier.publish({
        organizationId,
        environmentId,
        configVersion: configVersion ?? 0,
        timestamp: new Date().toISOString()
      });
    }
  );
  const groupsService = new GroupsService(groupsRepo);
  const evaluationService = new EvaluationService(evaluationRepo, {
    cache: configCache,
    cacheTtlSeconds
  });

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
  v1Router.use('/organizations', createOrganizationsRouter(organizationsService, guards));
  v1Router.use('/organizations/:orgId/projects', createProjectsRouter(projectsService, guards));
  v1Router.use(
    '/organizations/:orgId/projects/:projectId/groups',
    createGroupsRouter(groupsService, guards)
  );
  v1Router.use('/organizations/:orgId', createFlagsRouter(flagsService, guards));
  v1Router.use('/organizations/:orgId', createDebugEvaluationRouter(evaluationService, guards));
  v1Router.use('/organizations/:orgId/audit-logs', createAuditRouter(auditRepo, guards));

  v1Router.get('/openapi.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  v1Router.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use('/api/v1', v1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  app.locals.cleanupDistribution = async () => {
    await Promise.all([configCache.close(), configNotifier.close()]);
  };

  return app;
}
