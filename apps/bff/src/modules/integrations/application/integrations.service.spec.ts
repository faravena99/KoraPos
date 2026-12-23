import { ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../../../shared/infrastructure/security/auth-types';
import { IntegrationsService } from './integrations.service';

const BRANCH_A = '11111111-1111-4111-8111-111111111101';
const BRANCH_B = '11111111-1111-4111-8111-111111111102';

describe('Phase 3: Hexagonal Integrations (SII DTE, WhatsApp Summary, Payment Terminal)', () => {
  it('issues an idempotent Boleta 39 DTE via DteProviderPort and persists trackId/TED', async () => {
    const fakeDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rows: [] }) // no existing dte_documents
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'sale-1',
              tenant_id: '00000000-0000-4000-8000-000000000001',
              branch_id: BRANCH_A,
              branch_name: 'Sucursal Central',
              receipt_number: 'BOL-000100001',
              subtotal_amount: '1681.00',
              tax_amount: '319.00',
              total_amount: '2000.00',
              created_at: new Date('2026-12-23T15:00:00Z'),
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [{ product_name_snapshot: 'Coca-Cola 1.5L', quantity: '1', unit_price_snapshot: '2000', line_total: '2000' }],
        })
        .mockResolvedValueOnce({ rows: [{ id: 'dte-1' }] }),
    };

    const fakeDteProvider = {
      getProviderName: () => 'SANDBOX',
      issueBoleta: jest.fn().mockResolvedValue({
        documentType: 'BOLETA_39',
        folio: 500001,
        provider: 'SANDBOX',
        status: 'ISSUED',
        trackId: 'SII-500001-ABCDEF12',
        tedXml: '<TED version="1.0"></TED>',
      }),
    };

    const service = new IntegrationsService(
      fakeDb as never,
      { log: jest.fn() } as never,
      { subscribe: jest.fn() } as never,
      fakeDteProvider,
      { getProviderName: () => 'SANDBOX_TERMINAL', charge: jest.fn() },
    );

    const res = await service.issueDteForSale('sale-1');
    expect(res.folio).toBe(500001);
    expect(fakeDteProvider.issueBoleta).toHaveBeenCalledTimes(1);
    expect(fakeDb.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO dte_documents'),
      expect.arrayContaining(['BOLETA_39', 500001, 'SANDBOX', 'ISSUED', 'SII-500001-ABCDEF12']),
    );
  });

  it('builds a WhatsApp daily owner summary with sales, profit, and restock alerts', async () => {
    const fakeDb = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rows: [{ sales_count: '12', total_sales: '145000', gross_profit: '48000' }] })
        .mockResolvedValueOnce({ rows: [{ name: 'Pan Hallulla', floor_qty: '2', min_stock: '5', unit_code: 'KG' }] })
        .mockResolvedValueOnce({ rows: [{ count: '12' }] }),
    };

    const service = new IntegrationsService(
      fakeDb as never,
      { log: jest.fn() } as never,
      { subscribe: jest.fn() } as never,
      { getProviderName: () => 'SANDBOX', issueBoleta: jest.fn() },
      { getProviderName: () => 'SANDBOX_TERMINAL', charge: jest.fn() },
    );

    const owner: AuthenticatedUser = {
      sub: 'owner-1',
      email: 'admin@bazar.cl',
      username: 'admin',
      fullName: 'Dueño',
      roles: ['SUPER_ADMIN'],
      permissions: ['reports:read'],
      branchIds: [BRANCH_A],
    };

    const summary = await service.buildDailyOwnerSummary(owner);
    expect(summary.todaySales).toBe(145000);
    expect(summary.grossProfit).toBe(48000);
    expect(summary.messageText).toContain('Pan Hallulla');
    expect(summary.whatsappUrl).toContain('https://wa.me/?text=');
  });

  it('enforces branch isolation on integrated payment terminal charges', async () => {
    const service = new IntegrationsService(
      {} as never,
      { log: jest.fn() } as never,
      { subscribe: jest.fn() } as never,
      { getProviderName: () => 'SANDBOX', issueBoleta: jest.fn() },
      { getProviderName: () => 'SANDBOX_TERMINAL', charge: jest.fn() },
    );

    const cashierA: AuthenticatedUser = {
      sub: 'cashier-1',
      email: 'cajero@bazar.cl',
      username: 'cajero1',
      fullName: 'Cajero A',
      roles: ['CASHIER'],
      permissions: ['pos:sale:create'],
      branchIds: [BRANCH_A],
    };

    await expect(service.chargePaymentTerminal({ amount: 5000, branchId: BRANCH_B }, cashierA)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
