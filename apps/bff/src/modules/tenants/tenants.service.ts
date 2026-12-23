import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../shared/infrastructure/database/database.service';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { AuditService } from '../audit/audit.service';
import { UpdateTenantPlanDto } from './tenants.dto';

export const DEFAULT_TENANT_ID = '00000000-0000-4000-8000-000000000001';

@Injectable()
export class TenantsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  resolveTenantId(actor?: AuthenticatedUser): string {
    return actor?.tenantId || DEFAULT_TENANT_ID;
  }

  async getCurrentTenantOverview(actor: AuthenticatedUser) {
    const tenantId = this.resolveTenantId(actor);

    const [tenantRes, plansRes, usageRes] = await Promise.all([
      this.db.query<{
        id: string;
        code: string;
        name: string;
        tax_id: string | null;
        plan_code: string;
        deployment_mode: string;
        status: string;
        plan_name: string;
        plan_tagline: string;
        monthly_price_clp: number;
        max_branches: number;
        max_registers: number;
        max_users: number;
        features: Record<string, boolean>;
      }>(
        `SELECT t.id, t.code, t.name, t.tax_id, t.plan_code, t.deployment_mode, t.status,
                sp.name AS plan_name, sp.tagline AS plan_tagline, sp.monthly_price_clp,
                sp.max_branches, sp.max_registers, sp.max_users, sp.features
         FROM tenants t
         JOIN subscription_plans sp ON sp.code = t.plan_code
         WHERE t.id = $1`,
        [tenantId],
      ),
      this.db.query<{
        code: string;
        name: string;
        tagline: string;
        monthly_price_clp: number;
        deployment_type: string;
        max_branches: number;
        max_registers: number;
        max_users: number;
        features: Record<string, boolean>;
      }>(
        `SELECT code, name, tagline, monthly_price_clp, deployment_type,
                max_branches, max_registers, max_users, features
         FROM subscription_plans
         WHERE is_active = TRUE
         ORDER BY sort_order ASC`,
      ),
      this.db.query<{
        users_used: string;
        branches_used: string;
        registers_used: string;
      }>(
        `SELECT
           (SELECT COUNT(*) FROM users WHERE tenant_id = $1 AND deleted_at IS NULL AND is_active = TRUE)::text AS users_used,
           (SELECT COUNT(*) FROM branches WHERE tenant_id = $1 AND is_active = TRUE)::text AS branches_used,
           (SELECT COUNT(*) FROM cash_registers cr JOIN branches b ON b.id = cr.branch_id WHERE b.tenant_id = $1 AND cr.is_active = TRUE)::text AS registers_used`,
        [tenantId],
      ),
    ]);

    const t = tenantRes.rows[0];
    if (!t) {
      throw new NotFoundException('Organización (tenant) no encontrada');
    }

    const u = usageRes.rows[0];

    return {
      tenant: {
        id: t.id,
        code: t.code,
        name: t.name,
        taxId: t.tax_id,
        planCode: t.plan_code,
        planName: t.plan_name,
        planTagline: t.plan_tagline,
        monthlyPriceClp: t.monthly_price_clp,
        deploymentMode: t.deployment_mode,
        status: t.status,
        features: t.features,
      },
      usage: {
        usersUsed: Number(u?.users_used ?? 0),
        maxUsers: t.max_users,
        branchesUsed: Number(u?.branches_used ?? 0),
        maxBranches: t.max_branches,
        registersUsed: Number(u?.registers_used ?? 0),
        maxRegisters: t.max_registers,
      },
      availablePlans: plansRes.rows.map((p) => ({
        code: p.code,
        name: p.name,
        tagline: p.tagline,
        monthlyPriceClp: p.monthly_price_clp,
        deploymentType: p.deployment_type,
        maxBranches: p.max_branches,
        maxRegisters: p.max_registers,
        maxUsers: p.max_users,
        features: p.features,
      })),
    };
  }

  async updateTenantPlan(dto: UpdateTenantPlanDto, actor: AuthenticatedUser) {
    const tenantId = this.resolveTenantId(actor);
    const planRes = await this.db.query<{ code: string; deployment_type: string; name: string }>(
      `SELECT code, deployment_type, name FROM subscription_plans WHERE code = $1 AND is_active = TRUE`,
      [dto.planCode],
    );
    const plan = planRes.rows[0];
    if (!plan) {
      throw new NotFoundException(`Plan no encontrado: ${dto.planCode}`);
    }

    const nextMode = dto.deploymentMode || plan.deployment_type;
    await this.db.query(
      `UPDATE tenants
       SET plan_code = $2,
           deployment_mode = $3,
           name = COALESCE($4, name),
           updated_at = NOW()
       WHERE id = $1`,
      [tenantId, plan.code, nextMode, dto.businessName?.trim() || null],
    );

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'TENANT_PLAN_UPDATED',
      entityType: 'tenant',
      entityId: tenantId,
      metadata: { planCode: plan.code, deploymentMode: nextMode },
    });

    return this.getCurrentTenantOverview(actor);
  }

  /**
   * Enforces active user quota defined by the tenant's subscription plan.
   */
  async assertUserQuota(tenantId: string): Promise<void> {
    const res = await this.db.query<{
      plan_name: string;
      max_users: number;
      active_users: string;
    }>(
      `SELECT sp.name AS plan_name, sp.max_users,
              (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.deleted_at IS NULL AND u.is_active = TRUE)::text AS active_users
       FROM tenants t
       JOIN subscription_plans sp ON sp.code = t.plan_code
       WHERE t.id = $1`,
      [tenantId],
    );
    const row = res.rows[0];
    if (!row) return;
    const current = Number(row.active_users);
    if (current >= row.max_users) {
      throw new ForbiddenException(
        `Límite de usuarios alcanzado (${current}/${row.max_users}) para ${row.plan_name}. Actualiza tu plan en Ajustes para agregar más cuentas.`,
      );
    }
  }
}
