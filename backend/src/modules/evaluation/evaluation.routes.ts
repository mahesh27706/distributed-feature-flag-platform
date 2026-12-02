import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { UnauthorizedError } from '../../common/errors/app-error';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { ResolvedSdkKeyContext } from './evaluation.repository';
import { EvaluationService } from './evaluation.service';

const evaluationContextSchema = z.object({
  userId: z.string().min(1).max(191).optional(),
  attributes: z.record(z.unknown()).optional(),
  groupKeys: z.array(z.string().min(1).max(80)).max(100).optional()
});

const evaluateSingleSchema = z.object({
  flagKey: z.string().min(1).max(100),
  fallbackValue: z.unknown().optional(),
  context: evaluationContextSchema.default({})
});

const evaluateBatchSchema = z.object({
  flags: z
    .array(
      z.object({
        flagKey: z.string().min(1).max(100),
        fallbackValue: z.unknown().optional()
      })
    )
    .min(1)
    .max(50),
  context: evaluationContextSchema.default({})
});

const debugEvaluateParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  flagId: z.coerce.number().int().positive()
});

const debugEvaluateBodySchema = z.object({
  context: evaluationContextSchema.default({}),
  fallbackValue: z.unknown().optional(),
  dryRun: z.boolean().default(true)
});

function extractSdkKey(req: Request): string | null {
  const headerKey = req.header('x-sdk-key');
  if (headerKey && headerKey.trim().length > 0) {
    return headerKey.trim();
  }
  const auth = req.header('authorization');
  if (auth && auth.startsWith('Bearer ff_')) {
    return auth.slice('Bearer '.length).trim();
  }
  return null;
}

export function createSdkEvaluationRouter(
  service: EvaluationService,
  options: { enableRateLimit?: boolean } = {}
): Router {
  const router = Router();

  const evalLimiter =
    options.enableRateLimit === false
      ? (_req: Request, _res: Response, next: NextFunction) => next()
      : rateLimit({
          windowMs: 60 * 1000,
          max: 600,
          standardHeaders: true,
          legacyHeaders: false
        });

  const requireSdkKey = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const rawKey = extractSdkKey(req);
      if (!rawKey) {
        throw new UnauthorizedError('Missing X-SDK-Key header');
      }
      res.locals.sdkContext = await service.authenticateSdkKey(rawKey);
      next();
    } catch (err) {
      next(err);
    }
  };

  router.post(
    '/',
    evalLimiter,
    requireSdkKey,
    validate({ body: evaluateSingleSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sdkContext = res.locals.sdkContext as ResolvedSdkKeyContext;
        const result = await service.evaluateForSdk({
          sdkContext,
          flagKey: req.body.flagKey,
          fallbackValue: req.body.fallbackValue,
          context: req.body.context
        });
        res.status(200).json({
          flagKey: result.flagKey,
          value: result.value,
          reason: result.reason,
          configVersion: result.configVersion
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/batch',
    evalLimiter,
    requireSdkKey,
    validate({ body: evaluateBatchSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sdkContext = res.locals.sdkContext as ResolvedSdkKeyContext;
        const results = await service.evaluateBatchForSdk({
          sdkContext,
          flags: req.body.flags,
          context: req.body.context
        });
        res.status(200).json({
          results: results.map((r) => ({
            flagKey: r.flagKey,
            value: r.value,
            reason: r.reason,
            configVersion: r.configVersion
          }))
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

export function createSdkConfigRouter(service: EvaluationService): Router {
  const router = Router();

  router.get('/config', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawKey = extractSdkKey(req);
      if (!rawKey) {
        throw new UnauthorizedError('Missing X-SDK-Key header');
      }
      const sdkContext = await service.authenticateSdkKey(rawKey);
      const snapshot = await service.getConfigSnapshot(sdkContext);
      res.status(200).json(snapshot);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createDebugEvaluationRouter(
  service: EvaluationService,
  guards: AuthGuards
): Router {
  const router = Router({ mergeParams: true });

  router.use(guards.requireAuth);

  router.post(
    '/flags/:flagId/evaluate',
    validate({ params: debugEvaluateParamsSchema, body: debugEvaluateBodySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await service.debugEvaluateFlag({
          organizationId: req.tenant!.organizationId,
          flagId: Number(req.params.flagId),
          context: req.body.context,
          fallbackValue: req.body.fallbackValue,
          dryRun: req.body.dryRun
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/flags/:flagId/evaluations',
    validate({
      params: debugEvaluateParamsSchema,
      query: z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) })
    }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const limit = Number((req.query as { limit?: unknown }).limit ?? 50);
        const evaluations = await service.listEvaluations(
          req.tenant!.organizationId,
          Number(req.params.flagId),
          limit
        );
        res.status(200).json({ evaluations });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
