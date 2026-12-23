import { ForbiddenException } from '@nestjs/common';
import { CatalogService } from '../catalog/catalog.service';
import { DEFAULT_TENANT_ID, TenantsService } from './tenants.service';

describe('Phase 2: Multi-Tenant Plans & Chilean Master EAN-13 Catalog', () => {
  it('blocks user creation when tenant reaches subscription plan user quota', async () => {
    const fakeDb = {
      query: jest.fn().mockResolvedValue({
        rows: [{ plan_name: 'Plan Local PC', max_users: 3, active_users: '3' }],
      }),
    };
    const service = new TenantsService(fakeDb as never, { log: jest.fn() } as never);

    await expect(service.assertUserQuota(DEFAULT_TENANT_ID)).rejects.toThrow(ForbiddenException);
  });

  it('allows user creation when tenant is under subscription plan user quota', async () => {
    const fakeDb = {
      query: jest.fn().mockResolvedValue({
        rows: [{ plan_name: 'Plan Barrio', max_users: 5, active_users: '2' }],
      }),
    };
    const service = new TenantsService(fakeDb as never, { log: jest.fn() } as never);

    await expect(service.assertUserQuota(DEFAULT_TENANT_ID)).resolves.toBeUndefined();
  });

  it('returns Chilean Master EAN-13 suggestion when barcode exists in master_catalog_products', async () => {
    const fakeDb = {
      query: jest.fn().mockResolvedValue({
        rows: [
          {
            ean_code: '7801610001202',
            name: 'Coca-Cola Original 1.5L',
            brand_name: 'Coca-Cola',
            category_code: 'BEB',
            unit_code: 'UN',
            suggested_price: '1990.00',
            suggested_cost: '1320.00',
            image_url: null,
            category_id: '88888888-8888-4888-8888-888888888801',
            unit_id: '55555555-5555-4555-8555-555555555501',
          },
        ],
      }),
    };
    const catalog = new CatalogService(fakeDb as never, { log: jest.fn() } as never);
    const res = await catalog.lookupMasterCatalog('7801610001202');

    expect(res.found).toBe(true);
    expect(res.suggestion?.name).toBe('Coca-Cola Original 1.5L');
    expect(res.suggestion?.suggestedPrice).toBe(1990);
    expect(res.suggestion?.categoryId).toBe('88888888-8888-4888-8888-888888888801');
  });
});
