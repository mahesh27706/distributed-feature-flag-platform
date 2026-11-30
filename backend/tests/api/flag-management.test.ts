import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { AuditListQuery, AuditLogRecord, AuditRepository } from '../../src/modules/audit/audit.repository';
import {
  AuthRepository,
  PlatformUserRecord,
  RefreshTokenRecord,
  RegisterPersistenceInput
} from '../../src/modules/auth/auth.repository';
import { OrgRole, OrganizationSummary, PlatformUserPublic } from '../../src/modules/auth/auth.types';
import {
  CreateFlagPersistenceInput,
  FlagsRepository,
  UpdateFlagPersistenceInput,
  computeIsStale
} from '../../src/modules/flags/flags.repository';
import { FeatureFlagRecord, FlagRolloutRecord } from '../../src/modules/flags/flags.types';
import {
  OrganizationMember,
  OrganizationsRepository
} from '../../src/modules/organizations/organizations.repository';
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

class InMemoryPhase4Store
  implements
    AuthRepository,
    OrganizationsRepository,
    ProjectsRepository,
    FlagsRepository,
    AuditRepository
{
  private nextId = 1;
  private users: PlatformUserRecord[] = [];
  private orgs: Array<{ id: number; name: string; slug: string; planTier: 'FREE' | 'PRO' | 'ENTERPRISE' }> = [];
  private memberships: Array<{
    organizationId: number;
    platformUserId: number;
    role: OrgRole;
    joinedAt: string;
  }> = [];
  private refreshTokens: RefreshTokenRecord[] = [];
  private projects: ProjectRecord[] = [];
  private environments: EnvironmentRecord[] = [];
  private sdkKeys: Array<SdkKeyPublic & { keyHash: string }> = [];
  private flags: FeatureFlagRecord[] = [];
  private rollouts: FlagRolloutRecord[] = [];
  private auditLogs: AuditLogRecord[] = [];

  // AuthRepository
  async findUserByEmail(email: string): Promise<PlatformUserRecord | null> {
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
  async findMembership(organizationId: number, userId: number): Promise<{ role: OrgRole } | null> {
    const m = this.memberships.find(
      (x) => x.organizationId === organizationId && x.platformUserId === userId
    );
    return m ? { role: m.role } : null;
  }
  async organizationSlugExists(slug: string): Promise<boolean> {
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
    const user: PlatformUserRecord = {
      id: this.nextId++,
      email: input.email,
      passwordHash: input.passwordHash,
      fullName: input.fullName,
      isActive: true,
      lastLoginAt: now,
      createdAt: now
    };
    this.users.push(user);
    this.memberships.push({
      organizationId: org.id,
      platformUserId: user.id,
      role: 'ADMIN',
      joinedAt: now
    });
    const { passwordHash: _p, ...pub } = user;
    return { user: pub, organization: { ...org, role: 'ADMIN' as const } };
  }
  async updateLastLogin(): Promise<void> {}
  async saveRefreshToken(userId: number, tokenHash: string, expiresAt: Date): Promise<void> {
    this.refreshTokens.push({
      id: this.nextId++,
      platformUserId: userId,
      tokenHash,
      expiresAt,
      revokedAt: null
    });
  }
  async findRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.refreshTokens.find((t) => t.tokenHash === tokenHash) ?? null;
  }
  async revokeRefreshTokenByHash(tokenHash: string): Promise<void> {
    const t = this.refreshTokens.find((x) => x.tokenHash === tokenHash);
    if (t) t.revokedAt = new Date();
  }
  async rotateRefreshToken(oldId: number, userId: number, newHash: string, expiresAt: Date) {
    const old = this.refreshTokens.find((x) => x.id === oldId);
    if (old) old.revokedAt = new Date();
    await this.saveRefreshToken(userId, newHash, expiresAt);
  }

  // OrganizationsRepository
  async listForUser(userId: number) {
    return this.findOrganizationsForUser(userId);
  }
  async findByIdForUser(orgId: number, userId: number) {
    return (await this.findOrganizationsForUser(userId)).find((o) => o.id === orgId) ?? null;
  }
  async slugExists(slug: string) {
    return this.organizationSlugExists(slug);
  }
  async createOrganization(input: { name: string; slug: string; creatorUserId: number }) {
    const org = { id: this.nextId++, name: input.name, slug: input.slug, planTier: 'FREE' as const };
    this.orgs.push(org);
    this.memberships.push({
      organizationId: org.id,
      platformUserId: input.creatorUserId,
      role: 'ADMIN',
      joinedAt: new Date().toISOString()
    });
    return { ...org, role: 'ADMIN' as const };
  }
  async listMembers(organizationId: number): Promise<OrganizationMember[]> {
    return this.memberships
      .filter((m) => m.organizationId === organizationId)
      .map((m) => {
        const u = this.users.find((x) => x.id === m.platformUserId)!;
        return {
          userId: u.id,
          email: u.email,
          fullName: u.fullName,
          isActive: u.isActive,
          role: m.role,
          lastLoginAt: u.lastLoginAt,
          joinedAt: m.joinedAt
        };
      });
  }
  async findMember(organizationId: number, userId: number) {
    return (await this.listMembers(organizationId)).find((m) => m.userId === userId) ?? null;
  }
  async countAdmins(organizationId: number) {
    return this.memberships.filter((m) => m.organizationId === organizationId && m.role === 'ADMIN')
      .length;
  }
  async addExistingUserToOrg(input: { organizationId: number; userId: number; role: OrgRole }) {
    this.memberships.push({
      organizationId: input.organizationId,
      platformUserId: input.userId,
      role: input.role,
      joinedAt: new Date().toISOString()
    });
    return (await this.findMember(input.organizationId, input.userId))!;
  }
  async createUserAndAddToOrg(input: {
    organizationId: number;
    email: string;
    passwordHash: string;
    fullName: string;
    role: OrgRole;
  }) {
    const now = new Date().toISOString();
    const u: PlatformUserRecord = {
      id: this.nextId++,
      email: input.email,
      passwordHash: input.passwordHash,
      fullName: input.fullName,
      isActive: true,
      lastLoginAt: null,
      createdAt: now
    };
    this.users.push(u);
    this.memberships.push({
      organizationId: input.organizationId,
      platformUserId: u.id,
      role: input.role,
      joinedAt: now
    });
    return (await this.findMember(input.organizationId, u.id))!;
  }
  async updateMemberRole(input: { organizationId: number; userId: number; role: OrgRole }) {
    const m = this.memberships.find(
      (x) => x.organizationId === input.organizationId && x.platformUserId === input.userId
    );
    if (!m) return null;
    m.role = input.role;
    return this.findMember(input.organizationId, input.userId);
  }
  async removeMember(input: { organizationId: number; userId: number }) {
    const idx = this.memberships.findIndex(
      (x) => x.organizationId === input.organizationId && x.platformUserId === input.userId
    );
    if (idx === -1) return false;
    this.memberships.splice(idx, 1);
    return true;
  }

  // ProjectsRepository
  async listProjects(organizationId: number, includeArchived: boolean) {
    return this.projects
      .filter((p) => p.organizationId === organizationId && (includeArchived || !p.archivedAt))
      .map((p) => ({
        ...p,
        environments: this.environments.filter((e) => e.projectId === p.id)
      }));
  }
  async findProjectById(organizationId: number, projectId: number) {
    const p = this.projects.find((x) => x.organizationId === organizationId && x.id === projectId);
    if (!p) return null;
    return { ...p, environments: this.environments.filter((e) => e.projectId === p.id) };
  }
  async projectKeyExists(organizationId: number, projectKey: string) {
    return this.projects.some(
      (p) => p.organizationId === organizationId && p.projectKey === projectKey
    );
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
    this.recordAudit(input.organizationId, project.id, null, input.createdBy, 'PROJECT_CREATED', 'PROJECT', project.id, null);
    return (await this.findProjectById(input.organizationId, project.id))!;
  }
  async updateProject(input: {
    organizationId: number;
    projectId: number;
    name?: string;
    description?: string | null;
    archived?: boolean;
  }) {
    const p = this.projects.find(
      (x) => x.organizationId === input.organizationId && x.id === input.projectId
    );
    if (!p) return null;
    if (input.name !== undefined) p.name = input.name;
    if (input.description !== undefined) p.description = input.description;
    if (input.archived !== undefined) p.archivedAt = input.archived ? new Date().toISOString() : null;
    return this.findProjectById(input.organizationId, input.projectId);
  }
  async listEnvironments(organizationId: number, projectId: number) {
    return this.environments.filter(
      (e) => e.organizationId === organizationId && e.projectId === projectId
    );
  }
  async findEnvironmentById(organizationId: number, environmentId: number) {
    return (
      this.environments.find(
        (e) => e.organizationId === organizationId && e.id === environmentId
      ) ?? null
    );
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
    actorUserId: number;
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
  async listSdkKeys(organizationId: number, projectId: number, environmentId: number) {
    return this.sdkKeys
      .filter(
        (k) =>
          k.organizationId === organizationId &&
          k.projectId === projectId &&
          k.environmentId === environmentId
      )
      .map(({ keyHash: _h, ...pub }) => pub);
  }
  async findSdkKeyById(organizationId: number, environmentId: number, keyId: number) {
    const found = this.sdkKeys.find(
      (k) =>
        k.organizationId === organizationId && k.environmentId === environmentId && k.id === keyId
    );
    if (!found) return null;
    const { keyHash: _h, ...pub } = found;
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
    const record = {
      id: this.nextId++,
      organizationId: input.organizationId,
      projectId: input.projectId,
      environmentId: input.environmentId,
      name: input.name,
      keyType: input.keyType,
      keyPrefix: input.keyPrefix,
      keyHash: input.keyHash,
      isActive: true,
      expiresAt: null,
      lastUsedAt: null,
      createdBy: input.createdBy,
      createdAt: new Date().toISOString()
    };
    this.sdkKeys.push(record);
    const { keyHash: _h, ...pub } = record;
    return pub;
  }
  async rotateSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    oldKeyId: number;
    oldKeyExpiresAt: Date | null;
    deactivateOldNow: boolean;
    newName: string;
    keyType: SdkKeyType;
    keyPrefix: string;
    keyHash: string;
    actorUserId: number;
  }) {
    const old = this.sdkKeys.find((k) => k.id === input.oldKeyId);
    if (old) {
      old.isActive = !input.deactivateOldNow;
      old.expiresAt = input.oldKeyExpiresAt ? input.oldKeyExpiresAt.toISOString() : null;
    }
    return this.createSdkKey({
      organizationId: input.organizationId,
      projectId: input.projectId,
      environmentId: input.environmentId,
      name: input.newName,
      keyType: input.keyType,
      keyPrefix: input.keyPrefix,
      keyHash: input.keyHash,
      createdBy: input.actorUserId
    });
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
  async findEnvironment(organizationId: number, environmentId: number) {
    return this.findEnvironmentById(organizationId, environmentId);
  }
  async listFlagsByEnvironment(
    organizationId: number,
    environmentId: number,
    includeArchived: boolean
  ) {
    return this.flags.filter(
      (f) =>
        f.organizationId === organizationId &&
        f.environmentId === environmentId &&
        (includeArchived || !f.archivedAt)
    );
  }
  async findFlagById(organizationId: number, flagId: number) {
    return this.flags.find((f) => f.organizationId === organizationId && f.id === flagId) ?? null;
  }
  async findFlagByKey(organizationId: number, environmentId: number, flagKey: string) {
    return (
      this.flags.find(
        (f) =>
          f.organizationId === organizationId &&
          f.environmentId === environmentId &&
          f.flagKey === flagKey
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
    this.bumpEnvVersion(input.environmentId);
    this.rollouts.unshift({
      id: this.nextId++,
      organizationId: input.organizationId,
      environmentId: input.environmentId,
      featureFlagId: flag.id,
      configVersion: 1,
      previousEnabled: flag.isEnabled,
      newEnabled: flag.isEnabled,
      previousPercentage: flag.rolloutPercentage,
      newPercentage: flag.rolloutPercentage,
      previousTargeting: null,
      newTargeting: flag.targetingRules,
      changeReason: input.changeReason ?? 'Initial flag creation',
      changedBy: input.actorUserId,
      createdAt: now
    });
    this.recordAudit(
      input.organizationId,
      input.projectId,
      input.environmentId,
      input.actorUserId,
      'FLAG_CREATED',
      'FEATURE_FLAG',
      flag.id,
      input.changeReason ?? null
    );
    return flag;
  }
  async updateFlag(input: UpdateFlagPersistenceInput) {
    const flag = await this.findFlagById(input.organizationId, input.flagId);
    if (!flag) return null;
    const prevEnabled = flag.isEnabled;
    const prevPct = flag.rolloutPercentage;
    const prevTargeting = flag.targetingRules;

    if (input.name !== undefined) flag.name = input.name;
    if (input.description !== undefined) flag.description = input.description;
    if (input.defaultValue !== undefined) flag.defaultValue = input.defaultValue;
    if (input.enabledValue !== undefined) flag.enabledValue = input.enabledValue;
    if (input.isEnabled !== undefined) flag.isEnabled = input.isEnabled;
    if (input.rolloutPercentage !== undefined) flag.rolloutPercentage = input.rolloutPercentage;
    if (input.targetingRules !== undefined) flag.targetingRules = input.targetingRules;
    if (input.prerequisiteFlagId !== undefined) flag.prerequisiteFlagId = input.prerequisiteFlagId;
    if (input.isPermanent !== undefined) flag.isPermanent = input.isPermanent;
    if (input.staleAfterDays !== undefined) flag.staleAfterDays = input.staleAfterDays;
    flag.configVersion += 1;
    flag.updatedBy = input.actorUserId;
    flag.updatedAt = new Date().toISOString();

    this.bumpEnvVersion(flag.environmentId);
    this.rollouts.unshift({
      id: this.nextId++,
      organizationId: flag.organizationId,
      environmentId: flag.environmentId,
      featureFlagId: flag.id,
      configVersion: flag.configVersion,
      previousEnabled: prevEnabled,
      newEnabled: flag.isEnabled,
      previousPercentage: prevPct,
      newPercentage: flag.rolloutPercentage,
      previousTargeting: prevTargeting,
      newTargeting: flag.targetingRules,
      changeReason: input.changeReason ?? null,
      changedBy: input.actorUserId,
      createdAt: flag.updatedAt
    });
    this.recordAudit(
      flag.organizationId,
      flag.projectId,
      flag.environmentId,
      input.actorUserId,
      input.auditAction ?? 'FLAG_UPDATED',
      'FEATURE_FLAG',
      flag.id,
      input.changeReason ?? null
    );
    return flag;
  }
  async archiveFlag(input: {
    organizationId: number;
    flagId: number;
    actorUserId: number;
    changeReason?: string | null;
  }) {
    const flag = await this.findFlagById(input.organizationId, input.flagId);
    if (!flag) return null;
    flag.archivedAt = new Date().toISOString();
    flag.isEnabled = false;
    flag.configVersion += 1;
    this.bumpEnvVersion(flag.environmentId);
    this.recordAudit(
      flag.organizationId,
      flag.projectId,
      flag.environmentId,
      input.actorUserId,
      'FLAG_ARCHIVED',
      'FEATURE_FLAG',
      flag.id,
      input.changeReason ?? null
    );
    return flag;
  }
  async listRollouts(organizationId: number, flagId: number) {
    return this.rollouts.filter(
      (r) => r.organizationId === organizationId && r.featureFlagId === flagId
    );
  }

  // AuditRepository
  async listAuditLogs(query: AuditListQuery) {
    const filtered = this.auditLogs.filter((a) => {
      if (a.organizationId !== query.organizationId) return false;
      if (query.projectId !== undefined && a.projectId !== query.projectId) return false;
      if (query.environmentId !== undefined && a.environmentId !== query.environmentId) return false;
      if (query.action !== undefined && a.action !== query.action) return false;
      return true;
    });
    return {
      items: filtered.slice(query.offset, query.offset + query.limit),
      total: filtered.length
    };
  }

  private bumpEnvVersion(envId: number) {
    const env = this.environments.find((e) => e.id === envId);
    if (env) env.configVersion += 1;
  }

  private recordAudit(
    organizationId: number,
    projectId: number | null,
    environmentId: number | null,
    actorUserId: number,
    action: string,
    resourceType: string,
    resourceId: number,
    reason: string | null
  ) {
    const user = this.users.find((u) => u.id === actorUserId);
    this.auditLogs.unshift({
      id: this.nextId++,
      organizationId,
      projectId,
      environmentId,
      actorUserId,
      actorEmail: user?.email ?? null,
      actorName: user?.fullName ?? null,
      action,
      resourceType,
      resourceId,
      reason,
      metadata: null,
      createdAt: new Date().toISOString()
    });
  }
}

function createPhase4TestApp() {
  const store = new InMemoryPhase4Store();
  return createApp({
    enableRequestLogging: false,
    enableRateLimit: false,
    jwtAccessSecret: 'test-jwt-secret-key-for-phase-4-flag-management',
    jwtAccessExpiresIn: '15m',
    refreshTokenTtlDays: 7,
    bcryptRounds: 4,
    authRepo: store,
    organizationsRepo: store,
    projectsRepo: store,
    flagsRepo: store,
    auditRepo: store
  });
}

describe('Phase 4 — Projects, Environments, SDK Keys, Flags, Kill Switch & Promotion', () => {
  it('creates projects with default environments and manages SDK key creation/rotation', async () => {
    const app = createPhase4TestApp();

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'asha@shopsphere.local',
      password: 'Password123!',
      fullName: 'Asha Patel',
      organizationName: 'ShopSphere'
    });
    const token = reg.body.tokens.accessToken;
    const orgId = reg.body.organizations[0].id;

    const projRes = await request(app)
      .post(`/api/v1/organizations/${orgId}/projects`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'ShopSphere Web', description: 'Checkout & storefront' });

    expect(projRes.status).toBe(201);
    const project = projRes.body.project;
    expect(project.projectKey).toBe('shopsphere-web');
    expect(project.environments.map((e: EnvironmentRecord) => e.envKey)).toEqual([
      'development',
      'staging',
      'production'
    ]);

    const prodEnv = project.environments.find((e: EnvironmentRecord) => e.envKey === 'production');
    expect(prodEnv.isProduction).toBe(true);

    // Create SERVER SDK key (plaintext shown once)
    const keyRes = await request(app)
      .post(
        `/api/v1/organizations/${orgId}/projects/${project.id}/environments/${prodEnv.id}/sdk-keys`
      )
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Prod Backend Key', keyType: 'SERVER' });

    expect(keyRes.status).toBe(201);
    expect(keyRes.body.sdkKey.plaintextKey).toMatch(/^ff_srv_/);
    const oldKeyId = keyRes.body.sdkKey.id;

    // Listing keys must never expose plaintextKey or keyHash
    const listKeys = await request(app)
      .get(
        `/api/v1/organizations/${orgId}/projects/${project.id}/environments/${prodEnv.id}/sdk-keys`
      )
      .set('Authorization', `Bearer ${token}`);
    expect(listKeys.status).toBe(200);
    expect(listKeys.body.sdkKeys[0].plaintextKey).toBeUndefined();
    expect(listKeys.body.sdkKeys[0].keyHash).toBeUndefined();

    // Rotating key creates a new key and sets grace-period expiry on the old key
    const rotRes = await request(app)
      .post(
        `/api/v1/organizations/${orgId}/projects/${project.id}/environments/${prodEnv.id}/sdk-keys/${oldKeyId}/rotate`
      )
      .set('Authorization', `Bearer ${token}`)
      .send({ gracePeriodHours: 24 });

    expect(rotRes.status).toBe(201);
    expect(rotRes.body.sdkKey.plaintextKey).toMatch(/^ff_srv_/);

    const afterRotate = await request(app)
      .get(
        `/api/v1/organizations/${orgId}/projects/${project.id}/environments/${prodEnv.id}/sdk-keys`
      )
      .set('Authorization', `Bearer ${token}`);
    const oldKeyAfter = afterRotate.body.sdkKeys.find((k: SdkKeyPublic) => k.id === oldKeyId);
    expect(oldKeyAfter.isActive).toBe(true);
    expect(oldKeyAfter.expiresAt).toBeTruthy();
  });

  it('validates typed flags, enforces production kill-switch audit reason, and supports env promotion', async () => {
    const app = createPhase4TestApp();

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'dev@shopsphere.local',
      password: 'Password123!',
      fullName: 'Rohan Dev',
      organizationName: 'ShopSphere'
    });
    const token = reg.body.tokens.accessToken;
    const orgId = reg.body.organizations[0].id;

    const projRes = await request(app)
      .post(`/api/v1/organizations/${orgId}/projects`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'ShopSphere Store' });
    const project = projRes.body.project;
    const stagingEnv = project.environments.find((e: EnvironmentRecord) => e.envKey === 'staging');
    const prodEnv = project.environments.find((e: EnvironmentRecord) => e.envKey === 'production');

    // Type mismatch is rejected
    const badFlag = await request(app)
      .post(`/api/v1/organizations/${orgId}/environments/${stagingEnv.id}/flags`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        flagKey: 'new_checkout',
        name: 'New Checkout',
        flagType: 'BOOLEAN',
        defaultValue: 'not-a-boolean',
        enabledValue: true
      });
    expect(badFlag.status).toBe(400);

    // Create flag in staging
    const stagingFlag = await request(app)
      .post(`/api/v1/organizations/${orgId}/environments/${stagingEnv.id}/flags`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        flagKey: 'new_checkout',
        name: 'New Checkout',
        flagType: 'BOOLEAN',
        defaultValue: false,
        enabledValue: true,
        isEnabled: true,
        rolloutPercentage: 25,
        targetingRules: {
          operator: 'AND',
          rules: [{ attribute: 'plan', operator: 'EQUALS', value: 'premium' }]
        }
      });
    expect(stagingFlag.status).toBe(201);

    // Preview promotion from staging -> production shows CREATE
    const previewRes = await request(app)
      .post(`/api/v1/organizations/${orgId}/projects/${project.id}/promote/preview`)
      .set('Authorization', `Bearer ${token}`)
      .send({ sourceEnvironmentId: stagingEnv.id, targetEnvironmentId: prodEnv.id });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.diffs).toHaveLength(1);
    expect(previewRes.body.diffs[0].action).toBe('CREATE');

    // Apply promotion
    const applyRes = await request(app)
      .post(`/api/v1/organizations/${orgId}/projects/${project.id}/promote/apply`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sourceEnvironmentId: stagingEnv.id,
        targetEnvironmentId: prodEnv.id,
        changeReason: 'Verified in staging, rolling out 25% to production'
      });
    expect(applyRes.status).toBe(200);
    expect(applyRes.body).toEqual({ createdCount: 1, updatedCount: 0, skippedCount: 0 });

    const prodFlagsRes = await request(app)
      .get(`/api/v1/organizations/${orgId}/environments/${prodEnv.id}/flags`)
      .set('Authorization', `Bearer ${token}`);
    const prodFlag = prodFlagsRes.body.flags[0];
    expect(prodFlag.flagKey).toBe('new_checkout');
    expect(prodFlag.rolloutPercentage).toBe(25);

    // Kill-switch in production WITHOUT changeReason must fail
    const badKillSwitch = await request(app)
      .post(`/api/v1/organizations/${orgId}/flags/${prodFlag.id}/toggle`)
      .set('Authorization', `Bearer ${token}`)
      .send({ isEnabled: false });
    expect(badKillSwitch.status).toBe(400);

    // Kill-switch WITH changeReason succeeds and records rollout + audit history
    const killSwitch = await request(app)
      .post(`/api/v1/organizations/${orgId}/flags/${prodFlag.id}/toggle`)
      .set('Authorization', `Bearer ${token}`)
      .send({ isEnabled: false, changeReason: 'Checkout 500 error spike after deploy' });
    expect(killSwitch.status).toBe(200);
    expect(killSwitch.body.flag.isEnabled).toBe(false);
    expect(killSwitch.body.flag.configVersion).toBe(2);

    const rolloutsRes = await request(app)
      .get(`/api/v1/organizations/${orgId}/flags/${prodFlag.id}/rollouts`)
      .set('Authorization', `Bearer ${token}`);
    expect(rolloutsRes.status).toBe(200);
    expect(rolloutsRes.body.rollouts[0].changeReason).toBe(
      'Checkout 500 error spike after deploy'
    );

    const auditRes = await request(app)
      .get(`/api/v1/organizations/${orgId}/audit-logs?action=FLAG_KILL_SWITCH_TRIGGERED`)
      .set('Authorization', `Bearer ${token}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.auditLogs).toHaveLength(1);
    expect(auditRes.body.auditLogs[0].reason).toBe('Checkout 500 error spike after deploy');
  });

  it('enforces VIEWER read-only RBAC and cross-tenant isolation on projects and flags', async () => {
    const app = createPhase4TestApp();

    const org1 = await request(app).post('/api/v1/auth/register').send({
      email: 'admin1@shopsphere.local',
      password: 'Password123!',
      fullName: 'Admin 1',
      organizationName: 'ShopSphere'
    });
    const org2 = await request(app).post('/api/v1/auth/register').send({
      email: 'admin2@nimbuspay.local',
      password: 'Password123!',
      fullName: 'Admin 2',
      organizationName: 'NimbusPay'
    });

    const org1Id = org1.body.organizations[0].id;
    const org1Token = org1.body.tokens.accessToken;
    const org2Token = org2.body.tokens.accessToken;

    // Provision a VIEWER in org 1
    await request(app)
      .post(`/api/v1/organizations/${org1Id}/members`)
      .set('Authorization', `Bearer ${org1Token}`)
      .send({
        email: 'viewer@shopsphere.local',
        role: 'VIEWER',
        fullName: 'Viewer',
        temporaryPassword: 'ViewerPassword123!'
      });

    const viewerLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'viewer@shopsphere.local',
      password: 'ViewerPassword123!'
    });
    const viewerToken = viewerLogin.body.tokens.accessToken;

    // VIEWER cannot create a project (403), but CAN read projects (200)
    const viewerCreateProj = await request(app)
      .post(`/api/v1/organizations/${org1Id}/projects`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ name: 'Blocked' });
    expect(viewerCreateProj.status).toBe(403);

    const viewerListProj = await request(app)
      .get(`/api/v1/organizations/${org1Id}/projects`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerListProj.status).toBe(200);

    // Org 2 admin cannot access Org 1 projects or audit logs
    const crossTenantProj = await request(app)
      .get(`/api/v1/organizations/${org1Id}/projects`)
      .set('Authorization', `Bearer ${org2Token}`);
    expect(crossTenantProj.status).toBe(403);

    const crossTenantAudit = await request(app)
      .get(`/api/v1/organizations/${org1Id}/audit-logs`)
      .set('Authorization', `Bearer ${org2Token}`);
    expect(crossTenantAudit.status).toBe(403);
  });
});
