export type SdkKeyType = 'SERVER' | 'CLIENT';

export interface EnvironmentRecord {
  id: number;
  organizationId: number;
  projectId: number;
  name: string;
  envKey: string;
  isProduction: boolean;
  sortOrder: number;
  configVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectRecord {
  id: number;
  organizationId: number;
  name: string;
  projectKey: string;
  description: string | null;
  archivedAt: string | null;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
  environments?: EnvironmentRecord[];
}

export interface SdkKeyPublic {
  id: number;
  organizationId: number;
  projectId: number;
  environmentId: number;
  name: string;
  keyType: SdkKeyType;
  keyPrefix: string;
  isActive: boolean;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdBy: number | null;
  createdAt: string;
}

export interface SdkKeyCreated extends SdkKeyPublic {
  plaintextKey: string;
}
