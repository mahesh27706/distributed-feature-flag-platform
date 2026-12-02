import Redis from 'ioredis';
import { logger } from '../../common/logger';
import { CacheHealth, ConfigCache, EnvironmentConfigSnapshot } from './distribution.types';

export function buildSnapshotCacheKey(organizationId: number, environmentId: number): string {
  return `ff:env:${organizationId}:${environmentId}:snapshot`;
}

export class NoopConfigCache implements ConfigCache {
  public readonly enabled = false;

  async getSnapshot(): Promise<EnvironmentConfigSnapshot | null> {
    return null;
  }

  async setSnapshot(): Promise<void> {}

  async invalidateSnapshot(): Promise<void> {}

  async checkHealth(): Promise<CacheHealth> {
    return { status: 'disabled' };
  }

  async close(): Promise<void> {}
}

export class InMemoryConfigCache implements ConfigCache {
  public readonly enabled = true;
  public simulateOutage = false;
  private store = new Map<string, { snapshot: EnvironmentConfigSnapshot; expiresAt: number }>();

  async getSnapshot(
    organizationId: number,
    environmentId: number
  ): Promise<EnvironmentConfigSnapshot | null> {
    if (this.simulateOutage) {
      throw new Error('Simulated cache outage');
    }
    const key = buildSnapshotCacheKey(organizationId, environmentId);
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.snapshot;
  }

  async setSnapshot(
    organizationId: number,
    environmentId: number,
    snapshot: EnvironmentConfigSnapshot,
    ttlSeconds: number
  ): Promise<void> {
    if (this.simulateOutage) {
      throw new Error('Simulated cache outage');
    }
    const key = buildSnapshotCacheKey(organizationId, environmentId);
    this.store.set(key, {
      snapshot,
      expiresAt: Date.now() + ttlSeconds * 1000
    });
  }

  async invalidateSnapshot(organizationId: number, environmentId: number): Promise<void> {
    if (this.simulateOutage) {
      throw new Error('Simulated cache outage');
    }
    this.store.delete(buildSnapshotCacheKey(organizationId, environmentId));
  }

  async checkHealth(): Promise<CacheHealth> {
    if (this.simulateOutage) {
      return { status: 'down', latencyMs: 0, error: 'Simulated outage' };
    }
    return { status: 'up', latencyMs: 0.1 };
  }

  async close(): Promise<void> {
    this.store.clear();
  }
}

export class RedisConfigCache implements ConfigCache {
  public readonly enabled = true;
  private readonly client: Redis;

  constructor(redisUrl: string) {
    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
      commandTimeout: 500,
      enableOfflineQueue: false
    });

    this.client.on('error', (err) => {
      logger.warn({ err: err.message }, 'Redis cache connection error (falling back to MySQL)');
    });
  }

  private async ensureConnected(): Promise<boolean> {
    if (this.client.status === 'ready') return true;
    if (this.client.status === 'wait') {
      try {
        await this.client.connect();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  async getSnapshot(
    organizationId: number,
    environmentId: number
  ): Promise<EnvironmentConfigSnapshot | null> {
    try {
      if (!(await this.ensureConnected())) return null;
      const raw = await this.client.get(buildSnapshotCacheKey(organizationId, environmentId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as EnvironmentConfigSnapshot;
      if (typeof parsed?.configVersion !== 'number' || !Array.isArray(parsed?.flags)) {
        return null;
      }
      return parsed;
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err }, 'Redis getSnapshot failed; falling back to MySQL');
      return null;
    }
  }

  async setSnapshot(
    organizationId: number,
    environmentId: number,
    snapshot: EnvironmentConfigSnapshot,
    ttlSeconds: number
  ): Promise<void> {
    try {
      if (!(await this.ensureConnected())) return;
      await this.client.set(
        buildSnapshotCacheKey(organizationId, environmentId),
        JSON.stringify(snapshot),
        'EX',
        ttlSeconds
      );
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err }, 'Redis setSnapshot failed');
    }
  }

  async invalidateSnapshot(organizationId: number, environmentId: number): Promise<void> {
    try {
      if (!(await this.ensureConnected())) return;
      await this.client.del(buildSnapshotCacheKey(organizationId, environmentId));
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err }, 'Redis invalidateSnapshot failed');
    }
  }

  async checkHealth(): Promise<CacheHealth> {
    const start = performance.now();
    try {
      if (!(await this.ensureConnected())) {
        return {
          status: 'down',
          latencyMs: Number((performance.now() - start).toFixed(2)),
          error: 'Redis client not connected'
        };
      }
      await this.client.ping();
      return {
        status: 'up',
        latencyMs: Number((performance.now() - start).toFixed(2))
      };
    } catch (err) {
      return {
        status: 'down',
        latencyMs: Number((performance.now() - start).toFixed(2)),
        error: err instanceof Error ? err.message : 'Redis ping failed'
      };
    }
  }

  async close(): Promise<void> {
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
