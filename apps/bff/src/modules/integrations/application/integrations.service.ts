import { Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../../../shared/infrastructure/database/database.service';
import { AuthenticatedUser } from '../../../shared/infrastructure/security/auth-types';
import { assertBranchAccess, isSuperAdmin } from '../../../shared/infrastructure/security/branch-access.util';
import { AuditService } from '../../audit/audit.service';
import { EVENT_BUS_PORT, EVENT_TOPICS, EventBusPort } from '../../events/domain/event-bus.port';
import { DEFAULT_TENANT_ID } from '../../tenants/tenants.service';
import { DTE_PROVIDER_PORT, DteProviderPort } from '../domain/dte-provider.port';
import { PAYMENT_TERMINAL_PORT, PaymentTerminalPort } from '../domain/payment-terminal.port';
import { TerminalChargeDto } from '../infrastructure/integrations.dto';

@Injectable()
export class IntegrationsService implements OnModuleInit {
  private readonly logger = new Logger(IntegrationsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    @Inject(EVENT_BUS_PORT) private readonly eventBus: EventBusPort,
    @Inject(DTE_PROVIDER_PORT) private readonly dteProvider: DteProviderPort,
    @Inject(PAYMENT_TERMINAL_PORT) private readonly paymentTerminal: PaymentTerminalPort,
  ) {}

  onModuleInit(): void {
    // Subscribe real idempotent SII/DTE consumer to Transactional Outbox events
    this.eventBus.subscribe({
      name: 'billing-dte-consumer',
      topic: EVENT_TOPICS.SALE_COMPLETED,
      handle: async (event) => {
        if (event.payload?.simulateBillingFailure) {
          throw new Error('Simulated SII / Billing provider timeout (DLQ verification)');
        }
        const saleId = typeof event.payload?.saleId === 'string' ? event.payload.saleId : event.aggregateId;
        if (!saleId) return;
        await this.issueDteForSale(saleId);
      },
    });
  }

  async issueDteForSale(saleId: string) {
    const existing = await this.db.query<{ id: string; folio: string; status: string }>(
      `SELECT id, folio::text, status FROM dte_documents WHERE sale_id = $1 LIMIT 1`,
      [saleId],
    );
    if (existing.rows[0]) {
      return existing.rows[0];
    }

    const saleRes = await this.db.query<{
      id: string;
      tenant_id: string;
      branch_id: string;
      branch_name: string;
      receipt_number: string;
      subtotal_amount: string;
      tax_amount: string;
      total_amount: string;
      created_at: Date;
    }>(
      `SELECT s.id, COALESCE(s.tenant_id, $2::uuid) AS tenant_id, s.branch_id, b.name AS branch_name,
              s.receipt_number, s.subtotal_amount::text, s.tax_amount::text, s.total_amount::text, s.created_at
       FROM sales s
       JOIN branches b ON b.id = s.branch_id
       WHERE s.id = $1 AND s.status = 'COMPLETED'`,
      [saleId, DEFAULT_TENANT_ID],
    );
    const sale = saleRes.rows[0];
    if (!sale) {
      throw new NotFoundException(`Venta no encontrada para emisión DTE: ${saleId}`);
    }

    const itemsRes = await this.db.query<{
      product_name_snapshot: string;
      quantity: string;
      unit_price_snapshot: string;
      line_total: string;
    }>(
      `SELECT product_name_snapshot, quantity::text, unit_price_snapshot::text, line_total::text
       FROM sale_items WHERE sale_id = $1`,
      [saleId],
    );

    const issued = await this.dteProvider.issueBoleta({
      saleId: sale.id,
      receiptNumber: sale.receipt_number,
      branchName: sale.branch_name,
      subtotalAmount: Number(sale.subtotal_amount),
      taxAmount: Number(sale.tax_amount),
      totalAmount: Number(sale.total_amount),
      issuedAt: new Date(sale.created_at).toISOString(),
      items: itemsRes.rows.map((it) => ({
        name: it.product_name_snapshot,
        quantity: Number(it.quantity),
        unitPrice: Number(it.unit_price_snapshot),
        lineTotal: Number(it.line_total),
      })),
    });

    const insertRes = await this.db.query<{ id: string }>(
      `INSERT INTO dte_documents (tenant_id, branch_id, sale_id, document_type, folio, provider, status, track_id, ted_xml)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (sale_id) DO NOTHING
       RETURNING id`,
      [
        sale.tenant_id,
        sale.branch_id,
        sale.id,
        issued.documentType,
        issued.folio,
        issued.provider,
        issued.status,
        issued.trackId,
        issued.tedXml,
      ],
    );

    this.logger.log(
      `[billing-dte-consumer] DTE Boleta 39 Folio ${issued.folio} (${issued.provider}) issued for ${sale.receipt_number}`,
    );

    return {
      id: insertRes.rows[0]?.id ?? null,
      folio: issued.folio,
      status: issued.status,
      trackId: issued.trackId,
      provider: issued.provider,
    };
  }

  async listDteDocuments(actor: AuthenticatedUser, limit = 30) {
    const scoped = !isSuperAdmin(actor) && actor.branchIds.length > 0;
    const params: unknown[] = scoped ? [actor.branchIds] : [];
    const whereClause = scoped ? 'WHERE d.branch_id = ANY($1::uuid[])' : '';
    params.push(Math.min(Math.max(limit, 1), 100));

    const res = await this.db.query(
      `SELECT d.id, d.document_type AS "documentType", d.folio::int AS folio,
              d.provider, d.status, d.track_id AS "trackId", d.issued_at AS "issuedAt",
              s.receipt_number AS "receiptNumber", s.total_amount::float AS "totalAmount"
       FROM dte_documents d
       JOIN sales s ON s.id = d.sale_id
       ${whereClause}
       ORDER BY d.issued_at DESC
       LIMIT $${params.length}`,
      params,
    );

    return {
      provider: this.dteProvider.getProviderName(),
      items: res.rows,
    };
  }

  async buildDailyOwnerSummary(actor: AuthenticatedUser) {
    const scoped = !isSuperAdmin(actor) && actor.branchIds.length > 0;
    const branchParams = scoped ? [actor.branchIds] : [];
    const salesBranchAnd = scoped ? 'AND s.branch_id = ANY($1::uuid[])' : '';
    const whJoin = scoped
      ? 'LEFT JOIN warehouses w ON w.id = sb.warehouse_id AND w.branch_id = ANY($1::uuid[])'
      : 'LEFT JOIN warehouses w ON w.id = sb.warehouse_id';

    const [todayRes, lowStockRes, dteRes] = await Promise.all([
      this.db.query<{
        sales_count: string;
        total_sales: string;
        gross_profit: string;
      }>(
        `SELECT
           COUNT(DISTINCT s.id)::text AS sales_count,
           COALESCE(SUM(si.line_total), 0)::text AS total_sales,
           COALESCE(SUM(si.line_total - (si.quantity * COALESCE(NULLIF(si.cost_price_snapshot, 0), p.cost_price))), 0)::text AS gross_profit
         FROM sales s
         JOIN sale_items si ON si.sale_id = s.id
         JOIN products p ON p.id = si.product_id
         WHERE s.status = 'COMPLETED'
           AND s.created_at::date = CURRENT_DATE
           ${salesBranchAnd}`,
        branchParams,
      ),
      this.db.query<{ name: string; floor_qty: string; min_stock: string; unit_code: string }>(
        `SELECT p.name, u.code AS unit_code, p.min_stock::text,
                COALESCE(SUM(CASE WHEN w.warehouse_type = 'SALES_FLOOR' THEN sb.quantity ELSE 0 END), 0)::text AS floor_qty
         FROM products p
         JOIN units_of_measure u ON u.id = p.unit_id
         LEFT JOIN stock_balances sb ON sb.product_id = p.id
         ${whJoin}
         WHERE p.deleted_at IS NULL AND p.is_active = TRUE
         GROUP BY p.id, u.id
         HAVING COALESCE(SUM(CASE WHEN w.warehouse_type = 'SALES_FLOOR' THEN sb.quantity ELSE 0 END), 0) <= p.min_stock
         ORDER BY p.name ASC
         LIMIT 8`,
        branchParams,
      ),
      this.db.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM dte_documents WHERE issued_at::date = CURRENT_DATE`,
      ),
    ]);

    const t = todayRes.rows[0];
    const salesCount = Number(t?.sales_count ?? 0);
    const totalSales = Math.round(Number(t?.total_sales ?? 0));
    const grossProfit = Math.max(0, Math.round(Number(t?.gross_profit ?? 0)));
    const dteToday = Number(dteRes.rows[0]?.count ?? 0);
    const dateLabel = new Date().toLocaleDateString('es-CL');

    const formatClp = (v: number) => `$${v.toLocaleString('es-CL')}`;
    const restockLines =
      lowStockRes.rows.length > 0
        ? lowStockRes.rows
            .map((r) => `• ${r.name}: quedan ${Number(r.floor_qty)} ${r.unit_code} (mín. ${Number(r.min_stock)})`)
            .join('\n')
        : '• Todo el stock en sala está saludable.';

    const messageText = [
      `Resumen Diario Kora POS (${dateLabel})`,
      `────────────────────`,
      `Ventas hoy: ${formatClp(totalSales)} (${salesCount} boletas)`,
      `Utilidad estimada: ${formatClp(grossProfit)}`,
      `Boletas SII emitidas hoy: ${dteToday}`,
      ``,
      `Lista rápida de reposición:`,
      restockLines,
    ].join('\n');

    return {
      date: dateLabel,
      todaySales: totalSales,
      salesCount,
      grossProfit,
      dteIssuedToday: dteToday,
      lowStockItems: lowStockRes.rows.map((r) => ({
        name: r.name,
        floorQty: Number(r.floor_qty),
        minStock: Number(r.min_stock),
        unitCode: r.unit_code,
      })),
      messageText,
      whatsappUrl: `https://wa.me/?text=${encodeURIComponent(messageText)}`,
    };
  }

  async chargePaymentTerminal(dto: TerminalChargeDto, actor: AuthenticatedUser) {
    const branchId = dto.branchId || actor.branchIds[0] || '11111111-1111-4111-8111-111111111101';
    assertBranchAccess(actor, branchId);
    const tenantId = actor.tenantId || DEFAULT_TENANT_ID;

    const result = await this.paymentTerminal.charge({
      amount: dto.amount,
      branchId,
      cashierId: actor.sub,
      referenceHint: dto.referenceHint,
    });

    const insertRes = await this.db.query<{ id: string }>(
      `INSERT INTO payment_terminal_intents (
         tenant_id, branch_id, provider, amount, status,
         authorization_code, card_last4, reference_code, performed_by, completed_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       RETURNING id`,
      [
        tenantId,
        branchId,
        result.provider,
        dto.amount,
        result.approved ? 'APPROVED' : 'DECLINED',
        result.authorizationCode,
        result.cardLast4,
        result.referenceCode,
        actor.sub,
      ],
    );

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'POS_TERMINAL_CHARGE',
      entityType: 'payment_terminal_intent',
      entityId: insertRes.rows[0].id,
      metadata: {
        provider: result.provider,
        amount: dto.amount,
        approved: result.approved,
        referenceCode: result.referenceCode,
      },
    });

    return {
      intentId: insertRes.rows[0].id,
      ...result,
    };
  }
}
