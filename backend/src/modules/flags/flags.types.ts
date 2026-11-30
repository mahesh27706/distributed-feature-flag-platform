import { z } from 'zod';

export const FLAG_TYPES = ['BOOLEAN', 'STRING', 'NUMBER', 'JSON'] as const;
export type FlagType = (typeof FLAG_TYPES)[number];

export const TARGETING_OPERATORS = [
  'EQUALS',
  'NOT_EQUALS',
  'IN',
  'NOT_IN',
  'CONTAINS',
  'GREATER_THAN',
  'LESS_THAN',
  'IN_GROUP'
] as const;
export type TargetingOperator = (typeof TARGETING_OPERATORS)[number];

const scalarSchema = z.union([z.string(), z.number().finite(), z.boolean()]);

export const targetingRuleSchema = z
  .object({
    attribute: z.string().min(1).max(100),
    operator: z.enum(TARGETING_OPERATORS),
    value: z.union([scalarSchema, z.array(scalarSchema).min(1).max(500)])
  })
  .superRefine((rule, ctx) => {
    if (rule.operator === 'IN' || rule.operator === 'NOT_IN') {
      if (!Array.isArray(rule.value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['value'],
          message: `Operator ${rule.operator} requires a non-empty array value`
        });
      }
    } else if (rule.operator === 'GREATER_THAN' || rule.operator === 'LESS_THAN') {
      if (typeof rule.value !== 'number') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['value'],
          message: `Operator ${rule.operator} requires a numeric value`
        });
      }
    } else if (rule.operator === 'IN_GROUP') {
      if (typeof rule.value !== 'string' || rule.value.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['value'],
          message: 'Operator IN_GROUP requires a groupKey string value'
        });
      }
    } else if (Array.isArray(rule.value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['value'],
        message: `Operator ${rule.operator} requires a scalar value`
      });
    }
  });

export const targetingConfigSchema = z.object({
  operator: z.enum(['AND', 'OR']).default('AND'),
  rules: z.array(targetingRuleSchema).min(1).max(50)
});

export type TargetingRule = z.infer<typeof targetingRuleSchema>;
export type TargetingConfig = z.infer<typeof targetingConfigSchema>;

export interface FeatureFlagRecord {
  id: number;
  organizationId: number;
  projectId: number;
  environmentId: number;
  flagKey: string;
  name: string;
  description: string | null;
  flagType: FlagType;
  defaultValue: unknown;
  enabledValue: unknown;
  isEnabled: boolean;
  rolloutPercentage: number;
  rolloutSalt: string;
  targetingRules: TargetingConfig | null;
  prerequisiteFlagId: number | null;
  isPermanent: boolean;
  staleAfterDays: number;
  isStale: boolean;
  configVersion: number;
  archivedAt: string | null;
  createdBy: number | null;
  updatedBy: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface FlagRolloutRecord {
  id: number;
  organizationId: number;
  environmentId: number;
  featureFlagId: number;
  configVersion: number;
  previousEnabled: boolean;
  newEnabled: boolean;
  previousPercentage: number;
  newPercentage: number;
  previousTargeting: TargetingConfig | null;
  newTargeting: TargetingConfig | null;
  changeReason: string | null;
  changedBy: number | null;
  createdAt: string;
}

export interface PromotionDiffItem {
  flagKey: string;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'CONFLICT';
  conflictReason?: string;
  source: {
    flagType: FlagType;
    isEnabled: boolean;
    rolloutPercentage: number;
    defaultValue: unknown;
    enabledValue: unknown;
    targetingRules: TargetingConfig | null;
  };
  target: {
    flagType: FlagType;
    isEnabled: boolean;
    rolloutPercentage: number;
    defaultValue: unknown;
    enabledValue: unknown;
    targetingRules: TargetingConfig | null;
  } | null;
}
