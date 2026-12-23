import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../shared/infrastructure/database/database.service';
import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { assertBranchAccess, isSuperAdmin } from '../../shared/infrastructure/security/branch-access.util';
import { AuditService } from '../audit/audit.service';
import { CreateProductDto } from './catalog.dto';

@Injectable()
export class CatalogService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async getReferenceData(actor: AuthenticatedUser) {
    const scopedToBranches = !isSuperAdmin(actor) && actor.branchIds.length > 0;
    const branchParams = scopedToBranches ? [actor.branchIds] : [];
    const branchClause = scopedToBranches ? 'AND branch_id = ANY($1::uuid[])' : '';

    const [categories, brands, units, taxRates, warehouses, cashRegisters, paymentMethods, suppliers] =
      await Promise.all([
        this.db.query(`SELECT id, code, name FROM categories WHERE is_active = TRUE ORDER BY name`),
        this.db.query(`SELECT id, name FROM brands WHERE is_active = TRUE ORDER BY name`),
        this.db.query(
          `SELECT id, code, name, allows_decimal AS "allowsDecimal" FROM units_of_measure ORDER BY code`,
        ),
        this.db.query(
          `SELECT id, code, name, rate_percent::float AS "ratePercent", is_default AS "isDefault"
           FROM tax_rates WHERE is_active = TRUE ORDER BY is_default DESC, name`,
        ),
        this.db.query(
          `SELECT id, branch_id AS "branchId", code, name, warehouse_type AS "warehouseType"
           FROM warehouses WHERE is_active = TRUE ${branchClause} ORDER BY warehouse_type DESC, code`,
          branchParams,
        ),
        this.db.query(
          `SELECT id, branch_id AS "branchId", warehouse_id AS "warehouseId", code, name
           FROM cash_registers WHERE is_active = TRUE ${branchClause} ORDER BY code`,
          branchParams,
        ),
        this.db.query(
          `SELECT id, code, name, requires_ref AS "requiresRef"
           FROM payment_methods WHERE is_active = TRUE ORDER BY code`,
        ),
        this.db.query(`SELECT id, tax_id AS "taxId", name FROM suppliers WHERE is_active = TRUE ORDER BY name`),
      ]);

    return {
      categories: categories.rows,
      brands: brands.rows,
      units: units.rows,
      taxRates: taxRates.rows,
      warehouses: warehouses.rows,
      cashRegisters: cashRegisters.rows,
      paymentMethods: paymentMethods.rows,
      suppliers: suppliers.rows,
    };
  }

  private async resolveAllowedWarehouseId(actor: AuthenticatedUser, warehouseId?: string): Promise<string> {
    if (warehouseId) {
      const wh = await this.db.query<{ id: string; branch_id: string }>(
        `SELECT id, branch_id FROM warehouses WHERE id = $1 AND is_active = TRUE`,
        [warehouseId],
      );
      if (!wh.rows[0]) {
        throw new NotFoundException('Bodega no encontrada');
      }
      assertBranchAccess(actor, wh.rows[0].branch_id);
      return wh.rows[0].id;
    }

    const params: unknown[] = [];
    let branchFilter = '';
    if (!isSuperAdmin(actor) && actor.branchIds.length > 0) {
      params.push(actor.branchIds);
      branchFilter = `AND branch_id = ANY($1::uuid[])`;
    }
    const defaultWh = await this.db.query<{ id: string }>(
      `SELECT id FROM warehouses
       WHERE is_active = TRUE ${branchFilter}
       ORDER BY (warehouse_type = 'SALES_FLOOR') DESC, code ASC
       LIMIT 1`,
      params,
    );
    return defaultWh.rows[0]?.id || '22222222-2222-4222-8222-222222222201';
  }

  async listProducts(actor: AuthenticatedUser, search?: string, categoryId?: string, warehouseId?: string) {
    const targetWarehouse = await this.resolveAllowedWarehouseId(actor, warehouseId);
    const params: unknown[] = [targetWarehouse];
    const conditions: string[] = ['p.deleted_at IS NULL', 'p.is_active = TRUE'];

    if (search && search.trim()) {
      params.push(`%${search.trim().slice(0, 120)}%`);
      const idx = params.length;
      conditions.push(
        `(p.name ILIKE $${idx} OR p.sku ILIKE $${idx} OR EXISTS (
            SELECT 1 FROM product_codes pc2 WHERE pc2.product_id = p.id AND pc2.code_value ILIKE $${idx}
          ))`,
      );
    }

    if (categoryId) {
      params.push(categoryId);
      conditions.push(`p.category_id = $${params.length}`);
    }

    const res = await this.db.query(
      `SELECT p.id, p.sku, p.name, p.description, p.image_url AS "imageUrl",
              p.base_price::float AS "basePrice",
              p.cost_price::float AS "costPrice",
              p.min_stock::float AS "minStock",
              COALESCE(p.version, 1)::int AS version,
              c.id AS "categoryId", c.name AS "categoryName",
              b.name AS "brandName",
              u.code AS "unitCode", u.allows_decimal AS "allowsDecimal",
              t.rate_percent::float AS "taxRatePercent", t.name AS "taxRateName",
              COALESCE(sb.quantity, 0)::float AS "stockQuantity",
              COALESCE(
                json_agg(DISTINCT jsonb_build_object(
                  'code', pc.code_value,
                  'type', pc.code_type,
                  'packQuantity', pc.pack_quantity::float,
                  'isPrimary', pc.is_primary
                )) FILTER (WHERE pc.id IS NOT NULL),
                '[]'::json
              ) AS codes
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN brands b ON b.id = p.brand_id
       JOIN units_of_measure u ON u.id = p.unit_id
       JOIN tax_rates t ON t.id = p.tax_rate_id
       LEFT JOIN stock_balances sb ON sb.product_id = p.id AND sb.warehouse_id = $1
       LEFT JOIN product_codes pc ON pc.product_id = p.id
       WHERE ${conditions.join(' AND ')}
       GROUP BY p.id, c.id, b.id, u.id, t.id, sb.quantity
       ORDER BY p.name ASC
       LIMIT 200`,
      params,
    );

    return res.rows;
  }

  async scanCode(actor: AuthenticatedUser, code: string, warehouseId?: string) {
    const clean = code.trim().slice(0, 128);
    const targetWarehouse = await this.resolveAllowedWarehouseId(actor, warehouseId);

    // Support GS1 standard weight-embedded scale barcodes (13 digits starting with 20-29):
    // Format: [20-29][5-digit PLU][5-digit grams][1 check digit] e.g. 2000101004507 -> PLU "101", 0.450 kg
    let lookupCode = clean;
    let embeddedWeightKg: number | null = null;
    if (/^2[0-9]\d{11}$/.test(clean)) {
      const rawPlu = clean.slice(2, 7).replace(/^0+/, '') || '0';
      const grams = Number(clean.slice(7, 12));
      if (grams > 0) {
        lookupCode = rawPlu;
        embeddedWeightKg = Number((grams / 1000).toFixed(3));
      }
    }

    const res = await this.db.query(
      `SELECT p.id, p.sku, p.name, p.description, p.image_url AS "imageUrl",
              p.base_price::float AS "basePrice",
              p.min_stock::float AS "minStock",
              c.name AS "categoryName",
              u.code AS "unitCode", u.allows_decimal AS "allowsDecimal",
              t.rate_percent::float AS "taxRatePercent",
              COALESCE(sb.quantity, 0)::float AS "stockQuantity",
              COALESCE(pc.pack_quantity, 1)::float AS "packQuantity",
              COALESCE(pc.code_value, p.sku) AS "scannedCode",
              COALESCE(pc.code_type, 'INTERNAL') AS "codeType"
       FROM products p
       JOIN categories c ON c.id = p.category_id
       JOIN units_of_measure u ON u.id = p.unit_id
       JOIN tax_rates t ON t.id = p.tax_rate_id
       LEFT JOIN product_codes pc ON pc.product_id = p.id AND LOWER(pc.code_value) = LOWER($1)
       LEFT JOIN stock_balances sb ON sb.product_id = p.id AND sb.warehouse_id = $2
       WHERE p.deleted_at IS NULL
         AND p.is_active = TRUE
         AND (pc.id IS NOT NULL OR LOWER(p.sku) = LOWER($1))
       LIMIT 1`,
      [lookupCode, targetWarehouse],
    );

    if (!res.rows[0]) {
      throw new NotFoundException(`Código de barras no encontrado: ${clean}`);
    }
    return {
      ...res.rows[0],
      embeddedWeightKg,
    };
  }

  /**
   * Looks up a factory EAN-13 barcode in the shared Chilean Master Catalog
   * so new stores can onboard products in 1 scan.
   */
  async lookupMasterCatalog(rawEan: string) {
    const clean = rawEan.trim().slice(0, 32);
    const res = await this.db.query<{
      ean_code: string;
      name: string;
      brand_name: string | null;
      category_code: string;
      unit_code: string;
      suggested_price: string;
      suggested_cost: string;
      image_url: string | null;
      category_id: string | null;
      unit_id: string | null;
    }>(
      `SELECT m.ean_code, m.name, m.brand_name, m.category_code, m.unit_code,
              m.suggested_price::text, m.suggested_cost::text, m.image_url,
              c.id AS category_id, u.id AS unit_id
       FROM master_catalog_products m
       LEFT JOIN categories c ON c.code = m.category_code
       LEFT JOIN units_of_measure u ON u.code = m.unit_code
       WHERE m.ean_code = $1
       LIMIT 1`,
      [clean],
    );

    const row = res.rows[0];
    if (!row) {
      return { found: false, suggestion: null };
    }
    return {
      found: true,
      suggestion: {
        eanCode: row.ean_code,
        name: row.name,
        brandName: row.brand_name,
        categoryCode: row.category_code,
        categoryId: row.category_id,
        unitCode: row.unit_code,
        unitId: row.unit_id,
        suggestedPrice: Number(row.suggested_price),
        suggestedCost: Number(row.suggested_cost),
        imageUrl: row.image_url,
      },
    };
  }

  async createProduct(dto: CreateProductDto, actorUserId: string) {
    try {
      const created = await this.db.withTransaction(async (client) => {
        const res = await client.query<{ id: string }>(
          `INSERT INTO products (
             sku, name, description, category_id, brand_id, unit_id, tax_rate_id,
             base_price, cost_price, min_stock, image_url
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING id`,
          [
            dto.sku.trim().toUpperCase(),
            dto.name.trim(),
            dto.description?.trim() ?? null,
            dto.categoryId,
            dto.brandId ?? null,
            dto.unitId,
            dto.taxRateId,
            dto.basePrice,
            dto.costPrice ?? 0,
            dto.minStock ?? 5,
            dto.imageUrl?.trim() ?? null,
          ],
        );

        const productId = res.rows[0].id;
        const primaryCode = dto.primaryCode?.trim() || dto.sku.trim().toUpperCase();
        const primaryType = dto.primaryCodeType || (/^\d{13}$/.test(primaryCode) ? 'EAN13' : 'CODE128');

        await client.query(
          `INSERT INTO product_codes (product_id, code_value, code_type, pack_quantity, is_primary)
           VALUES ($1, $2, $3, 1, TRUE)`,
          [productId, primaryCode, primaryType],
        );

        return { id: productId, sku: dto.sku.trim().toUpperCase(), name: dto.name.trim(), primaryCode };
      });

      await this.audit.log({
        actorUserId,
        action: 'PRODUCT_CREATED',
        entityType: 'product',
        entityId: created.id,
        metadata: { sku: created.sku, primaryCode: created.primaryCode },
      });

      return created;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('El SKU o código de barras/QR ya existe');
      }
      throw error;
    }
  }
}
