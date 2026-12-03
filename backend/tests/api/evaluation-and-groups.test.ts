import crypto from 'node:crypto';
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
  ResolvedSdkKeyContext,
  StoredAppUserContext
} from '../../src/modules/evaluation/evaluation.repository';
import {
  CreateFlagPersistenceInput,
  FlagsRepository,
  UpdateFlagPersistenceInput,
  computeIsStale
} from '../../src/modules/flags/flags.repository';
import { FeatureFlagRecord, FlagRolloutRecord } from '../../src/modules/flags/flags.types';
import {
  GroupMemberRecord,
  GroupsRepository,
  UserGroupRecord
} from '../../src/modules/groups/groups.repository';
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

class InMemoryPhase5Store
  implements AuthRepository, ProjectsRepository, FlagsRepository, GroupsRepository, EvaluationRepository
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
  private rollouts: FlagRolloutRecord[] = [];
  private groups: UserGroupRecord[] = [];
  private appUsers: Array<{
    id: number;
    organizationId: number;
    projectId: number;
    externalUserId: string;
    attributes: Record<string, unknown>;
  }> = [];
  private groupMemberships: Array<{
    groupId: number;
    applicationUserId: number;
    addedAt: string;
  }> = [];
  private evaluations: FlagEvaluationHistoryRecord[] = [];

  // AuthRepository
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
  async revokeRefreshTokenByHash(tokenHash: string) {
    const t = this.refreshTokens.find((x) => x.tokenHash === tokenHash);
    if (t) t.revokedAt = new Date();
  }
  async rotateRefreshToken(oldId: number, userId: number, newHash: string, expiresAt: Date) {
    const old = this.refreshTokens.find((x) => x.id === oldId);
    if (old) old.revokedAt = new Date();
    await this.saveRefreshToken(userId, newHash, expiresAt);
  }

  // ProjectsRepository
  async listProjects(orgId: number, includeArchived: boolean) {
    return this.projects.filter(
      (p) => p.organizationId === orgId && (includeArchived || !p.archivedAt)
    );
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
  async createEnvironment(input: {
    organizationId: number;
    projectId: number;
    name: string;
    envKey: string;
    isProduction: boolean;
    sortOrder: number;
  }) {
    const now = new Date().toISOString();
    const env: EnvironmentRecord = {
      id: this.nextId++,
      organizationId: input.organizationId,
      projectId: input.projectId,
      name: input.name,
      envKey: input.envKey,
      isProduction: input.isProduction,
      sortOrder: input.sortOrder,
      configVersion: 1,
      createdAt: now,
      updatedAt: now
    };
    this.environments.push(env);
    return env;
  }
  async listSdkKeys(orgId: number, projectId: number, envId: number) {
    return this.sdkKeys
      .filter((k) => k.organizationId === orgId && k.projectId === projectId && k.environmentId === envId)
      .map(({ keyHash: _h, ...pub }) => pub);
  }
  async findSdkKeyById(orgId: number, envId: number, keyId: number) {
    const k = this.sdkKeys.find((x) => x.organizationId === orgId && x.environmentId === envId && x.id === keyId);
    if (!k) return null;
    const { keyHash: _h, ...pub } = k;
    return pub;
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
    throw new Error('Not needed in Phase 5 test');
  }
  async revokeSdkKey(input: { organizationId: number; environmentId: number; keyId: number }) {
    const k = this.sdkKeys.find(
      (x) =>
        x.organizationId === input.organizationId &&
        x.environmentId === input.environmentId &&
        x.id === input.keyId
    );
    if (!k) return false;
    k.isActive = false;
    return true;
  }

  // FlagsRepository
  async findEnvironment(orgId: number, envId: number) {
    return this.findEnvironmentById(orgId, envId);
  }
  async listFlagsByEnvironment(orgId: number, envId: number, includeArchived: boolean) {
    return this.flags.filter(
      (f) => f.organizationId === orgId && f.environmentId === envId && (includeArchived || !f.archivedAt)
    );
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
    if (input.isEnabled !== undefined) f.isEnabled = input.isEnabled;
    if (input.rolloutPercentage !== undefined) f.rolloutPercentage = input.rolloutPercentage;
    f.configVersion += 1;
    return f;
  }
  async archiveFlag() {
    return null;
  }
  async listRollouts() {
    return this.rollouts;
  }

  // GroupsRepository
  async projectExists(orgId: number, projectId: number) {
    return this.projects.some(
      (p) => p.organizationId === orgId && p.id === projectId && !p.archivedAt
    );
  }
  async listGroups(orgId: number, projectId: number) {
    return this.groups
      .filter((g) => g.organizationId === orgId && g.projectId === projectId)
      .map((g) => ({
        ...g,
        memberCount: this.groupMemberships.filter((gm) => gm.groupId === g.id).length
      }));
  }
  async findGroupById(orgId: number, projectId: number, groupId: number) {
    return (
      (await this.listGroups(orgId, projectId)).find((g) => g.id === groupId) ?? null
    );
  }
  async groupKeyExists(projectId: number, groupKey: string) {
    return this.groups.some((g) => g.projectId === projectId && g.groupKey === groupKey);
  }
  async createGroup(input: {
    organizationId: number;
    projectId: number;
    groupKey: string;
    name: string;
    description: string | null;
    actorUserId: number;
  }) {
    const now = new Date().toISOString();
    const g: UserGroupRecord = {
      id: this.nextId++,
      organizationId: input.organizationId,
      projectId: input.projectId,
      groupKey: input.groupKey,
      name: input.name,
      description: input.description,
      memberCount: 0,
      createdBy: input.actorUserId,
      createdAt: now,
      updatedAt: now
    };
    this.groups.push(g);
    return g;
  }
  async listGroupMembers(_orgId: number, groupId: number): Promise<GroupMemberRecord[]> {
    return this.groupMemberships
      .filter((gm) => gm.groupId === groupId)
      .map((gm) => {
        const u = this.appUsers.find((au) => au.id === gm.applicationUserId)!;
        return {
          applicationUserId: u.id,
          externalUserId: u.externalUserId,
          attributes: u.attributes,
          addedAt: gm.addedAt
        };
      });
  }
  async addMemberToGroup(input: {
    organizationId: number;
    projectId: number;
    groupId: number;
    externalUserId: string;
    attributes: Record<string, unknown>;
  }) {
    let appUser = this.appUsers.find(
      (au) => au.projectId === input.projectId && au.externalUserId === input.externalUserId
    );
    if (!appUser) {
      appUser = {
        id: this.nextId++,
        organizationId: input.organizationId,
        projectId: input.projectId,
        externalUserId: input.externalUserId,
        attributes: input.attributes
      };
      this.appUsers.push(appUser);
    }
    if (
      !this.groupMemberships.some(
        (gm) => gm.groupId === input.groupId && gm.applicationUserId === appUser!.id
      )
    ) {
      this.groupMemberships.push({
        groupId: input.groupId,
        applicationUserId: appUser.id,
        addedAt: new Date().toISOString()
      });
    }
    return {
      applicationUserId: appUser.id,
      externalUserId: appUser.externalUserId,
      attributes: appUser.attributes,
      addedAt: new Date().toISOString()
    };
  }
  async removeMemberFromGroup(input: {
    projectId: number;
    groupId: number;
    externalUserId: string;
  }) {
    const appUser = this.appUsers.find(
      (au) => au.projectId === input.projectId && au.externalUserId === input.externalUserId
    );
    if (!appUser) return false;
    const idx = this.groupMemberships.findIndex(
      (gm) => gm.groupId === input.groupId && gm.applicationUserId === appUser.id
    );
    if (idx === -1) return false;
    this.groupMemberships.splice(idx, 1);
    return true;
  }

  // EvaluationRepository
  async findActiveSdkKeyByHash(keyHash: string): Promise<ResolvedSdkKeyContext | null> {
    const k = this.sdkKeys.find(
      (x) =>
        x.keyHash === keyHash &&
        x.isActive &&
        (x.expiresAt === null || Date.parse(x.expiresAt) > Date.now())
    );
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
    const proj = this.projects.find((p) => p.id === env.projectId);
    if (!proj) return null;
    return {
      environmentKey: env.envKey,
      projectKey: proj.projectKey,
      configVersion: env.configVersion
    };
  }
  async listEnvironmentFlags(orgId: number, envId: number) {
    return this.flags.filter((f) => f.organizationId === orgId && f.environmentId === envId);
  }
  async resolveStoredUserContext(
    orgId: number,
    projectId: number,
    externalUserId: string
  ): Promise<StoredAppUserContext | null> {
    const appUser = this.appUsers.find(
      (au) =>
        au.organizationId === orgId &&
        au.projectId === projectId &&
        au.externalUserId === externalUserId
    );
    if (!appUser) return null;
    const groupKeys = this.groupMemberships
      .filter((gm) => gm.applicationUserId === appUser.id)
      .map((gm) => this.groups.find((g) => g.id === gm.groupId)!.groupKey);
    return {
      applicationUserId: appUser.id,
      attributes: appUser.attributes,
      groupKeys
    };
  }
  async upsertUserContext(
    organizationId: number,
    projectId: number,
    externalUserId: string,
    attributes: Record<string, unknown>
  ) {
    const appUser = this.appUsers.find(
      (au) =>
        au.organizationId === organizationId &&
        au.projectId === projectId &&
        au.externalUserId === externalUserId
    );
    if (appUser) {
      appUser.attributes = { ...appUser.attributes, ...attributes };
      return;
    }
    this.appUsers.push({
      id: this.nextId++,
      organizationId,
      projectId,
      externalUserId,
      attributes
    });
  }
  getAppUserByExternalId(externalUserId: string) {
    return this.appUsers.find((user) => user.externalUserId === externalUserId);
  }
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

describe('Phase 5 — User Groups, SDK Evaluation & Debug Playground API', () => {
  it('evaluates flags via SDK key with group hydration, batch evaluation, and debug trace', async () => {
    const store = new InMemoryPhase5Store();
    const app = createApp({
      enableRequestLogging: false,
      enableRateLimit: false,
      jwtAccessSecret: 'test-jwt-secret-key-for-phase-5-evaluation',
      jwtAccessExpiresIn: '15m',
      refreshTokenTtlDays: 7,
      bcryptRounds: 4,
      authRepo: store,
      projectsRepo: store,
      flagsRepo: store,
      groupsRepo: store,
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

    // Create group & add customer_1001
    const groupRes = await request(app)
      .post(`/api/v1/organizations/${orgId}/projects/${project.id}/groups`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ groupKey: 'beta_testers', name: 'Beta Testers' });
    expect(groupRes.status).toBe(201);

    const addMemberRes = await request(app)
      .post(
        `/api/v1/organizations/${orgId}/projects/${project.id}/groups/${groupRes.body.group.id}/members`
      )
      .set('Authorization', `Bearer ${jwt}`)
      .send({
        externalUserId: 'customer_1001',
        attributes: { plan: 'premium', country: 'India' }
      });
    expect(addMemberRes.status).toBe(201);

    // Create parent flag + prerequisite-gated flag
    const checkoutFlag = await request(app)
      .post(`/api/v1/organizations/${orgId}/environments/${prodEnv.id}/flags`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({
        flagKey: 'new_checkout',
        name: 'New Checkout',
        flagType: 'BOOLEAN',
        defaultValue: false,
        enabledValue: true,
        isEnabled: true,
        rolloutPercentage: 100,
        targetingRules: {
          operator: 'AND',
          rules: [{ attribute: 'plan', operator: 'EQUALS', value: 'premium' }]
        }
      });
    expect(checkoutFlag.status).toBe(201);

    const oneClickFlag = await request(app)
      .post(`/api/v1/organizations/${orgId}/environments/${prodEnv.id}/flags`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({
        flagKey: 'one_click_checkout',
        name: 'One Click Checkout',
        flagType: 'BOOLEAN',
        defaultValue: false,
        enabledValue: true,
        isEnabled: true,
        rolloutPercentage: 100,
        prerequisiteFlagId: checkoutFlag.body.flag.id,
        targetingRules: {
          operator: 'AND',
          rules: [{ attribute: 'group', operator: 'IN_GROUP', value: 'beta_testers' }]
        }
      });
    expect(oneClickFlag.status).toBe(201);

    // Create SDK key
    const keyRes = await request(app)
      .post(
        `/api/v1/organizations/${orgId}/projects/${project.id}/environments/${prodEnv.id}/sdk-keys`
      )
      .set('Authorization', `Bearer ${jwt}`)
      .send({ name: 'Prod Server Key', keyType: 'SERVER' });
    const sdkKey = keyRes.body.sdkKey.plaintextKey;
    const keyId = keyRes.body.sdkKey.id;

    // Invalid SDK key is rejected
    const badSdk = await request(app)
      .post('/api/v1/evaluate')
      .set('X-SDK-Key', 'ff_srv_invalid')
      .send({ flagKey: 'one_click_checkout', context: { userId: 'customer_1001' } });
    expect(badSdk.status).toBe(401);

    // Fetch versioned config snapshot for local SDK evaluation
    const snapshotRes = await request(app)
      .get('/api/v1/sdk/config')
      .set('X-SDK-Key', sdkKey);
    expect(snapshotRes.status).toBe(200);
    expect(snapshotRes.body.environmentKey).toBe('production');
    expect(snapshotRes.body.flags).toHaveLength(2);

    // Evaluate with valid SDK key — stored attributes & group membership hydrate automatically!
    const evalRes = await request(app)
      .post('/api/v1/evaluate')
      .set('X-SDK-Key', sdkKey)
      .send({
        flagKey: 'one_click_checkout',
        fallbackValue: false,
        context: { userId: 'customer_1001' }
      });
    expect(evalRes.status).toBe(200);
    expect(evalRes.body).toMatchObject({
      flagKey: 'one_click_checkout',
      value: true,
      reason: 'TARGETING_MATCH_AND_ROLLOUT_INCLUDED'
    });

    // Batch evaluate for non-member
    const batchRes = await request(app)
      .post('/api/v1/evaluate/batch')
      .set('X-SDK-Key', sdkKey)
      .send({
        flags: [
          { flagKey: 'new_checkout', fallbackValue: false },
          { flagKey: 'one_click_checkout', fallbackValue: false }
        ],
        context: { userId: 'customer_9999', attributes: { plan: 'free' } }
      });
    expect(batchRes.status).toBe(200);
    expect(batchRes.body.results[0].value).toBe(false);
    expect(batchRes.body.results[0].reason).toBe('TARGETING_NO_MATCH');
    expect(batchRes.body.results[1].value).toBe(false);
    expect(batchRes.body.results[1].reason).toBe('PREREQUISITE_NOT_MET');
    expect(store.getAppUserByExternalId('customer_9999')?.attributes).toEqual({
      plan: 'free'
    });

    // Dashboard Debug Playground returns full trace without recording when dryRun: true
    const debugRes = await request(app)
      .post(`/api/v1/organizations/${orgId}/flags/${oneClickFlag.body.flag.id}/evaluate`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({
        dryRun: true,
        context: { userId: 'customer_1001' }
      });
    expect(debugRes.status).toBe(200);
    expect(debugRes.body.trace.prerequisiteChecked.passed).toBe(true);
    expect(debugRes.body.trace.targetingEvaluated.matched).toBe(true);

    // Evaluation history contains the 2 SDK evaluations (dryRun did not pollute it)
    const historyRes = await request(app)
      .get(`/api/v1/organizations/${orgId}/flags/${oneClickFlag.body.flag.id}/evaluations`)
      .set('Authorization', `Bearer ${jwt}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.evaluations).toHaveLength(2);

    // Revoking the SDK key immediately blocks further evaluations
    await request(app)
      .delete(
        `/api/v1/organizations/${orgId}/projects/${project.id}/environments/${prodEnv.id}/sdk-keys/${keyId}`
      )
      .set('Authorization', `Bearer ${jwt}`);

    const afterRevoke = await request(app)
      .post('/api/v1/evaluate')
      .set('X-SDK-Key', sdkKey)
      .send({ flagKey: 'new_checkout', context: { userId: 'customer_1001' } });
    expect(afterRevoke.status).toBe(401);

    // Avoid unused crypto lint warning by asserting SHA-256 format is consistent
    expect(crypto.createHash('sha256').update(sdkKey).digest('hex')).toHaveLength(64);
  });
});
