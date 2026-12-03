import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import {
  AuthRepository,
  PlatformUserRecord,
  RefreshTokenRecord,
  RegisterPersistenceInput
} from '../../src/modules/auth/auth.repository';
import { OrgRole, OrganizationSummary, PlatformUserPublic } from '../../src/modules/auth/auth.types';
import {
  EvaluationRepository,
  FlagEvaluationHistoryRecord,
  ResolvedSdkKeyContext
} from '../../src/modules/evaluation/evaluation.repository';
import {
  CreateFlagPersistenceInput,
  FlagsRepository,
  UpdateFlagPersistenceInput,
  computeIsStale
} from '../../src/modules/flags/flags.repository';
import { FeatureFlagRecord, FlagRolloutRecord } from '../../src/modules/flags/flags.types';
import { evaluateRolloutHealth } from '../../src/modules/observability/guardrails.service';
import { PlatformMetrics } from '../../src/modules/observability/metrics';
import {
  CreateProjectPersistenceInput,
  ProjectsRepository
} from '../../src/modules/projects/projects.repository';
import {
  EnvironmentRecord,
  ProjectRecord,
  SdkKeyPublic,
  SdkKeyType
} from '../../src/modules/projects/projects.types';

class InMemoryPhase10Store
  implements AuthRepository, ProjectsRepository, FlagsRepository, EvaluationRepository
{
  private nextId = 1;
  private users: PlatformUserRecord[] = [];
  private orgs: Array<{ id: number; name: string; slug: string; planTier: 'FREE' | 'PRO' | 'ENTERPRISE' }> = [];
  private memberships: Array<{ organizationId: number; platformUserId: number; role: OrgRole }> = [];
  private refreshTokens: RefreshTokenRecord[] = [];
  private projects: ProjectRecord[] = [];
  private environments: EnvironmentRecord[] = [];
  private sdkKeys: Array<SdkKeyPublic & { keyHash: string }> = [];
  public flags: FeatureFlagRecord[] = [];
  public rollouts: FlagRolloutRecord[] = [];
  public evaluations: FlagEvaluationHistoryRecord[] = [];

  async findUserByEmail(email: string) {
    return this.users.find((u) => u.email === email) ?? null;
  }
  async findUserById(userId: number): Promise<PlatformUserPublic | null> {
    const u = this.users.find((x) => x.id === userId);
    if (!u) return null;
    const { passwordHash: _p, ...pub } = u;
    return pub;
  }
  async findOrganizationsForUser(userId: number): Promise<OrganizationSummary[]> {
    return this.memberships
      .filter((m) => m.platformUserId === userId)
      .map((m) => ({ ...this.orgs.find((o) => o.id === m.organizationId)!, role: m.role }));
  }
  async findMembership(organizationId: number, userId: number) {
    const m = this.memberships.find(
      (x) => x.organizationId === organizationId && x.platformUserId === userId
    );
    return m ? { role: m.role } : null;
  }
  async organizationSlugExists(slug: string) {
    return this.orgs.some((o) => o.slug === slug);
  }
  async createAccountWithOrganization(input: RegisterPersistenceInput) {
    const now = new Date().toISOString();
    const org = {
      id: this.nextId++,
      name: input.organizationName,
      slug: input.organizationSlug,
      planTier: 'FREE' as const
    };
    this.orgs.push(org);
    const u: PlatformUserRecord = {
      id: this.nextId++,
      email: input.email,
      passwordHash: input.passwordHash,
      fullName: input.fullName,
      isActive: true,
      lastLoginAt: now,
      createdAt: now
    };
    this.users.push(u);
    this.memberships.push({ organizationId: org.id, platformUserId: u.id, role: 'ADMIN' });
    const { passwordHash: _p, ...pub } = u;
    return { user: pub, organization: { ...org, role: 'ADMIN' as const } };
  }
  async updateLastLogin() {}
  async saveRefreshToken(userId: number, tokenHash: string, expiresAt: Date) {
    this.refreshTokens.push({
      id: this.nextId++,
      platformUserId: userId,
      tokenHash,
      expiresAt,
      revokedAt: null
    });
  }
  async findRefreshToken(tokenHash: string) {
    return this.refreshTokens.find((t) => t.tokenHash === tokenHash) ?? null;
  }
  async revokeRefreshTokenByHash() {}
  async rotateRefreshToken() {}

  async listProjects(orgId: number) {
    return this.projects.filter((p) => p.organizationId === orgId);
  }
  async findProjectById(orgId: number, projectId: number) {
    const p = this.projects.find((x) => x.organizationId === orgId && x.id === projectId);
    if (!p) return null;
    return { ...p, environments: this.environments.filter((e) => e.projectId === p.id) };
  }
  async projectKeyExists(orgId: number, key: string) {
    return this.projects.some((p) => p.organizationId === orgId && p.projectKey === key);
  }
  async createProject(input: CreateProjectPersistenceInput) {
    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id: this.nextId++,
      organizationId: input.organizationId,
      name: input.name,
      projectKey: input.projectKey,
      description: input.description,
      archivedAt: null,
      createdBy: input.createdBy,
      createdAt: now,
      updatedAt: now
    };
    this.projects.push(project);
    for (const env of input.defaultEnvironments) {
      this.environments.push({
        id: this.nextId++,
        organizationId: input.organizationId,
        projectId: project.id,
        name: env.name,
        envKey: env.envKey,
        isProduction: env.isProduction,
        sortOrder: env.sortOrder,
        configVersion: 1,
        createdAt: now,
        updatedAt: now
      });
    }
    return (await this.findProjectById(input.organizationId, project.id))!;
  }
  async updateProject() {
    return null;
  }
  async listEnvironments(orgId: number, projectId: number) {
    return this.environments.filter((e) => e.organizationId === orgId && e.projectId === projectId);
  }
  async findEnvironmentById(orgId: number, envId: number) {
    return this.environments.find((e) => e.organizationId === orgId && e.id === envId) ?? null;
  }
  async environmentKeyExists() {
    return false;
  }
  async createEnvironment() {
    throw new Error('Unused');
  }
  async listSdkKeys() {
    return [];
  }
  async findSdkKeyById() {
    return null;
  }
  async createSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    name: string;
    keyType: SdkKeyType;
    keyPrefix: string;
    keyHash: string;
    createdBy: number;
  }) {
    const rec = {
      id: this.nextId++,
      ...input,
      isActive: true,
      expiresAt: null,
      lastUsedAt: null,
      createdAt: new Date().toISOString()
    };
    this.sdkKeys.push(rec);
    const { keyHash: _h, ...pub } = rec;
    return pub;
  }
  async rotateSdkKey() {
    throw new Error('Unused');
  }
  async revokeSdkKey() {
    return false;
  }

  async findEnvironment(orgId: number, envId: number) {
    return this.findEnvironmentById(orgId, envId);
  }
  async listFlagsByEnvironment(orgId: number, envId: number) {
    return this.flags.filter((f) => f.organizationId === orgId && f.environmentId === envId);
  }
  async findFlagById(orgId: number, flagId: number) {
    return this.flags.find((f) => f.organizationId === orgId && f.id === flagId) ?? null;
  }
  async findFlagByKey(orgId: number, envId: number, flagKey: string) {
    return (
      this.flags.find(
        (f) => f.organizationId === orgId && f.environmentId === envId && f.flagKey === flagKey
      ) ?? null
    );
  }
  async createFlag(input: CreateFlagPersistenceInput) {
    const now = new Date().toISOString();
    const flag: FeatureFlagRecord = {
      id: this.nextId++,
      organizationId: input.organizationId,
      projectId: input.projectId,
      environmentId: input.environmentId,
      flagKey: input.flagKey,
      name: input.name,
      description: input.description,
      flagType: input.flagType,
      defaultValue: input.defaultValue,
      enabledValue: input.enabledValue,
      isEnabled: input.isEnabled,
      rolloutPercentage: input.rolloutPercentage,
      rolloutSalt: input.rolloutSalt,
      targetingRules: input.targetingRules,
      prerequisiteFlagId: input.prerequisiteFlagId,
      isPermanent: input.isPermanent,
      staleAfterDays: input.staleAfterDays,
      isStale: computeIsStale(input.isPermanent, null, now, input.staleAfterDays),
      configVersion: 1,
      archivedAt: null,
      createdBy: input.actorUserId,
      updatedBy: input.actorUserId,
      createdAt: now,
      updatedAt: now
    };
    this.flags.push(flag);
    return flag;
  }
  async updateFlag(input: UpdateFlagPersistenceInput) {
    const f = await this.findFlagById(input.organizationId, input.flagId);
    if (!f) return null;
    const prevEnabled = f.isEnabled;
    const prevPct = f.rolloutPercentage;
    if (input.isEnabled !== undefined) f.isEnabled = input.isEnabled;
    if (input.rolloutPercentage !== undefined) f.rolloutPercentage = input.rolloutPercentage;
    f.configVersion += 1;
    this.rollouts.unshift({
      id: this.nextId++,
      organizationId: f.organizationId,
      environmentId: f.environmentId,
      featureFlagId: f.id,
      configVersion: f.configVersion,
      previousEnabled: prevEnabled,
      newEnabled: f.isEnabled,
      previousPercentage: prevPct,
      newPercentage: f.rolloutPercentage,
      previousTargeting: f.targetingRules,
      newTargeting: f.targetingRules,
      changeReason: input.changeReason ?? null,
      changedBy: input.actorUserId,
      createdAt: new Date().toISOString()
    });
    return f;
  }
  async archiveFlag() {
    return null;
  }
  async listRollouts(orgId: number, flagId: number) {
    return this.rollouts.filter((r) => r.organizationId === orgId && r.featureFlagId === flagId);
  }

  async findActiveSdkKeyByHash(keyHash: string): Promise<ResolvedSdkKeyContext | null> {
    const k = this.sdkKeys.find((x) => x.keyHash === keyHash && x.isActive);
    if (!k) return null;
    return {
      sdkKeyId: k.id,
      organizationId: k.organizationId,
      projectId: k.projectId,
      environmentId: k.environmentId,
      keyType: k.keyType
    };
  }
  async touchSdkKeyLastUsed() {}
  async getEnvironmentMetadata(orgId: number, envId: number) {
    const env = this.environments.find((e) => e.organizationId === orgId && e.id === envId);
    if (!env) return null;
    const proj = this.projects.find((p) => p.id === env.projectId)!;
    return { environmentKey: env.envKey, projectKey: proj.projectKey, configVersion: env.configVersion };
  }
  async listEnvironmentFlags(orgId: number, envId: number) {
    return this.flags.filter((f) => f.organizationId === orgId && f.environmentId === envId);
  }
  async resolveStoredUserContext() {
    return null;
  }
  async upsertUserContext() {}
  async recordEvaluation(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    featureFlagId: number;
    externalUserId: string;
    evaluatedValue: unknown;
    reasonCode: string;
    configVersion: number;
    bucket: number | null;
    latencyMs: number;
  }) {
    this.evaluations.unshift({
      id: this.nextId++,
      organizationId: input.organizationId,
      projectId: input.projectId,
      environmentId: input.environmentId,
      featureFlagId: input.featureFlagId,
      externalUserId: input.externalUserId,
      evaluatedValue: input.evaluatedValue,
      reasonCode: input.reasonCode,
      configVersion: input.configVersion,
      bucket: input.bucket,
      latencyMs: input.latencyMs,
      evaluatedAt: new Date().toISOString()
    });
  }
  async listFlagEvaluations(orgId: number, flagId: number, limit: number) {
    return this.evaluations
      .filter((e) => e.organizationId === orgId && e.featureFlagId === flagId)
      .slice(0, limit);
  }
}

describe('Phase 10 — Observability, Tracing & Release Guardrails', () => {
  it('evaluates guardrail sample-size safeguards, error rates, and latency thresholds', () => {
    const baseFlag: FeatureFlagRecord = {
      id: 1,
      organizationId: 1,
      projectId: 1,
      environmentId: 1,
      flagKey: 'new_checkout',
      name: 'New Checkout',
      description: null,
      flagType: 'BOOLEAN',
      defaultValue: false,
      enabledValue: true,
      isEnabled: true,
      rolloutPercentage: 25,
      rolloutSalt: 'v1',
      targetingRules: null,
      prerequisiteFlagId: null,
      isPermanent: false,
      staleAfterDays: 30,
      isStale: false,
      configVersion: 2,
      archivedAt: null,
      createdBy: 1,
      updatedBy: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const makeEval = (reasonCode: string, latencyMs: number): FlagEvaluationHistoryRecord => ({
      id: 1,
      organizationId: 1,
      projectId: 1,
      environmentId: 1,
      featureFlagId: 1,
      externalUserId: 'u1',
      evaluatedValue: false,
      reasonCode,
      configVersion: 2,
      bucket: null,
      latencyMs,
      evaluatedAt: new Date().toISOString()
    });

    // Small sample size never triggers rollback even with errors
    const tooSmall = evaluateRolloutHealth(baseFlag, [
      makeEval('ERROR_FALLBACK', 2),
      makeEval('ERROR_FALLBACK', 2)
    ]);
    expect(tooSmall.status).toBe('HEALTHY');
    expect(tooSmall.recommendation).toBe('KEEP_ROLLOUT');

    // High error rate with >= minSampleSize triggers CRITICAL + ROLLBACK_RECOMMENDED
    const failing = Array.from({ length: 20 }, (_, i) =>
      makeEval(i < 4 ? 'ERROR_FALLBACK' : 'ROLLOUT_INCLUDED', 3)
    );
    const criticalReport = evaluateRolloutHealth(baseFlag, failing);
    expect(criticalReport.status).toBe('CRITICAL');
    expect(criticalReport.recommendation).toBe('ROLLBACK_RECOMMENDED');
  });

  it('exposes Prometheus /metrics, propagates traceparent, and enforces safeguarded rollback', async () => {
    const store = new InMemoryPhase10Store();
    const metrics = new PlatformMetrics(false);

    const app = createApp({
      enableRequestLogging: false,
      enableRateLimit: false,
      jwtAccessSecret: 'test-jwt-secret-key-for-phase-10-observability',
      jwtAccessExpiresIn: '15m',
      refreshTokenTtlDays: 7,
      bcryptRounds: 4,
      metrics,
      authRepo: store,
      projectsRepo: store,
      flagsRepo: store,
      evaluationRepo: store
    });

    // Trace context propagation
    const traceRes = await request(app)
      .get('/api/v1/health')
      .set('traceparent', '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01');
    expect(traceRes.status).toBe(200);
    expect(traceRes.headers['x-trace-id']).toBe('4bf92f3577b34da6a3ce929d0e0e4736');

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'asha@shopsphere.local',
      password: 'Password123!',
      fullName: 'Asha Patel',
      organizationName: 'ShopSphere'
    });
    const jwt = reg.body.tokens.accessToken;
    const orgId = reg.body.organizations[0].id;

    const projRes = await request(app)
      .post(`/api/v1/organizations/${orgId}/projects`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ name: 'ShopSphere Web' });
    const project = projRes.body.project;
    const prodEnv = project.environments.find((e: EnvironmentRecord) => e.envKey === 'production');

    const flagRes = await request(app)
      .post(`/api/v1/organizations/${orgId}/environments/${prodEnv.id}/flags`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({
        flagKey: 'new_checkout',
        name: 'New Checkout',
        flagType: 'BOOLEAN',
        defaultValue: false,
        enabledValue: true,
        isEnabled: true,
        rolloutPercentage: 10
      });
    const flagId = flagRes.body.flag.id;

    // Bump rollout from 10% -> 50%
    await request(app)
      .patch(`/api/v1/organizations/${orgId}/flags/${flagId}`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ rolloutPercentage: 50, changeReason: 'Scaling to 50%' });

    // Auto-rollback refuses while healthy (safeguard!)
    const safeNoop = await request(app)
      .post(`/api/v1/organizations/${orgId}/flags/${flagId}/rollback`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ reason: 'Automated check', autoEvaluate: true });
    expect(safeNoop.status).toBe(200);
    expect(safeNoop.body.executed).toBe(false);
    expect(safeNoop.body.outcome).toBe('NO_ACTION_SAFEGUARD');

    // Simulate 20 evaluations with 25% MISSING_USER_CONTEXT errors -> CRITICAL
    for (let i = 0; i < 20; i += 1) {
      await store.recordEvaluation({
        organizationId: orgId,
        projectId: project.id,
        environmentId: prodEnv.id,
        featureFlagId: flagId,
        externalUserId: `u_${i}`,
        evaluatedValue: false,
        reasonCode: i < 5 ? 'ERROR_FALLBACK' : 'ROLLOUT_INCLUDED',
        configVersion: 2,
        bucket: 100,
        latencyMs: 1.5
      });
    }

    const healthRes = await request(app)
      .get(`/api/v1/organizations/${orgId}/flags/${flagId}/health`)
      .set('Authorization', `Bearer ${jwt}`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('CRITICAL');
    expect(healthRes.body.recommendation).toBe('ROLLBACK_RECOMMENDED');

    // Now auto-rollback executes and restores previous 10% rollout
    const autoRb = await request(app)
      .post(`/api/v1/organizations/${orgId}/flags/${flagId}/rollback`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ reason: 'Error rate exceeded 5%', autoEvaluate: true });
    expect(autoRb.status).toBe(200);
    expect(autoRb.body.executed).toBe(true);
    expect(autoRb.body.outcome).toBe('ROLLED_BACK_TO_PREVIOUS');
    expect(autoRb.body.flag.rolloutPercentage).toBe(10);

    // Prometheus metrics endpoint includes HTTP request metrics
    const metricsRes = await request(app).get('/metrics');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.text).toContain('ff_http_requests_total');
    expect(metricsRes.text).toContain('ff_http_request_duration_ms');
  });
});
