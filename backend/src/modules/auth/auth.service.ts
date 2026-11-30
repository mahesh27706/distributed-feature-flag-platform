import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError
} from '../../common/errors/app-error';
import { toSlug } from '../../common/utils/slug';
import { AuthRepository } from './auth.repository';
import { AuthResponse, AuthTokens, OrganizationSummary, PlatformUserPublic } from './auth.types';
import { hashPassword, verifyPassword } from './password';
import { generateRefreshTokenPair, hashRefreshToken, signAccessToken } from './tokens';

export interface AuthServiceConfig {
  jwtAccessSecret: string;
  jwtAccessExpiresIn: string;
  refreshTokenTtlDays: number;
  bcryptRounds: number;
}

export interface RegisterInput {
  email: string;
  password: string;
  fullName: string;
  organizationName: string;
  organizationSlug?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export class AuthService {
  constructor(
    private readonly repo: AuthRepository,
    private readonly config: AuthServiceConfig
  ) {}

  async register(input: RegisterInput): Promise<AuthResponse> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.repo.findUserByEmail(email);
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const rawSlug = input.organizationSlug ?? input.organizationName;
    const slug = toSlug(rawSlug);
    if (slug.length < 2) {
      throw new BadRequestError('Organization slug must contain at least 2 alphanumeric characters');
    }

    if (await this.repo.organizationSlugExists(slug)) {
      throw new ConflictError('Organization slug is already taken');
    }

    const passwordHash = await hashPassword(input.password, this.config.bcryptRounds);
    const { user, organization } = await this.repo.createAccountWithOrganization({
      email,
      passwordHash,
      fullName: input.fullName.trim(),
      organizationName: input.organizationName.trim(),
      organizationSlug: slug
    });

    const tokens = await this.issueTokenPair(user.id, user.email);
    return {
      user,
      organizations: [organization],
      tokens
    };
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const email = input.email.trim().toLowerCase();
    const userRecord = await this.repo.findUserByEmail(email);
    if (!userRecord || !userRecord.isActive) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const passwordOk = await verifyPassword(input.password, userRecord.passwordHash);
    if (!passwordOk) {
      throw new UnauthorizedError('Invalid email or password');
    }

    await this.repo.updateLastLogin(userRecord.id);
    const organizations = await this.repo.findOrganizationsForUser(userRecord.id);
    const tokens = await this.issueTokenPair(userRecord.id, userRecord.email);

    const { passwordHash: _omitted, ...publicUser } = userRecord;
    return {
      user: {
        ...publicUser,
        lastLoginAt: new Date().toISOString()
      },
      organizations,
      tokens
    };
  }

  async refresh(rawRefreshToken: string): Promise<AuthTokens> {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const record = await this.repo.findRefreshToken(tokenHash);

    if (!record || record.revokedAt !== null || record.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    const user = await this.repo.findUserById(record.platformUserId);
    if (!user || !user.isActive) {
      throw new UnauthorizedError('Account is inactive or missing');
    }

    const nextPair = generateRefreshTokenPair();
    const expiresAt = this.computeRefreshExpiry();
    await this.repo.rotateRefreshToken(record.id, user.id, nextPair.tokenHash, expiresAt);

    const accessToken = signAccessToken(
      { userId: user.id, email: user.email },
      this.config.jwtAccessSecret,
      this.config.jwtAccessExpiresIn
    );

    return {
      accessToken,
      refreshToken: nextPair.rawToken,
      expiresIn: this.config.jwtAccessExpiresIn
    };
  }

  async logout(rawRefreshToken: string): Promise<void> {
    const tokenHash = hashRefreshToken(rawRefreshToken);
    await this.repo.revokeRefreshTokenByHash(tokenHash);
  }

  async getMe(userId: number): Promise<{
    user: PlatformUserPublic;
    organizations: OrganizationSummary[];
  }> {
    const user = await this.repo.findUserById(userId);
    if (!user || !user.isActive) {
      throw new NotFoundError('Platform user not found');
    }
    const organizations = await this.repo.findOrganizationsForUser(userId);
    return { user, organizations };
  }

  private async issueTokenPair(userId: number, email: string): Promise<AuthTokens> {
    const accessToken = signAccessToken(
      { userId, email },
      this.config.jwtAccessSecret,
      this.config.jwtAccessExpiresIn
    );
    const refreshPair = generateRefreshTokenPair();
    await this.repo.saveRefreshToken(userId, refreshPair.tokenHash, this.computeRefreshExpiry());

    return {
      accessToken,
      refreshToken: refreshPair.rawToken,
      expiresIn: this.config.jwtAccessExpiresIn
    };
  }

  private computeRefreshExpiry(): Date {
    return new Date(Date.now() + this.config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
  }
}
