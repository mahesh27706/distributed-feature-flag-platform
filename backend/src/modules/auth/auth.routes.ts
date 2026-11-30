import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AuthGuards } from '../../common/middleware/auth';
import { validate } from '../../common/middleware/validate';
import { AuthService } from './auth.service';

const registerSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
  organizationName: z.string().min(2).max(120),
  organizationSlug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens only')
    .optional()
});

const loginSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(1).max(128)
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20).max(256)
});

export function createAuthRouter(
  authService: AuthService,
  guards: AuthGuards,
  options: { enableRateLimit?: boolean } = {}
): Router {
  const router = Router();

  const authLimiter =
    options.enableRateLimit === false
      ? (_req: Request, _res: Response, next: NextFunction) => next()
      : rateLimit({
          windowMs: 15 * 60 * 1000,
          max: 60,
          standardHeaders: true,
          legacyHeaders: false,
          message: {
            error: {
              code: 'RATE_LIMITED',
              message: 'Too many authentication attempts, please try again later.'
            }
          }
        });

  router.post(
    '/register',
    authLimiter,
    validate({ body: registerSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await authService.register(req.body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/login',
    authLimiter,
    validate({ body: loginSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await authService.login(req.body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/refresh',
    authLimiter,
    validate({ body: refreshSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const tokens = await authService.refresh(req.body.refreshToken);
        res.status(200).json({ tokens });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/logout',
    validate({ body: refreshSchema }),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await authService.logout(req.body.refreshToken);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/me', guards.requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const profile = await authService.getMe(req.auth!.userId);
      res.status(200).json(profile);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
