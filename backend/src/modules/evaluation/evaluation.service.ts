import crypto from 'node:crypto';
import { NotFoundError, UnauthorizedError } from '../../common/errors/app-error';
import { logger } from '../../common/logger';
import { FeatureFlagRecord } from '../flags/flags.types';
import { EvaluationContext, EvaluationResult, evaluateFlag } from './engine';
import {
  EvaluationRepository,
  FlagEvaluationHistoryRecord,
  ResolvedSdkKeyContext
} from './evaluation.repository';

export class EvaluationService {
  constructor(private readonly repo: EvaluationRepository) {}

  async authenticateSdkKey(rawKey: string): Promise<ResolvedSdkKeyContext> {
    const keyHash = crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
    const resolved = await this.repo.findActiveSdkKeyByHash(keyHash);
    if (!resolved) {
      throw new UnauthorizedError('Invalid, inactive, or expired SDK key');
    }
    this.repo.touchSdkKeyLastUsed(resolved.sdkKeyId).catch((err) => {
      logger.warn({ err, sdkKeyId: resolved.sdkKeyId }, 'Failed to update SDK key last_used_at');
    });
    return resolved;
  }

  async getConfigSnapshot(sdkContext: ResolvedSdkKeyContext) {
    const meta = await this.repo.getEnvironmentMetadata(
      sdkContext.organizationId,
      sdkContext.environmentId
    );
    if (!meta) {
      throw new NotFoundError('Environment not found for SDK key');
    }

    const flags = await this.repo.listEnvironmentFlags(
      sdkContext.organizationId,
      sdkContext.environmentId
    );

    return {
      environmentKey: meta.environmentKey,
      projectKey: meta.projectKey,
      configVersion: meta.configVersion,
      generatedAt: new Date().toISOString(),
      flags: flags
        .filter((f) => f.archivedAt === null)
        .map((f) => ({
          id: f.id,
          flagKey: f.flagKey,
          flagType: f.flagType,
          defaultValue: f.defaultValue,
          enabledValue: f.enabledValue,
          isEnabled: f.isEnabled,
          rolloutPercentage: f.rolloutPercentage,
          rolloutSalt: f.rolloutSalt,
          targetingRules: f.targetingRules,
          prerequisiteFlagId: f.prerequisiteFlagId,
          configVersion: f.configVersion
        }))
    };
  }

  async evaluateForSdk(input: {
    sdkContext: ResolvedSdkKeyContext;
    flagKey: string;
    fallbackValue?: unknown;
    context: EvaluationContext;
  }): Promise<EvaluationResult> {
    const start = performance.now();
    const flags = await this.repo.listEnvironmentFlags(
      input.sdkContext.organizationId,
      input.sdkContext.environmentId
    );
    const { flagsByKey, flagsById } = this.indexFlags(flags);

    const { mergedContext, resolvedGroupKeys, applicationUserId } =
      await this.hydrateUserContext(
        input.sdkContext.organizationId,
        input.sdkContext.projectId,
        input.context
      );

    const result = evaluateFlag({
      flagKey: input.flagKey,
      flagsByKey,
      flagsById,
      context: mergedContext,
      resolvedGroupKeys,
      fallbackValue: input.fallbackValue ?? null
    });

    const flag = flagsByKey.get(input.flagKey);
    if (flag) {
      const latencyMs = Number((performance.now() - start).toFixed(3));
      this.repo
        .recordEvaluation({
          organizationId: input.sdkContext.organizationId,
          projectId: input.sdkContext.projectId,
          environmentId: input.sdkContext.environmentId,
          featureFlagId: flag.id,
          applicationUserId,
          externalUserId: mergedContext.userId ?? 'anonymous',
          evaluatedValue: result.value,
          reasonCode: result.reason,
          configVersion: result.configVersion,
          bucket: result.bucket,
          latencyMs
        })
        .catch((err) => {
          logger.warn({ err, flagKey: input.flagKey }, 'Failed to persist flag evaluation record');
        });
    }

    return result;
  }

  async evaluateBatchForSdk(input: {
    sdkContext: ResolvedSdkKeyContext;
    flags: Array<{ flagKey: string; fallbackValue?: unknown }>;
    context: EvaluationContext;
  }): Promise<EvaluationResult[]> {
    const start = performance.now();
    const envFlags = await this.repo.listEnvironmentFlags(
      input.sdkContext.organizationId,
      input.sdkContext.environmentId
    );
    const { flagsByKey, flagsById } = this.indexFlags(envFlags);

    const { mergedContext, resolvedGroupKeys, applicationUserId } =
      await this.hydrateUserContext(
        input.sdkContext.organizationId,
        input.sdkContext.projectId,
        input.context
      );

    const results: EvaluationResult[] = [];
    for (const item of input.flags) {
      const result = evaluateFlag({
        flagKey: item.flagKey,
        flagsByKey,
        flagsById,
        context: mergedContext,
        resolvedGroupKeys,
        fallbackValue: item.fallbackValue ?? null
      });
      results.push(result);

      const flag = flagsByKey.get(item.flagKey);
      if (flag) {
        const latencyMs = Number((performance.now() - start).toFixed(3));
        this.repo
          .recordEvaluation({
            organizationId: input.sdkContext.organizationId,
            projectId: input.sdkContext.projectId,
            environmentId: input.sdkContext.environmentId,
            featureFlagId: flag.id,
            applicationUserId,
            externalUserId: mergedContext.userId ?? 'anonymous',
            evaluatedValue: result.value,
            reasonCode: result.reason,
            configVersion: result.configVersion,
            bucket: result.bucket,
            latencyMs
          })
          .catch((err) => {
            logger.warn({ err, flagKey: item.flagKey }, 'Failed to persist batch evaluation');
          });
      }
    }
    return results;
  }

  async debugEvaluateFlag(input: {
    organizationId: number;
    flagId: number;
    context: EvaluationContext;
    fallbackValue?: unknown;
    dryRun: boolean;
  }): Promise<EvaluationResult> {
    const start = performance.now();
    const flag = await this.repo.findFlagById(input.organizationId, input.flagId);
    if (!flag) {
      throw new NotFoundError('Feature flag not found');
    }

    const envFlags = await this.repo.listEnvironmentFlags(
      input.organizationId,
      flag.environmentId
    );
    const { flagsByKey, flagsById } = this.indexFlags(envFlags);

    const { mergedContext, resolvedGroupKeys, applicationUserId } =
      await this.hydrateUserContext(input.organizationId, flag.projectId, input.context);

    const result = evaluateFlag({
      flagKey: flag.flagKey,
      flagsByKey,
      flagsById,
      context: mergedContext,
      resolvedGroupKeys,
      fallbackValue: input.fallbackValue ?? flag.defaultValue
    });

    if (!input.dryRun) {
      const latencyMs = Number((performance.now() - start).toFixed(3));
      await this.repo.recordEvaluation({
        organizationId: input.organizationId,
        projectId: flag.projectId,
        environmentId: flag.environmentId,
        featureFlagId: flag.id,
        applicationUserId,
        externalUserId: mergedContext.userId ?? 'anonymous',
        evaluatedValue: result.value,
        reasonCode: result.reason,
        configVersion: result.configVersion,
        bucket: result.bucket,
        latencyMs
      });
    }

    return result;
  }

  async listEvaluations(
    organizationId: number,
    flagId: number,
    limit = 50
  ): Promise<FlagEvaluationHistoryRecord[]> {
    const flag = await this.repo.findFlagById(organizationId, flagId);
    if (!flag) {
      throw new NotFoundError('Feature flag not found');
    }
    return this.repo.listFlagEvaluations(organizationId, flagId, limit);
  }

  private indexFlags(flags: FeatureFlagRecord[]): {
    flagsByKey: Map<string, FeatureFlagRecord>;
    flagsById: Map<number, FeatureFlagRecord>;
  } {
    const flagsByKey = new Map<string, FeatureFlagRecord>();
    const flagsById = new Map<number, FeatureFlagRecord>();
    for (const f of flags) {
      flagsByKey.set(f.flagKey, f);
      flagsById.set(f.id, f);
    }
    return { flagsByKey, flagsById };
  }

  private async hydrateUserContext(
    organizationId: number,
    projectId: number,
    context: EvaluationContext
  ): Promise<{
    mergedContext: EvaluationContext;
    resolvedGroupKeys: Set<string>;
    applicationUserId: number | null;
  }> {
    const resolvedGroupKeys = new Set<string>(context.groupKeys ?? []);
    if (!context.userId) {
      return { mergedContext: context, resolvedGroupKeys, applicationUserId: null };
    }

    const stored = await this.repo.resolveStoredUserContext(
      organizationId,
      projectId,
      context.userId
    );
    if (!stored) {
      return { mergedContext: context, resolvedGroupKeys, applicationUserId: null };
    }

    for (const g of stored.groupKeys) {
      resolvedGroupKeys.add(g);
    }

    return {
      mergedContext: {
        userId: context.userId,
        attributes: {
          ...stored.attributes,
          ...(context.attributes ?? {})
        },
        groupKeys: Array.from(resolvedGroupKeys)
      },
      resolvedGroupKeys,
      applicationUserId: stored.applicationUserId
    };
  }
}
