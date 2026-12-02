import { NotFoundError } from '../../common/errors/app-error';
import { EvaluationRepository, FlagEvaluationHistoryRecord } from '../evaluation/evaluation.repository';
import { FlagsRepository } from '../flags/flags.repository';
import { FlagsService } from '../flags/flags.service';
import { FeatureFlagRecord } from '../flags/flags.types';

export type HealthStatus = 'HEALTHY' | 'WARNING' | 'CRITICAL';
export type RolloutRecommendation = 'KEEP_ROLLOUT' | 'PAUSE_ROLLOUT' | 'ROLLBACK_RECOMMENDED';

export interface GuardrailPolicy {
  minSampleSize: number;
  maxErrorRate: number;
  maxP95LatencyMs: number;
}

export const DEFAULT_GUARDRAIL_POLICY: GuardrailPolicy = {
  minSampleSize: 20,
  maxErrorRate: 0.05,
  maxP95LatencyMs: 50
};

export interface RolloutHealthReport {
  flagId: number;
  flagKey: string;
  configVersion: number;
  isEnabled: boolean;
  rolloutPercentage: number;
  status: HealthStatus;
  recommendation: RolloutRecommendation;
  reasons: string[];
  metrics: {
    sampleSize: number;
    errorFallbackCount: number;
    errorRate: number;
    p95LatencyMs: number | null;
  };
  policy: GuardrailPolicy;
}

function computeP95(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Number(sorted[idx].toFixed(3));
}

/**
 * Pure guardrail evaluation function with explicit sample-size safeguards.
 */
export function evaluateRolloutHealth(
  flag: FeatureFlagRecord,
  evaluations: FlagEvaluationHistoryRecord[],
  policy: GuardrailPolicy = DEFAULT_GUARDRAIL_POLICY
): RolloutHealthReport {
  const sampleSize = evaluations.length;
  const errorFallbackCount = evaluations.filter(
    (e) => e.reasonCode === 'ERROR_FALLBACK' || e.reasonCode === 'MISSING_USER_CONTEXT'
  ).length;
  const errorRate = sampleSize > 0 ? Number((errorFallbackCount / sampleSize).toFixed(4)) : 0;

  const latencies = evaluations
    .map((e) => e.latencyMs)
    .filter((l): l is number => typeof l === 'number' && Number.isFinite(l));
  const p95LatencyMs = computeP95(latencies);

  const reasons: string[] = [];
  let status: HealthStatus = 'HEALTHY';
  let recommendation: RolloutRecommendation = 'KEEP_ROLLOUT';

  if (sampleSize < policy.minSampleSize) {
    reasons.push(
      `Sample size (${sampleSize}) is below minimum threshold (${policy.minSampleSize}) for automated rollback.`
    );
  } else {
    if (errorRate > policy.maxErrorRate) {
      status = 'CRITICAL';
      recommendation = 'ROLLBACK_RECOMMENDED';
      reasons.push(
        `Error/fallback rate ${(errorRate * 100).toFixed(1)}% exceeds max ${(policy.maxErrorRate * 100).toFixed(1)}%.`
      );
    } else if (errorRate > policy.maxErrorRate * 0.5) {
      status = 'WARNING';
      recommendation = 'PAUSE_ROLLOUT';
      reasons.push(
        `Elevated error/fallback rate ${(errorRate * 100).toFixed(1)}% approaching threshold.`
      );
    }

    if (p95LatencyMs !== null && p95LatencyMs > policy.maxP95LatencyMs) {
      if (status !== 'CRITICAL') {
        status = 'WARNING';
        recommendation = 'PAUSE_ROLLOUT';
      }
      reasons.push(
        `p95 evaluation latency ${p95LatencyMs} ms exceeds ${policy.maxP95LatencyMs} ms guardrail.`
      );
    }
  }

  if (reasons.length === 0) {
    reasons.push('All evaluation error and latency SLIs are within healthy thresholds.');
  }

  return {
    flagId: flag.id,
    flagKey: flag.flagKey,
    configVersion: flag.configVersion,
    isEnabled: flag.isEnabled,
    rolloutPercentage: flag.rolloutPercentage,
    status,
    recommendation,
    reasons,
    metrics: {
      sampleSize,
      errorFallbackCount,
      errorRate,
      p95LatencyMs
    },
    policy
  };
}

export class GuardrailsService {
  constructor(
    private readonly flagsRepo: FlagsRepository,
    private readonly evalRepo: EvaluationRepository,
    private readonly flagsService: FlagsService
  ) {}

  async getFlagHealth(
    organizationId: number,
    flagId: number,
    policyOverrides: Partial<GuardrailPolicy> = {}
  ): Promise<RolloutHealthReport> {
    const flag = await this.flagsRepo.findFlagById(organizationId, flagId);
    if (!flag) {
      throw new NotFoundError('Feature flag not found');
    }

    const evaluations = await this.evalRepo.listFlagEvaluations(organizationId, flagId, 200);
    const policy: GuardrailPolicy = {
      ...DEFAULT_GUARDRAIL_POLICY,
      ...policyOverrides
    };

    return evaluateRolloutHealth(flag, evaluations, policy);
  }

  async rollbackFlag(input: {
    organizationId: number;
    flagId: number;
    actorUserId: number;
    reason: string;
    autoEvaluate: boolean;
    policyOverrides?: Partial<GuardrailPolicy>;
  }): Promise<{
    executed: boolean;
    outcome: 'ROLLED_BACK_TO_PREVIOUS' | 'DISABLED_KILL_SWITCH' | 'NO_ACTION_SAFEGUARD';
    health: RolloutHealthReport;
    flag: FeatureFlagRecord;
  }> {
    const health = await this.getFlagHealth(
      input.organizationId,
      input.flagId,
      input.policyOverrides
    );

    const currentFlag = (await this.flagsRepo.findFlagById(input.organizationId, input.flagId))!;

    if (input.autoEvaluate && health.recommendation !== 'ROLLBACK_RECOMMENDED') {
      return {
        executed: false,
        outcome: 'NO_ACTION_SAFEGUARD',
        health,
        flag: currentFlag
      };
    }

    const rollouts = await this.flagsRepo.listRollouts(input.organizationId, input.flagId);
    const latest = rollouts[0];

    if (latest && (latest.previousEnabled !== currentFlag.isEnabled || latest.previousPercentage !== currentFlag.rolloutPercentage)) {
      const updated = await this.flagsService.updateFlag({
        organizationId: input.organizationId,
        flagId: input.flagId,
        isEnabled: latest.previousEnabled,
        rolloutPercentage: latest.previousPercentage,
        targetingRules: latest.previousTargeting,
        changeReason: `Rollback: ${input.reason}`,
        actorUserId: input.actorUserId
      });

      return {
        executed: true,
        outcome: 'ROLLED_BACK_TO_PREVIOUS',
        health,
        flag: updated
      };
    }

    const disabled = await this.flagsService.updateFlag({
      organizationId: input.organizationId,
      flagId: input.flagId,
      isEnabled: false,
      changeReason: `Rollback safe-disable: ${input.reason}`,
      actorUserId: input.actorUserId
    });

    return {
      executed: true,
      outcome: 'DISABLED_KILL_SWITCH',
      health,
      flag: disabled
    };
  }
}
