-- ============================================================================
-- Kora POS - Migration 06:
-- 1. Affordable PyME Subscription Plans (LOCAL_PC, BARRIO, PRO, CADENA)
-- 2. Multi-Tenant Architecture (tenants + tenant_id + PostgreSQL RLS)
-- 3. Chilean Master EAN-13 Product Catalog (Auto-complete on Barcode Scan)
-- ============================================================================

-- 1. Subscription Plans Catalog (Accessible CLP pricing for PyMEs & minimarkets)
CREATE TABLE IF NOT EXISTS subscription_plans (
    code                VARCHAR(24) PRIMARY KEY,
    name                VARCHAR(80) NOT NULL,
    tagline             VARCHAR(180) NOT NULL,
    monthly_price_clp   INTEGER NOT NULL CHECK (monthly_price_clp >= 0),
    deployment_type     VARCHAR(24) NOT NULL CHECK (deployment_type IN ('LOCAL_PC', 'CLOUD_HYBRID')),
    max_branches        INTEGER NOT NULL CHECK (max_branches >= 1),
    max_registers       INTEGER NOT NULL CHECK (max_registers >= 1),
    max_users           INTEGER NOT NULL CHECK (max_users >= 1),
    features            JSONB NOT NULL DEFAULT '{}'::jsonb,
    sort_order          INTEGER NOT NULL DEFAULT 1,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO subscription_plans (code, name, tagline, monthly_price_clp, deployment_type, max_branches, max_registers, max_users, features, sort_order)
VALUES
    (
        'LOCAL_PC',
        'Plan Local PC',
        'Instalado en tu propio computador. 100% offline y tus datos siempre en tu equipo.',
        9990,
        'LOCAL_PC',
        1, 1, 3,
        '{"localBackup": true, "thermal80mm": true, "offlineQueue": true, "masterCatalog": true, "cloudSync": false, "dteSii": false, "whatsappSummary": false, "multiBranch": false}'::jsonb,
        1
    ),
    (
        'BARRIO',
        'Plan Barrio',
        'Ideal para bazares y minimarkets con 1-2 cajas, respaldo nube y acceso móvil.',
        19990,
        'CLOUD_HYBRID',
        1, 2, 5,
        '{"localBackup": true, "thermal80mm": true, "offlineQueue": true, "masterCatalog": true, "cloudSync": true, "dteSii": false, "whatsappSummary": false, "multiBranch": false}'::jsonb,
        2
    ),
    (
        'PRO',
        'Plan Minimarket Pro',
        'Cajas ilimitadas en 1 local, Boleta Electrónica SII, márgenes y resumen WhatsApp.',
        34990,
        'CLOUD_HYBRID',
        1, 10, 20,
        '{"localBackup": true, "thermal80mm": true, "offlineQueue": true, "masterCatalog": true, "cloudSync": true, "dteSii": true, "whatsappSummary": true, "multiBranch": false}'::jsonb,
        3
    ),
    (
        'CADENA',
        'Plan Cadena',
        'Multi-sucursal consolidado, traspasos entre locales, auditoría y pagos integrados.',
        59990,
        'CLOUD_HYBRID',
        10, 50, 100,
        '{"localBackup": true, "thermal80mm": true, "offlineQueue": true, "masterCatalog": true, "cloudSync": true, "dteSii": true, "whatsappSummary": true, "multiBranch": true}'::jsonb,
        4
    )
ON CONFLICT (code) DO UPDATE SET
    name = EXCLUDED.name,
    tagline = EXCLUDED.tagline,
    monthly_price_clp = EXCLUDED.monthly_price_clp,
    deployment_type = EXCLUDED.deployment_type,
    max_branches = EXCLUDED.max_branches,
    max_registers = EXCLUDED.max_registers,
    max_users = EXCLUDED.max_users,
    features = EXCLUDED.features,
    sort_order = EXCLUDED.sort_order;

-- 2. Tenants (Organizations) for low-cost Multi-Tenant Cloud hosting
CREATE TABLE IF NOT EXISTS tenants (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code                VARCHAR(40) NOT NULL UNIQUE,
    name                VARCHAR(140) NOT NULL,
    tax_id              VARCHAR(32),
    plan_code           VARCHAR(24) NOT NULL REFERENCES subscription_plans(code) ON DELETE RESTRICT,
    deployment_mode     VARCHAR(24) NOT NULL DEFAULT 'CLOUD_HYBRID' CHECK (deployment_mode IN ('LOCAL_PC', 'CLOUD_HYBRID')),
    status              VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'TRIAL', 'SUSPENDED')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO tenants (id, code, name, tax_id, plan_code, deployment_mode, status)
VALUES (
    '00000000-0000-4000-8000-000000000001',
    'KORA-DEFAULT',
    'Minimarket Kora Central',
    '76.999.888-5',
    'PRO',
    'CLOUD_HYBRID',
    'ACTIVE'
) ON CONFLICT (id) DO NOTHING;

-- Attach tenant_id to core multi-tenant tables (100% backward compatible default)
ALTER TABLE branches ADD COLUMN IF NOT EXISTS tenant_id UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES tenants(id) ON DELETE RESTRICT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tenant_id UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES tenants(id) ON DELETE RESTRICT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS tenant_id UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES tenants(id) ON DELETE RESTRICT;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS tenant_id UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES tenants(id) ON DELETE RESTRICT;
ALTER TABLE cash_sessions ADD COLUMN IF NOT EXISTS tenant_id UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES tenants(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_branches_tenant ON branches(tenant_id);
CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);
CREATE INDEX IF NOT EXISTS idx_products_tenant ON products(tenant_id);
CREATE INDEX IF NOT EXISTS idx_sales_tenant ON sales(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cash_sessions_tenant ON cash_sessions(tenant_id, opened_at DESC);

-- Enable PostgreSQL Row-Level Security (RLS) for tenant isolation when app.current_tenant_id is set
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_branches ON branches;
CREATE POLICY tenant_isolation_branches ON branches
    USING (
        NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
        OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    );

DROP POLICY IF EXISTS tenant_isolation_sales ON sales;
CREATE POLICY tenant_isolation_sales ON sales
    USING (
        NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
        OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    );

DROP POLICY IF EXISTS tenant_isolation_cash_sessions ON cash_sessions;
CREATE POLICY tenant_isolation_cash_sessions ON cash_sessions
    USING (
        NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
        OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    );

-- 3. Shared Chilean Master EAN-13 Catalog (auto-fills products in 1 scan for new stores)
CREATE TABLE IF NOT EXISTS master_catalog_products (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ean_code            VARCHAR(32) NOT NULL UNIQUE,
    name                VARCHAR(160) NOT NULL,
    brand_name          VARCHAR(100),
    category_code       VARCHAR(32) NOT NULL DEFAULT 'ABA',
    unit_code           VARCHAR(16) NOT NULL DEFAULT 'UN',
    suggested_price     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (suggested_price >= 0),
    suggested_cost      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (suggested_cost >= 0),
    image_url           TEXT,
    country_code        CHAR(2) NOT NULL DEFAULT 'CL',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO master_catalog_products (ean_code, name, brand_name, category_code, unit_code, suggested_price, suggested_cost)
VALUES
    ('7801610001202', 'Coca-Cola Original 1.5L', 'Coca-Cola', 'BEB', 'UN', 1990, 1320),
    ('7801610001301', 'Coca-Cola Sin Azúcar 3L', 'Coca-Cola', 'BEB', 'UN', 2990, 2050),
    ('7801610001400', 'Sprite Limón 1.5L', 'Coca-Cola', 'BEB', 'UN', 1890, 1250),
    ('7801610001509', 'Fanta Naranja 1.5L', 'Coca-Cola', 'BEB', 'UN', 1890, 1250),
    ('7801620002100', 'Pepsi Original 3L', 'Pepsi', 'BEB', 'UN', 2590, 1750),
    ('7801620002209', 'Bilz 1.5L', 'CCU', 'BEB', 'UN', 1690, 1100),
    ('7801620002308', 'Pap 1.5L', 'CCU', 'BEB', 'UN', 1690, 1100),
    ('7801620002407', 'Agua Mineral Cachantun Sin Gas 1.6L', 'Cachantun', 'BEB', 'UN', 1190, 680),
    ('7801620002506', 'Agua Mineral Cachantun Con Gas 1.6L', 'Cachantun', 'BEB', 'UN', 1190, 680),
    ('7801620002605', 'Jugo Watts Durazno 1.5L', 'Watts', 'BEB', 'UN', 1790, 1150),
    ('7802900003012', 'Leche Entera Soprole 1L', 'Soprole', 'LAC', 'UN', 1290, 880),
    ('7802900003029', 'Leche Semidescremada Colun 1L', 'Colun', 'LAC', 'UN', 1350, 910),
    ('7802900003036', 'Yogurt Batido Soprole Frutilla 125g', 'Soprole', 'LAC', 'UN', 450, 260),
    ('7802900003043', 'Mantequilla Colun Con Sal 250g', 'Colun', 'LAC', 'UN', 2890, 2100),
    ('7802900003050', 'Queso Gauda Laminado Colun 250g', 'Colun', 'LAC', 'UN', 3490, 2550),
    ('7802900003067', 'Crema de Leche Colun 200ml', 'Colun', 'LAC', 'UN', 1290, 850),
    ('7802575004016', 'Arroz Tucapel Grado 1 1Kg', 'Tucapel', 'ABA', 'UN', 1990, 1320),
    ('7802575004023', 'Fideos Carozzi Tallarines N°77 400g', 'Carozzi', 'ABA', 'UN', 1190, 740),
    ('7802575004030', 'Salsa de Tomate Pomarola Italiana 200g', 'Carozzi', 'ABA', 'UN', 690, 410),
    ('7802575004047', 'Aceite Vegetal Chef 1L', 'Chef', 'ABA', 'UN', 2590, 1850),
    ('7802575004054', 'Azúcar Blanca Granulada Iansa 1Kg', 'Iansa', 'ABA', 'UN', 1490, 980),
    ('7802575004061', 'Harina Sin Polvos Selecta 1Kg', 'Selecta', 'ABA', 'UN', 1390, 890),
    ('7802575004078', 'Café Instantáneo Nescafé Tradición 170g', 'Nescafé', 'ABA', 'UN', 5490, 3950),
    ('7802575004085', 'Té Supremo Ceylon 20 Bolsitas', 'Supremo', 'ABA', 'UN', 1290, 780),
    ('7802575004092', 'Pan de Molde Ideal Blanco XL', 'Ideal', 'ABA', 'UN', 2490, 1750),
    ('7802575004108', 'Atún Lomitos San José en Agua 170g', 'San José', 'ABA', 'UN', 1690, 1120),
    ('7802575004115', 'Mayonesa Hellmanns Clásica 400g', 'Hellmanns', 'ABA', 'UN', 2390, 1620),
    ('7802200005014', 'Galletas Tritón Vainilla 126g', 'McKay', 'SNK', 'UN', 990, 620),
    ('7802200005021', 'Galletas Oreo Original 118g', 'Oreo', 'SNK', 'UN', 1090, 690),
    ('7802200005038', 'Papas Fritas Lays Clásicas 140g', 'Lays', 'SNK', 'UN', 2290, 1480),
    ('7802200005045', 'Chocolate Sahne-Nuss 90g', 'Nestlé', 'SNK', 'UN', 2590, 1790),
    ('7805000006010', 'Papel Higiénico Confort Doble Hoja 4 Rollos', 'Confort', 'LIM', 'UN', 2390, 1590),
    ('7805000006027', 'Detergente Omo Matic Líquido 3L', 'Omo', 'LIM', 'UN', 8990, 6500),
    ('7805000006034', 'Lavaloza Quix Limón 750ml', 'Quix', 'LIM', 'UN', 2490, 1650),
    ('7805000006041', 'Cloro Clorinda Tradicional 1L', 'Clorinda', 'LIM', 'UN', 1190, 690)
ON CONFLICT (ean_code) DO NOTHING;
