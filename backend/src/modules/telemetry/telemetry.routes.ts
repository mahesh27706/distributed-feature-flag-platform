import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { UnauthorizedError } from '../../common/errors/app-error';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { ResolvedSdkKeyContext } from '../evaluation/evaluation.repository';
import { EvaluationService } from '../evaluation/evaluation.service';
import { TelemetryService } from './telemetry.service';
import { telemetryEventInputSchema } from './telemetry.types';

const batchEventsSchema = z.object({
  events: z.array(telemetryEventInputSchema).min(1).max(100)
});

const exposureShortcutSchema = z.object({
  eventId: z.string().min(8).max(36).optional(),
  flagKey: z.string().min(1).max(100),
  userId: z.string().min(1).max(191),
  value: z.unknown().optional(),
  sessionId: z.string().min(1).max(128).optional(),
  properties: z.record(z.unknown()).optional(),
  sdkName: z.string().min(1).max(64).optional(),
  sdkVersion: z.string().min(1).max(32).optional(),
  occurredAt: z.string().datetime().optional()
});

const conversionShortcutSchema = z.object({
  eventId: z.string().min(8).max(36).optional(),
  eventName: z.string().min(1).max(120),
  flagKey: z.string().min(1).max(100).optional(),
  userId: z.string().min(1).max(191),
  sessionId: z.string().min(1).max(128).optional(),
  properties: z.record(z.unknown()).optional(),
  sdkName: z.string().min(1).max(64).optional(),
  sdkVersion: z.string().min(1).max(32).optional(),
  occurredAt: z.string().datetime().optional()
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

export function createTelemetryRouter(
  telemetryService: TelemetryService,
  evaluationService: EvaluationService,
  options: { enableRateLimit?: boolean } = {}
): Router {
  const router = Router();

  const limiter =
    options.enableRateLimit === false
      ? (_req: Request, _res: Response, next: NextFunction) => next()
      : rateLimit({
          windowMs: 60 * 1000,
          max: 1000,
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
      res.locals.sdkContext = await evaluationService.authenticateSdkKey(rawKey);
      next();
    } catch (err) {
      next(err);
    }
  };

  router.post(
    '/events',
    limiter,
    requireSdkKey,
    validate({ body: batchEventsSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sdkContext = res.locals.sdkContext as ResolvedSdkKeyContext;
        const result = await telemetryService.ingestEvents(sdkContext, req.body.events);
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/exposures',
    limiter,
    requireSdkKey,
    validate({ body: exposureShortcutSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sdkContext = res.locals.sdkContext as ResolvedSdkKeyContext;
        const result = await telemetryService.ingestEvents(sdkContext, [
          { ...req.body, eventType: 'EXPOSURE' }
        ]);
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/conversions',
    limiter,
    requireSdkKey,
    validate({ body: conversionShortcutSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sdkContext = res.locals.sdkContext as ResolvedSdkKeyContext;
        const result = await telemetryService.ingestEvents(sdkContext, [
          { ...req.body, eventType: 'CONVERSION' }
        ]);
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

export function createTelemetryRetentionRouter(
  telemetryService: TelemetryService,
  guards: AuthGuards
): Router {
  const router = Router({ mergeParams: true });
  router.use(guards.requireAuth);

  router.post(
    '/retention',
    validate({
      params: z.object({ orgId: z.coerce.number().int().positive() }),
      body: z.object({ retentionDays: z.number().int().min(7).max(3650).default(90) })
    }),
    guards.requireOrgRole(['ADMIN']),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const deleted = await telemetryService.applyRetention(
          req.tenant!.organizationId,
          req.body.retentionDays
        );
        res.status(200).json(deleted);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
