export type OrgRole = 'ADMIN' | 'DEVELOPER' | 'VIEWER';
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

export interface PlatformUser {
  id: number;
  email: string;
  fullName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface OrganizationSummary {
  id: number;
  name: string;
  slug: string;
  planTier: 'FREE' | 'PRO' | 'ENTERPRISE';
  role: OrgRole;
}

export interface EnvironmentItem {
  id: number;
  organizationId: number;
  projectId: number;
  name: string;
  envKey: string;
  isProduction: boolean;
  sortOrder: number;
  configVersion: number;
}

export interface ProjectItem {
  id: number;
  organizationId: number;
  name: string;
  projectKey: string;
  description: string | null;
  archivedAt: string | null;
  createdAt: string;
  environments: EnvironmentItem[];
}

export interface TargetingRule {
  attribute: string;
  operator: TargetingOperator;
  value: string | number | boolean | Array<string | number | boolean>;
}

export interface TargetingConfig {
  operator: 'AND' | 'OR';
  rules: TargetingRule[];
}

export interface FeatureFlagItem {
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
  createdAt: string;
  updatedAt: string;
}

export interface FlagRolloutItem {
  id: number;
  configVersion: number;
  previousEnabled: boolean;
  newEnabled: boolean;
  previousPercentage: number;
  newPercentage: number;
  changeReason: string | null;
  changedBy: number | null;
  createdAt: string;
}

export interface EvaluationTraceResult {
  flagKey: string;
  value: unknown;
  reason: string;
  configVersion: number;
  bucket: number | null;
  trace: {
    flagFound: boolean;
    archived: boolean;
    enabled: boolean;
    prerequisiteChecked?: {
      prerequisiteFlagId: number;
      prerequisiteFlagKey?: string;
      passed: boolean;
      reason: string;
    };
    targetingEvaluated?: {
      operator: 'AND' | 'OR';
      matched: boolean;
      ruleResults: Array<{
        attribute: string;
        operator: string;
        expected: unknown;
        actual: unknown;
        matched: boolean;
      }>;
    };
    rollout?: {
      percentage: number;
      bucket: number | null;
      threshold: number;
      included: boolean;
    };
  };
}

export interface UserGroupItem {
  id: number;
  groupKey: string;
  name: string;
  description: string | null;
  memberCount: number;
  createdAt: string;
}

export interface GroupMemberItem {
  applicationUserId: number;
  externalUserId: string;
  attributes: Record<string, unknown>;
  addedAt: string;
}

export interface SdkKeyItem {
  id: number;
  name: string;
  keyType: 'SERVER' | 'CLIENT';
  keyPrefix: string;
  isActive: boolean;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  plaintextKey?: string;
}

export interface WebhookItem {
  id: number;
  name: string;
  targetUrl: string;
  isActive: boolean;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export interface OrgMemberItem {
  userId: number;
  email: string;
  fullName: string;
  isActive: boolean;
  role: OrgRole;
  lastLoginAt: string | null;
  joinedAt: string;
}

export interface AuditLogItem {
  id: number;
  projectId: number | null;
  environmentId: number | null;
  actorUserId: number | null;
  actorEmail?: string | null;
  actorName?: string | null;
  action: string;
  resourceType: string;
  resourceId: number | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface OrganizationInsights {
  windowDays: number;
  workforce: {
    totalMembers: number;
    roles: { ADMIN: number; DEVELOPER: number; VIEWER: number };
    activeMembersLast7Days: number;
    topContributors: Array<{
      userId: number;
      fullName: string;
      email: string;
      changesCount: number;
    }>;
  };
  portfolio: {
    totalProjects: number;
    totalEnvironments: number;
    flags: {
      totalActive: number;
      enabled: number;
      disabled: number;
      archived: number;
      stale: number;
    };
    flagTypes: { BOOLEAN: number; STRING: number; NUMBER: number; JSON: number };
  };
  releaseVelocity: {
    rolloutChanges: number;
    killSwitchesTriggered: number;
    promotionsCount: number;
  };
  reachAndTraffic: {
    knownApplicationUsers: number;
    totalEvaluations: number;
    totalExposures: number;
    totalConversions: number;
    avgEvaluationLatencyMs: number | null;
  };
  projects: Array<{
    projectId: number;
    projectKey: string;
    name: string;
    environmentCount: number;
    activeFlags: number;
    enabledFlags: number;
    staleFlags: number;
    evaluations: number;
    exposures: number;
    conversions: number;
    avgLatencyMs: number | null;
  }>;
}

export interface ProjectInsights {
  windowDays: number;
  project: { id: number; name: string; projectKey: string };
  summary: {
    activeFlags: number;
    enabledFlags: number;
    staleFlagsCount: number;
    totalEvaluations: number;
    uniqueEvaluatedUsers: number;
    uniqueExposedUsers: number;
    totalConversions: number;
    avgEvaluationLatencyMs: number | null;
  };
  staleFlags: Array<{
    flagId: number;
    flagKey: string;
    environmentKey: string;
    staleAfterDays: number;
    updatedAt: string;
  }>;
  sdkClients: Array<{
    sdkName: string;
    sdkVersion: string;
    eventsCount: number;
    lastSeenAt: string;
  }>;
  flagFunnelMatrix: Array<{
    flagId: number;
    flagKey: string;
    environmentKey: string;
    isEnabled: boolean;
    rolloutPercentage: number;
    evaluations: number;
    exposures: number;
    uniqueExposedUsers: number;
    conversions: number;
    cohortConversionRate: number | null;
  }>;
  timeseries: Array<{
    date: string;
    evaluations: number;
    exposures: number;
    conversions: number;
  }>;
}

export interface PromotionDiffItem {
  flagKey: string;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'CONFLICT';
  conflictReason?: string;
  source: {
    flagType: FlagType;
    isEnabled: boolean;
    rolloutPercentage: number;
  };
  target: {
    flagType: FlagType;
    isEnabled: boolean;
    rolloutPercentage: number;
  } | null;
}
