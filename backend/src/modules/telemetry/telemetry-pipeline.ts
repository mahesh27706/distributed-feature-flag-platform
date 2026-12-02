import { Consumer, Kafka, Producer } from 'kafkajs';
import { AppError } from '../../common/errors/app-error';
import { logger } from '../../common/logger';
import { TelemetryRepository } from './telemetry.repository';
import { IngestBatchResult, NormalizedTelemetryEvent } from './telemetry.types';

export interface TelemetryTransport {
  ingest(events: NormalizedTelemetryEvent[]): Promise<IngestBatchResult>;
  flush(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Bounded async buffer with backpressure and direct MySQL batch persistence.
 */
export class DirectTelemetryTransport implements TelemetryTransport {
  private readonly queue: NormalizedTelemetryEvent[] = [];
  private flushing: Promise<void> | null = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly repo: TelemetryRepository,
    private readonly maxQueueSize = 5000,
    flushIntervalMs = 250
  ) {
    if (flushIntervalMs > 0) {
      this.flushTimer = setInterval(() => {
        void this.flush();
      }, flushIntervalMs);
      this.flushTimer.unref?.();
    }
  }

  async ingest(events: NormalizedTelemetryEvent[]): Promise<IngestBatchResult> {
    if (this.queue.length + events.length > this.maxQueueSize) {
      throw new AppError(
        'Telemetry ingestion buffer is full; please retry shortly',
        503,
        'TELEMETRY_BACKPRESSURE'
      );
    }

    this.queue.push(...events);
    if (this.queue.length >= 50) {
      void this.flush();
    } else {
      await this.flush();
    }

    return {
      accepted: events.length,
      deduplicated: 0,
      transport: 'direct'
    };
  }

  async flush(): Promise<void> {
    if (this.flushing) {
      await this.flushing;
      return;
    }
    if (this.queue.length === 0) return;

    this.flushing = (async () => {
      while (this.queue.length > 0) {
        const batch = this.queue.splice(0, 200);
        try {
          await this.repo.insertEventsBatch(batch);
        } catch (err) {
          logger.error(
            { err: err instanceof Error ? err.message : err, batchSize: batch.length },
            'Failed to persist telemetry batch'
          );
        }
      }
    })();

    try {
      await this.flushing;
    } finally {
      this.flushing = null;
    }
  }

  async close(): Promise<void> {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    await this.flush();
  }
}

/**
 * Kafka-backed asynchronous telemetry producer & consumer with automatic direct-MySQL fallback.
 */
export class KafkaTelemetryTransport implements TelemetryTransport {
  private readonly producer: Producer;
  private readonly consumer: Consumer;
  private producerConnected = false;

  constructor(
    private readonly repo: TelemetryRepository,
    private readonly fallback: DirectTelemetryTransport,
    options: { brokers: string[]; topic: string; groupId: string }
  ) {
    const kafka = new Kafka({
      clientId: 'feature-flag-platform',
      brokers: options.brokers,
      connectionTimeout: 1500,
      requestTimeout: 3000,
      retry: { retries: 2 }
    });

    this.producer = kafka.producer();
    this.consumer = kafka.consumer({ groupId: options.groupId });
    this.topic = options.topic;
  }

  private readonly topic: string;

  async startConsumer(): Promise<void> {
    try {
      await this.consumer.connect();
      await this.consumer.subscribe({ topic: this.topic, fromBeginning: false });
      await this.consumer.run({
        eachBatch: async ({ batch }) => {
          const parsed: NormalizedTelemetryEvent[] = [];
          for (const msg of batch.messages) {
            if (!msg.value) continue;
            try {
              const raw = JSON.parse(msg.value.toString()) as NormalizedTelemetryEvent & {
                occurredAt: string;
              };
              parsed.push({ ...raw, occurredAt: new Date(raw.occurredAt) });
            } catch {
              // Skip malformed event
            }
          }
          if (parsed.length > 0) {
            await this.repo.insertEventsBatch(parsed);
          }
        }
      });
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : err },
        'Kafka consumer unavailable; direct fallback remains active'
      );
    }
  }

  async ingest(events: NormalizedTelemetryEvent[]): Promise<IngestBatchResult> {
    try {
      if (!this.producerConnected) {
        await this.producer.connect();
        this.producerConnected = true;
      }

      await this.producer.send({
        topic: this.topic,
        messages: events.map((ev) => ({
          key: String(ev.organizationId),
          value: JSON.stringify(ev)
        }))
      });

      return {
        accepted: events.length,
        deduplicated: 0,
        transport: 'kafka'
      };
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : err },
        'Kafka publish failed; falling back to direct MySQL ingestion'
      );
      this.producerConnected = false;
      return this.fallback.ingest(events);
    }
  }

  async flush(): Promise<void> {
    await this.fallback.flush();
  }

  async close(): Promise<void> {
    await this.fallback.close();
    await Promise.all([
      this.producer.disconnect().catch(() => {}),
      this.consumer.disconnect().catch(() => {})
    ]);
  }
}
