import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { DatabaseService } from '../../shared/infrastructure/database/database.service';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { assertBranchAccess, isSuperAdmin } from '../../shared/infrastructure/security/branch-access.util';
import { PasswordHasherService } from '../../shared/infrastructure/security/password-hasher.service';
import { AuditService } from '../audit/audit.service';
import { DEFAULT_TENANT_ID, TenantsService } from '../tenants/tenants.service';
import { AssignRoleDto, CreateUserDto } from './rbac.dto';

@Injectable()
export class RbacService {
  constructor(
    private readonly db: DatabaseService,
    private readonly passwordHasher: PasswordHasherService,
    private readonly audit: AuditService,
    @Optional() private readonly tenants?: TenantsService,
  ) {}

  async listUsers(actor: AuthenticatedUser) {
    const params: unknown[] = [];
    let branchFilter = '';
    if (!isSuperAdmin(actor) && actor.branchIds.length > 0) {
      params.push(actor.branchIds);
      branchFilter = `AND EXISTS (
        SELECT 1 FROM user_roles ur2
        WHERE ur2.user_id = u.id AND ur2.branch_id = ANY($1::uuid[])
      )`;
    }

    const res = await this.db.query(
      `SELECT u.id, u.email, u.username, u.full_name AS "fullName",
              u.is_active AS "isActive", u.last_login_at AS "lastLoginAt",
              u.created_at AS "createdAt",
              COALESCE(
                json_agg(DISTINCT jsonb_build_object(
                  'roleCode', r.code,
                  'roleName', r.name,
                  'branchId', ur.branch_id,
                  'branchName', b.name
                )) FILTER (WHERE r.id IS NOT NULL),
                '[]'::json
              ) AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       LEFT JOIN branches b ON b.id = ur.branch_id
       WHERE u.deleted_at IS NULL ${branchFilter}
       GROUP BY u.id
       ORDER BY u.created_at DESC`,
      params,
    );
    return res.rows;
  }

  /**
   * Prevents vertical privilege escalation:
   * - Only SUPER_ADMIN can assign SUPER_ADMIN.
   * - Non-SUPER_ADMIN cannot grant a role whose permissions exceed their own.
   */
  private async assertCanAssignRole(actor: AuthenticatedUser, roleCode: string): Promise<string> {
    const roleRes = await this.db.query<{ id: string; code: string; permissions: string[] }>(
      `SELECT r.id, r.code,
              COALESCE(array_agg(p.code) FILTER (WHERE p.code IS NOT NULL), '{}') AS permissions
       FROM roles r
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
       WHERE r.code = $1
       GROUP BY r.id`,
      [roleCode],
    );
    const role = roleRes.rows[0];
    if (!role) {
      throw new BadRequestException(`Rol desconocido: ${roleCode}`);
    }

    if (!isSuperAdmin(actor)) {
      if (role.code === 'SUPER_ADMIN') {
        throw new ForbiddenException('Solo un Super Administrador puede asignar el rol SUPER_ADMIN');
      }
      const actorPermSet = new Set(actor.permissions || []);
      const escalated = (role.permissions || []).filter((perm) => !actorPermSet.has(perm));
      if (escalated.length > 0) {
        throw new ForbiddenException(
          `No puedes asignar un rol con permisos superiores a los tuyos (${escalated.join(', ')})`,
        );
      }
    }

    return role.id;
  }

  private async assertTargetUserManageable(actor: AuthenticatedUser, targetUserId: string): Promise<void> {
    if (isSuperAdmin(actor)) return;

    const targetRes = await this.db.query<{ roles: string[]; branch_ids: string[] }>(
      `SELECT
         COALESCE(array_agg(DISTINCT r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles,
         COALESCE(array_agg(DISTINCT ur.branch_id) FILTER (WHERE ur.branch_id IS NOT NULL), '{}') AS branch_ids
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = $1`,
      [targetUserId],
    );
    const targetRoles = targetRes.rows[0]?.roles ?? [];
    if (targetRoles.includes('SUPER_ADMIN')) {
      throw new ForbiddenException('No tienes permisos para modificar a un Super Administrador');
    }

    const targetBranches = targetRes.rows[0]?.branch_ids ?? [];
    if (targetBranches.length > 0 && !targetBranches.some((b) => actor.branchIds.includes(b))) {
      throw new ForbiddenException('No puedes gestionar usuarios de otra sucursal');
    }
  }

  async createUser(dto: CreateUserDto, actor: AuthenticatedUser) {
    const tenantId = actor.tenantId || DEFAULT_TENANT_ID;
    const branchId = dto.branchId || actor.branchIds[0] || '11111111-1111-4111-8111-111111111101';
    assertBranchAccess(actor, branchId);
    const roleId = await this.assertCanAssignRole(actor, dto.roleCode);
    if (this.tenants) {
      await this.tenants.assertUserQuota(tenantId);
    }

    const passwordHash = await this.passwordHasher.hash(dto.password);
    const pinHash = dto.supervisorPin ? await this.passwordHasher.hash(dto.supervisorPin) : null;

    try {
      const created = await this.db.withTransaction(async (client) => {
        const userRes = await client.query<{ id: string }>(
          `INSERT INTO users (email, username, full_name, password_hash, supervisor_pin_hash)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [dto.email.trim().toLowerCase(), dto.username.trim(), dto.fullName.trim(), passwordHash, pinHash],
        );
        const userId = userRes.rows[0].id;

        await client.query(
          `INSERT INTO user_preferences (user_id, theme_mode, font_scale) VALUES ($1, 'system', 1.00)`,
          [userId],
        );

        await client.query(
          `INSERT INTO user_roles (user_id, role_id, branch_id) VALUES ($1, $2, $3)`,
          [userId, roleId, branchId],
        );

        return { id: userId, email: dto.email, username: dto.username, fullName: dto.fullName, roleCode: dto.roleCode };
      });

      await this.audit.log({
        actorUserId: actor.sub,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: created.id,
        metadata: { email: dto.email, roleCode: dto.roleCode, branchId },
      });

      return created;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('El correo o nombre de usuario ya está registrado');
      }
      throw error;
    }
  }

  async updateUserStatus(userId: string, isActive: boolean, actor: AuthenticatedUser) {
    if (userId === actor.sub && !isActive) {
      throw new BadRequestException('No puedes desactivar tu propia cuenta');
    }
    await this.assertTargetUserManageable(actor, userId);

    const updated = await this.db.withTransaction(async (client) => {
      const res = await client.query(
        `UPDATE users
         SET is_active = $2,
             token_version = CASE WHEN $2 = FALSE THEN COALESCE(token_version, 1) + 1 ELSE COALESCE(token_version, 1) END
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, is_active AS "isActive"`,
        [userId, isActive],
      );
      if (res.rowCount === 0) {
        throw new NotFoundException('Usuario no encontrado');
      }
      if (!isActive) {
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
      }
      return res.rows[0];
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'user',
      entityId: userId,
    });
    return updated;
  }

  async assignRole(userId: string, dto: AssignRoleDto, actor: AuthenticatedUser) {
    if (userId === actor.sub) {
      throw new ForbiddenException('No puedes modificar tu propio rol');
    }

    const branchId = dto.branchId || actor.branchIds[0] || '11111111-1111-4111-8111-111111111101';
    assertBranchAccess(actor, branchId);
    await this.assertTargetUserManageable(actor, userId);
    const roleId = await this.assertCanAssignRole(actor, dto.roleCode);

    await this.db.withTransaction(async (client) => {
      await client.query(`DELETE FROM user_roles WHERE user_id = $1 AND branch_id = $2`, [userId, branchId]);
      await client.query(
        `INSERT INTO user_roles (user_id, role_id, branch_id) VALUES ($1, $2, $3)`,
        [userId, roleId, branchId],
      );
      // Force immediate permission reload by invalidating existing tokens
      await client.query(`UPDATE users SET token_version = COALESCE(token_version, 1) + 1 WHERE id = $1`, [userId]);
      await client.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'USER_ROLE_UPDATED',
      entityType: 'user',
      entityId: userId,
      metadata: { roleCode: dto.roleCode, branchId },
    });

    return { ok: true };
  }

  async listRolesAndPermissions() {
    const [rolesRes, permsRes] = await Promise.all([
      this.db.query(
        `SELECT r.id, r.code, r.name, r.description, r.is_system AS "isSystem",
                COALESCE(array_agg(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL), '{}') AS permissions
         FROM roles r
         LEFT JOIN role_permissions rp ON rp.role_id = r.id
         LEFT JOIN permissions p ON p.id = rp.permission_id
         GROUP BY r.id
         ORDER BY r.code`,
      ),
      this.db.query(`SELECT id, code, module, description FROM permissions ORDER BY module, code`),
    ]);

    return { roles: rolesRes.rows, permissions: permsRes.rows };
  }

  async updateRolePermissions(roleCode: string, permissionCodes: string[], actor: AuthenticatedUser) {
    if (roleCode === 'SUPER_ADMIN') {
      throw new BadRequestException('Los permisos de SUPER_ADMIN no pueden modificarse');
    }

    await this.db.withTransaction(async (client) => {
      const roleRes = await client.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [roleCode]);
      const roleId = roleRes.rows[0]?.id;
      if (!roleId) {
        throw new NotFoundException('Rol no encontrado');
      }
      await client.query(`DELETE FROM role_permissions WHERE role_id = $1`, [roleId]);
      await client.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT $1, p.id FROM permissions p WHERE p.code = ANY($2::text[])`,
        [roleId, permissionCodes],
      );
      // Invalidate active tokens of users holding this role so updated permissions apply immediately
      await client.query(
        `UPDATE users SET token_version = COALESCE(token_version, 1) + 1
         WHERE id IN (SELECT user_id FROM user_roles WHERE role_id = $1)`,
        [roleId],
      );
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'ROLE_PERMISSIONS_UPDATED',
      entityType: 'role',
      metadata: { roleCode, permissionCodes },
    });

    return { ok: true };
  }

  async listBranches(actor: AuthenticatedUser) {
    if (!isSuperAdmin(actor) && actor.branchIds.length > 0) {
      const res = await this.db.query(
        `SELECT id, code, name, address, phone, currency_code AS "currencyCode"
         FROM branches WHERE is_active = TRUE AND id = ANY($1::uuid[]) ORDER BY code`,
        [actor.branchIds],
      );
      return res.rows;
    }

    const res = await this.db.query(
      `SELECT id, code, name, address, phone, currency_code AS "currencyCode"
       FROM branches WHERE is_active = TRUE ORDER BY code`,
    );
    return res.rows;
  }
}
