import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { logger } from '../../common/logger';
import { ConfigChangeEvent } from './distribution.types';

const REDIS_CHANNEL = 'ff:config-updates';

function channelKey(organizationId: number, environmentId: number): string {
  return `${organizationId}:${environmentId}`;
}

export class ConfigChangeNotifier {
  private readonly emitter = new EventEmitter();
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;

  constructor(redisUrl?: string) {
    this.emitter.setMaxListeners(1000);

    if (redisUrl) {
      this.pubClient = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 1000,
        enableOfflineQueue: false
      });
      this.subClient = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 1000,
        enableOfflineQueue: false
      });

      this.pubClient.on('error', (err) => {
        logger.warn({ err: err.message }, 'Redis pub client error');
      });
      this.subClient.on('error', (err) => {
        logger.warn({ err: err.message }, 'Redis sub client error');
      });

      this.subClient.on('message', (channel, payload) => {
        if (channel !== REDIS_CHANNEL) return;
        try {
          const event = JSON.parse(payload) as ConfigChangeEvent;
          this.emitter.emit(channelKey(event.organizationId, event.environmentId), event);
        } catch {
          // Ignore malformed pub/sub message
        }
      });

      void this.initPubSub();
    }
  }

  private async initPubSub(): Promise<void> {
    try {
      if (this.subClient && this.subClient.status === 'wait') {
        await this.subClient.connect();
        await this.subClient.subscribe(REDIS_CHANNEL);
      }
    } catch {
      // Falls back seamlessly to local in-process EventEmitter
    }
  }

  subscribe(
    organizationId: number,
    environmentId: number,
    listener: (event: ConfigChangeEvent) => void
  ): () => void {
    const key = channelKey(organizationId, environmentId);
    this.emitter.on(key, listener);
    return () => {
      this.emitter.off(key, listener);
    };
  }

  async publish(event: ConfigChangeEvent): Promise<void> {
    if (this.pubClient) {
      try {
        if (this.pubClient.status === 'wait') {
          await this.pubClient.connect();
        }
        if (this.pubClient.status === 'ready') {
          const receivers = await this.pubClient.publish(REDIS_CHANNEL, JSON.stringify(event));
          if (receivers > 0) {
            return;
          }
        }
      } catch {
        // Fallback to local emitter below
      }
    }

    this.emitter.emit(channelKey(event.organizationId, event.environmentId), event);
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
    await Promise.all([
      this.pubClient?.quit().catch(() => this.pubClient?.disconnect()),
      this.subClient?.quit().catch(() => this.subClient?.disconnect())
    ]);
  }
}
