import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../shared/infrastructure/database/database.service';
import { PasswordHasherService } from '../../shared/infrastructure/security/password-hasher.service';
import { AuditService } from '../audit/audit.service';
import { AssignRoleDto, CreateUserDto } from './rbac.dto';

@Injectable()
export class RbacService {
  constructor(
    private readonly db: DatabaseService,
    private readonly passwordHasher: PasswordHasherService,
    private readonly audit: AuditService,
  ) {}

  async listUsers() {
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
       WHERE u.deleted_at IS NULL
       GROUP BY u.id
       ORDER BY u.created_at DESC`,
    );
    return res.rows;
  }

  async createUser(dto: CreateUserDto, actorUserId: string) {
    const passwordHash = await this.passwordHasher.hash(dto.password);
    const pinHash = dto.supervisorPin ? await this.passwordHasher.hash(dto.supervisorPin) : null;
    const branchId = dto.branchId || '11111111-1111-4111-8111-111111111101';

    try {
      const created = await this.db.withTransaction(async (client) => {
        const roleRes = await client.query<{ id: string }>(
          `SELECT id FROM roles WHERE code = $1 LIMIT 1`,
          [dto.roleCode],
        );
        const roleId = roleRes.rows[0]?.id;
        if (!roleId) {
          throw new BadRequestException(`Rol desconocido: ${dto.roleCode}`);
        }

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
        actorUserId,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: created.id,
        metadata: { email: dto.email, roleCode: dto.roleCode },
      });

      return created;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('El correo o nombre de usuario ya está registrado');
      }
      throw error;
    }
  }

  async updateUserStatus(userId: string, isActive: boolean, actorUserId: string) {
    if (userId === actorUserId && !isActive) {
      throw new BadRequestException('No puedes desactivar tu propia cuenta');
    }
    const res = await this.db.query(
      `UPDATE users SET is_active = $2 WHERE id = $1 AND deleted_at IS NULL RETURNING id, is_active AS "isActive"`,
      [userId, isActive],
    );
    if (res.rowCount === 0) {
      throw new NotFoundException('Usuario no encontrado');
    }
    await this.audit.log({
      actorUserId,
      action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'user',
      entityId: userId,
    });
    return res.rows[0];
  }

  async assignRole(userId: string, dto: AssignRoleDto, actorUserId: string) {
    const branchId = dto.branchId || '11111111-1111-4111-8111-111111111101';
    await this.db.withTransaction(async (client) => {
      const roleRes = await client.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [dto.roleCode]);
      const roleId = roleRes.rows[0]?.id;
      if (!roleId) {
        throw new BadRequestException(`Rol desconocido: ${dto.roleCode}`);
      }
      await client.query(`DELETE FROM user_roles WHERE user_id = $1 AND branch_id = $2`, [userId, branchId]);
      await client.query(
        `INSERT INTO user_roles (user_id, role_id, branch_id) VALUES ($1, $2, $3)`,
        [userId, roleId, branchId],
      );
    });

    await this.audit.log({
      actorUserId,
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

  async updateRolePermissions(roleCode: string, permissionCodes: string[], actorUserId: string) {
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
    });

    await this.audit.log({
      actorUserId,
      action: 'ROLE_PERMISSIONS_UPDATED',
      entityType: 'role',
      metadata: { roleCode, permissionCodes },
    });

    return { ok: true };
  }

  async listBranches() {
    const res = await this.db.query(
      `SELECT id, code, name, address, phone, currency_code AS "currencyCode"
       FROM branches WHERE is_active = TRUE ORDER BY code`,
    );
    return res.rows;
  }
}
