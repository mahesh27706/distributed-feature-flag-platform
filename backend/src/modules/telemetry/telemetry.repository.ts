import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { NormalizedTelemetryEvent } from './telemetry.types';

export interface TelemetryRepository {
  resolveFlagIdsByKeys(
    organizationId: number,
    environmentId: number,
    flagKeys: string[]
  ): Promise<Map<string, number>>;
  insertEventsBatch(
    events: NormalizedTelemetryEvent[]
  ): Promise<{ inserted: number; deduplicated: number }>;
  pruneOlderThan(
    organizationId: number,
    cutoffDate: Date
  ): Promise<{ deletedTelemetry: number; deletedEvaluations: number }>;
}

export class MySqlTelemetryRepository implements TelemetryRepository {
  constructor(private readonly pool: Pool) {}

  async resolveFlagIdsByKeys(
    organizationId: number,
    environmentId: number,
    flagKeys: string[]
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (flagKeys.length === 0) return map;

    const uniqueKeys = Array.from(new Set(flagKeys));
    const placeholders = uniqueKeys.map(() => '?').join(', ');
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, flag_key
       FROM feature_flags
       WHERE organization_id = ? AND environment_id = ? AND flag_key IN (${placeholders})`,
      [organizationId, environmentId, ...uniqueKeys]
    );
    for (const row of rows) {
      map.set(String(row.flag_key), Number(row.id));
    }
    return map;
  }

  async insertEventsBatch(
    events: NormalizedTelemetryEvent[]
  ): Promise<{ inserted: number; deduplicated: number }> {
    if (events.length === 0) {
      return { inserted: 0, deduplicated: 0 };
    }

    const placeholders = events
      .map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .join(', ');
    const params: unknown[] = [];

    for (const ev of events) {
      params.push(
        ev.eventUuid,
        ev.organizationId,
        ev.projectId,
        ev.environmentId,
        ev.featureFlagId,
        ev.flagKey,
        ev.eventType,
        ev.externalUserId,
        ev.sessionId,
        ev.eventName,
        ev.value !== undefined ? JSON.stringify(ev.value) : null,
        ev.properties !== null ? JSON.stringify(ev.properties) : null,
        ev.sdkName,
        ev.sdkVersion,
        ev.occurredAt
      );
    }

    const [result] = await this.pool.query<ResultSetHeader>(
      `INSERT IGNORE INTO telemetry_events (
         event_uuid, organization_id, project_id, environment_id, feature_flag_id, flag_key,
         event_type, external_user_id, session_id, event_name, value_json, properties_json,
         sdk_name, sdk_version, occurred_at
       ) VALUES ${placeholders}`,
      params
    );

    const inserted = Number(result.affectedRows);
    return {
      inserted,
      deduplicated: Math.max(0, events.length - inserted)
    };
  }

  async pruneOlderThan(
    organizationId: number,
    cutoffDate: Date
  ): Promise<{ deletedTelemetry: number; deletedEvaluations: number }> {
    const [telRes] = await this.pool.query<ResultSetHeader>(
      `DELETE FROM telemetry_events WHERE organization_id = ? AND occurred_at < ?`,
      [organizationId, cutoffDate]
    );
    const [evalRes] = await this.pool.query<ResultSetHeader>(
      `DELETE FROM flag_evaluations WHERE organization_id = ? AND evaluated_at < ?`,
      [organizationId, cutoffDate]
    );
    return {
      deletedTelemetry: Number(telRes.affectedRows),
      deletedEvaluations: Number(evalRes.affectedRows)
    };
  }
}
