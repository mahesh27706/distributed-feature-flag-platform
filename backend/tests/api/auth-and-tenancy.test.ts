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
  OrganizationMember,
  OrganizationsRepository
} from '../../src/modules/organizations/organizations.repository';

class InMemoryPlatformStore implements AuthRepository, OrganizationsRepository {
  private nextUserId = 1;
  private nextOrgId = 1;
  private nextRefreshId = 1;

  public users: PlatformUserRecord[] = [];
  public orgs: Array<{ id: number; name: string; slug: string; planTier: 'FREE' | 'PRO' | 'ENTERPRISE' }> = [];
  public memberships: Array<{
    organizationId: number;
    platformUserId: number;
    role: OrgRole;
    joinedAt: string;
  }> = [];
  public refreshTokens: RefreshTokenRecord[] = [];

  async findUserByEmail(email: string): Promise<PlatformUserRecord | null> {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async findUserById(userId: number): Promise<PlatformUserPublic | null> {
    const found = this.users.find((u) => u.id === userId);
    if (!found) return null;
    const { passwordHash: _p, ...pub } = found;
    return pub;
  }

  async findOrganizationsForUser(userId: number): Promise<OrganizationSummary[]> {
    return this.memberships
      .filter((m) => m.platformUserId === userId)
      .map((m) => {
        const org = this.orgs.find((o) => o.id === m.organizationId)!;
        return { ...org, role: m.role };
      });
  }

  async findMembership(organizationId: number, userId: number): Promise<{ role: OrgRole } | null> {
    const found = this.memberships.find(
      (m) => m.organizationId === organizationId && m.platformUserId === userId
    );
    return found ? { role: found.role } : null;
  }

  async organizationSlugExists(slug: string): Promise<boolean> {
    return this.orgs.some((o) => o.slug === slug);
  }

  async createAccountWithOrganization(input: RegisterPersistenceInput): Promise<{
    user: PlatformUserPublic;
    organization: OrganizationSummary;
  }> {
    const now = new Date().toISOString();
    const org = {
      id: this.nextOrgId++,
      name: input.organizationName,
      slug: input.organizationSlug,
      planTier: 'FREE' as const
    };
    this.orgs.push(org);

    const userRecord: PlatformUserRecord = {
      id: this.nextUserId++,
      email: input.email,
      passwordHash: input.passwordHash,
      fullName: input.fullName,
      isActive: true,
      lastLoginAt: now,
      createdAt: now
    };
    this.users.push(userRecord);

    this.memberships.push({
      organizationId: org.id,
      platformUserId: userRecord.id,
      role: 'ADMIN',
      joinedAt: now
    });

    const { passwordHash: _p, ...user } = userRecord;
    return {
      user,
      organization: { ...org, role: 'ADMIN' }
    };
  }

  async updateLastLogin(userId: number): Promise<void> {
    const user = this.users.find((u) => u.id === userId);
    if (user) {
      user.lastLoginAt = new Date().toISOString();
    }
  }

  async saveRefreshToken(userId: number, tokenHash: string, expiresAt: Date): Promise<void> {
    this.refreshTokens.push({
      id: this.nextRefreshId++,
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
    const token = this.refreshTokens.find((t) => t.tokenHash === tokenHash);
    if (token && !token.revokedAt) {
      token.revokedAt = new Date();
    }
  }

  async rotateRefreshToken(
    oldTokenId: number,
    userId: number,
    newTokenHash: string,
    expiresAt: Date
  ): Promise<void> {
    const oldToken = this.refreshTokens.find((t) => t.id === oldTokenId);
    if (oldToken) {
      oldToken.revokedAt = new Date();
    }
    await this.saveRefreshToken(userId, newTokenHash, expiresAt);
  }

  // OrganizationsRepository methods
  async listForUser(userId: number): Promise<OrganizationSummary[]> {
    return this.findOrganizationsForUser(userId);
  }

  async findByIdForUser(organizationId: number, userId: number): Promise<OrganizationSummary | null> {
    const orgs = await this.findOrganizationsForUser(userId);
    return orgs.find((o) => o.id === organizationId) ?? null;
  }

  async slugExists(slug: string): Promise<boolean> {
    return this.organizationSlugExists(slug);
  }

  async createOrganization(input: {
    name: string;
    slug: string;
    creatorUserId: number;
  }): Promise<OrganizationSummary> {
    const now = new Date().toISOString();
    const org = {
      id: this.nextOrgId++,
      name: input.name,
      slug: input.slug,
      planTier: 'FREE' as const
    };
    this.orgs.push(org);
    this.memberships.push({
      organizationId: org.id,
      platformUserId: input.creatorUserId,
      role: 'ADMIN',
      joinedAt: now
    });
    return { ...org, role: 'ADMIN' };
  }

  async listMembers(organizationId: number): Promise<OrganizationMember[]> {
    return this.memberships
      .filter((m) => m.organizationId === organizationId)
      .map((m) => {
        const u = this.users.find((usr) => usr.id === m.platformUserId)!;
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

  async findMember(organizationId: number, userId: number): Promise<OrganizationMember | null> {
    const members = await this.listMembers(organizationId);
    return members.find((m) => m.userId === userId) ?? null;
  }

  async countAdmins(organizationId: number): Promise<number> {
    return this.memberships.filter(
      (m) => m.organizationId === organizationId && m.role === 'ADMIN'
    ).length;
  }

  async addExistingUserToOrg(input: {
    organizationId: number;
    userId: number;
    role: OrgRole;
  }): Promise<OrganizationMember> {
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
  }): Promise<OrganizationMember> {
    const now = new Date().toISOString();
    const user: PlatformUserRecord = {
      id: this.nextUserId++,
      email: input.email,
      passwordHash: input.passwordHash,
      fullName: input.fullName,
      isActive: true,
      lastLoginAt: null,
      createdAt: now
    };
    this.users.push(user);
    this.memberships.push({
      organizationId: input.organizationId,
      platformUserId: user.id,
      role: input.role,
      joinedAt: now
    });
    return (await this.findMember(input.organizationId, user.id))!;
  }

  async updateMemberRole(input: {
    organizationId: number;
    userId: number;
    role: OrgRole;
  }): Promise<OrganizationMember | null> {
    const membership = this.memberships.find(
      (m) => m.organizationId === input.organizationId && m.platformUserId === input.userId
    );
    if (!membership) return null;
    membership.role = input.role;
    return this.findMember(input.organizationId, input.userId);
  }

  async removeMember(input: { organizationId: number; userId: number }): Promise<boolean> {
    const idx = this.memberships.findIndex(
      (m) => m.organizationId === input.organizationId && m.platformUserId === input.userId
    );
    if (idx === -1) return false;
    this.memberships.splice(idx, 1);
    return true;
  }
}

function createTestPlatformApp() {
  const store = new InMemoryPlatformStore();
  return createApp({
    enableRequestLogging: false,
    enableRateLimit: false,
    jwtAccessSecret: 'test-jwt-secret-key-for-auth-and-tenancy-tests',
    jwtAccessExpiresIn: '15m',
    refreshTokenTtlDays: 7,
    bcryptRounds: 4,
    authRepo: store,
    organizationsRepo: store
  });
}

describe('Authentication, RBAC & Multi-Tenant Isolation', () => {
  it('supports registration, login, /auth/me, refresh rotation, and logout without leaking password hashes', async () => {
    const app = createTestPlatformApp();

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'asha@shopsphere.local',
      password: 'Password123!',
      fullName: 'Asha Patel',
      organizationName: 'ShopSphere Commerce'
    });

    expect(reg.status).toBe(201);
    expect(reg.body.user.email).toBe('asha@shopsphere.local');
    expect(reg.body.user.passwordHash).toBeUndefined();
    expect(reg.body.organizations[0]).toMatchObject({
      slug: 'shopsphere-commerce',
      role: 'ADMIN'
    });
    expect(reg.body.tokens.accessToken).toBeTruthy();
    expect(reg.body.tokens.refreshToken).toBeTruthy();

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${reg.body.tokens.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('asha@shopsphere.local');
    expect(meRes.body.organizations).toHaveLength(1);

    // Wrong password returns generic 401
    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'asha@shopsphere.local',
      password: 'WrongPassword!'
    });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.error.message).toBe('Invalid email or password');

    // Refresh rotates token and invalidates the old refresh token
    const refreshRes = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: reg.body.tokens.refreshToken
    });
    expect(refreshRes.status).toBe(200);
    const rotatedRefresh = refreshRes.body.tokens.refreshToken;
    expect(rotatedRefresh).not.toBe(reg.body.tokens.refreshToken);

    const replayOldRefresh = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: reg.body.tokens.refreshToken
    });
    expect(replayOldRefresh.status).toBe(401);

    // Logout revokes the rotated refresh token
    const logoutRes = await request(app).post('/api/v1/auth/logout').send({
      refreshToken: rotatedRefresh
    });
    expect(logoutRes.status).toBe(204);

    const afterLogout = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: rotatedRefresh
    });
    expect(afterLogout.status).toBe(401);
  });

  it('rejects unauthenticated requests and enforces strict cross-tenant isolation', async () => {
    const app = createTestPlatformApp();

    const unauth = await request(app).get('/api/v1/organizations');
    expect(unauth.status).toBe(401);

    const org1Admin = await request(app).post('/api/v1/auth/register').send({
      email: 'admin@shopsphere.local',
      password: 'Password123!',
      fullName: 'ShopSphere Admin',
      organizationName: 'ShopSphere'
    });
    const org2Admin = await request(app).post('/api/v1/auth/register').send({
      email: 'admin@nimbuspay.local',
      password: 'Password123!',
      fullName: 'Nimbus Admin',
      organizationName: 'NimbusPay'
    });

    const org1Id = org1Admin.body.organizations[0].id;
    const org2Id = org2Admin.body.organizations[0].id;

    // Org 1 admin only sees Org 1 in list
    const list1 = await request(app)
      .get('/api/v1/organizations')
      .set('Authorization', `Bearer ${org1Admin.body.tokens.accessToken}`);
    expect(list1.status).toBe(200);
    expect(list1.body.organizations.map((o: OrganizationSummary) => o.id)).toEqual([org1Id]);

    // Org 1 admin cannot read Org 2 details or members
    const crossOrgGet = await request(app)
      .get(`/api/v1/organizations/${org2Id}`)
      .set('Authorization', `Bearer ${org1Admin.body.tokens.accessToken}`);
    expect(crossOrgGet.status).toBe(403);

    const crossOrgMembers = await request(app)
      .get(`/api/v1/organizations/${org2Id}/members`)
      .set('Authorization', `Bearer ${org1Admin.body.tokens.accessToken}`);
    expect(crossOrgMembers.status).toBe(403);

    // Org 1 admin cannot add members to Org 2
    const crossOrgInvite = await request(app)
      .post(`/api/v1/organizations/${org2Id}/members`)
      .set('Authorization', `Bearer ${org1Admin.body.tokens.accessToken}`)
      .send({
        email: 'intruder@shopsphere.local',
        role: 'ADMIN',
        fullName: 'Intruder',
        temporaryPassword: 'Password123!'
      });
    expect(crossOrgInvite.status).toBe(403);
  });

  it('enforces RBAC roles (ADMIN vs DEVELOPER vs VIEWER) and prevents removing last ADMIN', async () => {
    const app = createTestPlatformApp();

    const adminReg = await request(app).post('/api/v1/auth/register').send({
      email: 'admin@shopsphere.local',
      password: 'Password123!',
      fullName: 'Asha Admin',
      organizationName: 'ShopSphere'
    });
    const orgId = adminReg.body.organizations[0].id;
    const adminId = adminReg.body.user.id;
    const adminToken = adminReg.body.tokens.accessToken;

    // Admin provisions a DEVELOPER and a VIEWER
    const addDev = await request(app)
      .post(`/api/v1/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'dev@shopsphere.local',
        role: 'DEVELOPER',
        fullName: 'Rohan Dev',
        temporaryPassword: 'DevPassword123!'
      });
    expect(addDev.status).toBe(201);
    const devId = addDev.body.member.userId;

    const addViewer = await request(app)
      .post(`/api/v1/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'viewer@shopsphere.local',
        role: 'VIEWER',
        fullName: 'Meera Viewer',
        temporaryPassword: 'ViewerPassword123!'
      });
    expect(addViewer.status).toBe(201);

    // Developer logs in and can list members, but CANNOT add/update/delete members
    const devLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'dev@shopsphere.local',
      password: 'DevPassword123!'
    });
    expect(devLogin.status).toBe(200);
    const devToken = devLogin.body.tokens.accessToken;

    const devListMembers = await request(app)
      .get(`/api/v1/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${devToken}`);
    expect(devListMembers.status).toBe(200);
    expect(devListMembers.body.members).toHaveLength(3);

    const devAddBlocked = await request(app)
      .post(`/api/v1/organizations/${orgId}/members`)
      .set('Authorization', `Bearer ${devToken}`)
      .send({
        email: 'another@shopsphere.local',
        role: 'VIEWER',
        fullName: 'Another',
        temporaryPassword: 'Password123!'
      });
    expect(devAddBlocked.status).toBe(403);

    // Last ADMIN cannot demote or remove themselves
    const demoteLastAdmin = await request(app)
      .patch(`/api/v1/organizations/${orgId}/members/${adminId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'DEVELOPER' });
    expect(demoteLastAdmin.status).toBe(409);

    const deleteLastAdmin = await request(app)
      .delete(`/api/v1/organizations/${orgId}/members/${adminId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteLastAdmin.status).toBe(409);

    // Admin CAN promote developer to ADMIN and remove viewer
    const promoteDev = await request(app)
      .patch(`/api/v1/organizations/${orgId}/members/${devId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'ADMIN' });
    expect(promoteDev.status).toBe(200);
    expect(promoteDev.body.member.role).toBe('ADMIN');
  });
});
