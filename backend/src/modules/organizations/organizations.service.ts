import {
  BadRequestError,
  ConflictError,
  NotFoundError
} from '../../common/errors/app-error';
import { toSlug } from '../../common/utils/slug';
import { OrgRole, OrganizationSummary } from '../auth/auth.types';
import { hashPassword } from '../auth/password';
import { OrganizationMember, OrganizationsRepository } from './organizations.repository';

export class OrganizationsService {
  constructor(
    private readonly repo: OrganizationsRepository,
    private readonly bcryptRounds = 10
  ) {}

  async listForUser(userId: number): Promise<OrganizationSummary[]> {
    return this.repo.listForUser(userId);
  }

  async getByIdForUser(organizationId: number, userId: number): Promise<OrganizationSummary> {
    const org = await this.repo.findByIdForUser(organizationId, userId);
    if (!org) {
      throw new NotFoundError('Organization not found');
    }
    return org;
  }

  async createOrganization(input: {
    name: string;
    slug?: string;
    creatorUserId: number;
  }): Promise<OrganizationSummary> {
    const slug = toSlug(input.slug ?? input.name);
    if (slug.length < 2) {
      throw new BadRequestError('Organization slug must contain at least 2 alphanumeric characters');
    }

    if (await this.repo.slugExists(slug)) {
      throw new ConflictError('Organization slug is already taken');
    }

    return this.repo.createOrganization({
      name: input.name.trim(),
      slug,
      creatorUserId: input.creatorUserId
    });
  }

  async listMembers(organizationId: number): Promise<OrganizationMember[]> {
    return this.repo.listMembers(organizationId);
  }

  async addMember(input: {
    organizationId: number;
    email: string;
    role: OrgRole;
    fullName?: string;
    temporaryPassword?: string;
    actorUserId: number;
  }): Promise<OrganizationMember> {
    const email = input.email.trim().toLowerCase();
    const existingUser = await this.repo.findUserByEmail(email);

    if (existingUser) {
      const existingMembership = await this.repo.findMember(input.organizationId, existingUser.id);
      if (existingMembership) {
        throw new ConflictError('User is already a member of this organization');
      }

      return this.repo.addExistingUserToOrg({
        organizationId: input.organizationId,
        userId: existingUser.id,
        role: input.role,
        invitedBy: input.actorUserId
      });
    }

    if (!input.fullName || !input.temporaryPassword) {
      throw new BadRequestError(
        'fullName and temporaryPassword are required when provisioning a new user account'
      );
    }

    const passwordHash = await hashPassword(input.temporaryPassword, this.bcryptRounds);
    return this.repo.createUserAndAddToOrg({
      organizationId: input.organizationId,
      email,
      passwordHash,
      fullName: input.fullName.trim(),
      role: input.role,
      invitedBy: input.actorUserId
    });
  }

  async updateMemberRole(input: {
    organizationId: number;
    targetUserId: number;
    role: OrgRole;
    actorUserId: number;
  }): Promise<OrganizationMember> {
    const current = await this.repo.findMember(input.organizationId, input.targetUserId);
    if (!current) {
      throw new NotFoundError('Organization member not found');
    }

    if (current.role === 'ADMIN' && input.role !== 'ADMIN') {
      const adminCount = await this.repo.countAdmins(input.organizationId);
      if (adminCount <= 1) {
        throw new ConflictError('Cannot demote the last ADMIN of an organization');
      }
    }

    const updated = await this.repo.updateMemberRole({
      organizationId: input.organizationId,
      userId: input.targetUserId,
      role: input.role,
      actorUserId: input.actorUserId
    });
    if (!updated) {
      throw new NotFoundError('Organization member not found');
    }
    return updated;
  }

  async removeMember(input: {
    organizationId: number;
    targetUserId: number;
    actorUserId: number;
  }): Promise<void> {
    const current = await this.repo.findMember(input.organizationId, input.targetUserId);
    if (!current) {
      throw new NotFoundError('Organization member not found');
    }

    if (current.role === 'ADMIN') {
      const adminCount = await this.repo.countAdmins(input.organizationId);
      if (adminCount <= 1) {
        throw new ConflictError('Cannot remove the last ADMIN of an organization');
      }
    }

    await this.repo.removeMember({
      organizationId: input.organizationId,
      userId: input.targetUserId,
      actorUserId: input.actorUserId
    });
  }
}
