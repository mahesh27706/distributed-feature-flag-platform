import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { OrgRole, OrganizationSummary } from '../auth/auth.types';

export interface OrganizationMember {
  userId: number;
  email: string;
  fullName: string;
  isActive: boolean;
  role: OrgRole;
  lastLoginAt: string | null;
  joinedAt: string;
}

export interface OrganizationsRepository {
  listForUser(userId: number): Promise<OrganizationSummary[]>;
  findByIdForUser(organizationId: number, userId: number): Promise<OrganizationSummary | null>;
  slugExists(slug: string): Promise<boolean>;
  createOrganization(input: {
    name: string;
    slug: string;
    creatorUserId: number;
  }): Promise<OrganizationSummary>;
  listMembers(organizationId: number): Promise<OrganizationMember[]>;
  findMember(organizationId: number, userId: number): Promise<OrganizationMember | null>;
  countAdmins(organizationId: number): Promise<number>;
  findUserByEmail(email: string): Promise<{ id: number; email: string; fullName: string } | null>;
  addExistingUserToOrg(input: {
    organizationId: number;
    userId: number;
    role: OrgRole;
    invitedBy: number;
  }): Promise<OrganizationMember>;
  createUserAndAddToOrg(input: {
    organizationId: number;
    email: string;
    passwordHash: string;
    fullName: string;
    role: OrgRole;
    invitedBy: number;
  }): Promise<OrganizationMember>;
  updateMemberRole(input: {
    organizationId: number;
    userId: number;
    role: OrgRole;
    actorUserId: number;
  }): Promise<OrganizationMember | null>;
  removeMember(input: {
    organizationId: number;
    userId: number;
    actorUserId: number;
  }): Promise<boolean>;
}

function mapMemberRow(row: RowDataPacket): OrganizationMember {
  return {
    userId: Number(row.user_id),
    email: String(row.email),
    fullName: String(row.full_name),
    isActive: Boolean(row.is_active),
    role: row.role as OrgRole,
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
    joinedAt: new Date(row.joined_at).toISOString()
  };
}

export class MySqlOrganizationsRepository implements OrganizationsRepository {
  constructor(private readonly pool: Pool) {}

  async listForUser(userId: number): Promise<OrganizationSummary[]> {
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

  async findByIdForUser(organizationId: number, userId: number): Promise<OrganizationSummary | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT o.id, o.name, o.slug, o.plan_tier, om.role
       FROM organization_memberships om
       JOIN organizations o ON o.id = om.organization_id
       WHERE om.organization_id = ? AND om.platform_user_id = ?
       LIMIT 1`,
      [organizationId, userId]
    );
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: Number(row.id),
      name: String(row.name),
      slug: String(row.slug),
      planTier: row.plan_tier as OrganizationSummary['planTier'],
      role: row.role as OrgRole
    };
  }

  async slugExists(slug: string): Promise<boolean> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id FROM organizations WHERE slug = ? LIMIT 1`,
      [slug]
    );
    return rows.length > 0;
  }

  async createOrganization(input: {
    name: string;
    slug: string;
    creatorUserId: number;
  }): Promise<OrganizationSummary> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();

      const [orgResult] = await conn.query<ResultSetHeader>(
        `INSERT INTO organizations (name, slug, plan_tier) VALUES (?, ?, 'FREE')`,
        [input.name, input.slug]
      );
      const orgId = Number(orgResult.insertId);

      await conn.query(
        `INSERT INTO organization_memberships (organization_id, platform_user_id, role)
         VALUES (?, ?, 'ADMIN')`,
        [orgId, input.creatorUserId]
      );

      await conn.query(
        `INSERT INTO audit_logs (organization_id, actor_user_id, action, resource_type, resource_id, reason)
         VALUES (?, ?, 'ORGANIZATION_CREATED', 'ORGANIZATION', ?, 'Created organization')`,
        [orgId, input.creatorUserId, orgId]
      );

      await conn.commit();
      return {
        id: orgId,
        name: input.name,
        slug: input.slug,
        planTier: 'FREE',
        role: 'ADMIN'
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async listMembers(organizationId: number): Promise<OrganizationMember[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         pu.id AS user_id,
         pu.email,
         pu.full_name,
         pu.is_active,
         om.role,
         pu.last_login_at,
         om.created_at AS joined_at
       FROM organization_memberships om
       JOIN platform_users pu ON pu.id = om.platform_user_id
       WHERE om.organization_id = ?
       ORDER BY om.created_at ASC, pu.id ASC`,
      [organizationId]
    );
    return rows.map(mapMemberRow);
  }

  async findMember(organizationId: number, userId: number): Promise<OrganizationMember | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         pu.id AS user_id,
         pu.email,
         pu.full_name,
         pu.is_active,
         om.role,
         pu.last_login_at,
         om.created_at AS joined_at
       FROM organization_memberships om
       JOIN platform_users pu ON pu.id = om.platform_user_id
       WHERE om.organization_id = ? AND om.platform_user_id = ?
       LIMIT 1`,
      [organizationId, userId]
    );
    return rows.length > 0 ? mapMemberRow(rows[0]) : null;
  }

  async countAdmins(organizationId: number): Promise<number> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS count
       FROM organization_memberships
       WHERE organization_id = ? AND role = 'ADMIN'`,
      [organizationId]
    );
    return Number(rows[0]?.count ?? 0);
  }

  async findUserByEmail(
    email: string
  ): Promise<{ id: number; email: string; fullName: string } | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, email, full_name FROM platform_users WHERE email = ? LIMIT 1`,
      [email]
    );
    if (rows.length === 0) return null;
    return {
      id: Number(rows[0].id),
      email: String(rows[0].email),
      fullName: String(rows[0].full_name)
    };
  }

  async addExistingUserToOrg(input: {
    organizationId: number;
    userId: number;
    role: OrgRole;
    invitedBy: number;
  }): Promise<OrganizationMember> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        `INSERT INTO organization_memberships (organization_id, platform_user_id, role, invited_by)
         VALUES (?, ?, ?, ?)`,
        [input.organizationId, input.userId, input.role, input.invitedBy]
      );
      await conn.query(
        `INSERT INTO audit_logs (organization_id, actor_user_id, action, resource_type, resource_id, metadata_json)
         VALUES (?, ?, 'MEMBER_ADDED', 'ORGANIZATION_MEMBERSHIP', ?, JSON_OBJECT('userId', ?, 'role', ?))`,
        [input.organizationId, input.invitedBy, input.userId, input.userId, input.role]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return (await this.findMember(input.organizationId, input.userId))!;
  }

  async createUserAndAddToOrg(input: {
    organizationId: number;
    email: string;
    passwordHash: string;
    fullName: string;
    role: OrgRole;
    invitedBy: number;
  }): Promise<OrganizationMember> {
    const conn = await this.pool.getConnection();
    let newUserId = 0;
    try {
      await conn.beginTransaction();
      const [userRes] = await conn.query<ResultSetHeader>(
        `INSERT INTO platform_users (email, password_hash, full_name, is_active)
         VALUES (?, ?, ?, TRUE)`,
        [input.email, input.passwordHash, input.fullName]
      );
      newUserId = Number(userRes.insertId);

      await conn.query(
        `INSERT INTO organization_memberships (organization_id, platform_user_id, role, invited_by)
         VALUES (?, ?, ?, ?)`,
        [input.organizationId, newUserId, input.role, input.invitedBy]
      );

      await conn.query(
        `INSERT INTO audit_logs (organization_id, actor_user_id, action, resource_type, resource_id, metadata_json)
         VALUES (?, ?, 'MEMBER_PROVISIONED', 'ORGANIZATION_MEMBERSHIP', ?, JSON_OBJECT('userId', ?, 'role', ?))`,
        [input.organizationId, input.invitedBy, newUserId, newUserId, input.role]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return (await this.findMember(input.organizationId, newUserId))!;
  }

  async updateMemberRole(input: {
    organizationId: number;
    userId: number;
    role: OrgRole;
    actorUserId: number;
  }): Promise<OrganizationMember | null> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [result] = await conn.query<ResultSetHeader>(
        `UPDATE organization_memberships
         SET role = ?
         WHERE organization_id = ? AND platform_user_id = ?`,
        [input.role, input.organizationId, input.userId]
      );
      if (result.affectedRows === 0) {
        await conn.rollback();
        return null;
      }

      await conn.query(
        `INSERT INTO audit_logs (organization_id, actor_user_id, action, resource_type, resource_id, metadata_json)
         VALUES (?, ?, 'MEMBER_ROLE_UPDATED', 'ORGANIZATION_MEMBERSHIP', ?, JSON_OBJECT('userId', ?, 'newRole', ?))`,
        [input.organizationId, input.actorUserId, input.userId, input.userId, input.role]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return this.findMember(input.organizationId, input.userId);
  }

  async removeMember(input: {
    organizationId: number;
    userId: number;
    actorUserId: number;
  }): Promise<boolean> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [result] = await conn.query<ResultSetHeader>(
        `DELETE FROM organization_memberships
         WHERE organization_id = ? AND platform_user_id = ?`,
        [input.organizationId, input.userId]
      );
      if (result.affectedRows === 0) {
        await conn.rollback();
        return false;
      }

      await conn.query(
        `INSERT INTO audit_logs (organization_id, actor_user_id, action, resource_type, resource_id, metadata_json)
         VALUES (?, ?, 'MEMBER_REMOVED', 'ORGANIZATION_MEMBERSHIP', ?, JSON_OBJECT('userId', ?))`,
        [input.organizationId, input.actorUserId, input.userId, input.userId]
      );
      await conn.commit();
      return true;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }
}
