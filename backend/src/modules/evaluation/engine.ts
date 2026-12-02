import crypto from 'node:crypto';
import { FeatureFlagRecord, TargetingConfig, TargetingRule } from '../flags/flags.types';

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
  | 'ERROR_FALLBACK';

export interface EvaluationContext {
  userId?: string;
  attributes?: Record<string, unknown>;
  groupKeys?: string[];
}

export interface RuleTraceResult {
  attribute: string;
  operator: TargetingRule['operator'];
  expected: unknown;
  actual: unknown;
  matched: boolean;
}

export interface EvaluationTrace {
  flagFound: boolean;
  archived: boolean;
  enabled: boolean;
  prerequisiteChecked?: {
    prerequisiteFlagId: number;
    prerequisiteFlagKey?: string;
    passed: boolean;
    reason: EvaluationReason;
  };
  targetingEvaluated?: {
    operator: 'AND' | 'OR';
    matched: boolean;
    ruleResults: RuleTraceResult[];
  };
  rollout?: {
    percentage: number;
    bucket: number | null;
    threshold: number;
    included: boolean;
  };
}

export interface EvaluationResult {
  flagKey: string;
  value: unknown;
  reason: EvaluationReason;
  configVersion: number;
  bucket: number | null;
  trace: EvaluationTrace;
}

/**
 * Computes a deterministic bucket in [0, 9999] using SHA-256(flagKey:rolloutSalt:userId).
 */
export function computeDeterministicBucket(
  flagKey: string,
  rolloutSalt: string,
  userId: string
): number {
  const hashHex = crypto
    .createHash('sha256')
    .update(`${flagKey}:${rolloutSalt}:${userId}`)
    .digest('hex');
  const unsignedInt32 = parseInt(hashHex.slice(0, 8), 16) >>> 0;
  return unsignedInt32 % 10000;
}

function isMissingValue(value: unknown): boolean {
  return value === undefined || value === null;
}

function deepEquals(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Evaluates a single targeting rule against context attributes and resolved group keys.
 * Missing attributes or mismatched types never silently match.
 */
export function evaluateSingleRule(
  rule: TargetingRule,
  context: EvaluationContext,
  resolvedGroups: Set<string>
): RuleTraceResult {
  const attributes = context.attributes ?? {};
  const actual =
    rule.operator === 'IN_GROUP'
      ? Array.from(resolvedGroups)
      : rule.attribute === 'userId'
        ? context.userId
        : attributes[rule.attribute];

  let matched = false;

  switch (rule.operator) {
    case 'EQUALS':
      matched = !isMissingValue(actual) && actual === rule.value;
      break;
    case 'NOT_EQUALS':
      matched = !isMissingValue(actual) && actual !== rule.value;
      break;
    case 'IN':
      matched =
        !isMissingValue(actual) &&
        Array.isArray(rule.value) &&
        rule.value.includes(actual as string | number | boolean);
      break;
    case 'NOT_IN':
      matched =
        !isMissingValue(actual) &&
        Array.isArray(rule.value) &&
        !rule.value.includes(actual as string | number | boolean);
      break;
    case 'CONTAINS':
      if (typeof actual === 'string' && typeof rule.value === 'string') {
        matched = actual.includes(rule.value);
      } else if (Array.isArray(actual)) {
        matched = actual.includes(rule.value);
      }
      break;
    case 'GREATER_THAN':
      matched =
        typeof actual === 'number' &&
        Number.isFinite(actual) &&
        typeof rule.value === 'number' &&
        actual > rule.value;
      break;
    case 'LESS_THAN':
      matched =
        typeof actual === 'number' &&
        Number.isFinite(actual) &&
        typeof rule.value === 'number' &&
        actual < rule.value;
      break;
    case 'IN_GROUP':
      matched = typeof rule.value === 'string' && resolvedGroups.has(rule.value);
      break;
  }

  return {
    attribute: rule.attribute,
    operator: rule.operator,
    expected: rule.value,
    actual: actual ?? null,
    matched
  };
}

function evaluateTargeting(
  targeting: TargetingConfig,
  context: EvaluationContext,
  resolvedGroups: Set<string>
): { matched: boolean; ruleResults: RuleTraceResult[] } {
  const ruleResults = targeting.rules.map((rule) =>
    evaluateSingleRule(rule, context, resolvedGroups)
  );
  const matched =
    targeting.operator === 'OR'
      ? ruleResults.some((r) => r.matched)
      : ruleResults.every((r) => r.matched);

  return { matched, ruleResults };
}

/**
 * Evaluates a feature flag deterministically according to docs/EVALUATION_ENGINE.md.
 */
export function evaluateFlag(params: {
  flagKey: string;
  flagsByKey: Map<string, FeatureFlagRecord>;
  flagsById?: Map<number, FeatureFlagRecord>;
  context: EvaluationContext;
  resolvedGroupKeys?: Set<string>;
  fallbackValue: unknown;
  visitedFlagIds?: Set<number>;
}): EvaluationResult {
  const {
    flagKey,
    flagsByKey,
    flagsById,
    context,
    fallbackValue,
    visitedFlagIds = new Set<number>()
  } = params;

  const resolvedGroups = new Set<string>([
    ...(context.groupKeys ?? []),
    ...(params.resolvedGroupKeys ?? [])
  ]);

  const flag = flagsByKey.get(flagKey);
  if (!flag) {
    return {
      flagKey,
      value: fallbackValue,
      reason: 'FLAG_NOT_FOUND',
      configVersion: 0,
      bucket: null,
      trace: {
        flagFound: false,
        archived: false,
        enabled: false
      }
    };
  }

  if (flag.archivedAt !== null) {
    return {
      flagKey,
      value: fallbackValue,
      reason: 'FLAG_ARCHIVED',
      configVersion: flag.configVersion,
      bucket: null,
      trace: {
        flagFound: true,
        archived: true,
        enabled: false
      }
    };
  }

  if (!flag.isEnabled) {
    return {
      flagKey,
      value: flag.defaultValue,
      reason: 'FLAG_DISABLED',
      configVersion: flag.configVersion,
      bucket: null,
      trace: {
        flagFound: true,
        archived: false,
        enabled: false
      }
    };
  }

  // Prerequisite check (with cycle guard)
  let prerequisiteTrace: EvaluationTrace['prerequisiteChecked'];
  if (flag.prerequisiteFlagId !== null) {
    const idMap =
      flagsById ?? new Map(Array.from(flagsByKey.values()).map((item) => [item.id, item]));
    const prereq = idMap.get(flag.prerequisiteFlagId);

    if (!prereq || visitedFlagIds.has(prereq.id)) {
      return {
        flagKey,
        value: flag.defaultValue,
        reason: 'PREREQUISITE_NOT_MET',
        configVersion: flag.configVersion,
        bucket: null,
        trace: {
          flagFound: true,
          archived: false,
          enabled: true,
          prerequisiteChecked: {
            prerequisiteFlagId: flag.prerequisiteFlagId,
            prerequisiteFlagKey: prereq?.flagKey,
            passed: false,
            reason: 'PREREQUISITE_NOT_MET'
          }
        }
      };
    }

    const nextVisited = new Set(visitedFlagIds);
    nextVisited.add(flag.id);

    const prereqEval = evaluateFlag({
      flagKey: prereq.flagKey,
      flagsByKey,
      flagsById: idMap,
      context,
      resolvedGroupKeys: resolvedGroups,
      fallbackValue: prereq.defaultValue,
      visitedFlagIds: nextVisited
    });

    const prereqPassed = deepEquals(prereqEval.value, prereq.enabledValue);
    prerequisiteTrace = {
      prerequisiteFlagId: prereq.id,
      prerequisiteFlagKey: prereq.flagKey,
      passed: prereqPassed,
      reason: prereqEval.reason
    };

    if (!prereqPassed) {
      return {
        flagKey,
        value: flag.defaultValue,
        reason: 'PREREQUISITE_NOT_MET',
        configVersion: flag.configVersion,
        bucket: null,
        trace: {
          flagFound: true,
          archived: false,
          enabled: true,
          prerequisiteChecked: prerequisiteTrace
        }
      };
    }
  }

  // Targeting evaluation
  let targetingTrace: EvaluationTrace['targetingEvaluated'];
  if (flag.targetingRules && flag.targetingRules.rules.length > 0) {
    const targetingResult = evaluateTargeting(flag.targetingRules, context, resolvedGroups);
    targetingTrace = {
      operator: flag.targetingRules.operator,
      matched: targetingResult.matched,
      ruleResults: targetingResult.ruleResults
    };

    if (!targetingResult.matched) {
      return {
        flagKey,
        value: flag.defaultValue,
        reason: 'TARGETING_NO_MATCH',
        configVersion: flag.configVersion,
        bucket: null,
        trace: {
          flagFound: true,
          archived: false,
          enabled: true,
          ...(prerequisiteTrace ? { prerequisiteChecked: prerequisiteTrace } : {}),
          targetingEvaluated: targetingTrace
        }
      };
    }
  }

  // Percentage rollout evaluation
  const threshold = Math.round(flag.rolloutPercentage * 100);
  if (threshold <= 0) {
    return {
      flagKey,
      value: flag.defaultValue,
      reason: 'ROLLOUT_EXCLUDED',
      configVersion: flag.configVersion,
      bucket: null,
      trace: {
        flagFound: true,
        archived: false,
        enabled: true,
        ...(prerequisiteTrace ? { prerequisiteChecked: prerequisiteTrace } : {}),
        ...(targetingTrace ? { targetingEvaluated: targetingTrace } : {}),
        rollout: {
          percentage: flag.rolloutPercentage,
          bucket: null,
          threshold,
          included: false
        }
      }
    };
  }

  if (threshold >= 10000) {
    return {
      flagKey,
      value: flag.enabledValue,
      reason: targetingTrace ? 'TARGETING_MATCH_AND_ROLLOUT_INCLUDED' : 'ROLLOUT_INCLUDED',
      configVersion: flag.configVersion,
      bucket: null,
      trace: {
        flagFound: true,
        archived: false,
        enabled: true,
        ...(prerequisiteTrace ? { prerequisiteChecked: prerequisiteTrace } : {}),
        ...(targetingTrace ? { targetingEvaluated: targetingTrace } : {}),
        rollout: {
          percentage: flag.rolloutPercentage,
          bucket: null,
          threshold,
          included: true
        }
      }
    };
  }

  const userId = context.userId?.trim();
  if (!userId) {
    return {
      flagKey,
      value: flag.defaultValue,
      reason: 'MISSING_USER_CONTEXT',
      configVersion: flag.configVersion,
      bucket: null,
      trace: {
        flagFound: true,
        archived: false,
        enabled: true,
        ...(prerequisiteTrace ? { prerequisiteChecked: prerequisiteTrace } : {}),
        ...(targetingTrace ? { targetingEvaluated: targetingTrace } : {}),
        rollout: {
          percentage: flag.rolloutPercentage,
          bucket: null,
          threshold,
          included: false
        }
      }
    };
  }

  const bucket = computeDeterministicBucket(flag.flagKey, flag.rolloutSalt, userId);
  const included = bucket < threshold;

  return {
    flagKey,
    value: included ? flag.enabledValue : flag.defaultValue,
    reason: included
      ? targetingTrace
        ? 'TARGETING_MATCH_AND_ROLLOUT_INCLUDED'
        : 'ROLLOUT_INCLUDED'
      : 'ROLLOUT_EXCLUDED',
    configVersion: flag.configVersion,
    bucket,
    trace: {
      flagFound: true,
      archived: false,
      enabled: true,
      ...(prerequisiteTrace ? { prerequisiteChecked: prerequisiteTrace } : {}),
      ...(targetingTrace ? { targetingEvaluated: targetingTrace } : {}),
      rollout: {
        percentage: flag.rolloutPercentage,
        bucket,
        threshold,
        included
      }
    }
  };
}
