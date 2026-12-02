import crypto from 'node:crypto';
import { NotFoundError } from '../../common/errors/app-error';
import { logger } from '../../common/logger';
import { EnvironmentWebhookRecord, WebhooksRepository } from './webhooks.repository';

export class WebhooksService {
  constructor(
    private readonly repo: WebhooksRepository,
    private readonly fetchImpl: typeof fetch = globalThis.fetch
  ) {}

  async listWebhooks(
    organizationId: number,
    projectId: number,
    environmentId: number
  ): Promise<EnvironmentWebhookRecord[]> {
    await this.requireEnv(organizationId, projectId, environmentId);
    return this.repo.listWebhooks(organizationId, environmentId);
  }

  async createWebhook(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    name: string;
    targetUrl: string;
    actorUserId: number;
  }): Promise<{ webhook: EnvironmentWebhookRecord; signingSecret: string }> {
    await this.requireEnv(input.organizationId, input.projectId, input.environmentId);

    const signingSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
    const secretHash = crypto.createHash('sha256').update(signingSecret).digest('hex');

    const webhook = await this.repo.createWebhook({
      organizationId: input.organizationId,
      projectId: input.projectId,
      environmentId: input.environmentId,
      name: input.name.trim(),
      targetUrl: input.targetUrl.trim(),
      secretHash,
      actorUserId: input.actorUserId
    });

    return { webhook, signingSecret };
  }

  async deleteWebhook(
    organizationId: number,
    projectId: number,
    environmentId: number,
    webhookId: number,
    actorUserId: number
  ): Promise<void> {
    await this.requireEnv(organizationId, projectId, environmentId);
    const deleted = await this.repo.deleteWebhook(
      organizationId,
      environmentId,
      webhookId,
      actorUserId
    );
    if (!deleted) {
      throw new NotFoundError('Webhook not found');
    }
  }

  /**
   * Dispatches outbound notifications asynchronously without blocking flag mutations.
   */
  async dispatchEnvironmentChange(payload: {
    organizationId: number;
    environmentId: number;
    configVersion: number;
    timestamp: string;
  }): Promise<void> {
    const targets = await this.repo.listActiveWebhooksForDispatch(
      payload.organizationId,
      payload.environmentId
    );
    if (targets.length === 0) return;

    const body = JSON.stringify({
      event: 'flag.config_updated',
      ...payload
    });

    await Promise.all(
      targets.map(async (target) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        try {
          const signature = crypto
            .createHmac('sha256', target.secretHash)
            .update(body)
            .digest('hex');

          await this.fetchImpl(target.targetUrl, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'X-FF-Event': 'flag.config_updated',
              'X-FF-Signature-256': `sha256=${signature}`
            },
            body
          });

          await this.repo.markWebhookTriggered(target.id);
        } catch (err) {
          logger.warn(
            { err: err instanceof Error ? err.message : err, webhookId: target.id },
            'Webhook delivery failed (non-blocking)'
          );
        } finally {
          clearTimeout(timer);
        }
      })
    );
  }

  private async requireEnv(
    organizationId: number,
    projectId: number,
    environmentId: number
  ): Promise<void> {
    const ok = await this.repo.environmentExistsInProject(
      organizationId,
      projectId,
      environmentId
    );
    if (!ok) {
      throw new NotFoundError('Environment not found in project');
    }
  }
}
