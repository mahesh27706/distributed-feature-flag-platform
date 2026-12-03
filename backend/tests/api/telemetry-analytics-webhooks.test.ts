import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import {
  AnalyticsRepository,
  FlagAnalytics,
  OrganizationInsights,
  ProjectInsights
} from '../../src/modules/analytics/analytics.repository';
import {
  AuthRepository,
  PlatformUserRecord,
  RefreshTokenRecord,
  RegisterPersistenceInput
} from '../../src/modules/auth/auth.repository';
import { OrgRole, OrganizationSummary, PlatformUserPublic } from '../../src/modules/auth/auth.types';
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
import { DirectTelemetryTransport } from '../../src/modules/telemetry/telemetry-pipeline';
import { TelemetryRepository } from '../../src/modules/telemetry/telemetry.repository';
import { NormalizedTelemetryEvent } from '../../src/modules/telemetry/telemetry.types';
import {
  EnvironmentWebhookRecord,
  WebhooksRepository
} from '../../src/modules/webhooks/webhooks.repository';

class InMemoryPhase8Store
  implements
    AuthRepository,
    ProjectsRepository,
    FlagsRepository,
    EvaluationRepository,
    TelemetryRepository,
    AnalyticsRepository,
    WebhooksRepository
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
  private telemetryEvents: NormalizedTelemetryEvent[] = [];
  private webhooks: Array<EnvironmentWebhookRecord & { secretHash: string }> = [];

  public get storedEventsCount(): number {
    return this.telemetryEvents.length;
  }

  // Auth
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

  // Projects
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

  // Flags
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
    if (input.isEnabled !== undefined) f.isEnabled = input.isEnabled;
    f.configVersion += 1;
    return f;
  }
  async archiveFlag() {
    return null;
  }
  async listRollouts() {
    return [];
  }

  // Evaluation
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

  // TelemetryRepository
  async resolveFlagIdsByKeys(orgId: number, envId: number, flagKeys: string[]) {
    const map = new Map<string, number>();
    for (const f of this.flags) {
      if (f.organizationId === orgId && f.environmentId === envId && flagKeys.includes(f.flagKey)) {
        map.set(f.flagKey, f.id);
      }
    }
    return map;
  }
  async insertEventsBatch(events: NormalizedTelemetryEvent[]) {
    let inserted = 0;
    for (const ev of events) {
      if (!this.telemetryEvents.some((e) => e.eventUuid === ev.eventUuid)) {
        this.telemetryEvents.push(ev);
        inserted += 1;
      }
    }
    return { inserted, deduplicated: events.length - inserted };
  }
  async pruneOlderThan(orgId: number, cutoffDate: Date) {
    const before = this.telemetryEvents.length;
    this.telemetryEvents = this.telemetryEvents.filter(
      (e) => !(e.organizationId === orgId && e.occurredAt < cutoffDate)
    );
    return { deletedTelemetry: before - this.telemetryEvents.length, deletedEvaluations: 0 };
  }

  // AnalyticsRepository
  async getOrganizationInsights(orgId: number, windowDays: number): Promise<OrganizationInsights> {
    const orgMembers = this.memberships.filter((m) => m.organizationId === orgId);
    const orgProjects = this.projects.filter((p) => p.organizationId === orgId);
    const orgFlags = this.flags.filter((f) => f.organizationId === orgId);
    const orgEvents = this.telemetryEvents.filter((e) => e.organizationId === orgId);

    return {
      windowDays,
      workforce: {
        totalMembers: orgMembers.length,
        roles: {
          ADMIN: orgMembers.filter((m) => m.role === 'ADMIN').length,
          DEVELOPER: orgMembers.filter((m) => m.role === 'DEVELOPER').length,
          VIEWER: orgMembers.filter((m) => m.role === 'VIEWER').length
        },
        activeMembersLast7Days: orgMembers.length,
        topContributors: []
      },
      portfolio: {
        totalProjects: orgProjects.length,
        totalEnvironments: this.environments.filter((e) => e.organizationId === orgId).length,
        flags: {
          totalActive: orgFlags.length,
          enabled: orgFlags.filter((f) => f.isEnabled).length,
          disabled: orgFlags.filter((f) => !f.isEnabled).length,
          archived: 0,
          stale: 0
        },
        flagTypes: {
          BOOLEAN: orgFlags.filter((f) => f.flagType === 'BOOLEAN').length,
          STRING: orgFlags.filter((f) => f.flagType === 'STRING').length,
          NUMBER: orgFlags.filter((f) => f.flagType === 'NUMBER').length,
          JSON: orgFlags.filter((f) => f.flagType === 'JSON').length
        }
      },
      releaseVelocity: {
        rolloutChanges: 0,
        killSwitchesTriggered: 0,
        promotionsCount: 0
      },
      reachAndTraffic: {
        knownApplicationUsers: 0,
        totalEvaluations: orgEvents.filter((e) => e.eventType === 'EVALUATION').length,
        totalExposures: orgEvents.filter((e) => e.eventType === 'EXPOSURE').length,
        totalConversions: orgEvents.filter((e) => e.eventType === 'CONVERSION').length,
        avgEvaluationLatencyMs: null
      },
      projects: orgProjects.map((p) => ({
        projectId: p.id,
        projectKey: p.projectKey,
        name: p.name,
        environmentCount: this.environments.filter((e) => e.projectId === p.id).length,
        activeFlags: orgFlags.filter((f) => f.projectId === p.id).length,
        enabledFlags: orgFlags.filter((f) => f.projectId === p.id && f.isEnabled).length,
        staleFlags: 0,
        evaluations: orgEvents.filter((e) => e.projectId === p.id && e.eventType === 'EVALUATION')
          .length,
        exposures: orgEvents.filter((e) => e.projectId === p.id && e.eventType === 'EXPOSURE')
          .length,
        conversions: orgEvents.filter((e) => e.projectId === p.id && e.eventType === 'CONVERSION')
          .length,
        avgLatencyMs: null
      }))
    };
  }
  async getProjectInsights(
    orgId: number,
    projectId: number,
    windowDays: number
  ): Promise<ProjectInsights> {
    const p = this.projects.find((x) => x.organizationId === orgId && x.id === projectId)!;
    const evs = this.telemetryEvents.filter(
      (e) => e.organizationId === orgId && e.projectId === projectId
    );
    const exposedUsers = new Set(
      evs.filter((e) => e.eventType === 'EXPOSURE').map((e) => e.externalUserId)
    );
    return {
      windowDays,
      project: { id: p.id, name: p.name, projectKey: p.projectKey },
      summary: {
        activeFlags: this.flags.filter((f) => f.projectId === projectId).length,
        enabledFlags: this.flags.filter((f) => f.projectId === projectId && f.isEnabled).length,
        staleFlagsCount: 0,
        totalEvaluations: evs.filter((e) => e.eventType === 'EVALUATION').length,
        uniqueEvaluatedUsers: new Set(
          evs.filter((e) => e.eventType === 'EVALUATION').map((e) => e.externalUserId)
        ).size,
        uniqueExposedUsers: exposedUsers.size,
        totalConversions: evs.filter((e) => e.eventType === 'CONVERSION').length,
        avgEvaluationLatencyMs: null
      },
      staleFlags: [],
      sdkClients: [
        {
          sdkName: '@ff-platform/sdk-js',
          sdkVersion: '0.1.0',
          eventsCount: evs.length,
          lastSeenAt: new Date().toISOString()
        }
      ],
      flagFunnelMatrix: [],
      timeseries: []
    };
  }
  async getFlagAnalytics(
    orgId: number,
    flagId: number,
    windowDays: number
  ): Promise<FlagAnalytics> {
    const f = this.flags.find((x) => x.organizationId === orgId && x.id === flagId)!;
    const evs = this.telemetryEvents.filter((e) => e.featureFlagId === flagId);
    return {
      windowDays,
      flagId: f.id,
      flagKey: f.flagKey,
      summary: {
        evaluations: evs.filter((e) => e.eventType === 'EVALUATION').length,
        exposures: evs.filter((e) => e.eventType === 'EXPOSURE').length,
        uniqueExposedUsers: new Set(
          evs.filter((e) => e.eventType === 'EXPOSURE').map((e) => e.externalUserId)
        ).size,
        conversions: evs.filter((e) => e.eventType === 'CONVERSION').length,
        cohortConversionRate: null,
        avgLatencyMs: null
      },
      reasonBreakdown: [],
      timeseries: []
    };
  }

  // WebhooksRepository
  async environmentExistsInProject(orgId: number, projectId: number, envId: number) {
    return this.environments.some(
      (e) => e.organizationId === orgId && e.projectId === projectId && e.id === envId
    );
  }
  async listWebhooks(orgId: number, envId: number) {
    return this.webhooks
      .filter((w) => w.organizationId === orgId && w.environmentId === envId)
      .map(({ secretHash: _s, ...pub }) => pub);
  }
  async listActiveWebhooksForDispatch(orgId: number, envId: number) {
    return this.webhooks
      .filter((w) => w.organizationId === orgId && w.environmentId === envId && w.isActive)
      .map((w) => ({ id: w.id, targetUrl: w.targetUrl, secretHash: w.secretHash }));
  }
  async createWebhook(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    name: string;
    targetUrl: string;
    secretHash: string;
    actorUserId: number;
  }) {
    const rec = {
      id: this.nextId++,
      organizationId: input.organizationId,
      projectId: input.projectId,
      environmentId: input.environmentId,
      name: input.name,
      targetUrl: input.targetUrl,
      secretHash: input.secretHash,
      isActive: true,
      lastTriggeredAt: null,
      createdBy: input.actorUserId,
      createdAt: new Date().toISOString()
    };
    this.webhooks.push(rec);
    const { secretHash: _s, ...pub } = rec;
    return pub;
  }
  async deleteWebhook(orgId: number, envId: number, webhookId: number) {
    const idx = this.webhooks.findIndex(
      (w) => w.organizationId === orgId && w.environmentId === envId && w.id === webhookId
    );
    if (idx === -1) return false;
    this.webhooks.splice(idx, 1);
    return true;
  }
  async markWebhookTriggered(webhookId: number) {
    const w = this.webhooks.find((x) => x.id === webhookId);
    if (w) w.lastTriggeredAt = new Date().toISOString();
  }
}

describe('Phase 8 — Telemetry Ingestion, Org/Project Insights, Retention & Webhooks', () => {
  it('ingests separated events idempotently, serves org/project insights, and dispatches signed webhooks', async () => {
    const store = new InMemoryPhase8Store();
    const webhookSpy = vi.fn(async () => new Response('ok', { status: 200 }));
    const transport = new DirectTelemetryTransport(store, 5000, 0);

    const app = createApp({
      enableRequestLogging: false,
      enableRateLimit: false,
      jwtAccessSecret: 'test-jwt-secret-key-for-phase-8-telemetry',
      jwtAccessExpiresIn: '15m',
      refreshTokenTtlDays: 7,
      bcryptRounds: 4,
      telemetryTransport: transport,
      webhookFetchImpl: webhookSpy as unknown as typeof fetch,
      authRepo: store,
      projectsRepo: store,
      flagsRepo: store,
      evaluationRepo: store,
      telemetryRepo: store,
      analyticsRepo: store,
      webhooksRepo: store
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
        isEnabled: true,
        rolloutPercentage: 50
      });
    const flagId = flagRes.body.flag.id;

    const keyRes = await request(app)
      .post(
        `/api/v1/organizations/${orgId}/projects/${project.id}/environments/${prodEnv.id}/sdk-keys`
      )
      .set('Authorization', `Bearer ${jwt}`)
      .send({ name: 'Prod Key', keyType: 'SERVER' });
    const sdkKey = keyRes.body.sdkKey.plaintextKey;

    // 1. Register a webhook on production and trigger a flag update
    const whRes = await request(app)
      .post(
        `/api/v1/organizations/${orgId}/projects/${project.id}/environments/${prodEnv.id}/webhooks`
      )
      .set('Authorization', `Bearer ${jwt}`)
      .send({ name: 'Slack Prod Alerts', targetUrl: 'https://hooks.example.com/prod' });
    expect(whRes.status).toBe(201);
    expect(whRes.body.signingSecret).toMatch(/^whsec_/);

    await request(app)
      .patch(`/api/v1/organizations/${orgId}/flags/${flagId}`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({ isEnabled: false, changeReason: 'Testing webhook notification' });

    await new Promise((r) => setTimeout(r, 20));
    expect(webhookSpy).toHaveBeenCalledTimes(1);
    const [, whInit] = webhookSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect((whInit.headers as Record<string, string>)['X-FF-Signature-256']).toMatch(/^sha256=/);

    // 2. Ingest EVALUATION, EXPOSURE, and CONVERSION events + test idempotent deduplication
    const ingestRes = await request(app)
      .post('/api/v1/telemetry/events')
      .set('X-SDK-Key', sdkKey)
      .send({
        events: [
          {
            eventId: 'evt-eval-0001',
            eventType: 'EVALUATION',
            flagKey: 'new_checkout',
            userId: 'customer_1001',
            value: true,
            sdkName: '@ff-platform/sdk-js',
            sdkVersion: '0.1.0'
          },
          {
            eventId: 'evt-exp-0001',
            eventType: 'EXPOSURE',
            flagKey: 'new_checkout',
            userId: 'customer_1001',
            value: true,
            sdkName: '@ff-platform/sdk-js',
            sdkVersion: '0.1.0'
          }
        ]
      });
    expect(ingestRes.status).toBe(202);
    expect(ingestRes.body.accepted).toBe(2);

    // Duplicate eventId is ignored idempotently
    await request(app)
      .post('/api/v1/telemetry/exposures')
      .set('X-SDK-Key', sdkKey)
      .send({
        eventId: 'evt-exp-0001',
        flagKey: 'new_checkout',
        userId: 'customer_1001',
        value: true
      });

    await request(app)
      .post('/api/v1/telemetry/conversions')
      .set('X-SDK-Key', sdkKey)
      .send({
        eventId: 'evt-conv-0001',
        eventName: 'checkout_completed',
        flagKey: 'new_checkout',
        userId: 'customer_1001',
        properties: { orderTotal: 1499 }
      });

    expect(store.storedEventsCount).toBe(3);

    // 3. Query Organization & Project Intelligence + Flag Analytics
    const orgInsights = await request(app)
      .get(`/api/v1/organizations/${orgId}/insights?days=30`)
      .set('Authorization', `Bearer ${jwt}`);
    expect(orgInsights.status).toBe(200);
    expect(orgInsights.body.workforce.totalMembers).toBe(1);
    expect(orgInsights.body.portfolio.totalProjects).toBe(1);
    expect(orgInsights.body.reachAndTraffic).toMatchObject({
      totalEvaluations: 1,
      totalExposures: 1,
      totalConversions: 1
    });

    const projInsights = await request(app)
      .get(`/api/v1/organizations/${orgId}/projects/${project.id}/insights?days=30`)
      .set('Authorization', `Bearer ${jwt}`);
    expect(projInsights.status).toBe(200);
    expect(projInsights.body.summary.uniqueExposedUsers).toBe(1);
    expect(projInsights.body.sdkClients[0].sdkName).toBe('@ff-platform/sdk-js');

    const flagAnalytics = await request(app)
      .get(`/api/v1/organizations/${orgId}/flags/${flagId}/analytics?days=30`)
      .set('Authorization', `Bearer ${jwt}`);
    expect(flagAnalytics.status).toBe(200);
    expect(flagAnalytics.body.summary.conversions).toBe(1);

    // 4. Cross-tenant isolation blocks another org from seeing ShopSphere insights
    const org2 = await request(app).post('/api/v1/auth/register').send({
      email: 'admin@nimbus.local',
      password: 'Password123!',
      fullName: 'Nimbus',
      organizationName: 'NimbusPay'
    });
    const crossTenant = await request(app)
      .get(`/api/v1/organizations/${orgId}/insights`)
      .set('Authorization', `Bearer ${org2.body.tokens.accessToken}`);
    expect(crossTenant.status).toBe(403);

    await transport.close();
  });
});
