import {
  BadRequestError,
  ConflictError,
  NotFoundError
} from '../../common/errors/app-error';
import { GroupMemberRecord, GroupsRepository, UserGroupRecord } from './groups.repository';

export class GroupsService {
  constructor(private readonly repo: GroupsRepository) {}

  async listGroups(organizationId: number, projectId: number): Promise<UserGroupRecord[]> {
    if (!(await this.repo.projectExists(organizationId, projectId))) {
      throw new NotFoundError('Project not found');
    }
    return this.repo.listGroups(organizationId, projectId);
  }

  async createGroup(input: {
    organizationId: number;
    projectId: number;
    groupKey: string;
    name: string;
    description?: string | null;
    actorUserId: number;
  }): Promise<UserGroupRecord> {
    if (!(await this.repo.projectExists(input.organizationId, input.projectId))) {
      throw new NotFoundError('Project not found');
    }

    const groupKey = input.groupKey.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]{1,79}$/.test(groupKey)) {
      throw new BadRequestError('groupKey must start with alphanumeric and use a-z, 0-9, _, -');
    }

    if (await this.repo.groupKeyExists(input.projectId, groupKey)) {
      throw new ConflictError(`Group key "${groupKey}" already exists in this project`);
    }

    return this.repo.createGroup({
      organizationId: input.organizationId,
      projectId: input.projectId,
      groupKey,
      name: input.name.trim(),
      description: input.description?.trim() ?? null,
      actorUserId: input.actorUserId
    });
  }

  async listMembers(
    organizationId: number,
    projectId: number,
    groupId: number
  ): Promise<GroupMemberRecord[]> {
    await this.requireGroup(organizationId, projectId, groupId);
    return this.repo.listGroupMembers(organizationId, groupId);
  }

  async addMember(input: {
    organizationId: number;
    projectId: number;
    groupId: number;
    externalUserId: string;
    attributes?: Record<string, unknown>;
    actorUserId: number;
  }): Promise<GroupMemberRecord> {
    await this.requireGroup(input.organizationId, input.projectId, input.groupId);
    return this.repo.addMemberToGroup({
      organizationId: input.organizationId,
      projectId: input.projectId,
      groupId: input.groupId,
      externalUserId: input.externalUserId.trim(),
      attributes: input.attributes ?? {},
      actorUserId: input.actorUserId
    });
  }

  async removeMember(input: {
    organizationId: number;
    projectId: number;
    groupId: number;
    externalUserId: string;
    actorUserId: number;
  }): Promise<void> {
    await this.requireGroup(input.organizationId, input.projectId, input.groupId);
    const removed = await this.repo.removeMemberFromGroup(input);
    if (!removed) {
      throw new NotFoundError('Member not found in group');
    }
  }

  private async requireGroup(
    organizationId: number,
    projectId: number,
    groupId: number
  ): Promise<UserGroupRecord> {
    const group = await this.repo.findGroupById(organizationId, projectId, groupId);
    if (!group) {
      throw new NotFoundError('User group not found');
    }
    return group;
  }
}
