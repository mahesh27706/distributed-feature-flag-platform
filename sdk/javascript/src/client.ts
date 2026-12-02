import { evaluateLocalFlag } from './evaluator';
import {
  ConfigSnapshot,
  EvaluationContext,
  EvaluationDetails,
  FeatureFlagClientOptions,
  SdkLogger,
  SnapshotFlag
} from './types';

function mergeContexts(
  base?: EvaluationContext,
  override?: EvaluationContext
): EvaluationContext {
  const groupSet = new Set<string>([
    ...(base?.groupKeys ?? []),
    ...(override?.groupKeys ?? [])
  ]);

  return {
    userId: override?.userId ?? base?.userId,
    attributes: {
      ...(base?.attributes ?? {}),
      ...(override?.attributes ?? {})
    },
    ...(groupSet.size > 0 ? { groupKeys: Array.from(groupSet) } : {})
  };
}

function isValidSnapshot(payload: unknown): payload is ConfigSnapshot {
  if (typeof payload !== 'object' || payload === null) return false;
  const candidate = payload as Partial<ConfigSnapshot>;
  return (
    typeof candidate.configVersion === 'number' &&
    Array.isArray(candidate.flags) &&
    typeof candidate.environmentKey === 'string'
  );
}

export class FeatureFlagClient {
  private readonly sdkKey: string;
  private readonly baseUrl: string;
  private readonly mode: 'remote' | 'local';
  private readonly timeoutMs: number;
  private readonly refreshIntervalMs: number;
  private readonly streamEnabled: boolean;
  private readonly autoTrackEvaluations: boolean;
  private readonly logger: SdkLogger;
  private readonly fetchImpl: typeof fetch;

  private defaultContext: EvaluationContext;
  private snapshot: ConfigSnapshot | null = null;
  private flagsByKey = new Map<string, SnapshotFlag>();
  private flagsById = new Map<number, SnapshotFlag>();
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private streamAbortController: AbortController | null = null;
  private telemetryQueue: Array<Record<string, unknown>> = [];
  private closed = false;
  private initialized = false;

  constructor(options: FeatureFlagClientOptions) {
    if (!options.sdkKey || options.sdkKey.trim().length === 0) {
      throw new Error('FeatureFlagClient requires a non-empty sdkKey');
    }

    this.sdkKey = options.sdkKey.trim();
    this.baseUrl = (options.baseUrl ?? 'http://localhost:3000').replace(/\/+$/, '');
    this.mode = options.mode ?? 'remote';
    this.timeoutMs = options.timeoutMs ?? 2000;
    this.refreshIntervalMs = options.refreshIntervalMs ?? 0;
    this.streamEnabled = options.stream ?? false;
    this.autoTrackEvaluations = options.autoTrackEvaluations ?? false;
    this.defaultContext = options.defaultContext ?? {};
    this.logger = options.logger ?? {};

    const resolvedFetch = options.fetchImpl ?? globalThis.fetch;
    if (typeof resolvedFetch !== 'function') {
      throw new Error('No fetch implementation available; provide fetchImpl or use Node 18+');
    }
    this.fetchImpl = resolvedFetch;
  }

  /**
   * Initializes the client. In 'local' mode, fetches the initial configuration snapshot,
   * optionally starts periodic conditional polling, and optionally opens an SSE update stream.
   * Never throws if the platform is unreachable; falls back safely instead.
   */
  async initialize(): Promise<void> {
    this.closed = false;

    if (this.mode === 'local') {
      await this.refreshConfig();

      if (this.refreshIntervalMs > 0 && !this.refreshTimer) {
        this.refreshTimer = setInterval(() => {
          void this.refreshConfig();
        }, this.refreshIntervalMs);
        if (typeof (this.refreshTimer as { unref?: () => void }).unref === 'function') {
          (this.refreshTimer as { unref: () => void }).unref();
        }
      }

      if (this.streamEnabled && !this.streamAbortController) {
        void this.startSseStream();
      }
    }

    this.initialized = true;
    this.safeLog('info', 'FeatureFlagClient initialized', {
      mode: this.mode,
      stream: this.streamEnabled,
      configVersion: this.snapshot?.configVersion ?? 0
    });
  }

  /**
   * Fetches and validates the latest configuration snapshot from /api/v1/sdk/config.
   * Sends ETag / sinceVersion headers so unchanged configs return 304 Not Modified.
   */
  async refreshConfig(): Promise<boolean> {
    try {
      const currentVersion = this.snapshot?.configVersion;
      const path =
        currentVersion !== undefined
          ? `/api/v1/sdk/config?sinceVersion=${currentVersion}`
          : '/api/v1/sdk/config';
      const headers: Record<string, string> = {};
      if (currentVersion !== undefined) {
        headers['If-None-Match'] = `"v${currentVersion}"`;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      let response: Response;
      try {
        response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'X-SDK-Key': this.sdkKey,
            ...headers
          }
        });
      } finally {
        clearTimeout(timer);
      }

      if (response.status === 304) {
        this.safeLog('debug', 'Configuration unchanged (304 Not Modified)', {
          configVersion: currentVersion
        });
        return false;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${path}`);
      }

      const data = (await response.json()) as unknown;
      if (!isValidSnapshot(data)) {
        this.safeLog('warn', 'Ignored invalid configuration snapshot payload');
        return false;
      }

      if (this.snapshot && data.configVersion < this.snapshot.configVersion) {
        this.safeLog('debug', 'Ignored older configuration snapshot version', {
          incomingVersion: data.configVersion,
          currentVersion: this.snapshot.configVersion
        });
        return false;
      }

      this.snapshot = data;
      this.flagsByKey = new Map(data.flags.map((f) => [f.flagKey, f]));
      this.flagsById = new Map(data.flags.map((f) => [f.id, f]));
      return true;
    } catch (err) {
      this.safeLog('warn', 'Failed to refresh configuration snapshot; retaining cached/fallback behavior', {
        error: err instanceof Error ? err.message : 'Unknown error'
      });
      return false;
    }
  }

  setDefaultContext(context: EvaluationContext): void {
    this.defaultContext = context;
  }

  getConfigVersion(): number {
    return this.snapshot?.configVersion ?? 0;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  async getBooleanValue(
    flagKey: string,
    fallbackValue: boolean,
    context?: EvaluationContext
  ): Promise<boolean> {
    const details = await this.getEvaluationDetails(flagKey, fallbackValue, context);
    if (typeof details.value === 'boolean') {
      return details.value;
    }
    this.safeLog('warn', 'Flag type mismatch; returning boolean fallback', { flagKey });
    return fallbackValue;
  }

  async getStringValue(
    flagKey: string,
    fallbackValue: string,
    context?: EvaluationContext
  ): Promise<string> {
    const details = await this.getEvaluationDetails(flagKey, fallbackValue, context);
    if (typeof details.value === 'string') {
      return details.value;
    }
    this.safeLog('warn', 'Flag type mismatch; returning string fallback', { flagKey });
    return fallbackValue;
  }

  async getNumberValue(
    flagKey: string,
    fallbackValue: number,
    context?: EvaluationContext
  ): Promise<number> {
    const details = await this.getEvaluationDetails(flagKey, fallbackValue, context);
    if (typeof details.value === 'number' && Number.isFinite(details.value)) {
      return details.value;
    }
    this.safeLog('warn', 'Flag type mismatch; returning number fallback', { flagKey });
    return fallbackValue;
  }

  async getJsonValue<T = Record<string, unknown>>(
    flagKey: string,
    fallbackValue: T,
    context?: EvaluationContext
  ): Promise<T> {
    const details = await this.getEvaluationDetails<T>(flagKey, fallbackValue, context);
    if (details.value !== undefined && details.value !== null && typeof details.value === 'object') {
      return details.value;
    }
    this.safeLog('warn', 'Flag type mismatch; returning JSON fallback', { flagKey });
    return fallbackValue;
  }

  async getEvaluationDetails<T = unknown>(
    flagKey: string,
    fallbackValue: T,
    context?: EvaluationContext
  ): Promise<EvaluationDetails<T>> {
    const merged = mergeContexts(this.defaultContext, context);

    if (this.mode === 'local') {
      if (!this.snapshot) {
        return {
          flagKey,
          value: fallbackValue,
          reason: 'ERROR_FALLBACK',
          configVersion: 0
        };
      }

      const details = evaluateLocalFlag({
        flagKey,
        flagsByKey: this.flagsByKey,
        flagsById: this.flagsById,
        context: merged,
        fallbackValue
      }) as EvaluationDetails<T>;

      if (this.autoTrackEvaluations) {
        this.enqueueTelemetryEvent({
          eventType: 'EVALUATION',
          flagKey,
          userId: merged.userId ?? 'anonymous',
          value: details.value
        });
      }

      return details;
    }

    try {
      const response = await this.requestJson<EvaluationDetails<T>>('/api/v1/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          flagKey,
          fallbackValue,
          context: merged
        })
      });
      return response;
    } catch (err) {
      this.safeLog('warn', 'Remote flag evaluation failed; returning fallback', {
        flagKey,
        error: err instanceof Error ? err.message : 'Unknown error'
      });
      return {
        flagKey,
        value: fallbackValue,
        reason: 'ERROR_FALLBACK',
        configVersion: 0
      };
    }
  }

  async evaluateBatch(
    flags: Array<{ flagKey: string; fallbackValue: unknown }>,
    context?: EvaluationContext
  ): Promise<EvaluationDetails[]> {
    const merged = mergeContexts(this.defaultContext, context);

    if (this.mode === 'local') {
      return flags.map((item) =>
        this.snapshot
          ? evaluateLocalFlag({
              flagKey: item.flagKey,
              flagsByKey: this.flagsByKey,
              flagsById: this.flagsById,
              context: merged,
              fallbackValue: item.fallbackValue
            })
          : {
              flagKey: item.flagKey,
              value: item.fallbackValue,
              reason: 'ERROR_FALLBACK',
              configVersion: 0
            }
      );
    }

    try {
      const response = await this.requestJson<{ results: EvaluationDetails[] }>(
        '/api/v1/evaluate/batch',
        {
          method: 'POST',
          body: JSON.stringify({ flags, context: merged })
        }
      );
      return response.results;
    } catch (err) {
      this.safeLog('warn', 'Batch evaluation failed; returning fallbacks', {
        error: err instanceof Error ? err.message : 'Unknown error'
      });
      return flags.map((item) => ({
        flagKey: item.flagKey,
        value: item.fallbackValue,
        reason: 'ERROR_FALLBACK',
        configVersion: 0
      }));
    }
  }

  /**
   * Records an explicit EXPOSURE event when a user actually experiences a gated feature.
   */
  trackExposure(
    flagKey: string,
    value: unknown,
    context?: EvaluationContext,
    sessionId?: string
  ): void {
    const merged = mergeContexts(this.defaultContext, context);
    this.enqueueTelemetryEvent({
      eventType: 'EXPOSURE',
      flagKey,
      userId: merged.userId ?? 'anonymous',
      value,
      ...(sessionId ? { sessionId } : {})
    });
  }

  /**
   * Records a downstream CONVERSION event (e.g., checkout_completed).
   */
  trackConversion(
    eventName: string,
    context?: EvaluationContext,
    properties?: Record<string, unknown>,
    flagKey?: string,
    sessionId?: string
  ): void {
    const merged = mergeContexts(this.defaultContext, context);
    this.enqueueTelemetryEvent({
      eventType: 'CONVERSION',
      eventName,
      userId: merged.userId ?? 'anonymous',
      ...(flagKey ? { flagKey } : {}),
      ...(properties ? { properties } : {}),
      ...(sessionId ? { sessionId } : {})
    });
  }

  /**
   * Sends buffered telemetry events to POST /api/v1/telemetry/events safely without throwing.
   */
  async flushTelemetry(): Promise<boolean> {
    if (this.telemetryQueue.length === 0) return true;
    const batch = this.telemetryQueue.splice(0, 100);

    try {
      await this.requestJson('/api/v1/telemetry/events', {
        method: 'POST',
        body: JSON.stringify({ events: batch })
      });
      return true;
    } catch (err) {
      this.safeLog('warn', 'Failed to flush telemetry batch', {
        error: err instanceof Error ? err.message : 'Unknown error',
        droppedCount: batch.length
      });
      return false;
    }
  }

  private enqueueTelemetryEvent(event: Record<string, unknown>): void {
    const eventId =
      typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `ev_${Date.now()}_${Math.random().toString(16).slice(2, 12)}`;

    this.telemetryQueue.push({
      eventId,
      sdkName: '@ff-platform/sdk-js',
      sdkVersion: '0.1.0',
      occurredAt: new Date().toISOString(),
      ...event
    });

    if (this.telemetryQueue.length >= 25) {
      void this.flushTelemetry();
    }
  }

  close(): void {
    this.closed = true;
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.streamAbortController) {
      this.streamAbortController.abort();
      this.streamAbortController = null;
    }
    void this.flushTelemetry();
  }

  private async startSseStream(): Promise<void> {
    this.streamAbortController = new AbortController();
    const signal = this.streamAbortController.signal;

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/v1/sdk/stream`, {
        method: 'GET',
        signal,
        headers: {
          Accept: 'text/event-stream',
          'X-SDK-Key': this.sdkKey
        }
      });

      if (!response.ok || !response.body) {
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!this.closed) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          if (frame.includes('event: config_updated')) {
            await this.refreshConfig();
          }
        }
      }
    } catch {
      if (!this.closed) {
        this.safeLog('debug', 'SSE config stream disconnected');
      }
    }
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-SDK-Key': this.sdkKey,
          ...(init.headers ?? {})
        }
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${path}`);
      }

      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  private safeLog(
    level: keyof SdkLogger,
    message: string,
    meta?: Record<string, unknown>
  ): void {
    try {
      const fn = this.logger[level];
      if (typeof fn === 'function') {
        // Never include sdkKey in log metadata
        const sanitized = meta ? { ...meta } : undefined;
        if (sanitized && 'sdkKey' in sanitized) {
          delete sanitized.sdkKey;
        }
        fn.call(this.logger, message, sanitized);
      }
    } catch {
      // Logging errors must never crash host application
    }
  }
}
