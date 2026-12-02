import {
  BadRequestError,
  ConflictError,
  NotFoundError
} from '../../common/errors/app-error';
import { FlagsRepository } from './flags.repository';
import {
  FeatureFlagRecord,
  FlagRolloutRecord,
  FlagType,
  PromotionDiffItem,
  TargetingConfig
} from './flags.types';

function assertTypedValue(flagType: FlagType, value: unknown, fieldName: string): void {
  switch (flagType) {
    case 'BOOLEAN':
      if (typeof value !== 'boolean') {
        throw new BadRequestError(`${fieldName} must be a boolean for BOOLEAN flags`);
      }
      return;
    case 'STRING':
      if (typeof value !== 'string') {
        throw new BadRequestError(`${fieldName} must be a string for STRING flags`);
      }
      return;
    case 'NUMBER':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new BadRequestError(`${fieldName} must be a finite number for NUMBER flags`);
      }
      return;
    case 'JSON':
      if (value === undefined) {
        throw new BadRequestError(`${fieldName} must be valid JSON for JSON flags`);
      }
      return;
  }
}

function stableJson(value: unknown): string {
  return JSON.stringify(value ?? null);
}

export type EnvironmentConfigChangedHook = (
  organizationId: number,
  environmentId: number,
  configVersion?: number
) => Promise<void> | void;

export class FlagsService {
  constructor(
    private readonly repo: FlagsRepository,
    private readonly onEnvironmentConfigChanged?: EnvironmentConfigChangedHook
  ) {}

  async listFlags(
    organizationId: number,
    environmentId: number,
    includeArchived = false
  ): Promise<FeatureFlagRecord[]> {
    const env = await this.repo.findEnvironment(organizationId, environmentId);
    if (!env) {
      throw new NotFoundError('Environment not found');
    }
    return this.repo.listFlagsByEnvironment(organizationId, environmentId, includeArchived);
  }

  async getFlag(organizationId: number, flagId: number): Promise<FeatureFlagRecord> {
    const flag = await this.repo.findFlagById(organizationId, flagId);
    if (!flag) {
      throw new NotFoundError('Feature flag not found');
    }
    return flag;
  }

  async createFlag(input: {
    organizationId: number;
    environmentId: number;
    flagKey: string;
    name: string;
    description?: string | null;
    flagType: FlagType;
    defaultValue: unknown;
    enabledValue: unknown;
    isEnabled?: boolean;
    rolloutPercentage?: number;
    rolloutSalt?: string;
    targetingRules?: TargetingConfig | null;
    prerequisiteFlagId?: number | null;
    isPermanent?: boolean;
    staleAfterDays?: number;
    changeReason?: string | null;
    actorUserId: number;
  }): Promise<FeatureFlagRecord> {
    const env = await this.repo.findEnvironment(input.organizationId, input.environmentId);
    if (!env) {
      throw new NotFoundError('Environment not found');
    }

    const flagKey = input.flagKey.trim();
    const existing = await this.repo.findFlagByKey(
      input.organizationId,
      input.environmentId,
      flagKey
    );
    if (existing) {
      throw new ConflictError(`Flag key "${flagKey}" already exists in this environment`);
    }

    assertTypedValue(input.flagType, input.defaultValue, 'defaultValue');
    assertTypedValue(input.flagType, input.enabledValue, 'enabledValue');

    if (input.prerequisiteFlagId != null) {
      await this.validatePrerequisite(
        input.organizationId,
        input.environmentId,
        null,
        input.prerequisiteFlagId
      );
    }

    const created = await this.repo.createFlag({
      organizationId: input.organizationId,
      projectId: env.projectId,
      environmentId: env.id,
      flagKey,
      name: input.name.trim(),
      description: input.description?.trim() ?? null,
      flagType: input.flagType,
      defaultValue: input.defaultValue,
      enabledValue: input.enabledValue,
      isEnabled: input.isEnabled ?? false,
      rolloutPercentage: input.rolloutPercentage ?? 0,
      rolloutSalt: input.rolloutSalt ?? 'v1',
      targetingRules: input.targetingRules ?? null,
      prerequisiteFlagId: input.prerequisiteFlagId ?? null,
      isPermanent: input.isPermanent ?? false,
      staleAfterDays: input.staleAfterDays ?? 30,
      changeReason: input.changeReason?.trim() ?? null,
      actorUserId: input.actorUserId
    });
    await this.notifyConfigChanged(input.organizationId, env.id, env.configVersion + 1);
    return created;
  }

  async updateFlag(input: {
    organizationId: number;
    flagId: number;
    name?: string;
    description?: string | null;
    defaultValue?: unknown;
    enabledValue?: unknown;
    isEnabled?: boolean;
    rolloutPercentage?: number;
    targetingRules?: TargetingConfig | null;
    prerequisiteFlagId?: number | null;
    isPermanent?: boolean;
    staleAfterDays?: number;
    changeReason?: string | null;
    actorUserId: number;
  }): Promise<FeatureFlagRecord> {
    const current = await this.getFlag(input.organizationId, input.flagId);
    if (current.archivedAt !== null) {
      throw new ConflictError('Cannot update an archived feature flag');
    }

    if (input.defaultValue !== undefined) {
      assertTypedValue(current.flagType, input.defaultValue, 'defaultValue');
    }
    if (input.enabledValue !== undefined) {
      assertTypedValue(current.flagType, input.enabledValue, 'enabledValue');
    }

    if (input.prerequisiteFlagId !== undefined && input.prerequisiteFlagId !== null) {
      await this.validatePrerequisite(
        input.organizationId,
        current.environmentId,
        current.id,
        input.prerequisiteFlagId
      );
    }

    const env = await this.repo.findEnvironment(input.organizationId, current.environmentId);
    const disablingInProduction =
      Boolean(env?.isProduction) && current.isEnabled === true && input.isEnabled === false;

    if (disablingInProduction && (!input.changeReason || input.changeReason.trim().length < 3)) {
      throw new BadRequestError(
        'A changeReason (at least 3 characters) is required when disabling a flag in a production environment'
      );
    }

    const updated = await this.repo.updateFlag({
      ...input,
      name: input.name?.trim(),
      description:
        input.description === undefined ? undefined : input.description?.trim() ?? null,
      changeReason: input.changeReason?.trim() ?? null,
      auditAction: disablingInProduction ? 'FLAG_KILL_SWITCH_TRIGGERED' : 'FLAG_UPDATED'
    });

    if (!updated) {
      throw new NotFoundError('Feature flag not found');
    }
    await this.notifyConfigChanged(
      input.organizationId,
      updated.environmentId,
      (env?.configVersion ?? updated.configVersion) + 1
    );
    return updated;
  }

  async toggleFlag(input: {
    organizationId: number;
    flagId: number;
    isEnabled: boolean;
    changeReason?: string | null;
    actorUserId: number;
  }): Promise<FeatureFlagRecord> {
    return this.updateFlag({
      organizationId: input.organizationId,
      flagId: input.flagId,
      isEnabled: input.isEnabled,
      changeReason: input.changeReason,
      actorUserId: input.actorUserId
    });
  }

  async archiveFlag(input: {
    organizationId: number;
    flagId: number;
    changeReason?: string | null;
    actorUserId: number;
  }): Promise<FeatureFlagRecord> {
    const current = await this.getFlag(input.organizationId, input.flagId);
    const env = await this.repo.findEnvironment(input.organizationId, current.environmentId);
    if (env?.isProduction && (!input.changeReason || input.changeReason.trim().length < 3)) {
      throw new BadRequestError(
        'A changeReason (at least 3 characters) is required when archiving a flag in a production environment'
      );
    }

    const archived = await this.repo.archiveFlag(input);
    if (!archived) {
      throw new NotFoundError('Feature flag not found');
    }
    await this.notifyConfigChanged(
      input.organizationId,
      archived.environmentId,
      (env?.configVersion ?? archived.configVersion) + 1
    );
    return archived;
  }

  async listRollouts(organizationId: number, flagId: number): Promise<FlagRolloutRecord[]> {
    await this.getFlag(organizationId, flagId);
    return this.repo.listRollouts(organizationId, flagId);
  }

  async previewPromotion(input: {
    organizationId: number;
    projectId: number;
    sourceEnvironmentId: number;
    targetEnvironmentId: number;
    flagKeys?: string[];
  }): Promise<{
    sourceEnvironmentId: number;
    targetEnvironmentId: number;
    diffs: PromotionDiffItem[];
  }> {
    if (input.sourceEnvironmentId === input.targetEnvironmentId) {
      throw new BadRequestError('Source and target environments must be different');
    }

    const sourceEnv = await this.repo.findEnvironment(
      input.organizationId,
      input.sourceEnvironmentId
    );
    const targetEnv = await this.repo.findEnvironment(
      input.organizationId,
      input.targetEnvironmentId
    );

    if (
      !sourceEnv ||
      !targetEnv ||
      sourceEnv.projectId !== input.projectId ||
      targetEnv.projectId !== input.projectId
    ) {
      throw new NotFoundError('Source or target environment not found in this project');
    }

    const sourceFlagsAll = await this.repo.listFlagsByEnvironment(
      input.organizationId,
      sourceEnv.id,
      false
    );
    const targetFlagsAll = await this.repo.listFlagsByEnvironment(
      input.organizationId,
      targetEnv.id,
      false
    );

    const keyFilter = input.flagKeys ? new Set(input.flagKeys) : null;
    const sourceFlags = keyFilter
      ? sourceFlagsAll.filter((f) => keyFilter.has(f.flagKey))
      : sourceFlagsAll;

    const targetByKey = new Map(targetFlagsAll.map((f) => [f.flagKey, f]));
    const diffs: PromotionDiffItem[] = [];

    for (const src of sourceFlags) {
      const tgt = targetByKey.get(src.flagKey) ?? null;
      const srcSnap = {
        flagType: src.flagType,
        isEnabled: src.isEnabled,
        rolloutPercentage: src.rolloutPercentage,
        defaultValue: src.defaultValue,
        enabledValue: src.enabledValue,
        targetingRules: src.targetingRules
      };

      if (!tgt) {
        diffs.push({
          flagKey: src.flagKey,
          action: 'CREATE',
          source: srcSnap,
          target: null
        });
        continue;
      }

      const tgtSnap = {
        flagType: tgt.flagType,
        isEnabled: tgt.isEnabled,
        rolloutPercentage: tgt.rolloutPercentage,
        defaultValue: tgt.defaultValue,
        enabledValue: tgt.enabledValue,
        targetingRules: tgt.targetingRules
      };

      if (src.flagType !== tgt.flagType) {
        diffs.push({
          flagKey: src.flagKey,
          action: 'CONFLICT',
          conflictReason: `Type mismatch (${src.flagType} vs ${tgt.flagType})`,
          source: srcSnap,
          target: tgtSnap
        });
        continue;
      }

      const changed =
        src.isEnabled !== tgt.isEnabled ||
        src.rolloutPercentage !== tgt.rolloutPercentage ||
        stableJson(src.defaultValue) !== stableJson(tgt.defaultValue) ||
        stableJson(src.enabledValue) !== stableJson(tgt.enabledValue) ||
        stableJson(src.targetingRules) !== stableJson(tgt.targetingRules);

      diffs.push({
        flagKey: src.flagKey,
        action: changed ? 'UPDATE' : 'UNCHANGED',
        source: srcSnap,
        target: tgtSnap
      });
    }

    return {
      sourceEnvironmentId: sourceEnv.id,
      targetEnvironmentId: targetEnv.id,
      diffs
    };
  }

  async applyPromotion(input: {
    organizationId: number;
    projectId: number;
    sourceEnvironmentId: number;
    targetEnvironmentId: number;
    flagKeys?: string[];
    changeReason: string;
    actorUserId: number;
  }): Promise<{ createdCount: number; updatedCount: number; skippedCount: number }> {
    const preview = await this.previewPromotion(input);
    const conflicts = preview.diffs.filter((d) => d.action === 'CONFLICT');
    if (conflicts.length > 0) {
      throw new ConflictError(
        `Cannot promote flags with type conflicts: ${conflicts.map((c) => c.flagKey).join(', ')}`
      );
    }

    const sourceFlags = await this.repo.listFlagsByEnvironment(
      input.organizationId,
      input.sourceEnvironmentId,
      false
    );
    const sourceByKey = new Map(sourceFlags.map((f) => [f.flagKey, f]));

    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const diff of preview.diffs) {
      if (diff.action === 'UNCHANGED') {
        skippedCount += 1;
        continue;
      }

      const src = sourceByKey.get(diff.flagKey)!;
      if (diff.action === 'CREATE') {
        await this.repo.createFlag({
          organizationId: input.organizationId,
          projectId: input.projectId,
          environmentId: input.targetEnvironmentId,
          flagKey: src.flagKey,
          name: src.name,
          description: src.description,
          flagType: src.flagType,
          defaultValue: src.defaultValue,
          enabledValue: src.enabledValue,
          isEnabled: src.isEnabled,
          rolloutPercentage: src.rolloutPercentage,
          rolloutSalt: src.rolloutSalt,
          targetingRules: src.targetingRules,
          prerequisiteFlagId: null,
          isPermanent: src.isPermanent,
          staleAfterDays: src.staleAfterDays,
          changeReason: input.changeReason,
          actorUserId: input.actorUserId
        });
        createdCount += 1;
      } else if (diff.action === 'UPDATE') {
        const tgt = await this.repo.findFlagByKey(
          input.organizationId,
          input.targetEnvironmentId,
          src.flagKey
        );
        if (tgt) {
          await this.repo.updateFlag({
            organizationId: input.organizationId,
            flagId: tgt.id,
            name: src.name,
            description: src.description,
            defaultValue: src.defaultValue,
            enabledValue: src.enabledValue,
            isEnabled: src.isEnabled,
            rolloutPercentage: src.rolloutPercentage,
            targetingRules: src.targetingRules,
            isPermanent: src.isPermanent,
            staleAfterDays: src.staleAfterDays,
            changeReason: input.changeReason,
            actorUserId: input.actorUserId,
            auditAction: 'FLAG_PROMOTED'
          });
          updatedCount += 1;
        }
      }
    }

    if (createdCount + updatedCount > 0) {
      await this.notifyConfigChanged(input.organizationId, input.targetEnvironmentId);
    }

    return { createdCount, updatedCount, skippedCount };
  }

  private async notifyConfigChanged(
    organizationId: number,
    environmentId: number,
    configVersion?: number
  ): Promise<void> {
    if (this.onEnvironmentConfigChanged) {
      await this.onEnvironmentConfigChanged(organizationId, environmentId, configVersion);
    }
  }

  private async validatePrerequisite(
    organizationId: number,
    environmentId: number,
    selfFlagId: number | null,
    prerequisiteFlagId: number
  ): Promise<void> {
    if (selfFlagId !== null && prerequisiteFlagId === selfFlagId) {
      throw new BadRequestError('A flag cannot depend on itself as a prerequisite');
    }
    const prereq = await this.repo.findFlagById(organizationId, prerequisiteFlagId);
    if (!prereq || prereq.environmentId !== environmentId || prereq.archivedAt !== null) {
      throw new BadRequestError(
        'Prerequisite flag must be an active flag in the same organization and environment'
      );
    }
  }
}
