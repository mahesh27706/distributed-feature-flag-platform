export type OrgRole = 'ADMIN' | 'DEVELOPER' | 'VIEWER';

export interface PlatformUserPublic {
  id: number;
  email: string;
  fullName: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface OrganizationSummary {
  id: number;
  name: string;
  slug: string;
  planTier: 'FREE' | 'PRO' | 'ENTERPRISE';
  role: OrgRole;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export interface AuthResponse {
  user: PlatformUserPublic;
  organizations: OrganizationSummary[];
  tokens: AuthTokens;
}

export interface AccessTokenClaims {
  sub: string;
  email: string;
  type: 'access';
}
