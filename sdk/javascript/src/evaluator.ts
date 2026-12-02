import { sha256Hex } from './sha256';
import {
  EvaluationContext,
  EvaluationDetails,
  SnapshotFlag,
  TargetingConfig,
  TargetingRule
} from './types';

export function computeDeterministicBucket(
  flagKey: string,
  rolloutSalt: string,
  userId: string
): number {
  const hashHex = sha256Hex(`${flagKey}:${rolloutSalt}:${userId}`);
  const unsignedInt32 = parseInt(hashHex.slice(0, 8), 16) >>> 0;
  return unsignedInt32 % 10000;
}

function isMissing(value: unknown): boolean {
  return value === undefined || value === null;
}

function evaluateRule(
  rule: TargetingRule,
  context: EvaluationContext,
  groups: Set<string>
): boolean {
  const attributes = context.attributes ?? {};
  const actual =
    rule.operator === 'IN_GROUP'
      ? groups
      : rule.attribute === 'userId'
        ? context.userId
        : attributes[rule.attribute];

  switch (rule.operator) {
    case 'EQUALS':
      return !isMissing(actual) && actual === rule.value;
    case 'NOT_EQUALS':
      return !isMissing(actual) && actual !== rule.value;
    case 'IN':
      return (
        !isMissing(actual) &&
        Array.isArray(rule.value) &&
        rule.value.includes(actual as string | number | boolean)
      );
    case 'NOT_IN':
      return (
        !isMissing(actual) &&
        Array.isArray(rule.value) &&
        !rule.value.includes(actual as string | number | boolean)
      );
    case 'CONTAINS':
      if (typeof actual === 'string' && typeof rule.value === 'string') {
        return actual.includes(rule.value);
      }
      if (Array.isArray(actual)) {
        return actual.includes(rule.value);
      }
      return false;
    case 'GREATER_THAN':
      return (
        typeof actual === 'number' &&
        Number.isFinite(actual) &&
        typeof rule.value === 'number' &&
        actual > rule.value
      );
    case 'LESS_THAN':
      return (
        typeof actual === 'number' &&
        Number.isFinite(actual) &&
        typeof rule.value === 'number' &&
        actual < rule.value
      );
    case 'IN_GROUP':
      return typeof rule.value === 'string' && groups.has(rule.value);
  }
}

function evaluateTargeting(
  targeting: TargetingConfig,
  context: EvaluationContext,
  groups: Set<string>
): boolean {
  if (targeting.operator === 'OR') {
    return targeting.rules.some((rule) => evaluateRule(rule, context, groups));
  }
  return targeting.rules.every((rule) => evaluateRule(rule, context, groups));
}

export function evaluateLocalFlag(params: {
  flagKey: string;
  flagsByKey: Map<string, SnapshotFlag>;
  flagsById: Map<number, SnapshotFlag>;
  context: EvaluationContext;
  fallbackValue: unknown;
  visitedIds?: Set<number>;
}): EvaluationDetails {
  const {
    flagKey,
    flagsByKey,
    flagsById,
    context,
    fallbackValue,
    visitedIds = new Set<number>()
  } = params;

  const flag = flagsByKey.get(flagKey);
  if (!flag) {
    return {
      flagKey,
      value: fallbackValue,
      reason: 'FLAG_NOT_FOUND',
      configVersion: 0
    };
  }

  if (!flag.isEnabled) {
    return {
      flagKey,
      value: flag.defaultValue,
      reason: 'FLAG_DISABLED',
      configVersion: flag.configVersion
    };
  }

  if (flag.prerequisiteFlagId !== null) {
    const prereq = flagsById.get(flag.prerequisiteFlagId);
    if (!prereq || visitedIds.has(prereq.id)) {
      return {
        flagKey,
        value: flag.defaultValue,
        reason: 'PREREQUISITE_NOT_MET',
        configVersion: flag.configVersion
      };
    }

    const nextVisited = new Set(visitedIds);
    nextVisited.add(flag.id);
    const prereqResult = evaluateLocalFlag({
      flagKey: prereq.flagKey,
      flagsByKey,
      flagsById,
      context,
      fallbackValue: prereq.defaultValue,
      visitedIds: nextVisited
    });

    if (JSON.stringify(prereqResult.value) !== JSON.stringify(prereq.enabledValue)) {
      return {
        flagKey,
        value: flag.defaultValue,
        reason: 'PREREQUISITE_NOT_MET',
        configVersion: flag.configVersion
      };
    }
  }

  const groups = new Set<string>(context.groupKeys ?? []);
  const hasTargeting = Boolean(flag.targetingRules && flag.targetingRules.rules.length > 0);
  if (hasTargeting && !evaluateTargeting(flag.targetingRules!, context, groups)) {
    return {
      flagKey,
      value: flag.defaultValue,
      reason: 'TARGETING_NO_MATCH',
      configVersion: flag.configVersion
    };
  }

  const threshold = Math.round(flag.rolloutPercentage * 100);
  if (threshold <= 0) {
    return {
      flagKey,
      value: flag.defaultValue,
      reason: 'ROLLOUT_EXCLUDED',
      configVersion: flag.configVersion
    };
  }

  if (threshold >= 10000) {
    return {
      flagKey,
      value: flag.enabledValue,
      reason: hasTargeting ? 'TARGETING_MATCH_AND_ROLLOUT_INCLUDED' : 'ROLLOUT_INCLUDED',
      configVersion: flag.configVersion
    };
  }

  const userId = context.userId?.trim();
  if (!userId) {
    return {
      flagKey,
      value: flag.defaultValue,
      reason: 'MISSING_USER_CONTEXT',
      configVersion: flag.configVersion
    };
  }

  const bucket = computeDeterministicBucket(flag.flagKey, flag.rolloutSalt, userId);
  const included = bucket < threshold;

  return {
    flagKey,
    value: included ? flag.enabledValue : flag.defaultValue,
    reason: included
      ? hasTargeting
        ? 'TARGETING_MATCH_AND_ROLLOUT_INCLUDED'
        : 'ROLLOUT_INCLUDED'
      : 'ROLLOUT_EXCLUDED',
    configVersion: flag.configVersion
  };
}
