export { FeatureFlagClient } from './client';
export { computeDeterministicBucket, evaluateLocalFlag } from './evaluator';
export { sha256Hex } from './sha256';
export type {
  ConfigSnapshot,
  EvaluationContext,
  EvaluationDetails,
  EvaluationReason,
  FeatureFlagClientOptions,
  FlagType,
  SdkLogger,
  SnapshotFlag,
  TargetingConfig,
  TargetingOperator,
  TargetingRule
} from './types';
