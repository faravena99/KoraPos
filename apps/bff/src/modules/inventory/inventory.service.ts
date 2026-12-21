import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../../shared/infrastructure/database/database.service';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { assertBranchAccess, isSuperAdmin } from '../../shared/infrastructure/security/branch-access.util';
import { AuditService } from '../audit/audit.service';
import { OutboxRelayService } from '../events/application/outbox-relay.service';
import { EVENT_TOPICS } from '../events/domain/event-bus.port';
import { BatchReceiveDto, RegisterMovementDto, TransferStockDto } from './inventory.dto';

@Injectable()
export class InventoryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxRelayService,
  ) {}

  private async getAuthorizedWarehouse(actor: AuthenticatedUser, warehouseId: string): Promise<{ id: string; branch_id: string }> {
    const res = await this.db.query<{ id: string; branch_id: string }>(
      `SELECT id, branch_id FROM warehouses WHERE id = $1 AND is_active = TRUE`,
      [warehouseId],
    );
    if (!res.rows[0]) {
      throw new NotFoundException('Bodega no encontrada o inactiva');
    }
    assertBranchAccess(actor, res.rows[0].branch_id);
    return res.rows[0];
  }

  private async assertUnitDecimalRules(items: Array<{ productId: string; quantity: number }>): Promise<void> {
    const ids = Array.from(new Set(items.map((i) => i.productId)));
    const res = await this.db.query<{ id: string; name: string; allows_decimal: boolean }>(
      `SELECT p.id, p.name, u.allows_decimal
       FROM products p
       JOIN units_of_measure u ON u.id = p.unit_id
       WHERE p.id = ANY($1::uuid[]) AND p.deleted_at IS NULL`,
      [ids],
    );
    const map = new Map(res.rows.map((r) => [r.id, r]));
    for (const item of items) {
      const prod = map.get(item.productId);
      if (!prod) {
        throw new BadRequestException('Uno o más productos no existen');
      }
      if (!prod.allows_decimal && !Number.isInteger(item.quantity)) {
        throw new BadRequestException(`El producto "${prod.name}" solo admite cantidades enteras`);
      }
    }
  }

  async getMultiLocationOverview(actor: AuthenticatedUser, search?: string, lowStockOnly = false) {
    const params: unknown[] = [];
    const where: string[] = ['p.deleted_at IS NULL', 'p.is_active = TRUE'];
    let warehouseJoinClause = 'LEFT JOIN warehouses w ON w.id = sb.warehouse_id';

    if (!isSuperAdmin(actor) && actor.branchIds.length > 0) {
      params.push(actor.branchIds);
      warehouseJoinClause = `LEFT JOIN warehouses w ON w.id = sb.warehouse_id AND w.branch_id = ANY($${params.length}::uuid[])`;
    }

    if (search && search.trim()) {
      params.push(`%${search.trim().slice(0, 120)}%`);
      const idx = params.length;
      where.push(
        `(p.name ILIKE $${idx} OR p.sku ILIKE $${idx} OR EXISTS (
           SELECT 1 FROM product_codes pc2 WHERE pc2.product_id = p.id AND pc2.code_value ILIKE $${idx}
         ))`,
      );
    }

    const res = await this.db.query(
      `SELECT p.id AS "productId", p.sku, p.name AS "productName", p.image_url AS "imageUrl",
              c.name AS "categoryName", u.code AS "unitCode", u.allows_decimal AS "allowsDecimal",
              p.base_price::float AS "basePrice", p.cost_price::float AS "costPrice",
              p.min_stock::float AS "minStock",
              COALESCE(SUM(CASE WHEN w.warehouse_type = 'SALES_FLOOR' THEN sb.quantity ELSE 0 END), 0)::float AS "salesFloorQty",
              COALESCE(SUM(CASE WHEN w.warehouse_type = 'STORAGE' THEN sb.quantity ELSE 0 END), 0)::float AS "storageQty",
              COALESCE(SUM(CASE WHEN w.id IS NOT NULL THEN sb.quantity ELSE 0 END), 0)::float AS "totalQty",
              (COALESCE(SUM(CASE WHEN w.warehouse_type = 'SALES_FLOOR' THEN sb.quantity ELSE 0 END), 0) <= p.min_stock) AS "isLowStock",
              (SELECT pc.code_value FROM product_codes pc WHERE pc.product_id = p.id ORDER BY pc.is_primary DESC LIMIT 1) AS "primaryCode"
       FROM products p
       JOIN categories c ON c.id = p.category_id
       JOIN units_of_measure u ON u.id = p.unit_id
       LEFT JOIN stock_balances sb ON sb.product_id = p.id
       ${warehouseJoinClause}
       WHERE ${where.join(' AND ')}
       GROUP BY p.id, c.id, u.id
       ORDER BY "isLowStock" DESC, p.name ASC`,
      params,
    );

    const rows = lowStockOnly ? res.rows.filter((r) => r.isLowStock) : res.rows;
    const totalCostValue = res.rows.reduce(
      (acc, r) => acc + Number(r.totalQty || 0) * Number(r.costPrice || 0),
      0,
    );
    const lowStockCount = res.rows.filter((r) => r.isLowStock).length;

    return {
      items: rows,
      summary: {
        totalSkus: res.rows.length,
        lowStockCount,
        totalCostValue: Math.round(totalCostValue),
      },
    };
  }

  async getStock(actor: AuthenticatedUser, warehouseId?: string, lowStockOnly = false) {
    const params: unknown[] = [];
    const where: string[] = ['p.deleted_at IS NULL', 'p.is_active = TRUE'];

    if (warehouseId) {
      await this.getAuthorizedWarehouse(actor, warehouseId);
      params.push(warehouseId);
      where.push(`w.id = $${params.length}`);
    } else if (!isSuperAdmin(actor) && actor.branchIds.length > 0) {
      params.push(actor.branchIds);
      where.push(`w.branch_id = ANY($${params.length}::uuid[])`);
    }

    if (lowStockOnly) {
      where.push(`COALESCE(sb.quantity, 0) <= p.min_stock`);
    }

    const res = await this.db.query(
      `SELECT w.id AS "warehouseId", w.name AS "warehouseName", w.warehouse_type AS "warehouseType",
              p.id AS "productId", p.sku, p.name AS "productName",
              c.name AS "categoryName", u.code AS "unitCode",
              p.min_stock::float AS "minStock",
              COALESCE(sb.quantity, 0)::float AS "quantity",
              (COALESCE(sb.quantity, 0) <= p.min_stock) AS "isLowStock",
              (SELECT pc.code_value FROM product_codes pc WHERE pc.product_id = p.id ORDER BY pc.is_primary DESC LIMIT 1) AS "primaryCode"
       FROM warehouses w
       CROSS JOIN products p
       JOIN categories c ON c.id = p.category_id
       JOIN units_of_measure u ON u.id = p.unit_id
       LEFT JOIN stock_balances sb ON sb.warehouse_id = w.id AND sb.product_id = p.id
       WHERE ${where.join(' AND ')}
       ORDER BY "isLowStock" DESC, w.warehouse_type DESC, p.name ASC`,
      params,
    );
    return res.rows;
  }

  async getKardex(actor: AuthenticatedUser, warehouseId?: string, productId?: string, limit = 100) {
    const params: unknown[] = [];
    const where: string[] = [];

    if (warehouseId) {
      await this.getAuthorizedWarehouse(actor, warehouseId);
      params.push(warehouseId);
      where.push(`m.warehouse_id = $${params.length}`);
    } else if (!isSuperAdmin(actor) && actor.branchIds.length > 0) {
      params.push(actor.branchIds);
      where.push(`w.branch_id = ANY($${params.length}::uuid[])`);
    }

    if (productId) {
      params.push(productId);
      where.push(`m.product_id = $${params.length}`);
    }
    params.push(Math.min(Math.max(limit, 1), 250));

    const res = await this.db.query(
      `SELECT m.id, m.movement_type AS "movementType",
              m.quantity_delta::float AS "quantityDelta",
              m.balance_after::float AS "balanceAfter",
              m.unit_cost::float AS "unitCost",
              m.reason, m.reference_type AS "referenceType",
              m.created_at AS "createdAt",
              w.name AS "warehouseName",
              p.sku, p.name AS "productName",
              u.full_name AS "performedByName"
       FROM inventory_movements m
       JOIN warehouses w ON w.id = m.warehouse_id
       JOIN products p ON p.id = m.product_id
       JOIN users u ON u.id = m.performed_by
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY m.created_at DESC
       LIMIT $${params.length}`,
      params,
    );
    return res.rows;
  }

  async registerMovement(dto: RegisterMovementDto, actor: AuthenticatedUser) {
    // Enforce granular authorization: waste/adjustments require inventory:adjust
    if (dto.movementType !== 'IN_PURCHASE' && !actor.permissions.includes('inventory:adjust')) {
      throw new ForbiddenException('Permisos insuficientes: requiere inventory:adjust para mermas o ajustes');
    }

    const wh = await this.getAuthorizedWarehouse(actor, dto.warehouseId);
    await this.assertUnitDecimalRules([{ productId: dto.productId, quantity: dto.quantity }]);

    const isOutbound = dto.movementType === 'ADJUSTMENT_OUT' || dto.movementType === 'OUT_WASTE';
    const delta = isOutbound ? -Math.abs(dto.quantity) : Math.abs(dto.quantity);

    const result = await this.db.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO stock_balances (warehouse_id, product_id, quantity)
         VALUES ($1, $2, 0)
         ON CONFLICT (warehouse_id, product_id) DO NOTHING`,
        [dto.warehouseId, dto.productId],
      );

      const lockRes = await client.query<{ quantity: string }>(
        `SELECT quantity::text FROM stock_balances
         WHERE warehouse_id = $1 AND product_id = $2
         FOR UPDATE`,
        [dto.warehouseId, dto.productId],
      );

      const currentQty = Number(lockRes.rows[0].quantity);
      const nextQty = Number((currentQty + delta).toFixed(3));
      if (nextQty < 0) {
        throw new BadRequestException(
          `Stock insuficiente en bodega. Disponible: ${currentQty}, solicitado: ${dto.quantity}`,
        );
      }

      await client.query(
        `UPDATE stock_balances SET quantity = $3 WHERE warehouse_id = $1 AND product_id = $2`,
        [dto.warehouseId, dto.productId, nextQty],
      );

      const movRes = await client.query<{ id: string }>(
        `INSERT INTO inventory_movements (
           warehouse_id, product_id, movement_type, quantity_delta, balance_after,
           unit_cost, supplier_id, reference_type, reason, performed_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,'MANUAL',$8,$9)
         RETURNING id`,
        [
          dto.warehouseId,
          dto.productId,
          dto.movementType,
          delta,
          nextQty,
          dto.unitCost ?? null,
          dto.supplierId ?? null,
          dto.reason.trim(),
          actor.sub,
        ],
      );

      await this.outbox.enqueueInTransaction(client, {
        topic: EVENT_TOPICS.STOCK_CHANGED,
        eventType: `Inventory_${dto.movementType}`,
        aggregateId: movRes.rows[0].id,
        payload: {
          branchId: wh.branch_id,
          warehouseId: dto.warehouseId,
          productId: dto.productId,
          delta,
          balanceAfter: nextQty,
        },
      });

      return { movementId: movRes.rows[0].id, balanceAfter: nextQty };
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: `INVENTORY_${dto.movementType}`,
      entityType: 'inventory_movement',
      entityId: result.movementId,
      metadata: { warehouseId: dto.warehouseId, productId: dto.productId, delta, reason: dto.reason },
    });

    return result;
  }

  async batchReceive(dto: BatchReceiveDto, actor: AuthenticatedUser) {
    const wh = await this.getAuthorizedWarehouse(actor, dto.warehouseId);
    await this.assertUnitDecimalRules(dto.items);

    const batchRefId = randomUUID();
    const reason = dto.reason?.trim() || 'Ingreso de mercadería';

    const grouped = new Map<string, { quantity: number; unitCost?: number }>();
    for (const item of dto.items) {
      const prev = grouped.get(item.productId);
      grouped.set(item.productId, {
        quantity: Number(((prev?.quantity ?? 0) + item.quantity).toFixed(3)),
        unitCost: item.unitCost ?? prev?.unitCost,
      });
    }
    const orderedIds = Array.from(grouped.keys()).sort();

    const results = await this.db.withTransaction(async (client) => {
      const summary: Array<{ productId: string; added: number; balanceAfter: number }> = [];

      for (const productId of orderedIds) {
        const entry = grouped.get(productId)!;
        await client.query(
          `INSERT INTO stock_balances (warehouse_id, product_id, quantity)
           VALUES ($1, $2, 0)
           ON CONFLICT (warehouse_id, product_id) DO NOTHING`,
          [dto.warehouseId, productId],
        );

        const lockRes = await client.query<{ quantity: string }>(
          `SELECT quantity::text FROM stock_balances
           WHERE warehouse_id = $1 AND product_id = $2
           FOR UPDATE`,
          [dto.warehouseId, productId],
        );

        const currentQty = Number(lockRes.rows[0].quantity);
        const nextQty = Number((currentQty + entry.quantity).toFixed(3));

        await client.query(
          `UPDATE stock_balances SET quantity = $3 WHERE warehouse_id = $1 AND product_id = $2`,
          [dto.warehouseId, productId, nextQty],
        );

        await client.query(
          `INSERT INTO inventory_movements (
             warehouse_id, product_id, movement_type, quantity_delta, balance_after,
             unit_cost, supplier_id, reference_type, reference_id, reason, performed_by
           ) VALUES ($1,$2,'IN_PURCHASE',$3,$4,$5,$6,'BATCH_RECEIVE',$7,$8,$9)`,
          [
            dto.warehouseId,
            productId,
            entry.quantity,
            nextQty,
            entry.unitCost ?? null,
            dto.supplierId ?? null,
            batchRefId,
            reason,
            actor.sub,
          ],
        );

        summary.push({ productId, added: entry.quantity, balanceAfter: nextQty });
      }

      await this.outbox.enqueueInTransaction(client, {
        topic: EVENT_TOPICS.STOCK_CHANGED,
        eventType: 'InventoryBatchReceived',
        aggregateId: batchRefId,
        payload: { branchId: wh.branch_id, warehouseId: dto.warehouseId, itemsCount: summary.length },
      });

      return summary;
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'INVENTORY_BATCH_RECEIVE',
      entityType: 'inventory_batch',
      entityId: batchRefId,
      metadata: { warehouseId: dto.warehouseId, itemsCount: results.length, reason },
    });

    return { batchId: batchRefId, itemsProcessed: results.length, results };
  }

  async transferStock(dto: TransferStockDto, actor: AuthenticatedUser) {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BadRequestException('La bodega de origen y destino deben ser distintas');
    }

    const fromWh = await this.getAuthorizedWarehouse(actor, dto.fromWarehouseId);
    await this.getAuthorizedWarehouse(actor, dto.toWarehouseId);
    await this.assertUnitDecimalRules([{ productId: dto.productId, quantity: dto.quantity }]);

    const transferRefId = randomUUID();
    const reason = dto.reason?.trim() || 'Reposición / traspaso interno';

    const result = await this.db.withTransaction(async (client) => {
      const orderedWarehouses = [dto.fromWarehouseId, dto.toWarehouseId].sort();
      for (const whId of orderedWarehouses) {
        await client.query(
          `INSERT INTO stock_balances (warehouse_id, product_id, quantity)
           VALUES ($1, $2, 0) ON CONFLICT DO NOTHING`,
          [whId, dto.productId],
        );
      }

      const locks = await client.query<{ warehouse_id: string; quantity: string }>(
        `SELECT warehouse_id, quantity::text FROM stock_balances
         WHERE product_id = $1 AND warehouse_id = ANY($2::uuid[])
         ORDER BY warehouse_id ASC
         FOR UPDATE`,
        [dto.productId, orderedWarehouses],
      );

      const map = new Map(locks.rows.map((r) => [r.warehouse_id, Number(r.quantity)]));
      const fromQty = map.get(dto.fromWarehouseId) ?? 0;
      const toQty = map.get(dto.toWarehouseId) ?? 0;

      if (fromQty < dto.quantity) {
        throw new BadRequestException(`Stock insuficiente en origen. Disponible: ${fromQty}`);
      }

      const nextFrom = Number((fromQty - dto.quantity).toFixed(3));
      const nextTo = Number((toQty + dto.quantity).toFixed(3));

      await client.query(
        `UPDATE stock_balances SET quantity = $3 WHERE warehouse_id = $1 AND product_id = $2`,
        [dto.fromWarehouseId, dto.productId, nextFrom],
      );
      await client.query(
        `UPDATE stock_balances SET quantity = $3 WHERE warehouse_id = $1 AND product_id = $2`,
        [dto.toWarehouseId, dto.productId, nextTo],
      );

      await client.query(
        `INSERT INTO inventory_movements (
           warehouse_id, product_id, movement_type, quantity_delta, balance_after,
           reference_type, reference_id, reason, performed_by
         ) VALUES ($1,$2,'OUT_TRANSFER',$3,$4,'TRANSFER',$5,$6,$7)`,
        [dto.fromWarehouseId, dto.productId, -dto.quantity, nextFrom, transferRefId, reason, actor.sub],
      );

      await client.query(
        `INSERT INTO inventory_movements (
           warehouse_id, product_id, movement_type, quantity_delta, balance_after,
           reference_type, reference_id, reason, performed_by
         ) VALUES ($1,$2,'IN_TRANSFER',$3,$4,'TRANSFER',$5,$6,$7)`,
        [dto.toWarehouseId, dto.productId, dto.quantity, nextTo, transferRefId, reason, actor.sub],
      );

      await this.outbox.enqueueInTransaction(client, {
        topic: EVENT_TOPICS.STOCK_CHANGED,
        eventType: 'InventoryTransferred',
        aggregateId: transferRefId,
        payload: {
          branchId: fromWh.branch_id,
          fromWarehouseId: dto.fromWarehouseId,
          toWarehouseId: dto.toWarehouseId,
          productId: dto.productId,
          quantity: dto.quantity,
        },
      });

      return { transferId: transferRefId, fromBalanceAfter: nextFrom, toBalanceAfter: nextTo };
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'INVENTORY_TRANSFER',
      entityType: 'transfer',
      entityId: transferRefId,
      metadata: { ...dto },
    });

    return result;
  }
}
