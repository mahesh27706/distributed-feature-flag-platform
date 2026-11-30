import bcrypt from 'bcryptjs';

/**
 * Hashes a plaintext password using bcrypt with configured salt rounds.
 */
export async function hashPassword(plaintext: string, rounds = 10): Promise<string> {
  return bcrypt.hash(plaintext, rounds);
}

/**
 * Verifies a plaintext password against a stored bcrypt hash.
 */
export async function verifyPassword(plaintext: string, hash: string): Promise<boolean> {
  if (!hash) {
    return false;
  }
  return bcrypt.compare(plaintext, hash);
}
