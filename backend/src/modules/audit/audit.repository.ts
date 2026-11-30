import { Pool, RowDataPacket } from 'mysql2/promise';
import { parseJsonColumn } from '../../common/utils/json';

export interface AuditLogRecord {
  id: number;
  organizationId: number;
  projectId: number | null;
  environmentId: number | null;
  actorUserId: number | null;
  actorEmail?: string | null;
  actorName?: string | null;
  action: string;
  resourceType: string;
  resourceId: number | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuditListQuery {
  organizationId: number;
  projectId?: number;
  environmentId?: number;
  action?: string;
  limit: number;
  offset: number;
}

export interface AuditRepository {
  listAuditLogs(query: AuditListQuery): Promise<{ items: AuditLogRecord[]; total: number }>;
}

export class MySqlAuditRepository implements AuditRepository {
  constructor(private readonly pool: Pool) {}

  async listAuditLogs(query: AuditListQuery): Promise<{ items: AuditLogRecord[]; total: number }> {
    const conditions = ['a.organization_id = ?'];
    const params: unknown[] = [query.organizationId];

    if (query.projectId !== undefined) {
      conditions.push('a.project_id = ?');
      params.push(query.projectId);
    }
    if (query.environmentId !== undefined) {
      conditions.push('a.environment_id = ?');
      params.push(query.environmentId);
    }
    if (query.action !== undefined) {
      conditions.push('a.action = ?');
      params.push(query.action);
    }

    const where = conditions.join(' AND ');

    const [countRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM audit_logs a WHERE ${where}`,
      params
    );
    const total = Number(countRows[0]?.total ?? 0);

    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT a.*, pu.email AS actor_email, pu.full_name AS actor_name
       FROM audit_logs a
       LEFT JOIN platform_users pu ON pu.id = a.actor_user_id
       WHERE ${where}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ? OFFSET ?`,
      [...params, query.limit, query.offset]
    );

    const items: AuditLogRecord[] = rows.map((row) => ({
      id: Number(row.id),
      organizationId: Number(row.organization_id),
      projectId: row.project_id === null ? null : Number(row.project_id),
      environmentId: row.environment_id === null ? null : Number(row.environment_id),
      actorUserId: row.actor_user_id === null ? null : Number(row.actor_user_id),
      actorEmail: row.actor_email === null ? null : String(row.actor_email),
      actorName: row.actor_name === null ? null : String(row.actor_name),
      action: String(row.action),
      resourceType: String(row.resource_type),
      resourceId: row.resource_id === null ? null : Number(row.resource_id),
      reason: row.reason === null ? null : String(row.reason),
      metadata:
        row.metadata_json === null
          ? null
          : parseJsonColumn<Record<string, unknown>>(row.metadata_json),
      createdAt: new Date(row.created_at).toISOString()
    }));

    return { items, total };
  }
}
