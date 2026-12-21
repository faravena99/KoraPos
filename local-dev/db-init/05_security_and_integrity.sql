-- ============================================================================
-- Kora POS - Migration 05: Security, Accounting Integrity & Reliable Outbox
-- ============================================================================

-- 1. Granular permissions for Reports and Cash Drawer Withdrawals
INSERT INTO permissions (code, module, description)
VALUES
    ('reports:read', 'reports', 'Consultar reportes financieros, márgenes y utilidades'),
    ('pos:drawer:withdraw', 'pos', 'Registrar egresos, retiros o gastos desde gaveta')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'reports:read'
WHERE r.code IN ('SUPER_ADMIN', 'BRANCH_MANAGER', 'SUPERVISOR', 'AUDITOR')
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'pos:drawer:withdraw'
WHERE r.code IN ('SUPER_ADMIN', 'BRANCH_MANAGER', 'SUPERVISOR', 'CASHIER')
ON CONFLICT DO NOTHING;

-- 2. Immediate Token Revocation & Supervisor PIN Lockout
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_failed_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pin_locked_until TIMESTAMPTZ;

-- 3. Historical Cost Snapshot on Sale Items (prevents retroactive margin drift)
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS cost_price_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (cost_price_snapshot >= 0);

UPDATE sale_items si
SET cost_price_snapshot = p.cost_price
FROM products p
WHERE si.product_id = p.id
  AND si.cost_price_snapshot = 0
  AND p.cost_price > 0;

-- 4. Correlative Receipt Folio Sequence (replaces Math.random())
CREATE SEQUENCE IF NOT EXISTS sales_receipt_seq START WITH 100001 INCREMENT BY 1;

-- 5. Hardened Idempotency Store (scoped by user + endpoint + payload hash)
ALTER TABLE idempotency_records ADD COLUMN IF NOT EXISTS request_hash VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_idempotency_user_endpoint_key
    ON idempotency_records(user_id, endpoint, key);

-- 6. At-Least-Once Outbox Relay States (supports PROCESSING + orphan recovery)
ALTER TABLE outbox_events ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;

DO $$
DECLARE
    constraint_name TEXT;
BEGIN
    SELECT conname INTO constraint_name
    FROM pg_constraint
    WHERE conrelid = 'outbox_events'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%';

    IF constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE outbox_events DROP CONSTRAINT %I', constraint_name);
    END IF;
END $$;

ALTER TABLE outbox_events
    ADD CONSTRAINT chk_outbox_events_status
    CHECK (status IN ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED'));

CREATE INDEX IF NOT EXISTS idx_outbox_processing_locked
    ON outbox_events(status, locked_at)
    WHERE status = 'PROCESSING';
