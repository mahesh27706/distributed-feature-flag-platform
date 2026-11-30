import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { OrgRole, OrganizationSummary, PlatformUserPublic } from './auth.types';

export interface PlatformUserRecord extends PlatformUserPublic {
  passwordHash: string;
}

export interface RefreshTokenRecord {
  id: number;
  platformUserId: number;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface RegisterPersistenceInput {
  email: string;
  passwordHash: string;
  fullName: string;
  organizationName: string;
  organizationSlug: string;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<PlatformUserRecord | null>;
  findUserById(userId: number): Promise<PlatformUserPublic | null>;
  findOrganizationsForUser(userId: number): Promise<OrganizationSummary[]>;
  findMembership(organizationId: number, userId: number): Promise<{ role: OrgRole } | null>;
  organizationSlugExists(slug: string): Promise<boolean>;
  createAccountWithOrganization(input: RegisterPersistenceInput): Promise<{
    user: PlatformUserPublic;
    organization: OrganizationSummary;
  }>;
  updateLastLogin(userId: number): Promise<void>;
  saveRefreshToken(userId: number, tokenHash: string, expiresAt: Date): Promise<void>;
  findRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | null>;
  revokeRefreshTokenByHash(tokenHash: string): Promise<void>;
  rotateRefreshToken(
    oldTokenId: number,
    userId: number,
    newTokenHash: string,
    expiresAt: Date
  ): Promise<void>;
}

function mapUserRow(row: RowDataPacket): PlatformUserRecord {
  return {
    id: Number(row.id),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    fullName: String(row.full_name),
    isActive: Boolean(row.is_active),
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString()
  };
}

export class MySqlAuthRepository implements AuthRepository {
  constructor(private readonly pool: Pool) {}

  async findUserByEmail(email: string): Promise<PlatformUserRecord | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, email, password_hash, full_name, is_active, last_login_at, created_at
       FROM platform_users
       WHERE email = ?
       LIMIT 1`,
      [email]
    );
    return rows.length > 0 ? mapUserRow(rows[0]) : null;
  }

  async findUserById(userId: number): Promise<PlatformUserPublic | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, email, full_name, is_active, last_login_at, created_at
       FROM platform_users
       WHERE id = ?
       LIMIT 1`,
      [userId]
    );
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: Number(row.id),
      email: String(row.email),
      fullName: String(row.full_name),
      isActive: Boolean(row.is_active),
      lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString()
    };
  }

  async findOrganizationsForUser(userId: number): Promise<OrganizationSummary[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT o.id, o.name, o.slug, o.plan_tier, om.role
       FROM organization_memberships om
       JOIN organizations o ON o.id = om.organization_id
       WHERE om.platform_user_id = ?
       ORDER BY o.id ASC`,
      [userId]
    );
    return rows.map((row) => ({
      id: Number(row.id),
      name: String(row.name),
      slug: String(row.slug),
      planTier: row.plan_tier as OrganizationSummary['planTier'],
      role: row.role as OrgRole
    }));
  }

  async findMembership(organizationId: number, userId: number): Promise<{ role: OrgRole } | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT role
       FROM organization_memberships
       WHERE organization_id = ? AND platform_user_id = ?
       LIMIT 1`,
      [organizationId, userId]
    );
    if (rows.length === 0) return null;
    return { role: rows[0].role as OrgRole };
  }

  async organizationSlugExists(slug: string): Promise<boolean> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id FROM organizations WHERE slug = ? LIMIT 1`,
      [slug]
    );
    return rows.length > 0;
  }

  async createAccountWithOrganization(input: RegisterPersistenceInput): Promise<{
    user: PlatformUserPublic;
    organization: OrganizationSummary;
  }> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();

      const [orgResult] = await conn.query<ResultSetHeader>(
        `INSERT INTO organizations (name, slug, plan_tier) VALUES (?, ?, 'FREE')`,
        [input.organizationName, input.organizationSlug]
      );
      const orgId = Number(orgResult.insertId);

      const [userResult] = await conn.query<ResultSetHeader>(
        `INSERT INTO platform_users (email, password_hash, full_name, is_active, last_login_at)
         VALUES (?, ?, ?, TRUE, NOW())`,
        [input.email, input.passwordHash, input.fullName]
      );
      const userId = Number(userResult.insertId);

      await conn.query<ResultSetHeader>(
        `INSERT INTO organization_memberships (organization_id, platform_user_id, role)
         VALUES (?, ?, 'ADMIN')`,
        [orgId, userId]
      );

      await conn.query<ResultSetHeader>(
        `INSERT INTO audit_logs (organization_id, actor_user_id, action, resource_type, resource_id, reason)
         VALUES (?, ?, 'ORGANIZATION_REGISTERED', 'ORGANIZATION', ?, 'Initial workspace registration')`,
        [orgId, userId, orgId]
      );

      await conn.commit();

      const createdUser = await this.findUserById(userId);
      return {
        user: createdUser ?? {
          id: userId,
          email: input.email,
          fullName: input.fullName,
          isActive: true,
          lastLoginAt: new Date().toISOString(),
          createdAt: new Date().toISOString()
        },
        organization: {
          id: orgId,
          name: input.organizationName,
          slug: input.organizationSlug,
          planTier: 'FREE',
          role: 'ADMIN'
        }
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async updateLastLogin(userId: number): Promise<void> {
    await this.pool.query(
      `UPDATE platform_users SET last_login_at = NOW() WHERE id = ?`,
      [userId]
    );
  }

  async saveRefreshToken(userId: number, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.pool.query(
      `INSERT INTO refresh_tokens (platform_user_id, token_hash, expires_at) VALUES (?, ?, ?)`,
      [userId, tokenHash, expiresAt]
    );
  }

  async findRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, platform_user_id, token_hash, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = ?
       LIMIT 1`,
      [tokenHash]
    );
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: Number(row.id),
      platformUserId: Number(row.platform_user_id),
      tokenHash: String(row.token_hash),
      expiresAt: new Date(row.expires_at),
      revokedAt: row.revoked_at ? new Date(row.revoked_at) : null
    };
  }

  async revokeRefreshTokenByHash(tokenHash: string): Promise<void> {
    await this.pool.query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = ? AND revoked_at IS NULL`,
      [tokenHash]
    );
  }

  async rotateRefreshToken(
    oldTokenId: number,
    userId: number,
    newTokenHash: string,
    expiresAt: Date
  ): Promise<void> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL`,
        [oldTokenId]
      );
      await conn.query(
        `INSERT INTO refresh_tokens (platform_user_id, token_hash, expires_at) VALUES (?, ?, ?)`,
        [userId, newTokenHash, expiresAt]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }
}
