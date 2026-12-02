import { FeatureFlagRecord } from '../flags/flags.types';

export interface EnvironmentConfigSnapshot {
  environmentKey: string;
  projectKey: string;
  configVersion: number;
  generatedAt: string;
  flags: FeatureFlagRecord[];
}

export interface ConfigChangeEvent {
  organizationId: number;
  environmentId: number;
  configVersion: number;
  timestamp: string;
}

export interface CacheHealth {
  status: 'up' | 'down' | 'disabled';
  latencyMs?: number;
  error?: string;
}

export interface ConfigCache {
  readonly enabled: boolean;
  getSnapshot(
    organizationId: number,
    environmentId: number
  ): Promise<EnvironmentConfigSnapshot | null>;
  setSnapshot(
    organizationId: number,
    environmentId: number,
    snapshot: EnvironmentConfigSnapshot,
    ttlSeconds: number
  ): Promise<void>;
  invalidateSnapshot(organizationId: number, environmentId: number): Promise<void>;
  checkHealth(): Promise<CacheHealth>;
  close(): Promise<void>;
}
