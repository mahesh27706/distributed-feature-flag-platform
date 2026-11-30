import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { OrganizationsService } from './organizations.service';

const orgIdParamsSchema = z.object({
  orgId: z.coerce.number().int().positive()
});

const memberParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  userId: z.coerce.number().int().positive()
});

const createOrgSchema = z.object({
  name: z.string().min(2).max(120),
  slug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens only')
    .optional()
});

const addMemberSchema = z.object({
  email: z.string().email().max(255),
  role: z.enum(['ADMIN', 'DEVELOPER', 'VIEWER']),
  fullName: z.string().min(2).max(120).optional(),
  temporaryPassword: z.string().min(8).max(128).optional()
});

const updateMemberRoleSchema = z.object({
  role: z.enum(['ADMIN', 'DEVELOPER', 'VIEWER'])
});

export function createOrganizationsRouter(
  service: OrganizationsService,
  guards: AuthGuards
): Router {
  const router = Router();

  router.use(guards.requireAuth);

  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizations = await service.listForUser(req.auth!.userId);
      res.status(200).json({ organizations });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    validate({ body: createOrgSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const organization = await service.createOrganization({
          name: req.body.name,
          slug: req.body.slug,
          creatorUserId: req.auth!.userId
        });
        res.status(201).json({ organization });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/:orgId',
    validate({ params: orgIdParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const organization = await service.getByIdForUser(
          req.tenant!.organizationId,
          req.auth!.userId
        );
        res.status(200).json({ organization });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/:orgId/members',
    validate({ params: orgIdParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const members = await service.listMembers(req.tenant!.organizationId);
        res.status(200).json({ members });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:orgId/members',
    validate({ params: orgIdParamsSchema, body: addMemberSchema }),
    guards.requireOrgRole(['ADMIN']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const member = await service.addMember({
          organizationId: req.tenant!.organizationId,
          email: req.body.email,
          role: req.body.role,
          fullName: req.body.fullName,
          temporaryPassword: req.body.temporaryPassword,
          actorUserId: req.auth!.userId
        });
        res.status(201).json({ member });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/:orgId/members/:userId',
    validate({ params: memberParamsSchema, body: updateMemberRoleSchema }),
    guards.requireOrgRole(['ADMIN']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const member = await service.updateMemberRole({
          organizationId: req.tenant!.organizationId,
          targetUserId: Number(req.params.userId),
          role: req.body.role,
          actorUserId: req.auth!.userId
        });
        res.status(200).json({ member });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/:orgId/members/:userId',
    validate({ params: memberParamsSchema }),
    guards.requireOrgRole(['ADMIN']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await service.removeMember({
          organizationId: req.tenant!.organizationId,
          targetUserId: Number(req.params.userId),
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
