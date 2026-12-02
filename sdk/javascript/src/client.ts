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
  private readonly logger: SdkLogger;
  private readonly fetchImpl: typeof fetch;

  private defaultContext: EvaluationContext;
  private snapshot: ConfigSnapshot | null = null;
  private flagsByKey = new Map<string, SnapshotFlag>();
  private flagsById = new Map<number, SnapshotFlag>();
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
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
    this.defaultContext = options.defaultContext ?? {};
    this.logger = options.logger ?? {};

    const resolvedFetch = options.fetchImpl ?? globalThis.fetch;
    if (typeof resolvedFetch !== 'function') {
      throw new Error('No fetch implementation available; provide fetchImpl or use Node 18+');
    }
    this.fetchImpl = resolvedFetch;
  }

  /**
   * Initializes the client. In 'local' mode, fetches the initial configuration snapshot
   * and starts periodic background refresh if refreshIntervalMs > 0.
   * Never throws if the platform is unreachable; falls back safely instead.
   */
  async initialize(): Promise<void> {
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
    }

    this.initialized = true;
    this.safeLog('info', 'FeatureFlagClient initialized', {
      mode: this.mode,
      configVersion: this.snapshot?.configVersion ?? 0
    });
  }

  /**
   * Fetches and validates the latest configuration snapshot from /api/v1/sdk/config.
   */
  async refreshConfig(): Promise<boolean> {
    try {
      const data = await this.requestJson<unknown>('/api/v1/sdk/config', { method: 'GET' });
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

      return evaluateLocalFlag({
        flagKey,
        flagsByKey: this.flagsByKey,
        flagsById: this.flagsById,
        context: merged,
        fallbackValue
      }) as EvaluationDetails<T>;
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

  close(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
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
