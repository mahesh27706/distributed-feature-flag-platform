import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/modules/auth/password';
import {
  generateRefreshTokenPair,
  hashRefreshToken,
  signAccessToken,
  verifyAccessToken
} from '../../src/modules/auth/tokens';

describe('password hashing & JWT/refresh tokens', () => {
  it('hashes and verifies passwords without storing plaintext', async () => {
    const hash = await hashPassword('MySecurePass123!', 4);
    expect(hash).not.toContain('MySecurePass123!');
    expect(hash.startsWith('$2')).toBe(true);

    expect(await verifyPassword('MySecurePass123!', hash)).toBe(true);
    expect(await verifyPassword('WrongPassword!', hash)).toBe(false);
  });

  it('signs and verifies JWT access tokens and rejects tampered tokens', () => {
    const secret = 'test-secret-key-with-plenty-of-length';
    const token = signAccessToken({ userId: 7, email: 'asha@shopsphere.local' }, secret, '15m');

    const claims = verifyAccessToken(token, secret);
    expect(claims).toEqual({ userId: 7, email: 'asha@shopsphere.local' });

    expect(() => verifyAccessToken(token, 'wrong-secret-key-with-plenty-of-length')).toThrow();
    expect(() => verifyAccessToken(`${token}tampered`, secret)).toThrow();
  });

  it('generates opaque refresh tokens whose SHA-256 hash matches deterministically', () => {
    const pair1 = generateRefreshTokenPair();
    const pair2 = generateRefreshTokenPair();

    expect(pair1.rawToken).not.toBe(pair2.rawToken);
    expect(pair1.tokenHash).toHaveLength(64);
    expect(hashRefreshToken(pair1.rawToken)).toBe(pair1.tokenHash);
  });
});
