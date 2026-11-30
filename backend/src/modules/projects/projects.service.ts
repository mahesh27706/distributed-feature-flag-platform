import crypto from 'node:crypto';
import {
  BadRequestError,
  ConflictError,
  NotFoundError
} from '../../common/errors/app-error';
import { toSlug } from '../../common/utils/slug';
import { ProjectsRepository } from './projects.repository';
import {
  EnvironmentRecord,
  ProjectRecord,
  SdkKeyCreated,
  SdkKeyPublic,
  SdkKeyType
} from './projects.types';

function generateSdkKeyMaterial(keyType: SdkKeyType): {
  plaintextKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const prefix = keyType === 'SERVER' ? 'ff_srv_' : 'ff_cli_';
  const secretPart = crypto.randomBytes(24).toString('hex');
  const plaintextKey = `${prefix}${secretPart}`;
  const keyPrefix = plaintextKey.slice(0, 14);
  const keyHash = crypto.createHash('sha256').update(plaintextKey).digest('hex');
  return { plaintextKey, keyPrefix, keyHash };
}

export class ProjectsService {
  constructor(private readonly repo: ProjectsRepository) {}

  async listProjects(organizationId: number, includeArchived = false): Promise<ProjectRecord[]> {
    return this.repo.listProjects(organizationId, includeArchived);
  }

  async getProject(organizationId: number, projectId: number): Promise<ProjectRecord> {
    const project = await this.repo.findProjectById(organizationId, projectId);
    if (!project) {
      throw new NotFoundError('Project not found');
    }
    return project;
  }

  async createProject(input: {
    organizationId: number;
    name: string;
    projectKey?: string;
    description?: string | null;
    createDefaultEnvironments?: boolean;
    actorUserId: number;
  }): Promise<ProjectRecord> {
    const projectKey = toSlug(input.projectKey ?? input.name);
    if (projectKey.length < 2) {
      throw new BadRequestError('Project key must contain at least 2 alphanumeric characters');
    }

    if (await this.repo.projectKeyExists(input.organizationId, projectKey)) {
      throw new ConflictError(`Project key "${projectKey}" already exists in this organization`);
    }

    const defaultEnvironments =
      input.createDefaultEnvironments === false
        ? []
        : [
            { name: 'Development', envKey: 'development', isProduction: false, sortOrder: 1 },
            { name: 'Staging', envKey: 'staging', isProduction: false, sortOrder: 2 },
            { name: 'Production', envKey: 'production', isProduction: true, sortOrder: 3 }
          ];

    return this.repo.createProject({
      organizationId: input.organizationId,
      name: input.name.trim(),
      projectKey,
      description: input.description?.trim() ?? null,
      createdBy: input.actorUserId,
      defaultEnvironments
    });
  }

  async updateProject(input: {
    organizationId: number;
    projectId: number;
    name?: string;
    description?: string | null;
    archived?: boolean;
    actorUserId: number;
  }): Promise<ProjectRecord> {
    const updated = await this.repo.updateProject({
      ...input,
      name: input.name?.trim(),
      description: input.description === undefined ? undefined : input.description?.trim() ?? null
    });
    if (!updated) {
      throw new NotFoundError('Project not found');
    }
    return updated;
  }

  async createEnvironment(input: {
    organizationId: number;
    projectId: number;
    name: string;
    envKey?: string;
    isProduction?: boolean;
    sortOrder?: number;
    actorUserId: number;
  }): Promise<EnvironmentRecord> {
    await this.getProject(input.organizationId, input.projectId);

    const envKey = toSlug(input.envKey ?? input.name);
    if (envKey.length < 2) {
      throw new BadRequestError('Environment key must contain at least 2 alphanumeric characters');
    }

    if (await this.repo.environmentKeyExists(input.projectId, envKey)) {
      throw new ConflictError(`Environment key "${envKey}" already exists in this project`);
    }

    return this.repo.createEnvironment({
      organizationId: input.organizationId,
      projectId: input.projectId,
      name: input.name.trim(),
      envKey,
      isProduction: input.isProduction ?? envKey === 'production',
      sortOrder: input.sortOrder ?? 10,
      actorUserId: input.actorUserId
    });
  }

  async listSdkKeys(
    organizationId: number,
    projectId: number,
    environmentId: number
  ): Promise<SdkKeyPublic[]> {
    await this.requireEnvironmentInProject(organizationId, projectId, environmentId);
    return this.repo.listSdkKeys(organizationId, projectId, environmentId);
  }

  async createSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    name: string;
    keyType: SdkKeyType;
    actorUserId: number;
  }): Promise<SdkKeyCreated> {
    await this.requireEnvironmentInProject(
      input.organizationId,
      input.projectId,
      input.environmentId
    );
    const { plaintextKey, keyPrefix, keyHash } = generateSdkKeyMaterial(input.keyType);

    const record = await this.repo.createSdkKey({
      organizationId: input.organizationId,
      projectId: input.projectId,
      environmentId: input.environmentId,
      name: input.name.trim(),
      keyType: input.keyType,
      keyPrefix,
      keyHash,
      createdBy: input.actorUserId
    });

    return { ...record, plaintextKey };
  }

  async rotateSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    keyId: number;
    gracePeriodHours?: number;
    actorUserId: number;
  }): Promise<SdkKeyCreated> {
    await this.requireEnvironmentInProject(
      input.organizationId,
      input.projectId,
      input.environmentId
    );
    const existing = await this.repo.findSdkKeyById(
      input.organizationId,
      input.environmentId,
      input.keyId
    );
    if (!existing) {
      throw new NotFoundError('SDK key not found');
    }

    const graceHours = input.gracePeriodHours ?? 24;
    const deactivateOldNow = graceHours === 0;
    const oldKeyExpiresAt = deactivateOldNow
      ? new Date()
      : new Date(Date.now() + graceHours * 60 * 60 * 1000);

    const { plaintextKey, keyPrefix, keyHash } = generateSdkKeyMaterial(existing.keyType);
    const rotated = await this.repo.rotateSdkKey({
      organizationId: input.organizationId,
      projectId: input.projectId,
      environmentId: input.environmentId,
      oldKeyId: existing.id,
      oldKeyExpiresAt,
      deactivateOldNow,
      newName: `${existing.name} (rotated)`,
      keyType: existing.keyType,
      keyPrefix,
      keyHash,
      actorUserId: input.actorUserId
    });

    return { ...rotated, plaintextKey };
  }

  async revokeSdkKey(input: {
    organizationId: number;
    projectId: number;
    environmentId: number;
    keyId: number;
    actorUserId: number;
  }): Promise<void> {
    await this.requireEnvironmentInProject(
      input.organizationId,
      input.projectId,
      input.environmentId
    );
    const revoked = await this.repo.revokeSdkKey(input);
    if (!revoked) {
      throw new NotFoundError('SDK key not found');
    }
  }

  private async requireEnvironmentInProject(
    organizationId: number,
    projectId: number,
    environmentId: number
  ): Promise<EnvironmentRecord> {
    const env = await this.repo.findEnvironmentById(organizationId, environmentId);
    if (!env || env.projectId !== projectId) {
      throw new NotFoundError('Environment not found in project');
    }
    return env;
  }
}
