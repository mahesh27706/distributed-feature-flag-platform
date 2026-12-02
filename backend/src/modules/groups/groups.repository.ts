import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { parseJsonColumn } from '../../common/utils/json';

export interface UserGroupRecord {
  id: number;
  organizationId: number;
  projectId: number;
  groupKey: string;
  name: string;
  description: string | null;
  memberCount: number;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface GroupMemberRecord {
  applicationUserId: number;
  externalUserId: string;
  attributes: Record<string, unknown>;
  addedAt: string;
}

export interface GroupsRepository {
  projectExists(organizationId: number, projectId: number): Promise<boolean>;
  listGroups(organizationId: number, projectId: number): Promise<UserGroupRecord[]>;
  findGroupById(
    organizationId: number,
    projectId: number,
    groupId: number
  ): Promise<UserGroupRecord | null>;
  groupKeyExists(projectId: number, groupKey: string): Promise<boolean>;
  createGroup(input: {
    organizationId: number;
    projectId: number;
    groupKey: string;
    name: string;
    description: string | null;
    actorUserId: number;
  }): Promise<UserGroupRecord>;
  listGroupMembers(organizationId: number, groupId: number): Promise<GroupMemberRecord[]>;
  addMemberToGroup(input: {
    organizationId: number;
    projectId: number;
    groupId: number;
    externalUserId: string;
    attributes: Record<string, unknown>;
    actorUserId: number;
  }): Promise<GroupMemberRecord>;
  removeMemberFromGroup(input: {
    organizationId: number;
    projectId: number;
    groupId: number;
    externalUserId: string;
    actorUserId: number;
  }): Promise<boolean>;
}

function mapGroupRow(row: RowDataPacket): UserGroupRecord {
  return {
    id: Number(row.id),
    organizationId: Number(row.organization_id),
    projectId: Number(row.project_id),
    groupKey: String(row.group_key),
    name: String(row.name),
    description: row.description === null ? null : String(row.description),
    memberCount: Number(row.member_count ?? 0),
    createdBy: row.created_by === null ? null : Number(row.created_by),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString()
  };
}

export class MySqlGroupsRepository implements GroupsRepository {
  constructor(private readonly pool: Pool) {}

  async projectExists(organizationId: number, projectId: number): Promise<boolean> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id FROM projects WHERE organization_id = ? AND id = ? AND archived_at IS NULL LIMIT 1`,
      [organizationId, projectId]
    );
    return rows.length > 0;
  }

  async listGroups(organizationId: number, projectId: number): Promise<UserGroupRecord[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT ug.*, COUNT(gm.id) AS member_count
       FROM user_groups ug
       LEFT JOIN group_memberships gm ON gm.group_id = ug.id
       WHERE ug.organization_id = ? AND ug.project_id = ?
       GROUP BY ug.id
       ORDER BY ug.created_at DESC, ug.id DESC`,
      [organizationId, projectId]
    );
    return rows.map(mapGroupRow);
  }

  async findGroupById(
    organizationId: number,
    projectId: number,
    groupId: number
  ): Promise<UserGroupRecord | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT ug.*, COUNT(gm.id) AS member_count
       FROM user_groups ug
       LEFT JOIN group_memberships gm ON gm.group_id = ug.id
       WHERE ug.organization_id = ? AND ug.project_id = ? AND ug.id = ?
       GROUP BY ug.id
       LIMIT 1`,
      [organizationId, projectId, groupId]
    );
    return rows.length > 0 ? mapGroupRow(rows[0]) : null;
  }

  async groupKeyExists(projectId: number, groupKey: string): Promise<boolean> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id FROM user_groups WHERE project_id = ? AND group_key = ? LIMIT 1`,
      [projectId, groupKey]
    );
    return rows.length > 0;
  }

  async createGroup(input: {
    organizationId: number;
    projectId: number;
    groupKey: string;
    name: string;
    description: string | null;
    actorUserId: number;
  }): Promise<UserGroupRecord> {
    const conn = await this.pool.getConnection();
    let groupId = 0;
    try {
      await conn.beginTransaction();
      const [res] = await conn.query<ResultSetHeader>(
        `INSERT INTO user_groups (organization_id, project_id, group_key, name, description, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          input.organizationId,
          input.projectId,
          input.groupKey,
          input.name,
          input.description,
          input.actorUserId
        ]
      );
      groupId = Number(res.insertId);

      await conn.query(
        `INSERT INTO audit_logs (
           organization_id, project_id, actor_user_id, action, resource_type, resource_id, metadata_json
         ) VALUES (?, ?, ?, 'GROUP_CREATED', 'USER_GROUP', ?, JSON_OBJECT('groupKey', ?))`,
        [input.organizationId, input.projectId, input.actorUserId, groupId, input.groupKey]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return (await this.findGroupById(input.organizationId, input.projectId, groupId))!;
  }

  async listGroupMembers(organizationId: number, groupId: number): Promise<GroupMemberRecord[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT au.id AS application_user_id, au.external_user_id, au.attributes_json, gm.created_at AS added_at
       FROM group_memberships gm
       JOIN application_users au ON au.id = gm.application_user_id
       WHERE gm.organization_id = ? AND gm.group_id = ?
       ORDER BY gm.created_at DESC`,
      [organizationId, groupId]
    );
    return rows.map((row) => ({
      applicationUserId: Number(row.application_user_id),
      externalUserId: String(row.external_user_id),
      attributes: parseJsonColumn<Record<string, unknown>>(row.attributes_json),
      addedAt: new Date(row.added_at).toISOString()
    }));
  }

  async addMemberToGroup(input: {
    organizationId: number;
    projectId: number;
    groupId: number;
    externalUserId: string;
    attributes: Record<string, unknown>;
    actorUserId: number;
  }): Promise<GroupMemberRecord> {
    const conn = await this.pool.getConnection();
    let appUserId = 0;
    try {
      await conn.beginTransaction();
      const [existing] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM application_users WHERE project_id = ? AND external_user_id = ? LIMIT 1`,
        [input.projectId, input.externalUserId]
      );

      if (existing.length > 0) {
        appUserId = Number(existing[0].id);
        if (Object.keys(input.attributes).length > 0) {
          await conn.query(
            `UPDATE application_users SET attributes_json = ?, last_seen_at = NOW() WHERE id = ?`,
            [JSON.stringify(input.attributes), appUserId]
          );
        }
      } else {
        const [userRes] = await conn.query<ResultSetHeader>(
          `INSERT INTO application_users (organization_id, project_id, external_user_id, attributes_json)
           VALUES (?, ?, ?, ?)`,
          [
            input.organizationId,
            input.projectId,
            input.externalUserId,
            JSON.stringify(input.attributes)
          ]
        );
        appUserId = Number(userRes.insertId);
      }

      await conn.query(
        `INSERT IGNORE INTO group_memberships (organization_id, project_id, group_id, application_user_id)
         VALUES (?, ?, ?, ?)`,
        [input.organizationId, input.projectId, input.groupId, appUserId]
      );

      await conn.query(
        `INSERT INTO audit_logs (
           organization_id, project_id, actor_user_id, action, resource_type, resource_id, metadata_json
         ) VALUES (?, ?, ?, 'GROUP_MEMBER_ADDED', 'USER_GROUP', ?, JSON_OBJECT('externalUserId', ?))`,
        [input.organizationId, input.projectId, input.actorUserId, input.groupId, input.externalUserId]
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    const members = await this.listGroupMembers(input.organizationId, input.groupId);
    return members.find((m) => m.applicationUserId === appUserId)!;
  }

  async removeMemberFromGroup(input: {
    organizationId: number;
    projectId: number;
    groupId: number;
    externalUserId: string;
    actorUserId: number;
  }): Promise<boolean> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM application_users WHERE project_id = ? AND external_user_id = ? LIMIT 1`,
        [input.projectId, input.externalUserId]
      );
      if (rows.length === 0) {
        await conn.rollback();
        return false;
      }
      const appUserId = Number(rows[0].id);

      const [res] = await conn.query<ResultSetHeader>(
        `DELETE FROM group_memberships
         WHERE organization_id = ? AND group_id = ? AND application_user_id = ?`,
        [input.organizationId, input.groupId, appUserId]
      );
      if (res.affectedRows === 0) {
        await conn.rollback();
        return false;
      }

      await conn.query(
        `INSERT INTO audit_logs (
           organization_id, project_id, actor_user_id, action, resource_type, resource_id, metadata_json
         ) VALUES (?, ?, ?, 'GROUP_MEMBER_REMOVED', 'USER_GROUP', ?, JSON_OBJECT('externalUserId', ?))`,
        [input.organizationId, input.projectId, input.actorUserId, input.groupId, input.externalUserId]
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
