import { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

export interface EnvironmentWebhookRecord {
  id: number;
  organizationId: number;
  projectId: number;
  environmentId: number;
  name: string;
  targetUrl: string;
  isActive: boolean;
  lastTriggeredAt: string | null;
  createdBy: number | null;
  createdAt: string;
}

export interface WebhooksRepository {
  environmentExistsInProject(
    organizationId: number,
    projectId: number,
    environmentId: number
  ): Promise<boolean>;
  listWebhooks(organizationId: number, environmentId: number): Promise<EnvironmentWebhookRecord[]>;
  listActiveWebhooksForDispatch(
    organizationId: number,
    environmentId: number
  ): Promise<Array<{ id: number; targetUrl: string; secretHash: string }>>;
  createWebhook(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    name: string;
    targetUrl: string;
    secretHash: string;
    actorUserId: number;
  }): Promise<EnvironmentWebhookRecord>;
  deleteWebhook(
    organizationId: number,
    environmentId: number,
    webhookId: number,
    actorUserId: number
  ): Promise<boolean>;
  markWebhookTriggered(webhookId: number): Promise<void>;
}

function mapWebhook(row: RowDataPacket): EnvironmentWebhookRecord {
  return {
    id: Number(row.id),
    organizationId: Number(row.organization_id),
    projectId: Number(row.project_id),
    environmentId: Number(row.environment_id),
    name: String(row.name),
    targetUrl: String(row.target_url),
    isActive: Boolean(row.is_active),
    lastTriggeredAt: row.last_triggered_at ? new Date(row.last_triggered_at).toISOString() : null,
    createdBy: row.created_by === null ? null : Number(row.created_by),
    createdAt: new Date(row.created_at).toISOString()
  };
}

export class MySqlWebhooksRepository implements WebhooksRepository {
  constructor(private readonly pool: Pool) {}

  async environmentExistsInProject(
    organizationId: number,
    projectId: number,
    environmentId: number
  ): Promise<boolean> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id FROM environments WHERE organization_id = ? AND project_id = ? AND id = ? LIMIT 1`,
      [organizationId, projectId, environmentId]
    );
    return rows.length > 0;
  }

  async listWebhooks(
    organizationId: number,
    environmentId: number
  ): Promise<EnvironmentWebhookRecord[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT * FROM environment_webhooks
       WHERE organization_id = ? AND environment_id = ?
       ORDER BY created_at DESC, id DESC`,
      [organizationId, environmentId]
    );
    return rows.map(mapWebhook);
  }

  async listActiveWebhooksForDispatch(
    organizationId: number,
    environmentId: number
  ): Promise<Array<{ id: number; targetUrl: string; secretHash: string }>> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, target_url, secret_hash
       FROM environment_webhooks
       WHERE organization_id = ? AND environment_id = ? AND is_active = TRUE`,
      [organizationId, environmentId]
    );
    return rows.map((r) => ({
      id: Number(r.id),
      targetUrl: String(r.target_url),
      secretHash: String(r.secret_hash)
    }));
  }

  async createWebhook(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    name: string;
    targetUrl: string;
    secretHash: string;
    actorUserId: number;
  }): Promise<EnvironmentWebhookRecord> {
    const [res] = await this.pool.query<ResultSetHeader>(
      `INSERT INTO environment_webhooks (
         organization_id, project_id, environment_id, name, target_url, secret_hash, is_active, created_by
       ) VALUES (?, ?, ?, ?, ?, ?, TRUE, ?)`,
      [
        input.organizationId,
        input.projectId,
        input.environmentId,
        input.name,
        input.targetUrl,
        input.secretHash,
        input.actorUserId
      ]
    );
    const id = Number(res.insertId);
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT * FROM environment_webhooks WHERE id = ? LIMIT 1`,
      [id]
    );
    return mapWebhook(rows[0]);
  }

  async deleteWebhook(
    organizationId: number,
    environmentId: number,
    webhookId: number,
    actorUserId: number
  ): Promise<boolean> {
    const [res] = await this.pool.query<ResultSetHeader>(
      `DELETE FROM environment_webhooks WHERE organization_id = ? AND environment_id = ? AND id = ?`,
      [organizationId, environmentId, webhookId]
    );
    if (res.affectedRows > 0) {
      await this.pool.query(
        `INSERT INTO audit_logs (organization_id, environment_id, actor_user_id, action, resource_type, resource_id)
         VALUES (?, ?, ?, 'WEBHOOK_DELETED', 'ENVIRONMENT_WEBHOOK', ?)`,
        [organizationId, environmentId, actorUserId, webhookId]
      );
      return true;
    }
    return false;
  }

  async markWebhookTriggered(webhookId: number): Promise<void> {
    await this.pool.query(
      `UPDATE environment_webhooks SET last_triggered_at = NOW() WHERE id = ?`,
      [webhookId]
    );
  }
}
