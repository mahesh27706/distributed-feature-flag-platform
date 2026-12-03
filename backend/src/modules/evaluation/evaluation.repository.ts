import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { parseJsonColumn } from '../../common/utils/json';
import { FeatureFlagRecord, FlagType, TargetingConfig } from '../flags/flags.types';
import { computeIsStale } from '../flags/flags.repository';
import { SdkKeyType } from '../projects/projects.types';

export interface ResolvedSdkKeyContext {
  sdkKeyId: number;
  organizationId: number;
  projectId: number;
  environmentId: number;
  keyType: SdkKeyType;
}

export interface StoredAppUserContext {
  applicationUserId: number;
  attributes: Record<string, unknown>;
  groupKeys: string[];
}

export interface FlagEvaluationHistoryRecord {
  id: number;
  organizationId: number;
  projectId: number;
  environmentId: number;
  featureFlagId: number;
  externalUserId: string;
  evaluatedValue: unknown;
  reasonCode: string;
  configVersion: number;
  bucket: number | null;
  latencyMs: number | null;
  evaluatedAt: string;
}

export interface SdkEnvironmentMetadata {
  environmentKey: string;
  projectKey: string;
  configVersion: number;
}

export interface EvaluationRepository {
  findActiveSdkKeyByHash(keyHash: string): Promise<ResolvedSdkKeyContext | null>;
  touchSdkKeyLastUsed(sdkKeyId: number): Promise<void>;
  getEnvironmentMetadata(
    organizationId: number,
    environmentId: number
  ): Promise<SdkEnvironmentMetadata | null>;
  listEnvironmentFlags(organizationId: number, environmentId: number): Promise<FeatureFlagRecord[]>;
  findFlagById(organizationId: number, flagId: number): Promise<FeatureFlagRecord | null>;
  resolveStoredUserContext(
    organizationId: number,
    projectId: number,
    externalUserId: string
  ): Promise<StoredAppUserContext | null>;
  upsertUserContext(
    organizationId: number,
    projectId: number,
    externalUserId: string,
    attributes: Record<string, unknown>
  ): Promise<void>;
  recordEvaluation(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    featureFlagId: number;
    applicationUserId: number | null;
    externalUserId: string;
    evaluatedValue: unknown;
    reasonCode: string;
    configVersion: number;
    bucket: number | null;
    latencyMs: number;
  }): Promise<void>;
  listFlagEvaluations(
    organizationId: number,
    flagId: number,
    limit: number
  ): Promise<FlagEvaluationHistoryRecord[]>;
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

export class MySqlEvaluationRepository implements EvaluationRepository {
  constructor(private readonly pool: Pool) {}

  async findActiveSdkKeyByHash(keyHash: string): Promise<ResolvedSdkKeyContext | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, organization_id, project_id, environment_id, key_type
       FROM sdk_keys
       WHERE key_hash = ?
         AND is_active = TRUE
         AND (expires_at IS NULL OR expires_at > NOW())
       LIMIT 1`,
      [keyHash]
    );
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      sdkKeyId: Number(row.id),
      organizationId: Number(row.organization_id),
      projectId: Number(row.project_id),
      environmentId: Number(row.environment_id),
      keyType: row.key_type as SdkKeyType
    };
  }

  async touchSdkKeyLastUsed(sdkKeyId: number): Promise<void> {
    await this.pool.query(`UPDATE sdk_keys SET last_used_at = NOW() WHERE id = ?`, [sdkKeyId]);
  }

  async getEnvironmentMetadata(
    organizationId: number,
    environmentId: number
  ): Promise<SdkEnvironmentMetadata | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT e.env_key, e.config_version, p.project_key
       FROM environments e
       JOIN projects p ON p.id = e.project_id
       WHERE e.organization_id = ? AND e.id = ?
       LIMIT 1`,
      [organizationId, environmentId]
    );
    if (rows.length === 0) return null;
    return {
      environmentKey: String(rows[0].env_key),
      projectKey: String(rows[0].project_key),
      configVersion: Number(rows[0].config_version)
    };
  }

  async listEnvironmentFlags(
    organizationId: number,
    environmentId: number
  ): Promise<FeatureFlagRecord[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT * FROM feature_flags WHERE organization_id = ? AND environment_id = ?`,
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

  async resolveStoredUserContext(
    organizationId: number,
    projectId: number,
    externalUserId: string
  ): Promise<StoredAppUserContext | null> {
    const [userRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, attributes_json
       FROM application_users
       WHERE organization_id = ? AND project_id = ? AND external_user_id = ?
       LIMIT 1`,
      [organizationId, projectId, externalUserId]
    );
    if (userRows.length === 0) return null;

    const appUserId = Number(userRows[0].id);
    const attributes = parseJsonColumn<Record<string, unknown>>(userRows[0].attributes_json);

    const [groupRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT ug.group_key
       FROM group_memberships gm
       JOIN user_groups ug ON ug.id = gm.group_id
       WHERE gm.organization_id = ? AND gm.application_user_id = ?`,
      [organizationId, appUserId]
    );

    return {
      applicationUserId: appUserId,
      attributes,
      groupKeys: groupRows.map((r) => String(r.group_key))
    };
  }

  async upsertUserContext(
    organizationId: number,
    projectId: number,
    externalUserId: string,
    attributes: Record<string, unknown>
  ): Promise<void> {
    await this.pool.query<ResultSetHeader>(
      `INSERT INTO application_users (
         organization_id, project_id, external_user_id, attributes_json
       ) VALUES (?, ?, ?, CAST(? AS JSON))
       ON DUPLICATE KEY UPDATE
         attributes_json = JSON_MERGE_PATCH(attributes_json, VALUES(attributes_json)),
         last_seen_at = NOW()`,
      [organizationId, projectId, externalUserId, JSON.stringify(attributes)]
    );
  }

  async recordEvaluation(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    featureFlagId: number;
    applicationUserId: number | null;
    externalUserId: string;
    evaluatedValue: unknown;
    reasonCode: string;
    configVersion: number;
    bucket: number | null;
    latencyMs: number;
  }): Promise<void> {
    await this.pool.query<ResultSetHeader>(
      `INSERT INTO flag_evaluations (
         organization_id, project_id, environment_id, feature_flag_id, application_user_id,
         external_user_id, evaluated_value_json, reason_code, config_version, bucket, latency_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.organizationId,
        input.projectId,
        input.environmentId,
        input.featureFlagId,
        input.applicationUserId,
        input.externalUserId,
        JSON.stringify(input.evaluatedValue),
        input.reasonCode,
        input.configVersion,
        input.bucket,
        input.latencyMs
      ]
    );
  }

  async listFlagEvaluations(
    organizationId: number,
    flagId: number,
    limit: number
  ): Promise<FlagEvaluationHistoryRecord[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT *
       FROM flag_evaluations
       WHERE organization_id = ? AND feature_flag_id = ?
       ORDER BY evaluated_at DESC, id DESC
       LIMIT ?`,
      [organizationId, flagId, limit]
    );
    return rows.map((row) => ({
      id: Number(row.id),
      organizationId: Number(row.organization_id),
      projectId: Number(row.project_id),
      environmentId: Number(row.environment_id),
      featureFlagId: Number(row.feature_flag_id),
      externalUserId: String(row.external_user_id),
      evaluatedValue: parseJsonColumn<unknown>(row.evaluated_value_json),
      reasonCode: String(row.reason_code),
      configVersion: Number(row.config_version),
      bucket: row.bucket === null ? null : Number(row.bucket),
      latencyMs: row.latency_ms === null ? null : Number(row.latency_ms),
      evaluatedAt: new Date(row.evaluated_at).toISOString()
    }));
  }
}
