import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../shared/infrastructure/database/database.service';
import {
  AuthRepositoryPort,
  RefreshTokenRecord,
  SupervisorPinRecord,
  UserAuthRecord,
  UserRbacContext,
} from '../domain/auth.port';

@Injectable()
export class PgAuthRepository implements AuthRepositoryPort {
  constructor(private readonly db: DatabaseService) {}

  async findUserByIdentifier(identifier: string): Promise<UserAuthRecord | null> {
    const res = await this.db.query<UserAuthRecord>(
      `SELECT id, tenant_id, email, username, full_name, password_hash, supervisor_pin_hash,
              is_active, failed_login_count, locked_until,
              COALESCE(token_version, 1) AS token_version,
              COALESCE(pin_failed_count, 0) AS pin_failed_count,
              pin_locked_until
       FROM users
       WHERE deleted_at IS NULL AND (LOWER(email) = LOWER($1) OR LOWER(username) = LOWER($1))
       LIMIT 1`,
      [identifier.trim()],
    );
    return res.rows[0] ?? null;
  }

  async findUserById(userId: string): Promise<UserAuthRecord | null> {
    const res = await this.db.query<UserAuthRecord>(
      `SELECT id, tenant_id, email, username, full_name, password_hash, supervisor_pin_hash,
              is_active, failed_login_count, locked_until,
              COALESCE(token_version, 1) AS token_version,
              COALESCE(pin_failed_count, 0) AS pin_failed_count,
              pin_locked_until
       FROM users
       WHERE deleted_at IS NULL AND id = $1
       LIMIT 1`,
      [userId],
    );
    return res.rows[0] ?? null;
  }

  async getUserRbacContext(userId: string): Promise<UserRbacContext> {
    const rolesRes = await this.db.query<{ code: string; branch_id: string | null }>(
      `SELECT DISTINCT r.code, ur.branch_id
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = $1`,
      [userId],
    );

    const permsRes = await this.db.query<{ code: string }>(
      `SELECT DISTINCT p.code
       FROM user_roles ur
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
       WHERE ur.user_id = $1`,
      [userId],
    );

    const roles = Array.from(new Set(rolesRes.rows.map((r) => r.code)));
    const branchIds = Array.from(
      new Set(rolesRes.rows.map((r) => r.branch_id).filter((b): b is string => Boolean(b))),
    );
    const permissions = permsRes.rows.map((p) => p.code);

    return { roles, permissions, branchIds };
  }

  async getUserPreferences(userId: string): Promise<Record<string, unknown>> {
    const res = await this.db.query(
      `SELECT theme_mode AS "themeMode", font_scale::float AS "fontScale",
              high_contrast AS "highContrast", sound_effects AS "soundEffects",
              pos_dock_side AS "posDockSide", show_stock_in_pos AS "showStockInPos", locale
       FROM user_preferences
       WHERE user_id = $1`,
      [userId],
    );
    return (
      res.rows[0] ?? {
        themeMode: 'system',
        fontScale: 1.0,
        highContrast: false,
        soundEffects: true,
        posDockSide: 'right',
        showStockInPos: true,
        locale: 'es-CL',
      }
    );
  }

  async recordFailedLogin(userId: string, lockMinutes: number, maxAttempts: number): Promise<void> {
    await this.db.query(
      `UPDATE users
       SET failed_login_count = failed_login_count + 1,
           locked_until = CASE
             WHEN failed_login_count + 1 >= $2 THEN NOW() + ($3 || ' minutes')::interval
             ELSE locked_until
           END
       WHERE id = $1`,
      [userId, maxAttempts, lockMinutes],
    );
  }

  async resetFailedLogin(userId: string): Promise<void> {
    await this.db.query(
      `UPDATE users
       SET failed_login_count = 0, locked_until = NULL, last_login_at = NOW()
       WHERE id = $1`,
      [userId],
    );
  }

  async storeRefreshToken(params: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
    userAgent?: string;
    ipAddress?: string;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO refresh_tokens (user_id, family_id, token_hash, expires_at, user_agent, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        params.userId,
        params.familyId,
        params.tokenHash,
        params.expiresAt,
        params.userAgent ?? null,
        params.ipAddress ?? null,
      ],
    );
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const res = await this.db.query<RefreshTokenRecord>(
      `SELECT id, user_id, family_id, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = $1
       LIMIT 1`,
      [tokenHash],
    );
    return res.rows[0] ?? null;
  }

  async revokeRefreshToken(id: string): Promise<void> {
    await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [id]);
  }

  async revokeTokenFamily(familyId: string): Promise<void> {
    await this.db.query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE family_id = $1 AND revoked_at IS NULL`,
      [familyId],
    );
  }

  async revokeAllUserTokens(userId: string): Promise<void> {
    await this.db.query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
  }

  async findSupervisorsWithPin(options?: {
    supervisorUsername?: string;
    branchIds?: string[];
  }): Promise<SupervisorPinRecord[]> {
    const params: unknown[] = [];
    const conditions: string[] = [
      'u.is_active = TRUE',
      'u.deleted_at IS NULL',
      'u.supervisor_pin_hash IS NOT NULL',
      "p.code IN ('pos:sale:void', 'pos:discount:apply')",
    ];

    if (options?.supervisorUsername) {
      params.push(options.supervisorUsername.trim());
      conditions.push(`(LOWER(u.username) = LOWER($${params.length}) OR LOWER(u.email) = LOWER($${params.length}))`);
    }

    if (options?.branchIds && options.branchIds.length > 0) {
      params.push(options.branchIds);
      conditions.push(`(ur.branch_id IS NULL OR ur.branch_id = ANY($${params.length}::uuid[]))`);
    }

    const res = await this.db.query<SupervisorPinRecord>(
      `SELECT DISTINCT u.id, u.username, u.full_name, u.supervisor_pin_hash,
              COALESCE(u.pin_failed_count, 0) AS pin_failed_count,
              u.pin_locked_until
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
       WHERE ${conditions.join(' AND ')}
       LIMIT 15`,
      params,
    );
    return res.rows;
  }

  async recordFailedSupervisorPin(userId: string, lockMinutes: number, maxAttempts: number): Promise<void> {
    await this.db.query(
      `UPDATE users
       SET pin_failed_count = COALESCE(pin_failed_count, 0) + 1,
           pin_locked_until = CASE
             WHEN COALESCE(pin_failed_count, 0) + 1 >= $2 THEN NOW() + ($3 || ' minutes')::interval
             ELSE pin_locked_until
           END
       WHERE id = $1`,
      [userId, maxAttempts, lockMinutes],
    );
  }

  async resetSupervisorPinFailures(userId: string): Promise<void> {
    await this.db.query(
      `UPDATE users SET pin_failed_count = 0, pin_locked_until = NULL WHERE id = $1`,
      [userId],
    );
  }
}
