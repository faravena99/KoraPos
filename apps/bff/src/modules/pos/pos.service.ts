import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Money } from '../../shared/domain/money.vo';
import { DatabaseService } from '../../shared/infrastructure/database/database.service';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { AuditService } from '../audit/audit.service';
import { AuthUseCases } from '../auth/application/auth.use-cases';
import { OutboxRelayService } from '../events/application/outbox-relay.service';
import { EVENT_TOPICS } from '../events/domain/event-bus.port';
import {
  CloseCashSessionDto,
  CreateCashDrawerMovementDto,
  CreateSaleDto,
  OpenCashSessionDto,
  VoidSaleDto,
} from './pos.dto';

@Injectable()
export class PosService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly authUseCases: AuthUseCases,
    private readonly outbox: OutboxRelayService,
  ) {}

  async getCurrentSession(userId: string) {
    const res = await this.db.query(
      `SELECT cs.id, cs.cash_register_id AS "cashRegisterId", cr.name AS "cashRegisterName",
              cr.warehouse_id AS "warehouseId", cr.branch_id AS "branchId",
              cs.opening_amount::float AS "openingAmount", cs.status, cs.opened_at AS "openedAt",
              u.full_name AS "openedByName",
              COALESCE((SELECT COUNT(*) FROM sales s WHERE s.cash_session_id = cs.id AND s.status = 'COMPLETED'), 0)::int AS "salesCount",
              COALESCE((SELECT SUM(s.total_amount) FROM sales s WHERE s.cash_session_id = cs.id AND s.status = 'COMPLETED'), 0)::float AS "salesTotal",
              COALESCE((
                SELECT SUM(sp.amount)
                FROM sale_payments sp
                JOIN sales s ON s.id = sp.sale_id
                JOIN payment_methods pm ON pm.id = sp.payment_method_id
                WHERE s.cash_session_id = cs.id AND s.status = 'COMPLETED' AND pm.code = 'CASH'
              ), 0)::float AS "cashSalesTotal",
              COALESCE((
                SELECT SUM(sp.amount)
                FROM sale_payments sp
                JOIN sales s ON s.id = sp.sale_id
                JOIN payment_methods pm ON pm.id = sp.payment_method_id
                WHERE s.cash_session_id = cs.id AND s.status = 'COMPLETED' AND pm.code IN ('DEBIT_CARD', 'CREDIT_CARD')
              ), 0)::float AS "cardSalesTotal",
              COALESCE((
                SELECT SUM(sp.amount)
                FROM sale_payments sp
                JOIN sales s ON s.id = sp.sale_id
                JOIN payment_methods pm ON pm.id = sp.payment_method_id
                WHERE s.cash_session_id = cs.id AND s.status = 'COMPLETED' AND pm.code = 'TRANSFER'
              ), 0)::float AS "transferSalesTotal",
              COALESCE((
                SELECT SUM(m.amount) FROM cash_drawer_movements m
                WHERE m.cash_session_id = cs.id AND m.movement_type = 'CASH_IN'
              ), 0)::float AS "cashInTotal",
              COALESCE((
                SELECT SUM(m.amount) FROM cash_drawer_movements m
                WHERE m.cash_session_id = cs.id AND m.movement_type IN ('CASH_OUT', 'EXPENSE')
              ), 0)::float AS "cashOutTotal"
       FROM cash_sessions cs
       JOIN cash_registers cr ON cr.id = cs.cash_register_id
       JOIN users u ON u.id = cs.opened_by
       WHERE cs.status = 'OPEN'
       ORDER BY (cs.opened_by = $1) DESC, cs.opened_at DESC
       LIMIT 1`,
      [userId],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      ...row,
      expectedCashAmount: Money.fromAmount(Number(row.openingAmount))
        .add(Money.fromAmount(Number(row.cashSalesTotal)))
        .add(Money.fromAmount(Number(row.cashInTotal || 0)))
        .subtract(Money.fromAmount(Number(row.cashOutTotal || 0)))
        .toNumber(),
    };
  }

  async addCashDrawerMovement(
    sessionId: string,
    dto: CreateCashDrawerMovementDto,
    actor: AuthenticatedUser,
  ) {
    const ses = await this.db.query<{ status: string }>(
      `SELECT status FROM cash_sessions WHERE id = $1`,
      [sessionId],
    );
    if (!ses.rows[0] || ses.rows[0].status !== 'OPEN') {
      throw new BadRequestException('La caja debe estar abierta para registrar retiros o aportes');
    }

    const res = await this.db.query<{ id: string; created_at: Date }>(
      `INSERT INTO cash_drawer_movements (cash_session_id, movement_type, amount, reason, performed_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, created_at`,
      [sessionId, dto.movementType, dto.amount, dto.reason.trim(), actor.sub],
    );

    await this.audit.log({
      actorUserId: actor.sub,
      action: `POS_DRAWER_${dto.movementType}`,
      entityType: 'cash_drawer_movement',
      entityId: res.rows[0].id,
      metadata: { sessionId, amount: dto.amount, reason: dto.reason },
    });

    return {
      id: res.rows[0].id,
      movementType: dto.movementType,
      amount: dto.amount,
      reason: dto.reason.trim(),
      createdAt: res.rows[0].created_at,
    };
  }

  async listCashDrawerMovements(sessionId: string) {
    const res = await this.db.query(
      `SELECT m.id, m.movement_type AS "movementType", m.amount::float AS amount,
              m.reason, m.created_at AS "createdAt", u.full_name AS "performedByName"
       FROM cash_drawer_movements m
       JOIN users u ON u.id = m.performed_by
       WHERE m.cash_session_id = $1
       ORDER BY m.created_at DESC`,
      [sessionId],
    );
    return res.rows;
  }

  async listSessionsHistory(limit = 20) {
    const res = await this.db.query(
      `SELECT cs.id, cr.name AS "cashRegisterName", cs.status,
              cs.opening_amount::float AS "openingAmount",
              cs.expected_amount::float AS "expectedAmount",
              cs.counted_amount::float AS "countedAmount",
              cs.difference_amount::float AS "differenceAmount",
              cs.notes, cs.opened_at AS "openedAt", cs.closed_at AS "closedAt",
              uo.full_name AS "openedByName",
              uc.full_name AS "closedByName",
              COALESCE((SELECT COUNT(*) FROM sales s WHERE s.cash_session_id = cs.id AND s.status = 'COMPLETED'), 0)::int AS "salesCount",
              COALESCE((SELECT SUM(s.total_amount) FROM sales s WHERE s.cash_session_id = cs.id AND s.status = 'COMPLETED'), 0)::float AS "salesTotal"
       FROM cash_sessions cs
       JOIN cash_registers cr ON cr.id = cs.cash_register_id
       JOIN users uo ON uo.id = cs.opened_by
       LEFT JOIN users uc ON uc.id = cs.closed_by
       ORDER BY cs.opened_at DESC
       LIMIT $1`,
      [Math.min(Math.max(limit, 1), 100)],
    );
    return res.rows;
  }

  async openSession(dto: OpenCashSessionDto, actor: AuthenticatedUser) {
    try {
      const res = await this.db.query<{ id: string }>(
        `INSERT INTO cash_sessions (cash_register_id, opened_by, opening_amount, status)
         VALUES ($1, $2, $3, 'OPEN')
         RETURNING id`,
        [dto.cashRegisterId, actor.sub, dto.openingAmount],
      );
      await this.audit.log({
        actorUserId: actor.sub,
        action: 'POS_SESSION_OPENED',
        entityType: 'cash_session',
        entityId: res.rows[0].id,
        metadata: { cashRegisterId: dto.cashRegisterId, openingAmount: dto.openingAmount },
      });
      return this.getCurrentSession(actor.sub);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Esta caja ya tiene un turno abierto');
      }
      throw error;
    }
  }

  async closeSession(sessionId: string, dto: CloseCashSessionDto, actor: AuthenticatedUser) {
    const closed = await this.db.withTransaction(async (client) => {
      const sesRes = await client.query<{ id: string; opening_amount: string; status: string }>(
        `SELECT id, opening_amount::text, status FROM cash_sessions WHERE id = $1 FOR UPDATE`,
        [sessionId],
      );
      const ses = sesRes.rows[0];
      if (!ses) throw new NotFoundException('Turno de caja no encontrado');
      if (ses.status !== 'OPEN') throw new BadRequestException('El turno ya está cerrado');

      const totalsRes = await client.query<{
        sales_count: string;
        sales_total: string;
        cash_total: string;
        card_total: string;
        transfer_total: string;
        cash_in_total: string;
        cash_out_total: string;
      }>(
        `SELECT
           COALESCE((SELECT COUNT(*) FROM sales s WHERE s.cash_session_id = $1 AND s.status = 'COMPLETED'), 0)::text AS sales_count,
           COALESCE((SELECT SUM(s.total_amount) FROM sales s WHERE s.cash_session_id = $1 AND s.status = 'COMPLETED'), 0)::text AS sales_total,
           COALESCE((
             SELECT SUM(sp.amount) FROM sale_payments sp
             JOIN sales s ON s.id = sp.sale_id
             JOIN payment_methods pm ON pm.id = sp.payment_method_id
             WHERE s.cash_session_id = $1 AND s.status = 'COMPLETED' AND pm.code = 'CASH'
           ), 0)::text AS cash_total,
           COALESCE((
             SELECT SUM(sp.amount) FROM sale_payments sp
             JOIN sales s ON s.id = sp.sale_id
             JOIN payment_methods pm ON pm.id = sp.payment_method_id
             WHERE s.cash_session_id = $1 AND s.status = 'COMPLETED' AND pm.code IN ('DEBIT_CARD', 'CREDIT_CARD')
           ), 0)::text AS card_total,
           COALESCE((
             SELECT SUM(sp.amount) FROM sale_payments sp
             JOIN sales s ON s.id = sp.sale_id
             JOIN payment_methods pm ON pm.id = sp.payment_method_id
             WHERE s.cash_session_id = $1 AND s.status = 'COMPLETED' AND pm.code = 'TRANSFER'
           ), 0)::text AS transfer_total,
           COALESCE((
             SELECT SUM(m.amount) FROM cash_drawer_movements m
             WHERE m.cash_session_id = $1 AND m.movement_type = 'CASH_IN'
           ), 0)::text AS cash_in_total,
           COALESCE((
             SELECT SUM(m.amount) FROM cash_drawer_movements m
             WHERE m.cash_session_id = $1 AND m.movement_type IN ('CASH_OUT', 'EXPENSE')
           ), 0)::text AS cash_out_total`,
        [sessionId],
      );

      const t = totalsRes.rows[0];
      const expected = Money.fromAmount(Number(ses.opening_amount))
        .add(Money.fromAmount(Number(t.cash_total)))
        .add(Money.fromAmount(Number(t.cash_in_total)))
        .subtract(Money.fromAmount(Number(t.cash_out_total)));
      const counted = Money.fromAmount(dto.countedAmount);
      const diff = counted.subtract(expected);

      const cardExpected = Money.fromAmount(Number(t.card_total));
      const cardCounted =
        dto.cardCountedAmount !== undefined ? Money.fromAmount(dto.cardCountedAmount) : cardExpected;
      const cardDiff = cardCounted.subtract(cardExpected);

      await client.query(
        `UPDATE cash_sessions
         SET status = 'CLOSED', closed_by = $2, expected_amount = $3,
             counted_amount = $4, difference_amount = $5,
             card_expected_amount = $6, card_counted_amount = $7, card_difference_amount = $8,
             notes = $9, closed_at = NOW(), version = version + 1
         WHERE id = $1`,
        [
          sessionId,
          actor.sub,
          expected.toNumber(),
          counted.toNumber(),
          diff.toNumber(),
          cardExpected.toNumber(),
          cardCounted.toNumber(),
          cardDiff.toNumber(),
          dto.notes ?? null,
        ],
      );

      const report = {
        sessionId,
        openingAmount: Number(ses.opening_amount),
        salesCount: Number(t.sales_count),
        salesTotal: Number(t.sales_total),
        cashSalesTotal: Number(t.cash_total),
        cashInTotal: Number(t.cash_in_total),
        cashOutTotal: Number(t.cash_out_total),
        cardSalesTotal: Number(t.card_total),
        cardCountedAmount: cardCounted.toNumber(),
        cardDifferenceAmount: cardDiff.toNumber(),
        transferSalesTotal: Number(t.transfer_total),
        expectedAmount: expected.toNumber(),
        countedAmount: counted.toNumber(),
        differenceAmount: diff.toNumber(),
        notes: dto.notes ?? null,
        closedAt: new Date().toISOString(),
      };

      await this.outbox.enqueueInTransaction(client, {
        topic: EVENT_TOPICS.CASH_SESSION_CLOSED,
        eventType: 'CashSessionClosed',
        aggregateId: sessionId,
        payload: report,
      });

      return report;
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'POS_SESSION_CLOSED',
      entityType: 'cash_session',
      entityId: sessionId,
      metadata: closed,
    });

    return closed;
  }

  async createSale(dto: CreateSaleDto, actor: AuthenticatedUser, idempotencyKey?: string) {
    // 1. Idempotency check (BFF-First integrity against retries/double clicks)
    if (idempotencyKey) {
      const existing = await this.db.query<{ response_body: unknown }>(
        `SELECT response_body FROM idempotency_records WHERE key = $1 AND expires_at > NOW()`,
        [idempotencyKey],
      );
      if (existing.rows[0]) {
        return existing.rows[0].response_body;
      }
    }

    // Check if manual discount requires authorization
    const hasManualDiscount = dto.items.some((i) => (i.discountAmount ?? 0) > 0);
    let authorizedBy: string | null = null;
    if (hasManualDiscount && !actor.permissions.includes('pos:discount:apply')) {
      if (!dto.supervisorPin) {
        throw new ForbiddenException('Se requiere PIN de supervisor para aplicar descuentos');
      }
      const sup = await this.authUseCases.verifySupervisorPin(dto.supervisorPin);
      authorizedBy = sup.supervisorId;
    }

    const saleResponse = await this.db.withTransaction(async (client) => {
      // 2. Verify open cash session & resolve branch/warehouse
      const sessionRes = await client.query<{
        id: string;
        status: string;
        branch_id: string;
        warehouse_id: string;
      }>(
        `SELECT cs.id, cs.status, cr.branch_id, cr.warehouse_id
         FROM cash_sessions cs
         JOIN cash_registers cr ON cr.id = cs.cash_register_id
         WHERE cs.id = $1`,
        [dto.cashSessionId],
      );
      const session = sessionRes.rows[0];
      if (!session || session.status !== 'OPEN') {
        throw new BadRequestException('Debes tener un turno de caja abierto para registrar ventas');
      }

      // 3. Load authoritative product prices & tax rates from DB (never trust frontend math)
      const uniqueProductIds = Array.from(new Set(dto.items.map((i) => i.productId))).sort();
      const prodRes = await client.query<{
        id: string;
        sku: string;
        name: string;
        base_price: string;
        rate_percent: string;
      }>(
        `SELECT p.id, p.sku, p.name, p.base_price::text, t.rate_percent::text
         FROM products p
         JOIN tax_rates t ON t.id = p.tax_rate_id
         WHERE p.id = ANY($1::uuid[]) AND p.deleted_at IS NULL AND p.is_active = TRUE`,
        [uniqueProductIds],
      );

      const productMap = new Map(prodRes.rows.map((p) => [p.id, p]));
      if (productMap.size !== uniqueProductIds.length) {
        throw new BadRequestException('Uno o más productos no existen o están inactivos');
      }

      // 4. Lock stock_balances in deterministic product order (prevents deadlocks & overselling)
      for (const pid of uniqueProductIds) {
        await client.query(
          `INSERT INTO stock_balances (warehouse_id, product_id, quantity)
           VALUES ($1, $2, 0) ON CONFLICT DO NOTHING`,
          [session.warehouse_id, pid],
        );
      }

      const stockLocks = await client.query<{ product_id: string; quantity: string }>(
        `SELECT product_id, quantity::text
         FROM stock_balances
         WHERE warehouse_id = $1 AND product_id = ANY($2::uuid[])
         ORDER BY product_id ASC
         FOR UPDATE`,
        [session.warehouse_id, uniqueProductIds],
      );
      const stockMap = new Map(stockLocks.rows.map((r) => [r.product_id, Number(r.quantity)]));

      // Aggregate requested quantity per product
      const qtyByProduct = new Map<string, number>();
      for (const item of dto.items) {
        qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + item.quantity);
      }

      for (const [pid, reqQty] of qtyByProduct.entries()) {
        const available = stockMap.get(pid) ?? 0;
        if (available < reqQty) {
          const p = productMap.get(pid)!;
          throw new BadRequestException(
            `Stock insuficiente para "${p.name}". Disponible: ${available}, solicitado: ${reqQty}`,
          );
        }
      }

      // 5. Calculate totals using exact Money VO (Chilean retail prices are IVA-included; we extract net + tax)
      let saleSubtotal = Money.zero();
      let saleTax = Money.zero();
      let saleDiscount = Money.zero();
      let saleTotal = Money.zero();

      const computedItems = dto.items.map((item) => {
        const p = productMap.get(item.productId)!;
        const unitPrice = Money.fromAmount(Number(p.base_price));
        const grossLine = unitPrice.multiply(item.quantity);
        const discount = Money.fromAmount(item.discountAmount ?? 0);
        const lineTotal = grossLine.subtract(discount);
        if (lineTotal.isNegative()) {
          throw new BadRequestException(`Descuento excede el monto del producto "${p.name}"`);
        }

        const taxPercent = Number(p.rate_percent);
        const netAmount =
          taxPercent > 0 ? Money.fromAmount(lineTotal.toNumber() / (1 + taxPercent / 100)) : lineTotal;
        const lineTax = lineTotal.subtract(netAmount);

        saleSubtotal = saleSubtotal.add(netAmount);
        saleTax = saleTax.add(lineTax);
        saleDiscount = saleDiscount.add(discount);
        saleTotal = saleTotal.add(lineTotal);

        return {
          productId: p.id,
          productName: p.name,
          sku: p.sku,
          quantity: item.quantity,
          unitPrice: unitPrice.toNumber(),
          taxRate: taxPercent,
          discount: discount.toNumber(),
          lineSubtotal: netAmount.toNumber(),
          lineTax: lineTax.toNumber(),
          lineTotal: lineTotal.toNumber(),
        };
      });

      // 6. Validate payments cover total
      let paidTotal = Money.zero();
      for (const pay of dto.payments) {
        paidTotal = paidTotal.add(Money.fromAmount(pay.amount));
      }
      if (!paidTotal.greaterThanOrEqual(saleTotal)) {
        throw new BadRequestException(
          `El pago (${paidTotal.toNumber()}) es menor al total de la venta (${saleTotal.toNumber()})`,
        );
      }

      // 7. Insert sale header
      const receiptNumber = `BOL-${Date.now().toString().slice(-8)}-${Math.floor(100 + Math.random() * 900)}`;
      const saleRes = await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO sales (
           receipt_number, branch_id, warehouse_id, cash_session_id, cashier_id,
           authorized_by, status, subtotal_amount, tax_amount, discount_amount,
           total_amount, idempotency_key
         ) VALUES ($1,$2,$3,$4,$5,$6,'COMPLETED',$7,$8,$9,$10,$11)
         RETURNING id, created_at`,
        [
          receiptNumber,
          session.branch_id,
          session.warehouse_id,
          session.id,
          actor.sub,
          authorizedBy,
          saleSubtotal.toNumber(),
          saleTax.toNumber(),
          saleDiscount.toNumber(),
          saleTotal.toNumber(),
          idempotencyKey ?? null,
        ],
      );
      const saleId = saleRes.rows[0].id;

      // 8. Insert sale_items
      for (const ci of computedItems) {
        await client.query(
          `INSERT INTO sale_items (
             sale_id, product_id, product_name_snapshot, sku_snapshot, quantity,
             unit_price_snapshot, tax_rate_snapshot, discount_amount,
             line_subtotal, line_tax, line_total
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            saleId,
            ci.productId,
            ci.productName,
            ci.sku,
            ci.quantity,
            ci.unitPrice,
            ci.taxRate,
            ci.discount,
            ci.lineSubtotal,
            ci.lineTax,
            ci.lineTotal,
          ],
        );
      }

      // 9. Insert sale_payments
      let totalChange = Money.zero();
      for (const pay of dto.payments) {
        const tendered = pay.tenderedAmount ?? pay.amount;
        const change =
          tendered > pay.amount
            ? Money.fromAmount(tendered).subtract(Money.fromAmount(pay.amount))
            : Money.zero();
        totalChange = totalChange.add(change);

        await client.query(
          `INSERT INTO sale_payments (
             sale_id, payment_method_id, amount, tendered_amount, change_amount, reference_code
           ) VALUES ($1,$2,$3,$4,$5,$6)`,
          [saleId, pay.paymentMethodId, pay.amount, tendered, change.toNumber(), pay.referenceCode ?? null],
        );
      }

      // 10. Deduct stock & write immutable Kardex ledger movements
      for (const [pid, reqQty] of qtyByProduct.entries()) {
        const nextStock = Number(((stockMap.get(pid) ?? 0) - reqQty).toFixed(3));
        await client.query(
          `UPDATE stock_balances SET quantity = $3 WHERE warehouse_id = $1 AND product_id = $2`,
          [session.warehouse_id, pid, nextStock],
        );
        await client.query(
          `INSERT INTO inventory_movements (
             warehouse_id, product_id, movement_type, quantity_delta, balance_after,
             reference_type, reference_id, reason, performed_by
           ) VALUES ($1,$2,'OUT_SALE',$3,$4,'SALE',$5,$6,$7)`,
          [session.warehouse_id, pid, -reqQty, nextStock, saleId, `Venta ${receiptNumber}`, actor.sub],
        );
      }

      const payload = {
        id: saleId,
        receiptNumber,
        status: 'COMPLETED',
        subtotalAmount: saleSubtotal.toNumber(),
        taxAmount: saleTax.toNumber(),
        discountAmount: saleDiscount.toNumber(),
        totalAmount: saleTotal.toNumber(),
        changeAmount: totalChange.toNumber(),
        createdAt: saleRes.rows[0].created_at,
        items: computedItems,
      };

      if (idempotencyKey) {
        await client.query(
          `INSERT INTO idempotency_records (key, user_id, endpoint, status_code, response_body, expires_at)
           VALUES ($1, $2, 'POST /pos/sales', 201, $3::jsonb, NOW() + interval '24 hours')
           ON CONFLICT (key) DO NOTHING`,
          [idempotencyKey, actor.sub, JSON.stringify(payload)],
        );
      }

      // Publish Transactional Outbox events in the exact same ACID transaction
      await this.outbox.enqueueInTransaction(client, {
        topic: EVENT_TOPICS.SALE_COMPLETED,
        eventType: 'SaleCompleted',
        aggregateId: saleId,
        payload: {
          saleId,
          receiptNumber,
          totalAmount: payload.totalAmount,
          cashierId: actor.sub,
          itemsCount: computedItems.length,
        },
      });

      await this.outbox.enqueueInTransaction(client, {
        topic: EVENT_TOPICS.STOCK_CHANGED,
        eventType: 'StockDeductedBySale',
        aggregateId: saleId,
        payload: {
          warehouseId: session.warehouse_id,
          source: 'SALE',
          productIds: Array.from(qtyByProduct.keys()),
        },
      });

      return payload;
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'POS_SALE_COMPLETED',
      entityType: 'sale',
      entityId: saleResponse.id,
      metadata: {
        receiptNumber: saleResponse.receiptNumber,
        totalAmount: saleResponse.totalAmount,
        authorizedBy,
      },
    });

    return saleResponse;
  }

  async listSales(limit = 50) {
    const res = await this.db.query(
      `SELECT s.id, s.receipt_number AS "receiptNumber", s.status,
              s.subtotal_amount::float AS "subtotalAmount",
              s.tax_amount::float AS "taxAmount",
              s.discount_amount::float AS "discountAmount",
              s.total_amount::float AS "totalAmount",
              s.void_reason AS "voidReason",
              s.created_at AS "createdAt",
              u.full_name AS "cashierName",
              (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id)::int AS "itemsCount"
       FROM sales s
       JOIN users u ON u.id = s.cashier_id
       ORDER BY s.created_at DESC
       LIMIT $1`,
      [Math.min(Math.max(limit, 1), 200)],
    );
    return res.rows;
  }

  async voidSale(saleId: string, dto: VoidSaleDto, actor: AuthenticatedUser) {
    let authorizedBy: string | null = actor.sub;
    if (!actor.permissions.includes('pos:sale:void')) {
      if (!dto.supervisorPin) {
        throw new ForbiddenException('Se requiere autorización de supervisor para anular una venta');
      }
      const sup = await this.authUseCases.verifySupervisorPin(dto.supervisorPin);
      authorizedBy = sup.supervisorId;
    }

    const result = await this.db.withTransaction(async (client) => {
      const saleRes = await client.query<{
        id: string;
        receipt_number: string;
        status: string;
        warehouse_id: string;
      }>(`SELECT id, receipt_number, status, warehouse_id FROM sales WHERE id = $1 FOR UPDATE`, [saleId]);
      const sale = saleRes.rows[0];
      if (!sale) throw new NotFoundException('Venta no encontrada');
      if (sale.status === 'VOIDED') throw new BadRequestException('Esta venta ya fue anulada');

      await client.query(
        `UPDATE sales SET status = 'VOIDED', void_reason = $2, voided_at = NOW(), authorized_by = $3 WHERE id = $1`,
        [saleId, dto.reason.trim(), authorizedBy],
      );

      // Restore stock atomically via IN_RETURN ledger movements
      const itemsRes = await client.query<{ product_id: string; quantity: string }>(
        `SELECT product_id, SUM(quantity)::text AS quantity
         FROM sale_items WHERE sale_id = $1 GROUP BY product_id ORDER BY product_id ASC`,
        [saleId],
      );

      for (const item of itemsRes.rows) {
        const qty = Number(item.quantity);
        const lock = await client.query<{ quantity: string }>(
          `SELECT quantity::text FROM stock_balances WHERE warehouse_id = $1 AND product_id = $2 FOR UPDATE`,
          [sale.warehouse_id, item.product_id],
        );
        const nextStock = Number(((Number(lock.rows[0]?.quantity ?? 0)) + qty).toFixed(3));
        await client.query(
          `UPDATE stock_balances SET quantity = $3 WHERE warehouse_id = $1 AND product_id = $2`,
          [sale.warehouse_id, item.product_id, nextStock],
        );
        await client.query(
          `INSERT INTO inventory_movements (
             warehouse_id, product_id, movement_type, quantity_delta, balance_after,
             reference_type, reference_id, reason, performed_by
           ) VALUES ($1,$2,'IN_RETURN',$3,$4,'SALE_VOID',$5,$6,$7)`,
          [
            sale.warehouse_id,
            item.product_id,
            qty,
            nextStock,
            saleId,
            `Anulación ${sale.receipt_number}: ${dto.reason.trim()}`,
            actor.sub,
          ],
        );
      }

      await this.outbox.enqueueInTransaction(client, {
        topic: EVENT_TOPICS.SALE_VOIDED,
        eventType: 'SaleVoided',
        aggregateId: saleId,
        payload: { saleId, receiptNumber: sale.receipt_number, reason: dto.reason.trim() },
      });

      await this.outbox.enqueueInTransaction(client, {
        topic: EVENT_TOPICS.STOCK_CHANGED,
        eventType: 'StockRestoredByVoid',
        aggregateId: saleId,
        payload: { warehouseId: sale.warehouse_id, source: 'SALE_VOID' },
      });

      return { id: saleId, receiptNumber: sale.receipt_number, status: 'VOIDED' };
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'POS_SALE_VOIDED',
      entityType: 'sale',
      entityId: saleId,
      metadata: { reason: dto.reason, authorizedBy },
    });

    return result;
  }
}
