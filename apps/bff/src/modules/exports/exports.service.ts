import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../shared/infrastructure/database/database.service';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { isSuperAdmin } from '../../shared/infrastructure/security/branch-access.util';
import { AuditService } from '../audit/audit.service';

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

/**
 * RFC-4180 CSV serializer with OWASP CSV Formula Injection (DDE) mitigation.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_TRIGGER_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  // UTF-8 BOM ensures Excel in Spanish/Chile displays accents and CLP cleanly
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

@Injectable()
export class ExportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async exportSalesCsv(actor: AuthenticatedUser): Promise<string> {
    const scoped = !isSuperAdmin(actor) && actor.branchIds.length > 0;
    const params = scoped ? [actor.branchIds] : [];
    const whereClause = scoped ? 'WHERE s.branch_id = ANY($1::uuid[])' : '';

    const res = await this.db.query<{
      receipt_number: string;
      created_at: Date;
      branch_name: string;
      cashier_name: string;
      status: string;
      subtotal_amount: string;
      tax_amount: string;
      discount_amount: string;
      total_amount: string;
      payment_methods: string;
      void_reason: string | null;
    }>(
      `SELECT s.receipt_number, s.created_at, b.name AS branch_name, u.full_name AS cashier_name,
              s.status, s.subtotal_amount::text, s.tax_amount::text, s.discount_amount::text,
              s.total_amount::text, s.void_reason,
              COALESCE((
                SELECT string_agg(pm.name || ': ' || sp.amount::text, ' | ')
                FROM sale_payments sp
                JOIN payment_methods pm ON pm.id = sp.payment_method_id
                WHERE sp.sale_id = s.id
              ), '') AS payment_methods
       FROM sales s
       JOIN branches b ON b.id = s.branch_id
       JOIN users u ON u.id = s.cashier_id
       ${whereClause}
       ORDER BY s.created_at DESC
       LIMIT 5000`,
      params,
    );

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'EXPORT_SALES_CSV',
      entityType: 'export',
      metadata: { rowCount: res.rows.length },
    });

    return buildCsv(
      [
        'Folio',
        'Fecha',
        'Sucursal',
        'Cajero',
        'Estado',
        'Neto',
        'IVA',
        'Descuento',
        'Total',
        'Medios de Pago',
        'Motivo Anulación',
      ],
      res.rows.map((r) => [
        r.receipt_number,
        r.created_at,
        r.branch_name,
        r.cashier_name,
        r.status,
        Number(r.subtotal_amount),
        Number(r.tax_amount),
        Number(r.discount_amount),
        Number(r.total_amount),
        r.payment_methods,
        r.void_reason ?? '',
      ]),
    );
  }

  async exportInventoryCsv(actor: AuthenticatedUser): Promise<string> {
    const scoped = !isSuperAdmin(actor) && actor.branchIds.length > 0;
    const params = scoped ? [actor.branchIds] : [];
    const whJoin = scoped
      ? 'LEFT JOIN warehouses w ON w.id = sb.warehouse_id AND w.branch_id = ANY($1::uuid[])'
      : 'LEFT JOIN warehouses w ON w.id = sb.warehouse_id';

    const res = await this.db.query<{
      sku: string;
      primary_code: string | null;
      name: string;
      category_name: string;
      unit_code: string;
      base_price: string;
      cost_price: string;
      sales_floor_qty: string;
      storage_qty: string;
      total_qty: string;
      min_stock: string;
    }>(
      `SELECT p.sku,
              (SELECT pc.code_value FROM product_codes pc WHERE pc.product_id = p.id ORDER BY pc.is_primary DESC LIMIT 1) AS primary_code,
              p.name, c.name AS category_name, u.code AS unit_code,
              p.base_price::text, p.cost_price::text, p.min_stock::text,
              COALESCE(SUM(CASE WHEN w.warehouse_type = 'SALES_FLOOR' THEN sb.quantity ELSE 0 END), 0)::text AS sales_floor_qty,
              COALESCE(SUM(CASE WHEN w.warehouse_type = 'STORAGE' THEN sb.quantity ELSE 0 END), 0)::text AS storage_qty,
              COALESCE(SUM(CASE WHEN w.id IS NOT NULL THEN sb.quantity ELSE 0 END), 0)::text AS total_qty
       FROM products p
       JOIN categories c ON c.id = p.category_id
       JOIN units_of_measure u ON u.id = p.unit_id
       LEFT JOIN stock_balances sb ON sb.product_id = p.id
       ${whJoin}
       WHERE p.deleted_at IS NULL AND p.is_active = TRUE
       GROUP BY p.id, c.id, u.id
       ORDER BY p.name ASC`,
      params,
    );

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'EXPORT_INVENTORY_CSV',
      entityType: 'export',
      metadata: { rowCount: res.rows.length },
    });

    return buildCsv(
      [
        'SKU',
        'Código Barras',
        'Producto',
        'Categoría',
        'Unidad',
        'Precio Venta',
        'Costo Unitario',
        'Stock Sala',
        'Stock Bodega',
        'Stock Total',
        'Stock Mínimo',
        'Valorización Costo',
        'Estado Stock',
      ],
      res.rows.map((r) => {
        const total = Number(r.total_qty);
        const floor = Number(r.sales_floor_qty);
        const minStock = Number(r.min_stock);
        const cost = Number(r.cost_price);
        return [
          r.sku,
          r.primary_code ?? '',
          r.name,
          r.category_name,
          r.unit_code,
          Number(r.base_price),
          cost,
          floor,
          Number(r.storage_qty),
          total,
          minStock,
          Math.round(total * cost),
          floor <= minStock ? 'BAJO STOCK' : 'OK',
        ];
      }),
    );
  }

  async exportSessionsCsv(actor: AuthenticatedUser): Promise<string> {
    const scoped = !isSuperAdmin(actor) && actor.branchIds.length > 0;
    const params = scoped ? [actor.branchIds] : [];
    const whereClause = scoped ? 'WHERE cr.branch_id = ANY($1::uuid[])' : '';

    const res = await this.db.query<{
      cash_register_name: string;
      status: string;
      opened_at: Date;
      closed_at: Date | null;
      opened_by: string;
      closed_by: string | null;
      opening_amount: string;
      expected_amount: string | null;
      counted_amount: string | null;
      difference_amount: string | null;
      card_expected_amount: string | null;
      card_counted_amount: string | null;
      card_difference_amount: string | null;
      notes: string | null;
    }>(
      `SELECT cr.name AS cash_register_name, cs.status, cs.opened_at, cs.closed_at,
              uo.full_name AS opened_by, uc.full_name AS closed_by,
              cs.opening_amount::text, cs.expected_amount::text, cs.counted_amount::text,
              cs.difference_amount::text, cs.card_expected_amount::text,
              cs.card_counted_amount::text, cs.card_difference_amount::text, cs.notes
       FROM cash_sessions cs
       JOIN cash_registers cr ON cr.id = cs.cash_register_id
       JOIN users uo ON uo.id = cs.opened_by
       LEFT JOIN users uc ON uc.id = cs.closed_by
       ${whereClause}
       ORDER BY cs.opened_at DESC
       LIMIT 2000`,
      params,
    );

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'EXPORT_SESSIONS_CSV',
      entityType: 'export',
      metadata: { rowCount: res.rows.length },
    });

    return buildCsv(
      [
        'Caja',
        'Estado',
        'Apertura',
        'Cierre',
        'Abierto Por',
        'Cerrado Por',
        'Fondo Inicial',
        'Efectivo Esperado',
        'Efectivo Contado',
        'Dif. Efectivo',
        'Tarjeta Esperada',
        'Tarjeta Contada',
        'Dif. Tarjeta',
        'Notas',
      ],
      res.rows.map((r) => [
        r.cash_register_name,
        r.status,
        r.opened_at,
        r.closed_at ?? '',
        r.opened_by,
        r.closed_by ?? '',
        Number(r.opening_amount),
        r.expected_amount !== null ? Number(r.expected_amount) : '',
        r.counted_amount !== null ? Number(r.counted_amount) : '',
        r.difference_amount !== null ? Number(r.difference_amount) : '',
        r.card_expected_amount !== null ? Number(r.card_expected_amount) : '',
        r.card_counted_amount !== null ? Number(r.card_counted_amount) : '',
        r.card_difference_amount !== null ? Number(r.card_difference_amount) : '',
        r.notes ?? '',
      ]),
    );
  }

  async exportFullBackup(actor: AuthenticatedUser) {
    const scoped = !isSuperAdmin(actor) && actor.branchIds.length > 0;
    const branchParams = scoped ? [actor.branchIds] : [];
    const branchWhere = scoped ? 'WHERE id = ANY($1::uuid[])' : '';
    const branchFkWhere = scoped ? 'WHERE branch_id = ANY($1::uuid[])' : '';

    const [branches, warehouses, products, stockBalances, sessions, sales, suppliers] = await Promise.all([
      this.db.query(`SELECT id, code, name, address, phone, currency_code FROM branches ${branchWhere} ORDER BY code`, branchParams),
      this.db.query(`SELECT id, branch_id, code, name, warehouse_type FROM warehouses ${branchFkWhere} ORDER BY code`, branchParams),
      this.db.query(
        `SELECT p.id, p.sku, p.name, p.description, p.base_price::float AS "basePrice",
                p.cost_price::float AS "costPrice", p.min_stock::float AS "minStock",
                c.name AS category, u.code AS unit,
                COALESCE(json_agg(DISTINCT pc.code_value) FILTER (WHERE pc.id IS NOT NULL), '[]'::json) AS codes
         FROM products p
         JOIN categories c ON c.id = p.category_id
         JOIN units_of_measure u ON u.id = p.unit_id
         LEFT JOIN product_codes pc ON pc.product_id = p.id
         WHERE p.deleted_at IS NULL
         GROUP BY p.id, c.id, u.id
         ORDER BY p.name ASC`,
      ),
      this.db.query(
        `SELECT sb.warehouse_id, sb.product_id, sb.quantity::float AS quantity, sb.updated_at
         FROM stock_balances sb
         JOIN warehouses w ON w.id = sb.warehouse_id
         ${scoped ? 'WHERE w.branch_id = ANY($1::uuid[])' : ''}`,
        branchParams,
      ),
      this.db.query(
        `SELECT cs.id, cs.cash_register_id, cs.status, cs.opening_amount::float AS "openingAmount",
                cs.expected_amount::float AS "expectedAmount", cs.counted_amount::float AS "countedAmount",
                cs.difference_amount::float AS "differenceAmount", cs.opened_at, cs.closed_at, cs.notes
         FROM cash_sessions cs
         JOIN cash_registers cr ON cr.id = cs.cash_register_id
         ${scoped ? 'WHERE cr.branch_id = ANY($1::uuid[])' : ''}
         ORDER BY cs.opened_at DESC
         LIMIT 2000`,
        branchParams,
      ),
      this.db.query(
        `SELECT s.id, s.receipt_number, s.branch_id, s.cash_session_id, s.status,
                s.subtotal_amount::float AS "subtotalAmount", s.tax_amount::float AS "taxAmount",
                s.discount_amount::float AS "discountAmount", s.total_amount::float AS "totalAmount",
                s.void_reason, s.created_at,
                COALESCE((
                  SELECT json_agg(jsonb_build_object(
                    'sku', si.sku_snapshot, 'name', si.product_name_snapshot,
                    'quantity', si.quantity::float, 'unitPrice', si.unit_price_snapshot::float,
                    'costPrice', si.cost_price_snapshot::float, 'lineTotal', si.line_total::float
                  ))
                  FROM sale_items si WHERE si.sale_id = s.id
                ), '[]'::json) AS items
         FROM sales s
         ${branchFkWhere}
         ORDER BY s.created_at DESC
         LIMIT 5000`,
        branchParams,
      ),
      this.db.query(`SELECT id, tax_id, name, contact_email, contact_phone FROM suppliers WHERE is_active = TRUE ORDER BY name`),
    ]);

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'DATA_BACKUP_EXPORTED',
      entityType: 'backup',
      metadata: {
        productsCount: products.rows.length,
        salesCount: sales.rows.length,
        sessionsCount: sessions.rows.length,
      },
    });

    return {
      schemaVersion: 'kora-pos-backup-v1',
      exportedAt: new Date().toISOString(),
      exportedBy: { id: actor.sub, username: actor.username, fullName: actor.fullName },
      summary: {
        branches: branches.rows.length,
        warehouses: warehouses.rows.length,
        products: products.rows.length,
        sales: sales.rows.length,
        cashSessions: sessions.rows.length,
      },
      data: {
        branches: branches.rows,
        warehouses: warehouses.rows,
        suppliers: suppliers.rows,
        products: products.rows,
        stockBalances: stockBalances.rows,
        cashSessions: sessions.rows,
        sales: sales.rows,
      },
    };
  }
}
