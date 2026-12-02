import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { GroupsService } from './groups.service';

const projectParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  projectId: z.coerce.number().int().positive()
});

const groupParamsSchema = projectParamsSchema.extend({
  groupId: z.coerce.number().int().positive()
});

const memberParamsSchema = groupParamsSchema.extend({
  externalUserId: z.string().min(1).max(191)
});

const createGroupSchema = z.object({
  groupKey: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]{1,79}$/, 'groupKey must use a-z, 0-9, _, -'),
  name: z.string().min(2).max(120),
  description: z.string().max(500).nullable().optional()
});

const addMemberSchema = z.object({
  externalUserId: z.string().min(1).max(191),
  attributes: z.record(z.unknown()).optional()
});

export function createGroupsRouter(service: GroupsService, guards: AuthGuards): Router {
  const router = Router({ mergeParams: true });

  router.use(guards.requireAuth);

  router.get(
    '/',
    validate({ params: projectParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const groups = await service.listGroups(
          req.tenant!.organizationId,
          Number(req.params.projectId)
        );
        res.status(200).json({ groups });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/',
    validate({ params: projectParamsSchema, body: createGroupSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const group = await service.createGroup({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          groupKey: req.body.groupKey,
          name: req.body.name,
          description: req.body.description,
          actorUserId: req.auth!.userId
        });
        res.status(201).json({ group });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/:groupId/members',
    validate({ params: groupParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const members = await service.listMembers(
          req.tenant!.organizationId,
          Number(req.params.projectId),
          Number(req.params.groupId)
        );
        res.status(200).json({ members });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:groupId/members',
    validate({ params: groupParamsSchema, body: addMemberSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const member = await service.addMember({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          groupId: Number(req.params.groupId),
          externalUserId: req.body.externalUserId,
          attributes: req.body.attributes,
          actorUserId: req.auth!.userId
        });
        res.status(201).json({ member });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/:groupId/members/:externalUserId',
    validate({ params: memberParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await service.removeMember({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          groupId: Number(req.params.groupId),
          externalUserId: req.params.externalUserId,
          actorUserId: req.auth!.userId
        });
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
