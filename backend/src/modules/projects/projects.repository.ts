import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import {
  EnvironmentRecord,
  ProjectRecord,
  SdkKeyPublic,
  SdkKeyType
} from './projects.types';

export interface CreateProjectPersistenceInput {
  organizationId: number;
  name: string;
  projectKey: string;
  description: string | null;
  createdBy: number;
  defaultEnvironments: Array<{
    name: string;
    envKey: string;
    isProduction: boolean;
    sortOrder: number;
  }>;
}

export interface ProjectsRepository {
  listProjects(organizationId: number, includeArchived: boolean): Promise<ProjectRecord[]>;
  findProjectById(organizationId: number, projectId: number): Promise<ProjectRecord | null>;
  projectKeyExists(organizationId: number, projectKey: string): Promise<boolean>;
  createProject(input: CreateProjectPersistenceInput): Promise<ProjectRecord>;
  updateProject(input: {
    organizationId: number;
    projectId: number;
    name?: string;
    description?: string | null;
    archived?: boolean;
    actorUserId: number;
  }): Promise<ProjectRecord | null>;
  listEnvironments(organizationId: number, projectId: number): Promise<EnvironmentRecord[]>;
  findEnvironmentById(
    organizationId: number,
    environmentId: number
  ): Promise<EnvironmentRecord | null>;
  environmentKeyExists(projectId: number, envKey: string): Promise<boolean>;
  createEnvironment(input: {
    organizationId: number;
    projectId: number;
    name: string;
    envKey: string;
    isProduction: boolean;
    sortOrder: number;
    actorUserId: number;
  }): Promise<EnvironmentRecord>;
  listSdkKeys(
    organizationId: number,
    projectId: number,
    environmentId: number
  ): Promise<SdkKeyPublic[]>;
  findSdkKeyById(
    organizationId: number,
    environmentId: number,
    keyId: number
  ): Promise<SdkKeyPublic | null>;
  createSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    name: string;
    keyType: SdkKeyType;
    keyPrefix: string;
    keyHash: string;
    createdBy: number;
  }): Promise<SdkKeyPublic>;
  rotateSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    oldKeyId: number;
    oldKeyExpiresAt: Date | null;
    deactivateOldNow: boolean;
    newName: string;
    keyType: SdkKeyType;
    keyPrefix: string;
    keyHash: string;
    actorUserId: number;
  }): Promise<SdkKeyPublic>;
  revokeSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    keyId: number;
    actorUserId: number;
  }): Promise<boolean>;
}

function mapEnvironment(row: RowDataPacket): EnvironmentRecord {
  return {
    id: Number(row.id),
    organizationId: Number(row.organization_id),
    projectId: Number(row.project_id),
    name: String(row.name),
    envKey: String(row.env_key),
    isProduction: Boolean(row.is_production),
    sortOrder: Number(row.sort_order),
    configVersion: Number(row.config_version),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString()
  };
}

function mapProject(row: RowDataPacket): ProjectRecord {
  return {
    id: Number(row.id),
    organizationId: Number(row.organization_id),
    name: String(row.name),
    projectKey: String(row.project_key),
    description: row.description === null ? null : String(row.description),
    archivedAt: row.archived_at ? new Date(row.archived_at).toISOString() : null,
    createdBy: row.created_by === null ? null : Number(row.created_by),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString()
  };
}

function mapSdkKey(row: RowDataPacket): SdkKeyPublic {
  return {
    id: Number(row.id),
    organizationId: Number(row.organization_id),
    projectId: Number(row.project_id),
    environmentId: Number(row.environment_id),
    name: String(row.name),
    keyType: row.key_type as SdkKeyType,
    keyPrefix: String(row.key_prefix),
    isActive: Boolean(row.is_active),
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
    createdBy: row.created_by === null ? null : Number(row.created_by),
    createdAt: new Date(row.created_at).toISOString()
  };
}

export class MySqlProjectsRepository implements ProjectsRepository {
  constructor(private readonly pool: Pool) {}

  async listProjects(organizationId: number, includeArchived: boolean): Promise<ProjectRecord[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, organization_id, name, project_key, description, archived_at, created_by, created_at, updated_at
       FROM projects
       WHERE organization_id = ? ${includeArchived ? '' : 'AND archived_at IS NULL'}
       ORDER BY created_at DESC, id DESC`,
      [organizationId]
    );
    const projects = rows.map(mapProject);
    if (projects.length === 0) return [];

    const [envRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, organization_id, project_id, name, env_key, is_production, sort_order, config_version, created_at, updated_at
       FROM environments
       WHERE organization_id = ?
       ORDER BY sort_order ASC, id ASC`,
      [organizationId]
    );
    const envsByProject = new Map<number, EnvironmentRecord[]>();
    for (const row of envRows) {
      const env = mapEnvironment(row);
      const list = envsByProject.get(env.projectId) ?? [];
      list.push(env);
      envsByProject.set(env.projectId, list);
    }

    return projects.map((p) => ({
      ...p,
      environments: envsByProject.get(p.id) ?? []
    }));
  }

  async findProjectById(organizationId: number, projectId: number): Promise<ProjectRecord | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, organization_id, name, project_key, description, archived_at, created_by, created_at, updated_at
       FROM projects
       WHERE organization_id = ? AND id = ?
       LIMIT 1`,
      [organizationId, projectId]
    );
    if (rows.length === 0) return null;
    const project = mapProject(rows[0]);
    project.environments = await this.listEnvironments(organizationId, projectId);
    return project;
  }

  async projectKeyExists(organizationId: number, projectKey: string): Promise<boolean> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id FROM projects WHERE organization_id = ? AND project_key = ? LIMIT 1`,
      [organizationId, projectKey]
    );
    return rows.length > 0;
  }

  async createProject(input: CreateProjectPersistenceInput): Promise<ProjectRecord> {
    const conn = await this.pool.getConnection();
    let projectId = 0;
    try {
      await conn.beginTransaction();
      const [res] = await conn.query<ResultSetHeader>(
        `INSERT INTO projects (organization_id, name, project_key, description, created_by)
         VALUES (?, ?, ?, ?, ?)`,
        [input.organizationId, input.name, input.projectKey, input.description, input.createdBy]
      );
      projectId = Number(res.insertId);

      for (const env of input.defaultEnvironments) {
        await conn.query(
          `INSERT INTO environments (organization_id, project_id, name, env_key, is_production, sort_order, config_version)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
          [input.organizationId, projectId, env.name, env.envKey, env.isProduction, env.sortOrder]
        );
      }

      await conn.query(
        `INSERT INTO audit_logs (organization_id, project_id, actor_user_id, action, resource_type, resource_id, metadata_json)
         VALUES (?, ?, ?, 'PROJECT_CREATED', 'PROJECT', ?, JSON_OBJECT('projectKey', ?))`,
        [input.organizationId, projectId, input.createdBy, projectId, input.projectKey]
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return (await this.findProjectById(input.organizationId, projectId))!;
  }

  async updateProject(input: {
    organizationId: number;
    projectId: number;
    name?: string;
    description?: string | null;
    archived?: boolean;
    actorUserId: number;
  }): Promise<ProjectRecord | null> {
    const updates: string[] = [];
    const params: unknown[] = [];

    if (input.name !== undefined) {
      updates.push('name = ?');
      params.push(input.name);
    }
    if (input.description !== undefined) {
      updates.push('description = ?');
      params.push(input.description);
    }
    if (input.archived !== undefined) {
      updates.push(input.archived ? 'archived_at = NOW()' : 'archived_at = NULL');
    }
    if (updates.length === 0) {
      return this.findProjectById(input.organizationId, input.projectId);
    }

    params.push(input.organizationId, input.projectId);
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [res] = await conn.query<ResultSetHeader>(
        `UPDATE projects SET ${updates.join(', ')} WHERE organization_id = ? AND id = ?`,
        params
      );
      if (res.affectedRows === 0) {
        await conn.rollback();
        return null;
      }

      await conn.query(
        `INSERT INTO audit_logs (organization_id, project_id, actor_user_id, action, resource_type, resource_id)
         VALUES (?, ?, ?, ?, 'PROJECT', ?)`,
        [
          input.organizationId,
          input.projectId,
          input.actorUserId,
          input.archived ? 'PROJECT_ARCHIVED' : 'PROJECT_UPDATED',
          input.projectId
        ]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return this.findProjectById(input.organizationId, input.projectId);
  }

  async listEnvironments(organizationId: number, projectId: number): Promise<EnvironmentRecord[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, organization_id, project_id, name, env_key, is_production, sort_order, config_version, created_at, updated_at
       FROM environments
       WHERE organization_id = ? AND project_id = ?
       ORDER BY sort_order ASC, id ASC`,
      [organizationId, projectId]
    );
    return rows.map(mapEnvironment);
  }

  async findEnvironmentById(
    organizationId: number,
    environmentId: number
  ): Promise<EnvironmentRecord | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, organization_id, project_id, name, env_key, is_production, sort_order, config_version, created_at, updated_at
       FROM environments
       WHERE organization_id = ? AND id = ?
       LIMIT 1`,
      [organizationId, environmentId]
    );
    return rows.length > 0 ? mapEnvironment(rows[0]) : null;
  }

  async environmentKeyExists(projectId: number, envKey: string): Promise<boolean> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id FROM environments WHERE project_id = ? AND env_key = ? LIMIT 1`,
      [projectId, envKey]
    );
    return rows.length > 0;
  }

  async createEnvironment(input: {
    organizationId: number;
    projectId: number;
    name: string;
    envKey: string;
    isProduction: boolean;
    sortOrder: number;
    actorUserId: number;
  }): Promise<EnvironmentRecord> {
    const conn = await this.pool.getConnection();
    let envId = 0;
    try {
      await conn.beginTransaction();
      const [res] = await conn.query<ResultSetHeader>(
        `INSERT INTO environments (organization_id, project_id, name, env_key, is_production, sort_order, config_version)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [
          input.organizationId,
          input.projectId,
          input.name,
          input.envKey,
          input.isProduction,
          input.sortOrder
        ]
      );
      envId = Number(res.insertId);

      await conn.query(
        `INSERT INTO audit_logs (organization_id, project_id, environment_id, actor_user_id, action, resource_type, resource_id, metadata_json)
         VALUES (?, ?, ?, ?, 'ENVIRONMENT_CREATED', 'ENVIRONMENT', ?, JSON_OBJECT('envKey', ?, 'isProduction', ?))`,
        [
          input.organizationId,
          input.projectId,
          envId,
          input.actorUserId,
          envId,
          input.envKey,
          input.isProduction
        ]
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return (await this.findEnvironmentById(input.organizationId, envId))!;
  }

  async listSdkKeys(
    organizationId: number,
    projectId: number,
    environmentId: number
  ): Promise<SdkKeyPublic[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, organization_id, project_id, environment_id, name, key_type, key_prefix, is_active, expires_at, last_used_at, created_by, created_at
       FROM sdk_keys
       WHERE organization_id = ? AND project_id = ? AND environment_id = ?
       ORDER BY created_at DESC, id DESC`,
      [organizationId, projectId, environmentId]
    );
    return rows.map(mapSdkKey);
  }

  async findSdkKeyById(
    organizationId: number,
    environmentId: number,
    keyId: number
  ): Promise<SdkKeyPublic | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, organization_id, project_id, environment_id, name, key_type, key_prefix, is_active, expires_at, last_used_at, created_by, created_at
       FROM sdk_keys
       WHERE organization_id = ? AND environment_id = ? AND id = ?
       LIMIT 1`,
      [organizationId, environmentId, keyId]
    );
    return rows.length > 0 ? mapSdkKey(rows[0]) : null;
  }

  async createSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    name: string;
    keyType: SdkKeyType;
    keyPrefix: string;
    keyHash: string;
    createdBy: number;
  }): Promise<SdkKeyPublic> {
    const conn = await this.pool.getConnection();
    let keyId = 0;
    try {
      await conn.beginTransaction();
      const [res] = await conn.query<ResultSetHeader>(
        `INSERT INTO sdk_keys (organization_id, project_id, environment_id, name, key_type, key_prefix, key_hash, is_active, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, ?)`,
        [
          input.organizationId,
          input.projectId,
          input.environmentId,
          input.name,
          input.keyType,
          input.keyPrefix,
          input.keyHash,
          input.createdBy
        ]
      );
      keyId = Number(res.insertId);

      await conn.query(
        `INSERT INTO audit_logs (organization_id, project_id, environment_id, actor_user_id, action, resource_type, resource_id, metadata_json)
         VALUES (?, ?, ?, ?, 'SDK_KEY_CREATED', 'SDK_KEY', ?, JSON_OBJECT('keyType', ?, 'keyPrefix', ?))`,
        [
          input.organizationId,
          input.projectId,
          input.environmentId,
          input.createdBy,
          keyId,
          input.keyType,
          input.keyPrefix
        ]
      );
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return (await this.findSdkKeyById(input.organizationId, input.environmentId, keyId))!;
  }

  async rotateSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    oldKeyId: number;
    oldKeyExpiresAt: Date | null;
    deactivateOldNow: boolean;
    newName: string;
    keyType: SdkKeyType;
    keyPrefix: string;
    keyHash: string;
    actorUserId: number;
  }): Promise<SdkKeyPublic> {
    const conn = await this.pool.getConnection();
    let newKeyId = 0;
    try {
      await conn.beginTransaction();

      await conn.query(
        `UPDATE sdk_keys
         SET is_active = ?, expires_at = ?
         WHERE organization_id = ? AND environment_id = ? AND id = ?`,
        [
          input.deactivateOldNow ? false : true,
          input.oldKeyExpiresAt,
          input.organizationId,
          input.environmentId,
          input.oldKeyId
        ]
      );

      const [res] = await conn.query<ResultSetHeader>(
        `INSERT INTO sdk_keys (organization_id, project_id, environment_id, name, key_type, key_prefix, key_hash, is_active, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, ?)`,
        [
          input.organizationId,
          input.projectId,
          input.environmentId,
          input.newName,
          input.keyType,
          input.keyPrefix,
          input.keyHash,
          input.actorUserId
        ]
      );
      newKeyId = Number(res.insertId);

      await conn.query(
        `INSERT INTO audit_logs (organization_id, project_id, environment_id, actor_user_id, action, resource_type, resource_id, metadata_json)
         VALUES (?, ?, ?, ?, 'SDK_KEY_ROTATED', 'SDK_KEY', ?, JSON_OBJECT('oldKeyId', ?, 'newKeyId', ?, 'keyPrefix', ?))`,
        [
          input.organizationId,
          input.projectId,
          input.environmentId,
          input.actorUserId,
          newKeyId,
          input.oldKeyId,
          newKeyId,
          input.keyPrefix
        ]
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return (await this.findSdkKeyById(input.organizationId, input.environmentId, newKeyId))!;
  }

  async revokeSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    keyId: number;
    actorUserId: number;
  }): Promise<boolean> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [res] = await conn.query<ResultSetHeader>(
        `UPDATE sdk_keys SET is_active = FALSE WHERE organization_id = ? AND environment_id = ? AND id = ?`,
        [input.organizationId, input.environmentId, input.keyId]
      );
      if (res.affectedRows === 0) {
        await conn.rollback();
        return false;
      }

      await conn.query(
        `INSERT INTO audit_logs (organization_id, project_id, environment_id, actor_user_id, action, resource_type, resource_id)
         VALUES (?, ?, ?, ?, 'SDK_KEY_REVOKED', 'SDK_KEY', ?)`,
        [input.organizationId, input.projectId, input.environmentId, input.actorUserId, input.keyId]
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
