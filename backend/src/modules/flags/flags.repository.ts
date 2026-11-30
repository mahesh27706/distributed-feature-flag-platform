import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { parseJsonColumn } from '../../common/utils/json';
import { EnvironmentRecord } from '../projects/projects.types';
import {
  FeatureFlagRecord,
  FlagRolloutRecord,
  FlagType,
  TargetingConfig
} from './flags.types';

export interface CreateFlagPersistenceInput {
  organizationId: number;
  projectId: number;
  environmentId: number;
  flagKey: string;
  name: string;
  description: string | null;
  flagType: FlagType;
  defaultValue: unknown;
  enabledValue: unknown;
  isEnabled: boolean;
  rolloutPercentage: number;
  rolloutSalt: string;
  targetingRules: TargetingConfig | null;
  prerequisiteFlagId: number | null;
  isPermanent: boolean;
  staleAfterDays: number;
  actorUserId: number;
  changeReason?: string | null;
}

export interface UpdateFlagPersistenceInput {
  organizationId: number;
  flagId: number;
  name?: string;
  description?: string | null;
  defaultValue?: unknown;
  enabledValue?: unknown;
  isEnabled?: boolean;
  rolloutPercentage?: number;
  targetingRules?: TargetingConfig | null;
  prerequisiteFlagId?: number | null;
  isPermanent?: boolean;
  staleAfterDays?: number;
  actorUserId: number;
  changeReason?: string | null;
  auditAction?: string;
}

export interface FlagsRepository {
  findEnvironment(organizationId: number, environmentId: number): Promise<EnvironmentRecord | null>;
  listFlagsByEnvironment(
    organizationId: number,
    environmentId: number,
    includeArchived: boolean
  ): Promise<FeatureFlagRecord[]>;
  findFlagById(organizationId: number, flagId: number): Promise<FeatureFlagRecord | null>;
  findFlagByKey(
    organizationId: number,
    environmentId: number,
    flagKey: string
  ): Promise<FeatureFlagRecord | null>;
  createFlag(input: CreateFlagPersistenceInput): Promise<FeatureFlagRecord>;
  updateFlag(input: UpdateFlagPersistenceInput): Promise<FeatureFlagRecord | null>;
  archiveFlag(input: {
    organizationId: number;
    flagId: number;
    actorUserId: number;
    changeReason?: string | null;
  }): Promise<FeatureFlagRecord | null>;
  listRollouts(organizationId: number, flagId: number): Promise<FlagRolloutRecord[]>;
}

export function computeIsStale(
  isPermanent: boolean,
  archivedAt: string | null,
  updatedAtIso: string,
  staleAfterDays: number
): boolean {
  if (isPermanent || archivedAt !== null) {
    return false;
  }
  const ageMs = Date.now() - Date.parse(updatedAtIso);
  return ageMs >= staleAfterDays * 24 * 60 * 60 * 1000;
}

function mapFlagRow(row: RowDataPacket): FeatureFlagRecord {
  const isPermanent = Boolean(row.is_permanent);
  const archivedAt = row.archived_at ? new Date(row.archived_at).toISOString() : null;
  const updatedAt = new Date(row.updated_at).toISOString();
  const staleAfterDays = Number(row.stale_after_days);

  return {
    id: Number(row.id),
    organizationId: Number(row.organization_id),
    projectId: Number(row.project_id),
    environmentId: Number(row.environment_id),
    flagKey: String(row.flag_key),
    name: String(row.name),
    description: row.description === null ? null : String(row.description),
    flagType: row.flag_type as FlagType,
    defaultValue: parseJsonColumn<unknown>(row.default_value_json),
    enabledValue: parseJsonColumn<unknown>(row.enabled_value_json),
    isEnabled: Boolean(row.is_enabled),
    rolloutPercentage: Number(row.rollout_percentage),
    rolloutSalt: String(row.rollout_salt),
    targetingRules:
      row.targeting_rules_json === null
        ? null
        : parseJsonColumn<TargetingConfig>(row.targeting_rules_json),
    prerequisiteFlagId:
      row.prerequisite_flag_id === null ? null : Number(row.prerequisite_flag_id),
    isPermanent,
    staleAfterDays,
    isStale: computeIsStale(isPermanent, archivedAt, updatedAt, staleAfterDays),
    configVersion: Number(row.config_version),
    archivedAt,
    createdBy: row.created_by === null ? null : Number(row.created_by),
    updatedBy: row.updated_by === null ? null : Number(row.updated_by),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt
  };
}

function mapRolloutRow(row: RowDataPacket): FlagRolloutRecord {
  return {
    id: Number(row.id),
    organizationId: Number(row.organization_id),
    environmentId: Number(row.environment_id),
    featureFlagId: Number(row.feature_flag_id),
    configVersion: Number(row.config_version),
    previousEnabled: Boolean(row.previous_enabled),
    newEnabled: Boolean(row.new_enabled),
    previousPercentage: Number(row.previous_percentage),
    newPercentage: Number(row.new_percentage),
    previousTargeting:
      row.previous_targeting_json === null
        ? null
        : parseJsonColumn<TargetingConfig>(row.previous_targeting_json),
    newTargeting:
      row.new_targeting_json === null
        ? null
        : parseJsonColumn<TargetingConfig>(row.new_targeting_json),
    changeReason: row.change_reason === null ? null : String(row.change_reason),
    changedBy: row.changed_by === null ? null : Number(row.changed_by),
    createdAt: new Date(row.created_at).toISOString()
  };
}

export class MySqlFlagsRepository implements FlagsRepository {
  constructor(private readonly pool: Pool) {}

  async findEnvironment(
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
    if (rows.length === 0) return null;
    const row = rows[0];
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

  async listFlagsByEnvironment(
    organizationId: number,
    environmentId: number,
    includeArchived: boolean
  ): Promise<FeatureFlagRecord[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT *
       FROM feature_flags
       WHERE organization_id = ? AND environment_id = ? ${
         includeArchived ? '' : 'AND archived_at IS NULL'
       }
       ORDER BY created_at DESC, id DESC`,
      [organizationId, environmentId]
    );
    return rows.map(mapFlagRow);
  }

  async findFlagById(organizationId: number, flagId: number): Promise<FeatureFlagRecord | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT * FROM feature_flags WHERE organization_id = ? AND id = ? LIMIT 1`,
      [organizationId, flagId]
    );
    return rows.length > 0 ? mapFlagRow(rows[0]) : null;
  }

  async findFlagByKey(
    organizationId: number,
    environmentId: number,
    flagKey: string
  ): Promise<FeatureFlagRecord | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT * FROM feature_flags
       WHERE organization_id = ? AND environment_id = ? AND flag_key = ?
       LIMIT 1`,
      [organizationId, environmentId, flagKey]
    );
    return rows.length > 0 ? mapFlagRow(rows[0]) : null;
  }

  async createFlag(input: CreateFlagPersistenceInput): Promise<FeatureFlagRecord> {
    const conn = await this.pool.getConnection();
    let flagId = 0;
    try {
      await conn.beginTransaction();

      const [res] = await conn.query<ResultSetHeader>(
        `INSERT INTO feature_flags (
           organization_id, project_id, environment_id, flag_key, name, description,
           flag_type, default_value_json, enabled_value_json, is_enabled, rollout_percentage,
           rollout_salt, targeting_rules_json, prerequisite_flag_id, is_permanent, stale_after_days,
           config_version, created_by, updated_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          input.organizationId,
          input.projectId,
          input.environmentId,
          input.flagKey,
          input.name,
          input.description,
          input.flagType,
          JSON.stringify(input.defaultValue),
          JSON.stringify(input.enabledValue),
          input.isEnabled,
          input.rolloutPercentage,
          input.rolloutSalt,
          input.targetingRules ? JSON.stringify(input.targetingRules) : null,
          input.prerequisiteFlagId,
          input.isPermanent,
          input.staleAfterDays,
          input.actorUserId,
          input.actorUserId
        ]
      );
      flagId = Number(res.insertId);

      await conn.query(
        `UPDATE environments SET config_version = config_version + 1 WHERE id = ? AND organization_id = ?`,
        [input.environmentId, input.organizationId]
      );

      await conn.query(
        `INSERT INTO flag_rollouts (
           organization_id, environment_id, feature_flag_id, config_version,
           previous_enabled, new_enabled, previous_percentage, new_percentage,
           previous_targeting_json, new_targeting_json, change_reason, changed_by
         ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          input.organizationId,
          input.environmentId,
          flagId,
          input.isEnabled,
          input.isEnabled,
          input.rolloutPercentage,
          input.rolloutPercentage,
          input.targetingRules ? JSON.stringify(input.targetingRules) : null,
          input.changeReason ?? 'Initial flag creation',
          input.actorUserId
        ]
      );

      await conn.query(
        `INSERT INTO audit_logs (
           organization_id, project_id, environment_id, actor_user_id,
           action, resource_type, resource_id, reason, metadata_json
         ) VALUES (?, ?, ?, ?, 'FLAG_CREATED', 'FEATURE_FLAG', ?, ?, JSON_OBJECT('flagKey', ?, 'flagType', ?))`,
        [
          input.organizationId,
          input.projectId,
          input.environmentId,
          input.actorUserId,
          flagId,
          input.changeReason ?? null,
          input.flagKey,
          input.flagType
        ]
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return (await this.findFlagById(input.organizationId, flagId))!;
  }

  async updateFlag(input: UpdateFlagPersistenceInput): Promise<FeatureFlagRecord | null> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();

      const [existingRows] = await conn.query<RowDataPacket[]>(
        `SELECT * FROM feature_flags WHERE organization_id = ? AND id = ? FOR UPDATE`,
        [input.organizationId, input.flagId]
      );
      if (existingRows.length === 0) {
        await conn.rollback();
        return null;
      }

      const current = mapFlagRow(existingRows[0]);
      const nextVersion = current.configVersion + 1;

      const nextName = input.name ?? current.name;
      const nextDesc = input.description !== undefined ? input.description : current.description;
      const nextDefault =
        input.defaultValue !== undefined ? input.defaultValue : current.defaultValue;
      const nextEnabledVal =
        input.enabledValue !== undefined ? input.enabledValue : current.enabledValue;
      const nextIsEnabled = input.isEnabled !== undefined ? input.isEnabled : current.isEnabled;
      const nextPct =
        input.rolloutPercentage !== undefined
          ? input.rolloutPercentage
          : current.rolloutPercentage;
      const nextTargeting =
        input.targetingRules !== undefined ? input.targetingRules : current.targetingRules;
      const nextPrereq =
        input.prerequisiteFlagId !== undefined
          ? input.prerequisiteFlagId
          : current.prerequisiteFlagId;
      const nextIsPermanent =
        input.isPermanent !== undefined ? input.isPermanent : current.isPermanent;
      const nextStaleDays =
        input.staleAfterDays !== undefined ? input.staleAfterDays : current.staleAfterDays;

      await conn.query(
        `UPDATE feature_flags
         SET name = ?,
             description = ?,
             default_value_json = ?,
             enabled_value_json = ?,
             is_enabled = ?,
             rollout_percentage = ?,
             targeting_rules_json = ?,
             prerequisite_flag_id = ?,
             is_permanent = ?,
             stale_after_days = ?,
             config_version = ?,
             updated_by = ?
         WHERE organization_id = ? AND id = ?`,
        [
          nextName,
          nextDesc,
          JSON.stringify(nextDefault),
          JSON.stringify(nextEnabledVal),
          nextIsEnabled,
          nextPct,
          nextTargeting ? JSON.stringify(nextTargeting) : null,
          nextPrereq,
          nextIsPermanent,
          nextStaleDays,
          nextVersion,
          input.actorUserId,
          input.organizationId,
          input.flagId
        ]
      );

      await conn.query(
        `UPDATE environments SET config_version = config_version + 1 WHERE id = ? AND organization_id = ?`,
        [current.environmentId, input.organizationId]
      );

      await conn.query(
        `INSERT INTO flag_rollouts (
           organization_id, environment_id, feature_flag_id, config_version,
           previous_enabled, new_enabled, previous_percentage, new_percentage,
           previous_targeting_json, new_targeting_json, change_reason, changed_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.organizationId,
          current.environmentId,
          current.id,
          nextVersion,
          current.isEnabled,
          nextIsEnabled,
          current.rolloutPercentage,
          nextPct,
          current.targetingRules ? JSON.stringify(current.targetingRules) : null,
          nextTargeting ? JSON.stringify(nextTargeting) : null,
          input.changeReason ?? null,
          input.actorUserId
        ]
      );

      await conn.query(
        `INSERT INTO audit_logs (
           organization_id, project_id, environment_id, actor_user_id,
           action, resource_type, resource_id, reason, metadata_json
         ) VALUES (?, ?, ?, ?, ?, 'FEATURE_FLAG', ?, ?, JSON_OBJECT('flagKey', ?, 'configVersion', ?))`,
        [
          input.organizationId,
          current.projectId,
          current.environmentId,
          input.actorUserId,
          input.auditAction ?? 'FLAG_UPDATED',
          current.id,
          input.changeReason ?? null,
          current.flagKey,
          nextVersion
        ]
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return this.findFlagById(input.organizationId, input.flagId);
  }

  async archiveFlag(input: {
    organizationId: number;
    flagId: number;
    actorUserId: number;
    changeReason?: string | null;
  }): Promise<FeatureFlagRecord | null> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query<RowDataPacket[]>(
        `SELECT * FROM feature_flags WHERE organization_id = ? AND id = ? FOR UPDATE`,
        [input.organizationId, input.flagId]
      );
      if (rows.length === 0) {
        await conn.rollback();
        return null;
      }
      const current = mapFlagRow(rows[0]);

      await conn.query(
        `UPDATE feature_flags
         SET archived_at = COALESCE(archived_at, NOW()),
             is_enabled = FALSE,
             config_version = config_version + 1,
             updated_by = ?
         WHERE organization_id = ? AND id = ?`,
        [input.actorUserId, input.organizationId, input.flagId]
      );

      await conn.query(
        `UPDATE environments SET config_version = config_version + 1 WHERE id = ? AND organization_id = ?`,
        [current.environmentId, input.organizationId]
      );

      await conn.query(
        `INSERT INTO audit_logs (
           organization_id, project_id, environment_id, actor_user_id,
           action, resource_type, resource_id, reason, metadata_json
         ) VALUES (?, ?, ?, ?, 'FLAG_ARCHIVED', 'FEATURE_FLAG', ?, ?, JSON_OBJECT('flagKey', ?))`,
        [
          input.organizationId,
          current.projectId,
          current.environmentId,
          input.actorUserId,
          current.id,
          input.changeReason ?? null,
          current.flagKey
        ]
      );

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return this.findFlagById(input.organizationId, input.flagId);
  }

  async listRollouts(organizationId: number, flagId: number): Promise<FlagRolloutRecord[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT * FROM flag_rollouts
       WHERE organization_id = ? AND feature_flag_id = ?
       ORDER BY config_version DESC, id DESC`,
      [organizationId, flagId]
    );
    return rows.map(mapRolloutRow);
  }
}
