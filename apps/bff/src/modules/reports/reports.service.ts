import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../shared/infrastructure/database/database.service';
import { OutboxRelayService } from '../events/application/outbox-relay.service';

@Injectable()
export class ReportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly outboxRelay: OutboxRelayService,
  ) {}

  async getDashboard() {
    const [salesSummaryRes, marginRes, byPaymentRes, topProductsRes, byCashierRes, edaStats] =
      await Promise.all([
        this.db.query<{
          total_sales: string;
          sales_count: string;
          avg_ticket: string;
          today_sales: string;
          today_count: string;
        }>(`
          SELECT
            COALESCE(SUM(total_amount), 0)::text AS total_sales,
            COUNT(*)::text AS sales_count,
            COALESCE(AVG(total_amount), 0)::text AS avg_ticket,
            COALESCE(SUM(total_amount) FILTER (WHERE created_at::date = CURRENT_DATE), 0)::text AS today_sales,
            COUNT(*) FILTER (WHERE created_at::date = CURRENT_DATE)::text AS today_count
          FROM sales
          WHERE status = 'COMPLETED'
        `),
        this.db.query<{ gross_revenue: string; estimated_cost: string }>(`
          SELECT
            COALESCE(SUM(si.line_total), 0)::text AS gross_revenue,
            COALESCE(SUM(si.quantity * p.cost_price), 0)::text AS estimated_cost
          FROM sale_items si
          JOIN sales s ON s.id = si.sale_id
          JOIN products p ON p.id = si.product_id
          WHERE s.status = 'COMPLETED'
        `),
        this.db.query<{ code: string; name: string; total: string; count: string }>(`
          SELECT pm.code, pm.name,
                 COALESCE(SUM(sp.amount), 0)::text AS total,
                 COUNT(sp.id)::text AS count
          FROM payment_methods pm
          LEFT JOIN sale_payments sp ON sp.payment_method_id = pm.id
          LEFT JOIN sales s ON s.id = sp.sale_id AND s.status = 'COMPLETED'
          GROUP BY pm.id
          ORDER BY COALESCE(SUM(sp.amount), 0) DESC
        `),
        this.db.query<{
          product_id: string;
          sku: string;
          name: string;
          units_sold: string;
          revenue: string;
          profit: string;
        }>(`
          SELECT p.id AS product_id, p.sku, p.name,
                 COALESCE(SUM(si.quantity), 0)::text AS units_sold,
                 COALESCE(SUM(si.line_total), 0)::text AS revenue,
                 COALESCE(SUM(si.line_total - (si.quantity * p.cost_price)), 0)::text AS profit
          FROM sale_items si
          JOIN sales s ON s.id = si.sale_id
          JOIN products p ON p.id = si.product_id
          WHERE s.status = 'COMPLETED'
          GROUP BY p.id
          ORDER BY SUM(si.line_total) DESC
          LIMIT 8
        `),
        this.db.query<{ cashier_name: string; sales_count: string; total_sold: string }>(`
          SELECT u.full_name AS cashier_name,
                 COUNT(s.id)::text AS sales_count,
                 COALESCE(SUM(s.total_amount), 0)::text AS total_sold
          FROM sales s
          JOIN users u ON u.id = s.cashier_id
          WHERE s.status = 'COMPLETED'
          GROUP BY u.id
          ORDER BY SUM(s.total_amount) DESC
          LIMIT 10
        `),
        this.outboxRelay.getStats(),
      ]);

    const s = salesSummaryRes.rows[0];
    const m = marginRes.rows[0];
    const grossRevenue = Number(m?.gross_revenue ?? 0);
    const estimatedCost = Number(m?.estimated_cost ?? 0);
    const grossProfit = Math.max(0, Math.round(grossRevenue - estimatedCost));
    const marginPercent = grossRevenue > 0 ? Number(((grossProfit / grossRevenue) * 100).toFixed(1)) : 0;

    return {
      kpis: {
        totalSales: Math.round(Number(s?.total_sales ?? 0)),
        salesCount: Number(s?.sales_count ?? 0),
        avgTicket: Math.round(Number(s?.avg_ticket ?? 0)),
        todaySales: Math.round(Number(s?.today_sales ?? 0)),
        todayCount: Number(s?.today_count ?? 0),
        grossProfit,
        marginPercent,
      },
      byPaymentMethod: byPaymentRes.rows.map((r) => ({
        code: r.code,
        name: r.name,
        total: Math.round(Number(r.total)),
        count: Number(r.count),
      })),
      topProducts: topProductsRes.rows.map((r) => ({
        productId: r.product_id,
        sku: r.sku,
        name: r.name,
        unitsSold: Number(r.units_sold),
        revenue: Math.round(Number(r.revenue)),
        profit: Math.round(Number(r.profit)),
      })),
      byCashier: byCashierRes.rows.map((r) => ({
        cashierName: r.cashier_name,
        salesCount: Number(r.sales_count),
        totalSold: Math.round(Number(r.total_sold)),
      })),
      eda: edaStats,
    };
  }
}
