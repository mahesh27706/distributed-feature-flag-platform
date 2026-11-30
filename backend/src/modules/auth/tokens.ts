import crypto from 'node:crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { UnauthorizedError } from '../../common/errors/app-error';
import { AccessTokenClaims } from './auth.types';

/**
 * Signs a short-lived JWT access token for a platform user.
 */
export function signAccessToken(
  payload: { userId: number; email: string },
  secret: string,
  expiresIn: string
): string {
  const claims: AccessTokenClaims = {
    sub: String(payload.userId),
    email: payload.email,
    type: 'access'
  };

  return jwt.sign(claims, secret, {
    expiresIn: expiresIn as SignOptions['expiresIn'],
    issuer: 'feature-flag-platform',
    audience: 'feature-flag-dashboard'
  });
}

/**
 * Verifies a JWT access token and extracts the authenticated user claims.
 */
export function verifyAccessToken(token: string, secret: string): { userId: number; email: string } {
  try {
    const decoded = jwt.verify(token, secret, {
      issuer: 'feature-flag-platform',
      audience: 'feature-flag-dashboard'
    }) as jwt.JwtPayload & Partial<AccessTokenClaims>;

    const userId = Number(decoded.sub);
    if (!Number.isInteger(userId) || userId <= 0 || decoded.type !== 'access' || !decoded.email) {
      throw new UnauthorizedError('Invalid access token');
    }

    return {
      userId,
      email: decoded.email
    };
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      throw err;
    }
    throw new UnauthorizedError('Invalid or expired access token');
  }
}

/**
 * Generates an opaque high-entropy refresh token and its SHA-256 storage hash.
 */
export function generateRefreshTokenPair(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashRefreshToken(rawToken);
  return { rawToken, tokenHash };
}

/**
 * Deterministically hashes an opaque refresh token using SHA-256 for DB lookup/storage.
 */
export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}
