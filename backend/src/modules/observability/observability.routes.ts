import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { GuardrailsService } from './guardrails.service';
import { PlatformMetrics } from './metrics';

const flagParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  flagId: z.coerce.number().int().positive()
});

const healthQuerySchema = z.object({
  minSampleSize: z.coerce.number().int().min(1).max(1000).optional(),
  maxErrorRate: z.coerce.number().min(0.001).max(1).optional(),
  maxP95LatencyMs: z.coerce.number().min(1).max(10000).optional()
});

const rollbackBodySchema = z.object({
  reason: z.string().min(3).max(500),
  autoEvaluate: z.boolean().default(false),
  minSampleSize: z.number().int().min(1).max(1000).optional(),
  maxErrorRate: z.number().min(0.001).max(1).optional(),
  maxP95LatencyMs: z.number().min(1).max(10000).optional()
});

export function createMetricsRouter(metrics: PlatformMetrics): Router {
  const router = Router();

  router.get('/metrics', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      res.setHeader('Content-Type', metrics.registry.contentType);
      res.status(200).send(await metrics.registry.metrics());
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createGuardrailsRouter(
  service: GuardrailsService,
  guards: AuthGuards
): Router {
  const router = Router({ mergeParams: true });
  router.use(guards.requireAuth);

  router.get(
    '/flags/:flagId/health',
    validate({ params: flagParamsSchema, query: healthQuerySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const q = req.query as unknown as z.infer<typeof healthQuerySchema>;
        const report = await service.getFlagHealth(
          req.tenant!.organizationId,
          Number(req.params.flagId),
          q
        );
        res.status(200).json(report);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/flags/:flagId/rollback',
    validate({ params: flagParamsSchema, body: rollbackBodySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await service.rollbackFlag({
          organizationId: req.tenant!.organizationId,
          flagId: Number(req.params.flagId),
          actorUserId: req.auth!.userId,
          reason: req.body.reason,
          autoEvaluate: req.body.autoEvaluate,
          policyOverrides: {
            ...(req.body.minSampleSize !== undefined
              ? { minSampleSize: req.body.minSampleSize }
              : {}),
            ...(req.body.maxErrorRate !== undefined
              ? { maxErrorRate: req.body.maxErrorRate }
              : {}),
            ...(req.body.maxP95LatencyMs !== undefined
              ? { maxP95LatencyMs: req.body.maxP95LatencyMs }
              : {})
          }
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
