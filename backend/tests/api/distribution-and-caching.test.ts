import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import {
  AuthRepository,
  PlatformUserRecord,
  RefreshTokenRecord,
  RegisterPersistenceInput
} from '../../src/modules/auth/auth.repository';
import { OrgRole, OrganizationSummary, PlatformUserPublic } from '../../src/modules/auth/auth.types';
import { InMemoryConfigCache } from '../../src/modules/distribution/config-cache';
import { ConfigChangeNotifier } from '../../src/modules/distribution/config-notifier';
import {
  EvaluationRepository,
  ResolvedSdkKeyContext
} from '../../src/modules/evaluation/evaluation.repository';
import {
  CreateFlagPersistenceInput,
  FlagsRepository,
  UpdateFlagPersistenceInput,
  computeIsStale
} from '../../src/modules/flags/flags.repository';
import { FeatureFlagRecord } from '../../src/modules/flags/flags.types';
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

class InMemoryPhase7Store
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
  private flags: FeatureFlagRecord[] = [];

  public listEnvironmentFlagsCalls = 0;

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
  async environmentKeyExists(projectId: number, envKey: string) {
    return this.environments.some((e) => e.projectId === projectId && e.envKey === envKey);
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
    const env = this.environments.find((e) => e.id === input.environmentId)!;
    env.configVersion += 1;
    return flag;
  }
  async updateFlag(input: UpdateFlagPersistenceInput) {
    const f = await this.findFlagById(input.organizationId, input.flagId);
    if (!f) return null;
    if (input.isEnabled !== undefined) f.isEnabled = input.isEnabled;
    if (input.rolloutPercentage !== undefined) f.rolloutPercentage = input.rolloutPercentage;
    f.configVersion += 1;
    const env = this.environments.find((e) => e.id === f.environmentId)!;
    env.configVersion += 1;
    return f;
  }
  async archiveFlag() {
    return null;
  }
  async listRollouts() {
    return [];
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
    return {
      environmentKey: env.envKey,
      projectKey: proj.projectKey,
      configVersion: env.configVersion
    };
  }
  async listEnvironmentFlags(orgId: number, envId: number) {
    this.listEnvironmentFlagsCalls += 1;
    return this.flags.filter((f) => f.organizationId === orgId && f.environmentId === envId);
  }
  async resolveStoredUserContext() {
    return null;
  }
  async upsertUserContext() {}
  async recordEvaluation() {}
  async listFlagEvaluations() {
    return [];
  }
}

describe('Phase 7 — Redis Cache, Invalidation, Conditional Polling & Outage Resilience', () => {
  it('caches snapshots, returns 304 on ETag/sinceVersion, invalidates on mutation, and survives cache outage', async () => {
    const store = new InMemoryPhase7Store();
    const cache = new InMemoryConfigCache();
    const notifier = new ConfigChangeNotifier();

    const app = createApp({
      enableRequestLogging: false,
      enableRateLimit: false,
      checkDb: async () => ({ ok: true, latencyMs: 1.0, appliedMigrations: 4 }),
      jwtAccessSecret: 'test-jwt-secret-key-for-phase-7-distribution',
      jwtAccessExpiresIn: '15m',
      refreshTokenTtlDays: 7,
      bcryptRounds: 4,
      configCache: cache,
      configCacheTtlSeconds: 60,
      configNotifier: notifier,
      authRepo: store,
      projectsRepo: store,
      flagsRepo: store,
      evaluationRepo: store
    });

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
        isEnabled: false,
        rolloutPercentage: 100
      });
    const flagId = flagRes.body.flag.id;

    const keyRes = await request(app)
      .post(
        `/api/v1/organizations/${orgId}/projects/${project.id}/environments/${prodEnv.id}/sdk-keys`
      )
      .set('Authorization', `Bearer ${jwt}`)
      .send({ name: 'Prod Key', keyType: 'SERVER' });
    const sdkKey = keyRes.body.sdkKey.plaintextKey;

    // 1. First snapshot request -> Cache MISS, populates cache
    const first = await request(app).get('/api/v1/sdk/config').set('X-SDK-Key', sdkKey);
    expect(first.status).toBe(200);
    expect(first.headers['x-cache']).toBe('MISS');
    expect(first.headers['etag']).toBe('"v2"');
    expect(store.listEnvironmentFlagsCalls).toBe(1);

    // 2. Second snapshot request -> Cache HIT, zero extra DB flag queries!
    const second = await request(app).get('/api/v1/sdk/config').set('X-SDK-Key', sdkKey);
    expect(second.status).toBe(200);
    expect(second.headers['x-cache']).toBe('HIT');
    expect(store.listEnvironmentFlagsCalls).toBe(1);

    // 3. Conditional polling with ETag or sinceVersion returns 304 Not Modified
    const notModEtag = await request(app)
      .get('/api/v1/sdk/config')
      .set('X-SDK-Key', sdkKey)
      .set('If-None-Match', '"v2"');
    expect(notModEtag.status).toBe(304);

    const notModSince = await request(app)
      .get('/api/v1/sdk/config?sinceVersion=2')
      .set('X-SDK-Key', sdkKey);
    expect(notModSince.status).toBe(304);

    // 4. Listen for SSE notification when flag is updated
    const receivedEvents: Array<{ configVersion: number; environmentId: number }> = [];
    const unsubscribe = notifier.subscribe(orgId, prodEnv.id, (ev) => {
      receivedEvents.push({ configVersion: ev.configVersion, environmentId: ev.environmentId });
    });

    // Mutate flag -> invalidates cache + publishes update event
    const patchRes = await request(app)
      .patch(`/api/v1/organizations/${orgId}/flags/${flagId}`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ isEnabled: true, changeReason: 'Enabling checkout in prod' });
    expect(patchRes.status).toBe(200);
    unsubscribe();

    expect(receivedEvents).toHaveLength(1);
    expect(receivedEvents[0].environmentId).toBe(prodEnv.id);

    // Next config fetch sees fresh version v3 after invalidation
    const afterUpdate = await request(app).get('/api/v1/sdk/config').set('X-SDK-Key', sdkKey);
    expect(afterUpdate.status).toBe(200);
    expect(afterUpdate.headers['x-cache']).toBe('MISS');
    expect(afterUpdate.body.configVersion).toBe(3);
    expect(afterUpdate.body.flags[0].isEnabled).toBe(true);

    // 5. Simulate Redis outage -> evaluation and config endpoint fall back seamlessly to MySQL!
    cache.simulateOutage = true;

    const outageReady = await request(app).get('/api/v1/ready');
    expect(outageReady.status).toBe(200);
    expect(outageReady.body.checks.cache.status).toBe('down');

    const outageEval = await request(app)
      .post('/api/v1/evaluate')
      .set('X-SDK-Key', sdkKey)
      .send({ flagKey: 'new_checkout', fallbackValue: false, context: { userId: 'u1' } });
    expect(outageEval.status).toBe(200);
    expect(outageEval.body.value).toBe(true);

    const outageConfig = await request(app).get('/api/v1/sdk/config').set('X-SDK-Key', sdkKey);
    expect(outageConfig.status).toBe(200);
    expect(outageConfig.body.configVersion).toBe(3);

    await cache.close();
    await notifier.close();
    expect(vi.fn()).toBeDefined();
  });
});
