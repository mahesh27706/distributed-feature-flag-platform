import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { WebhooksService } from './webhooks.service';

const envParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  projectId: z.coerce.number().int().positive(),
  environmentId: z.coerce.number().int().positive()
});

const webhookItemParamsSchema = envParamsSchema.extend({
  webhookId: z.coerce.number().int().positive()
});

const createWebhookSchema = z.object({
  name: z.string().min(2).max(120),
  targetUrl: z
    .string()
    .url()
    .max(500)
    .refine((u) => u.startsWith('https://') || u.startsWith('http://'), {
      message: 'targetUrl must start with http:// or https://'
    })
});

export function createWebhooksRouter(service: WebhooksService, guards: AuthGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(guards.requireAuth);

  router.get(
    '/',
    validate({ params: envParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const webhooks = await service.listWebhooks(
          req.tenant!.organizationId,
          Number(req.params.projectId),
          Number(req.params.environmentId)
        );
        res.status(200).json({ webhooks });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/',
    validate({ params: envParamsSchema, body: createWebhookSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const created = await service.createWebhook({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          environmentId: Number(req.params.environmentId),
          name: req.body.name,
          targetUrl: req.body.targetUrl,
          actorUserId: req.auth!.userId
        });
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/:webhookId',
    validate({ params: webhookItemParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await service.deleteWebhook(
          req.tenant!.organizationId,
          Number(req.params.projectId),
          Number(req.params.environmentId),
          Number(req.params.webhookId),
          req.auth!.userId
        );
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
