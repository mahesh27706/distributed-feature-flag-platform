import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { AnalyticsRepository } from './analytics.repository';

const orgParamsSchema = z.object({
  orgId: z.coerce.number().int().positive()
});

const projectParamsSchema = orgParamsSchema.extend({
  projectId: z.coerce.number().int().positive()
});

const flagParamsSchema = orgParamsSchema.extend({
  flagId: z.coerce.number().int().positive()
});

const windowQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30)
});

const projectInsightsQuerySchema = windowQuerySchema.extend({
  environmentId: z.coerce.number().int().positive().optional()
});

export function createAnalyticsRouter(repo: AnalyticsRepository, guards: AuthGuards): Router {
  const router = Router({ mergeParams: true });

  router.use(guards.requireAuth);

  router.get(
    '/insights',
    validate({ params: orgParamsSchema, query: windowQuerySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const days = Number((req.query as { days?: unknown }).days ?? 30);
        const insights = await repo.getOrganizationInsights(req.tenant!.organizationId, days);
        res.status(200).json(insights);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/projects/:projectId/insights',
    validate({ params: projectParamsSchema, query: projectInsightsQuerySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const q = req.query as unknown as z.infer<typeof projectInsightsQuerySchema>;
        const insights = await repo.getProjectInsights(
          req.tenant!.organizationId,
          Number(req.params.projectId),
          q.days,
          q.environmentId
        );
        res.status(200).json(insights);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/flags/:flagId/analytics',
    validate({ params: flagParamsSchema, query: windowQuerySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const days = Number((req.query as { days?: unknown }).days ?? 30);
        const analytics = await repo.getFlagAnalytics(
          req.tenant!.organizationId,
          Number(req.params.flagId),
          days
        );
        res.status(200).json(analytics);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
