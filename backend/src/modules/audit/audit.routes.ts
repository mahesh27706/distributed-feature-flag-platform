import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { AuditRepository } from './audit.repository';

const orgParamsSchema = z.object({
  orgId: z.coerce.number().int().positive()
});

const auditQuerySchema = z.object({
  projectId: z.coerce.number().int().positive().optional(),
  environmentId: z.coerce.number().int().positive().optional(),
  action: z.string().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0)
});

export function createAuditRouter(repo: AuditRepository, guards: AuthGuards): Router {
  const router = Router({ mergeParams: true });

  router.use(guards.requireAuth);

  router.get(
    '/',
    validate({ params: orgParamsSchema, query: auditQuerySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const query = req.query as unknown as z.infer<typeof auditQuerySchema>;
        const result = await repo.listAuditLogs({
          organizationId: req.tenant!.organizationId,
          projectId: query.projectId,
          environmentId: query.environmentId,
          action: query.action,
          limit: query.limit,
          offset: query.offset
        });
        res.status(200).json({
          auditLogs: result.items,
          pagination: {
            total: result.total,
            limit: query.limit,
            offset: query.offset
          }
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
