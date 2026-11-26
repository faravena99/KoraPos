import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { AuthenticatedUser } from '../../../shared/infrastructure/security/auth-types';
import { PasswordHasherService } from '../../../shared/infrastructure/security/password-hasher.service';
import { AuditService } from '../../audit/audit.service';
import { AUTH_REPOSITORY_PORT, AuthRepositoryPort } from '../domain/auth.port';

@Injectable()
export class AuthUseCases {
  private readonly maxFailedAttempts = 5;
  private readonly lockMinutes = 15;

  constructor(
    @Inject(AUTH_REPOSITORY_PORT) private readonly authRepo: AuthRepositoryPort,
    private readonly passwordHasher: PasswordHasherService,
    private readonly jwtService: JwtService,
    private readonly auditService: AuditService,
  ) {}

  async login(params: {
    identifier: string;
    password: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    const user = await this.authRepo.findUserByIdentifier(params.identifier);
    if (!user || !user.is_active) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      throw new ForbiddenException('Cuenta bloqueada temporalmente por intentos fallidos');
    }

    const valid = await this.passwordHasher.verify(params.password, user.password_hash);
    if (!valid) {
      await this.authRepo.recordFailedLogin(user.id, this.lockMinutes, this.maxFailedAttempts);
      await this.auditService.log({
        actorUserId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
      throw new UnauthorizedException('Credenciales inválidas');
    }

    await this.authRepo.resetFailedLogin(user.id);
    const rbac = await this.authRepo.getUserRbacContext(user.id);
    const preferences = await this.authRepo.getUserPreferences(user.id);

    const familyId = randomUUID();
    const { accessToken, refreshToken } = await this.issueTokenPair(
      {
        sub: user.id,
        email: user.email,
        username: user.username,
        fullName: user.full_name,
        roles: rbac.roles,
        permissions: rbac.permissions,
        branchIds: rbac.branchIds,
      },
      familyId,
      params.userAgent,
      params.ipAddress,
    );

    await this.auditService.log({
      actorUserId: user.id,
      action: 'AUTH_LOGIN_SUCCESS',
      entityType: 'user',
      entityId: user.id,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
    });

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        fullName: user.full_name,
        roles: rbac.roles,
        permissions: rbac.permissions,
        branchIds: rbac.branchIds,
        preferences,
      },
    };
  }

  async refresh(params: { rawRefreshToken: string; ipAddress?: string; userAgent?: string }) {
    const tokenHash = this.sha256(params.rawRefreshToken);
    const stored = await this.authRepo.findRefreshTokenByHash(tokenHash);
    if (!stored) {
      throw new UnauthorizedException('Refresh token inválido');
    }

    // Reuse detection: if already revoked, revoke entire family to protect session
    if (stored.revoked_at) {
      await this.authRepo.revokeTokenFamily(stored.family_id);
      await this.auditService.log({
        actorUserId: stored.user_id,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'refresh_token_family',
        entityId: stored.family_id,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
      throw new UnauthorizedException('Sesión comprometida; inicia sesión nuevamente');
    }

    if (new Date(stored.expires_at) <= new Date()) {
      await this.authRepo.revokeRefreshToken(stored.id);
      throw new UnauthorizedException('Refresh token expirado');
    }

    await this.authRepo.revokeRefreshToken(stored.id);

    const user = await this.authRepo.findUserById(stored.user_id);
    if (!user || !user.is_active) {
      throw new UnauthorizedException('Usuario inactivo');
    }

    const rbac = await this.authRepo.getUserRbacContext(user.id);
    const preferences = await this.authRepo.getUserPreferences(user.id);

    const { accessToken, refreshToken } = await this.issueTokenPair(
      {
        sub: user.id,
        email: user.email,
        username: user.username,
        fullName: user.full_name,
        roles: rbac.roles,
        permissions: rbac.permissions,
        branchIds: rbac.branchIds,
      },
      stored.family_id,
      params.userAgent,
      params.ipAddress,
    );

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        fullName: user.full_name,
        roles: rbac.roles,
        permissions: rbac.permissions,
        branchIds: rbac.branchIds,
        preferences,
      },
    };
  }

  async logout(rawRefreshToken?: string) {
    if (!rawRefreshToken) return;
    const stored = await this.authRepo.findRefreshTokenByHash(this.sha256(rawRefreshToken));
    if (stored) {
      await this.authRepo.revokeTokenFamily(stored.family_id);
    }
  }

  async getProfile(userId: string) {
    const user = await this.authRepo.findUserById(userId);
    if (!user || !user.is_active) {
      throw new UnauthorizedException('Usuario no encontrado');
    }
    const rbac = await this.authRepo.getUserRbacContext(user.id);
    const preferences = await this.authRepo.getUserPreferences(user.id);
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.full_name,
      roles: rbac.roles,
      permissions: rbac.permissions,
      branchIds: rbac.branchIds,
      preferences,
    };
  }

  async verifySupervisorPin(pin: string): Promise<{ supervisorId: string; fullName: string }> {
    const supervisors = await this.authRepo.findSupervisorsWithPin();
    for (const sup of supervisors) {
      const ok = await this.passwordHasher.verify(pin, sup.supervisor_pin_hash);
      if (ok) {
        return { supervisorId: sup.id, fullName: sup.full_name };
      }
    }
    throw new ForbiddenException('PIN de supervisor inválido');
  }

  private async issueTokenPair(
    payload: AuthenticatedUser,
    familyId: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const accessToken = await this.jwtService.signAsync(payload, {
      secret: process.env.JWT_ACCESS_SECRET || 'local_dev_access_secret_key_min_32_chars_itdigital_2026',
      expiresIn: (process.env.JWT_ACCESS_TTL || '15m') as '15m',
    });

    const rawRefreshToken = randomBytes(48).toString('hex');
    const ttlDays = Number(process.env.JWT_REFRESH_TTL_DAYS || 7);
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await this.authRepo.storeRefreshToken({
      userId: payload.sub,
      familyId,
      tokenHash: this.sha256(rawRefreshToken),
      expiresAt,
      userAgent,
      ipAddress,
    });

    return { accessToken, refreshToken: rawRefreshToken };
  }

  private sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}
