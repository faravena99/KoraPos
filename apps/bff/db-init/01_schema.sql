-- ============================================================================
-- ITDigital POS & Warehouse Platform - PostgreSQL Schema (3rd Normal Form)
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION trigger_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. ORGANIZATION STRUCTURE (Multi-branch scalability)
CREATE TABLE IF NOT EXISTS branches (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(32) NOT NULL UNIQUE,
    name            VARCHAR(120) NOT NULL,
    address         VARCHAR(255),
    phone           VARCHAR(40),
    currency_code   CHAR(3) NOT NULL DEFAULT 'CLP',
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS warehouses (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id       UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    code            VARCHAR(32) NOT NULL,
    name            VARCHAR(120) NOT NULL,
    warehouse_type  VARCHAR(24) NOT NULL CHECK (warehouse_type IN ('STORAGE', 'SALES_FLOOR')),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (branch_id, code)
);

CREATE TABLE IF NOT EXISTS cash_registers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id       UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    warehouse_id    UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
    code            VARCHAR(32) NOT NULL,
    name            VARCHAR(80) NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (branch_id, code)
);

-- 2. IDENTITY, RBAC & USER PREFERENCES (3NF)
CREATE TABLE IF NOT EXISTS users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email               VARCHAR(160) NOT NULL UNIQUE,
    username            VARCHAR(64) NOT NULL UNIQUE,
    full_name           VARCHAR(140) NOT NULL,
    password_hash       TEXT NOT NULL,
    supervisor_pin_hash TEXT,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    failed_login_count  INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
    locked_until        TIMESTAMPTZ,
    last_login_at       TIMESTAMPTZ,
    deleted_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_preferences (
    user_id             UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    theme_mode          VARCHAR(16) NOT NULL DEFAULT 'system' CHECK (theme_mode IN ('light', 'dark', 'system')),
    font_scale          NUMERIC(3,2) NOT NULL DEFAULT 1.00 CHECK (font_scale BETWEEN 0.85 AND 1.40),
    high_contrast       BOOLEAN NOT NULL DEFAULT FALSE,
    sound_effects       BOOLEAN NOT NULL DEFAULT TRUE,
    pos_dock_side       VARCHAR(10) NOT NULL DEFAULT 'right' CHECK (pos_dock_side IN ('left', 'right')),
    show_stock_in_pos   BOOLEAN NOT NULL DEFAULT TRUE,
    locale              VARCHAR(10) NOT NULL DEFAULT 'es-CL',
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(40) NOT NULL UNIQUE,
    name            VARCHAR(80) NOT NULL,
    description     VARCHAR(255),
    is_system       BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(80) NOT NULL UNIQUE,
    module          VARCHAR(40) NOT NULL,
    description     VARCHAR(255) NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role_id         UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id   UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id         UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    branch_id       UUID REFERENCES branches(id) ON DELETE RESTRICT,
    assigned_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, role_id, branch_id)
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    family_id       UUID NOT NULL,
    token_hash      TEXT NOT NULL UNIQUE,
    user_agent      VARCHAR(255),
    ip_address      VARCHAR(64),
    expires_at      TIMESTAMPTZ NOT NULL,
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens(family_id);

-- 3. PRODUCT CATALOG (Strict 3NF)
CREATE TABLE IF NOT EXISTS categories (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id       UUID REFERENCES categories(id) ON DELETE RESTRICT,
    code            VARCHAR(32) NOT NULL UNIQUE,
    name            VARCHAR(100) NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS brands (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            VARCHAR(100) NOT NULL UNIQUE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS units_of_measure (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(16) NOT NULL UNIQUE,
    name            VARCHAR(60) NOT NULL,
    allows_decimal  BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS tax_rates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(24) NOT NULL UNIQUE,
    name            VARCHAR(80) NOT NULL,
    rate_percent    NUMERIC(5,2) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
    is_default      BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS products (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sku             VARCHAR(48) NOT NULL UNIQUE,
    name            VARCHAR(160) NOT NULL,
    description     TEXT,
    category_id     UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    brand_id        UUID REFERENCES brands(id) ON DELETE RESTRICT,
    unit_id         UUID NOT NULL REFERENCES units_of_measure(id) ON DELETE RESTRICT,
    tax_rate_id     UUID NOT NULL REFERENCES tax_rates(id) ON DELETE RESTRICT,
    base_price      NUMERIC(12,2) NOT NULL CHECK (base_price >= 0),
    cost_price      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
    min_stock       NUMERIC(12,3) NOT NULL DEFAULT 5 CHECK (min_stock >= 0),
    image_url       TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    deleted_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS product_codes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id      UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    code_value      VARCHAR(128) NOT NULL UNIQUE,
    code_type       VARCHAR(24) NOT NULL CHECK (code_type IN ('QR', 'EAN13', 'EAN8', 'UPC', 'CODE128', 'INTERNAL')),
    pack_quantity   NUMERIC(12,3) NOT NULL DEFAULT 1 CHECK (pack_quantity > 0),
    is_primary      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_codes_product ON product_codes(product_id);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);

-- 4. WAREHOUSE & INVENTORY KARDEX (Immutable Ledger + Row-Lockable Balance)
CREATE TABLE IF NOT EXISTS suppliers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tax_id          VARCHAR(32) UNIQUE,
    name            VARCHAR(140) NOT NULL,
    contact_email   VARCHAR(160),
    contact_phone   VARCHAR(40),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_balances (
    warehouse_id    UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
    product_id      UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity        NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (warehouse_id, product_id)
);

CREATE TABLE IF NOT EXISTS inventory_movements (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_id        UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
    product_id          UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    movement_type       VARCHAR(24) NOT NULL CHECK (
                            movement_type IN (
                                'IN_INITIAL', 'IN_PURCHASE', 'IN_TRANSFER', 'IN_RETURN',
                                'OUT_SALE', 'OUT_TRANSFER', 'OUT_WASTE',
                                'ADJUSTMENT_IN', 'ADJUSTMENT_OUT'
                            )
                        ),
    quantity_delta      NUMERIC(12,3) NOT NULL CHECK (quantity_delta <> 0),
    balance_after       NUMERIC(12,3) NOT NULL CHECK (balance_after >= 0),
    unit_cost           NUMERIC(12,2) CHECK (unit_cost >= 0),
    supplier_id         UUID REFERENCES suppliers(id) ON DELETE RESTRICT,
    reference_type      VARCHAR(32),
    reference_id        UUID,
    reason              VARCHAR(255),
    performed_by        UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inv_movements_wh_prod ON inventory_movements(warehouse_id, product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inv_movements_created ON inventory_movements(created_at DESC);

-- 5. POS / CASHIER FLOW (Sessions, Sales, Snapshots, Split Payments)
CREATE TABLE IF NOT EXISTS payment_methods (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code            VARCHAR(24) NOT NULL UNIQUE,
    name            VARCHAR(60) NOT NULL,
    requires_ref    BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS cash_sessions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cash_register_id    UUID NOT NULL REFERENCES cash_registers(id) ON DELETE RESTRICT,
    opened_by           UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    closed_by           UUID REFERENCES users(id) ON DELETE RESTRICT,
    opening_amount      NUMERIC(12,2) NOT NULL CHECK (opening_amount >= 0),
    expected_amount     NUMERIC(12,2),
    counted_amount      NUMERIC(12,2),
    difference_amount   NUMERIC(12,2),
    status              VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    notes               TEXT,
    opened_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at           TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cash_sessions_one_open
    ON cash_sessions(cash_register_id)
    WHERE status = 'OPEN';

CREATE TABLE IF NOT EXISTS sales (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_number      VARCHAR(40) NOT NULL UNIQUE,
    branch_id           UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    warehouse_id        UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
    cash_session_id     UUID NOT NULL REFERENCES cash_sessions(id) ON DELETE RESTRICT,
    cashier_id          UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    authorized_by       UUID REFERENCES users(id) ON DELETE RESTRICT,
    status              VARCHAR(16) NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED', 'VOIDED')),
    subtotal_amount     NUMERIC(12,2) NOT NULL CHECK (subtotal_amount >= 0),
    tax_amount          NUMERIC(12,2) NOT NULL CHECK (tax_amount >= 0),
    discount_amount     NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    total_amount        NUMERIC(12,2) NOT NULL CHECK (total_amount >= 0),
    idempotency_key     VARCHAR(128) UNIQUE,
    void_reason         VARCHAR(255),
    voided_at           TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_session ON sales(cash_session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at DESC);

CREATE TABLE IF NOT EXISTS sale_items (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_id                 UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id              UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    product_name_snapshot   VARCHAR(160) NOT NULL,
    sku_snapshot            VARCHAR(48) NOT NULL,
    quantity                NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
    unit_price_snapshot     NUMERIC(12,2) NOT NULL CHECK (unit_price_snapshot >= 0),
    tax_rate_snapshot       NUMERIC(5,2) NOT NULL CHECK (tax_rate_snapshot >= 0),
    discount_amount         NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    line_subtotal           NUMERIC(12,2) NOT NULL CHECK (line_subtotal >= 0),
    line_tax                NUMERIC(12,2) NOT NULL CHECK (line_tax >= 0),
    line_total              NUMERIC(12,2) NOT NULL CHECK (line_total >= 0)
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);

CREATE TABLE IF NOT EXISTS sale_payments (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_id             UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    payment_method_id   UUID NOT NULL REFERENCES payment_methods(id) ON DELETE RESTRICT,
    amount              NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    tendered_amount     NUMERIC(12,2) CHECK (tendered_amount >= 0),
    change_amount       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
    reference_code      VARCHAR(100),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);

-- 6. SECURITY AUDIT LOG & IDEMPOTENCY STORE
CREATE TABLE IF NOT EXISTS audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
    action          VARCHAR(80) NOT NULL,
    entity_type     VARCHAR(60) NOT NULL,
    entity_id       UUID,
    ip_address      VARCHAR(64),
    user_agent      VARCHAR(255),
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id);

CREATE TABLE IF NOT EXISTS idempotency_records (
    key             VARCHAR(128) PRIMARY KEY,
    user_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    endpoint        VARCHAR(120) NOT NULL,
    status_code     INTEGER NOT NULL,
    response_body   JSONB NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at      TIMESTAMPTZ NOT NULL
);

-- 7. UPDATED_AT TRIGGERS
DO $$
DECLARE
    t TEXT;
BEGIN
    FOR t IN
        SELECT unnest(ARRAY[
            'branches', 'warehouses', 'cash_registers', 'users',
            'user_preferences', 'roles', 'categories', 'products',
            'suppliers', 'stock_balances'
        ])
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON %I;', t, t);
        EXECUTE format(
            'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();',
            t, t
        );
    END LOOP;
END $$;
