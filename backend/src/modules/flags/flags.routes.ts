import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { FlagsService } from './flags.service';
import { FLAG_TYPES, targetingConfigSchema } from './flags.types';

const envParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  environmentId: z.coerce.number().int().positive()
});

const flagParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  flagId: z.coerce.number().int().positive()
});

const promoteParamsSchema = z.object({
  orgId: z.coerce.number().int().positive(),
  projectId: z.coerce.number().int().positive()
});

const flagKeyRegex = /^[a-z0-9][a-z0-9_-]{1,99}$/;

const createFlagSchema = z.object({
  flagKey: z
    .string()
    .regex(flagKeyRegex, 'flagKey must start with alphanumeric and use a-z, 0-9, _, -'),
  name: z.string().min(2).max(150),
  description: z.string().max(500).nullable().optional(),
  flagType: z.enum(FLAG_TYPES).default('BOOLEAN'),
  defaultValue: z.unknown(),
  enabledValue: z.unknown(),
  isEnabled: z.boolean().default(false),
  rolloutPercentage: z.number().min(0).max(100).default(0),
  rolloutSalt: z.string().min(1).max(64).default('v1'),
  targetingRules: targetingConfigSchema.nullable().optional(),
  prerequisiteFlagId: z.number().int().positive().nullable().optional(),
  isPermanent: z.boolean().default(false),
  staleAfterDays: z.number().int().min(1).max(3650).default(30),
  changeReason: z.string().max(500).nullable().optional()
});

const updateFlagSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  description: z.string().max(500).nullable().optional(),
  defaultValue: z.unknown().optional(),
  enabledValue: z.unknown().optional(),
  isEnabled: z.boolean().optional(),
  rolloutPercentage: z.number().min(0).max(100).optional(),
  targetingRules: targetingConfigSchema.nullable().optional(),
  prerequisiteFlagId: z.number().int().positive().nullable().optional(),
  isPermanent: z.boolean().optional(),
  staleAfterDays: z.number().int().min(1).max(3650).optional(),
  changeReason: z.string().max(500).nullable().optional()
});

const toggleFlagSchema = z.object({
  isEnabled: z.boolean(),
  changeReason: z.string().max(500).nullable().optional()
});

const promotePreviewSchema = z.object({
  sourceEnvironmentId: z.number().int().positive(),
  targetEnvironmentId: z.number().int().positive(),
  flagKeys: z.array(z.string().min(1)).optional()
});

const promoteApplySchema = promotePreviewSchema.extend({
  changeReason: z.string().min(3).max(500)
});

export function createFlagsRouter(service: FlagsService, guards: AuthGuards): Router {
  const router = Router({ mergeParams: true });

  router.use(guards.requireAuth);

  // Environment-scoped flag routes
  router.get(
    '/environments/:environmentId/flags',
    validate({
      params: envParamsSchema,
      query: z.object({ includeArchived: z.enum(['true', 'false']).optional() })
    }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const flags = await service.listFlags(
          req.tenant!.organizationId,
          Number(req.params.environmentId),
          req.query.includeArchived === 'true'
        );
        res.status(200).json({ flags });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/environments/:environmentId/flags',
    validate({ params: envParamsSchema, body: createFlagSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const flag = await service.createFlag({
          organizationId: req.tenant!.organizationId,
          environmentId: Number(req.params.environmentId),
          flagKey: req.body.flagKey,
          name: req.body.name,
          description: req.body.description,
          flagType: req.body.flagType,
          defaultValue: req.body.defaultValue,
          enabledValue: req.body.enabledValue,
          isEnabled: req.body.isEnabled,
          rolloutPercentage: req.body.rolloutPercentage,
          rolloutSalt: req.body.rolloutSalt,
          targetingRules: req.body.targetingRules,
          prerequisiteFlagId: req.body.prerequisiteFlagId,
          isPermanent: req.body.isPermanent,
          staleAfterDays: req.body.staleAfterDays,
          changeReason: req.body.changeReason,
          actorUserId: req.auth!.userId
        });
        res.status(201).json({ flag });
      } catch (err) {
        next(err);
      }
    }
  );

  // Flag item routes
  router.get(
    '/flags/:flagId',
    validate({ params: flagParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const flag = await service.getFlag(
          req.tenant!.organizationId,
          Number(req.params.flagId)
        );
        res.status(200).json({ flag });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/flags/:flagId',
    validate({ params: flagParamsSchema, body: updateFlagSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const flag = await service.updateFlag({
          organizationId: req.tenant!.organizationId,
          flagId: Number(req.params.flagId),
          ...req.body,
          actorUserId: req.auth!.userId
        });
        res.status(200).json({ flag });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/flags/:flagId/toggle',
    validate({ params: flagParamsSchema, body: toggleFlagSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const flag = await service.toggleFlag({
          organizationId: req.tenant!.organizationId,
          flagId: Number(req.params.flagId),
          isEnabled: req.body.isEnabled,
          changeReason: req.body.changeReason,
          actorUserId: req.auth!.userId
        });
        res.status(200).json({ flag });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    '/flags/:flagId',
    validate({
      params: flagParamsSchema,
      body: z.object({ changeReason: z.string().max(500).nullable().optional() }).optional()
    }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const flag = await service.archiveFlag({
          organizationId: req.tenant!.organizationId,
          flagId: Number(req.params.flagId),
          changeReason: req.body?.changeReason ?? null,
          actorUserId: req.auth!.userId
        });
        res.status(200).json({ flag });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/flags/:flagId/rollouts',
    validate({ params: flagParamsSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER', 'VIEWER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rollouts = await service.listRollouts(
          req.tenant!.organizationId,
          Number(req.params.flagId)
        );
        res.status(200).json({ rollouts });
      } catch (err) {
        next(err);
      }
    }
  );

  // Environment promotion routes
  router.post(
    '/projects/:projectId/promote/preview',
    validate({ params: promoteParamsSchema, body: promotePreviewSchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const preview = await service.previewPromotion({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          sourceEnvironmentId: req.body.sourceEnvironmentId,
          targetEnvironmentId: req.body.targetEnvironmentId,
          flagKeys: req.body.flagKeys
        });
        res.status(200).json(preview);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/projects/:projectId/promote/apply',
    validate({ params: promoteParamsSchema, body: promoteApplySchema }),
    guards.requireOrgRole(['ADMIN', 'DEVELOPER']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const summary = await service.applyPromotion({
          organizationId: req.tenant!.organizationId,
          projectId: Number(req.params.projectId),
          sourceEnvironmentId: req.body.sourceEnvironmentId,
          targetEnvironmentId: req.body.targetEnvironmentId,
          flagKeys: req.body.flagKeys,
          changeReason: req.body.changeReason,
          actorUserId: req.auth!.userId
        });
        res.status(200).json(summary);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
