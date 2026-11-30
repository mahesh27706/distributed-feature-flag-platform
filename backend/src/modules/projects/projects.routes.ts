import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { ProjectsService } from './projects.service';

const orgParamsSchema = z.object({
  orgId: z.coerce.number().int().positive()
});

const projectParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  projectId: z.coerce.number().int().positive()
});

const envSdkKeyParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  projectId: z.coerce.number().int().positive(),
  environmentId: z.coerce.number().int().positive()
});

const sdkKeyItemParamsSchema = envSdkKeyParamsSchema.extend({
  keyId: z.coerce.number().int().positive()
});

const createProjectSchema = z.object({
  name: z.string().min(2).max(120),
  projectKey: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Project key must contain lowercase letters, numbers, and hyphens only')
    .optional(),
  description: z.string().max(500).nullable().optional(),
  createDefaultEnvironments: z.boolean().optional()
});

const updateProjectSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  description: z.string().max(500).nullable().optional(),
  archived: z.boolean().optional()
});

const createEnvSchema = z.object({
  name: z.string().min(2).max(80),
  envKey: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'Environment key must contain lowercase letters, numbers, and hyphens only')
    .optional(),
  isProduction: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional()
});

const createSdkKeySchema = z.object({
  name: z.string().min(2).max(100),
  keyType: z.enum(['SERVER', 'CLIENT']).default('SERVER')
});

const rotateSdkKeySchema = z.object({
  gracePeriodHours: z.number().int().min(0).max(720).default(24)
});

export function createProjectsRouter(service: ProjectsService, guards: AuthGuards): Router {
  const router = Router({ mergeParams: true });

  router.use(guards.requireAuth);

  router.get(
    '/',
    validate({
      params: orgParamsSchema,
      query: z.object({ includeArchived: z.enum(['true', 'false']).optional() })
    }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projects = await service.listProjects(
          req.tenant!.organizationId,
          req.query.includeArchived === 'true'
        );
        res.status(200).json({ projects });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/',
    validate({ params: orgParamsSchema, body: createProjectSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const project = await service.createProject({
          organizationId: req.tenant!.organizationId,
          name: req.body.name,
          projectKey: req.body.projectKey,
          description: req.body.description,
          createDefaultEnvironments: req.body.createDefaultEnvironments,
          actorUserId: req.auth!.userId
        });
        res.status(201).json({ project });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/:projectId',
    validate({ params: projectParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const project = await service.getProject(
          req.tenant!.organizationId,
          Number(req.params.projectId)
        );
        res.status(200).json({ project });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/:projectId',
    validate({ params: projectParamsSchema, body: updateProjectSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const project = await service.updateProject({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          name: req.body.name,
          description: req.body.description,
          archived: req.body.archived,
          actorUserId: req.auth!.userId
        });
        res.status(200).json({ project });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:projectId/environments',
    validate({ params: projectParamsSchema, body: createEnvSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const environment = await service.createEnvironment({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          name: req.body.name,
          envKey: req.body.envKey,
          isProduction: req.body.isProduction,
          sortOrder: req.body.sortOrder,
          actorUserId: req.auth!.userId
        });
        res.status(201).json({ environment });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/:projectId/environments/:environmentId/sdk-keys',
    validate({ params: envSdkKeyParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sdkKeys = await service.listSdkKeys(
          req.tenant!.organizationId,
          Number(req.params.projectId),
          Number(req.params.environmentId)
        );
        res.status(200).json({ sdkKeys });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:projectId/environments/:environmentId/sdk-keys',
    validate({ params: envSdkKeyParamsSchema, body: createSdkKeySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sdkKey = await service.createSdkKey({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          environmentId: Number(req.params.environmentId),
          name: req.body.name,
          keyType: req.body.keyType,
          actorUserId: req.auth!.userId
        });
        res.status(201).json({ sdkKey });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/:projectId/environments/:environmentId/sdk-keys/:keyId/rotate',
    validate({ params: sdkKeyItemParamsSchema, body: rotateSdkKeySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sdkKey = await service.rotateSdkKey({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          environmentId: Number(req.params.environmentId),
          keyId: Number(req.params.keyId),
          gracePeriodHours: req.body.gracePeriodHours,
          actorUserId: req.auth!.userId
        });
        res.status(201).json({ sdkKey });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/:projectId/environments/:environmentId/sdk-keys/:keyId',
    validate({ params: sdkKeyItemParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await service.revokeSdkKey({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          environmentId: Number(req.params.environmentId),
          keyId: Number(req.params.keyId),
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
