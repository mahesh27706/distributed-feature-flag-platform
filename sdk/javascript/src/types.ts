export type FlagType = 'BOOLEAN' | 'STRING' | 'NUMBER' | 'JSON';

export type TargetingOperator =
  | 'EQUALS'
  | 'NOT_EQUALS'
  | 'IN'
  | 'NOT_IN'
  | 'CONTAINS'
  | 'GREATER_THAN'
  | 'LESS_THAN'
  | 'IN_GROUP';

export interface TargetingRule {
  attribute: string;
  operator: TargetingOperator;
  value: string | number | boolean | Array<string | number | boolean>;
}

export interface TargetingConfig {
  operator: 'AND' | 'OR';
  rules: TargetingRule[];
}

export interface SnapshotFlag {
  id: number;
  flagKey: string;
  flagType: FlagType;
  defaultValue: unknown;
  enabledValue: unknown;
  isEnabled: boolean;
  rolloutPercentage: number;
  rolloutSalt: string;
  targetingRules: TargetingConfig | null;
  prerequisiteFlagId: number | null;
  configVersion: number;
}

export interface ConfigSnapshot {
  environmentKey: string;
  projectKey: string;
  configVersion: number;
  generatedAt: string;
  flags: SnapshotFlag[];
}

export interface EvaluationContext {
  userId?: string;
  attributes?: Record<string, unknown>;
  groupKeys?: string[];
}

export type EvaluationReason =
  | 'FLAG_NOT_FOUND'
  | 'FLAG_ARCHIVED'
  | 'PREREQUISITE_NOT_MET'
  | 'FLAG_DISABLED'
  | 'MISSING_USER_CONTEXT'
  | 'TARGETING_NO_MATCH'
  | 'TARGETING_MATCH_AND_ROLLOUT_INCLUDED'
  | 'ROLLOUT_INCLUDED'
  | 'ROLLOUT_EXCLUDED'
  | 'TYPE_MISMATCH_FALLBACK'
  | 'ERROR_FALLBACK';

export interface EvaluationDetails<T = unknown> {
  flagKey: string;
  value: T;
  reason: EvaluationReason;
  configVersion: number;
}

export interface SdkLogger {
  debug?(message: string, meta?: Record<string, unknown>): void;
  info?(message: string, meta?: Record<string, unknown>): void;
  warn?(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, meta?: Record<string, unknown>): void;
}

export interface FeatureFlagClientOptions {
  sdkKey: string;
  baseUrl?: string;
  mode?: 'remote' | 'local';
  timeoutMs?: number;
  refreshIntervalMs?: number;
  stream?: boolean;
  autoTrackEvaluations?: boolean;
  defaultContext?: EvaluationContext;
  logger?: SdkLogger;
  fetchImpl?: typeof fetch;
}
