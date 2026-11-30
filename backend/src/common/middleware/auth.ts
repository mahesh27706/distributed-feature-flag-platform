import { NextFunction, Request, RequestHandler, Response } from 'express';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../errors/app-error';
import { OrgRole } from '../../modules/auth/auth.types';
import { verifyAccessToken } from '../../modules/auth/tokens';

export interface AuthContext {
  userId: number;
  email: string;
}

export interface TenantContext {
  organizationId: number;
  role: OrgRole;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      tenant?: TenantContext;
    }
  }
}

export type MembershipLookup = (
  organizationId: number,
  userId: number
) => Promise<{ role: OrgRole } | null>;

export interface AuthGuards {
  requireAuth: RequestHandler;
  requireOrgRole: (allowedRoles: OrgRole[], orgIdParam?: string) => RequestHandler;
}

export function createAuthGuards(deps: {
  jwtAccessSecret: string;
  findMembership: MembershipLookup;
}): AuthGuards {
  const requireAuth: RequestHandler = (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.header('authorization');
    if (!header) {
      next(new UnauthorizedError('Missing Authorization header'));
      return;
    }

    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      next(new UnauthorizedError('Authorization header must use Bearer scheme'));
      return;
    }

    try {
      req.auth = verifyAccessToken(token, deps.jwtAccessSecret);
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireOrgRole = (allowedRoles: OrgRole[], orgIdParam = 'orgId'): RequestHandler => {
    return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.auth) {
          throw new UnauthorizedError('Authentication required');
        }

        const rawOrgId = req.params[orgIdParam] ?? req.header('x-organization-id');
        const organizationId = Number(rawOrgId);
        if (!rawOrgId || !Number.isInteger(organizationId) || organizationId <= 0) {
          throw new ValidationError('A valid positive organization ID is required');
        }

        const membership = await deps.findMembership(organizationId, req.auth.userId);
        if (!membership) {
          throw new ForbiddenError('You do not have access to this organization');
        }

        if (!allowedRoles.includes(membership.role)) {
          throw new ForbiddenError(
            `Requires one of roles [${allowedRoles.join(', ')}], current role is ${membership.role}`
          );
        }

        req.tenant = {
          organizationId,
          role: membership.role
        };
        next();
      } catch (err) {
        next(err);
      }
    };
  };

  return { requireAuth, requireOrgRole };
}
