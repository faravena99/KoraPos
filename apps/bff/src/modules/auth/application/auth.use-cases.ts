import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { AuthenticatedUser } from '../../../shared/infrastructure/security/auth-types';
import { getJwtAccessSecret } from '../../../shared/infrastructure/security/jwt-secret.util';
import { PasswordHasherService } from '../../../shared/infrastructure/security/password-hasher.service';
import { AuditService } from '../../audit/audit.service';
import { AUTH_REPOSITORY_PORT, AuthRepositoryPort } from '../domain/auth.port';

@Injectable()
export class AuthUseCases {
  private readonly maxFailedAttempts = 5;
  private readonly lockMinutes = 15;
  private readonly maxPinFailedAttempts = 5;
  private readonly pinLockMinutes = 15;
  private readonly actorPinAttempts = new Map<string, { count: number; lockedUntil: number }>();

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
        tenantId: user.tenant_id || '00000000-0000-4000-8000-000000000001',
        email: user.email,
        username: user.username,
        fullName: user.full_name,
        roles: rbac.roles,
        permissions: rbac.permissions,
        branchIds: rbac.branchIds,
        tokenVersion: user.token_version ?? 1,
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
        tenantId: user.tenant_id || '00000000-0000-4000-8000-000000000001',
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
        tenantId: user.tenant_id || '00000000-0000-4000-8000-000000000001',
        email: user.email,
        username: user.username,
        fullName: user.full_name,
        roles: rbac.roles,
        permissions: rbac.permissions,
        branchIds: rbac.branchIds,
        tokenVersion: user.token_version ?? 1,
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
        tenantId: user.tenant_id || '00000000-0000-4000-8000-000000000001',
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

  async verifySupervisorPin(
    pin: string,
    context?: {
      actorUserId?: string;
      branchIds?: string[];
      supervisorUsername?: string;
      ipAddress?: string;
    },
  ): Promise<{ supervisorId: string; fullName: string }> {
    const now = Date.now();
    const actorKey = context?.actorUserId || context?.ipAddress || 'anonymous';
    const actorState = this.actorPinAttempts.get(actorKey);
    if (actorState && actorState.lockedUntil > now) {
      throw new ForbiddenException(
        'Verificación de PIN bloqueada temporalmente por múltiples intentos fallidos',
      );
    }

    const supervisors = await this.authRepo.findSupervisorsWithPin({
      supervisorUsername: context?.supervisorUsername,
      branchIds: context?.branchIds,
    });

    for (const sup of supervisors) {
      if (sup.pin_locked_until && new Date(sup.pin_locked_until).getTime() > now) {
        continue;
      }
      const ok = await this.passwordHasher.verify(pin, sup.supervisor_pin_hash);
      if (ok) {
        this.actorPinAttempts.delete(actorKey);
        await this.authRepo.resetSupervisorPinFailures(sup.id);
        await this.auditService.log({
          actorUserId: context?.actorUserId ?? sup.id,
          action: 'AUTH_SUPERVISOR_PIN_VERIFIED',
          entityType: 'user',
          entityId: sup.id,
          ipAddress: context?.ipAddress,
        });
        return { supervisorId: sup.id, fullName: sup.full_name };
      }
    }

    // Track failed attempts per calling actor AND per targeted supervisor
    const nextCount = (actorState?.count ?? 0) + 1;
    this.actorPinAttempts.set(actorKey, {
      count: nextCount,
      lockedUntil: nextCount >= this.maxPinFailedAttempts ? now + this.pinLockMinutes * 60_000 : 0,
    });

    if (context?.supervisorUsername && supervisors.length === 1) {
      await this.authRepo.recordFailedSupervisorPin(
        supervisors[0].id,
        this.pinLockMinutes,
        this.maxPinFailedAttempts,
      );
    }

    await this.auditService.log({
      actorUserId: context?.actorUserId ?? null,
      action: 'AUTH_SUPERVISOR_PIN_FAILED',
      entityType: 'security',
      ipAddress: context?.ipAddress,
      metadata: {
        supervisorUsername: context?.supervisorUsername ?? null,
        attemptCount: nextCount,
      },
    });

    throw new ForbiddenException('PIN de supervisor inválido');
  }

  private async issueTokenPair(
    payload: AuthenticatedUser,
    familyId: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const accessToken = await this.jwtService.signAsync(payload, {
      secret: getJwtAccessSecret(),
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
