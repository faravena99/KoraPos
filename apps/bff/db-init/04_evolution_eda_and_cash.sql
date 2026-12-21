-- ============================================================================
-- Kora POS - Evolution Migration 04:
-- 1. Event-Driven Architecture (Transactional Outbox, Idempotent Consumers, DLQ)
-- 2. Real Cash Drawer Movements & Post-Sale Card Batch Reconciliation
-- 3. Optimistic Locking Versions & Barcode-First (EAN-13 + Short PLU)
-- ============================================================================

-- 1. Optimistic concurrency versions on mutable core tables
ALTER TABLE products ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE cash_sessions ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

-- 2. Post-sale card batch reconciliation columns on cash_sessions
ALTER TABLE cash_sessions ADD COLUMN IF NOT EXISTS card_expected_amount NUMERIC(12,2);
ALTER TABLE cash_sessions ADD COLUMN IF NOT EXISTS card_counted_amount NUMERIC(12,2);
ALTER TABLE cash_sessions ADD COLUMN IF NOT EXISTS card_difference_amount NUMERIC(12,2);

-- 3. Intermediate cash drawer movements (Withdrawals / Petty Cash / Float Additions)
CREATE TABLE IF NOT EXISTS cash_drawer_movements (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cash_session_id     UUID NOT NULL REFERENCES cash_sessions(id) ON DELETE RESTRICT,
    movement_type       VARCHAR(16) NOT NULL CHECK (movement_type IN ('CASH_IN', 'CASH_OUT', 'EXPENSE')),
    amount              NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    reason              VARCHAR(255) NOT NULL,
    performed_by        UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cash_drawer_mov_session
    ON cash_drawer_movements(cash_session_id, created_at DESC);

-- 4. Transactional Outbox (Guaranteed Event Publishing in same ACID tx)
CREATE TABLE IF NOT EXISTS outbox_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    topic           VARCHAR(80) NOT NULL,
    event_type      VARCHAR(80) NOT NULL,
    aggregate_id    UUID,
    payload         JSONB NOT NULL,
    status          VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PUBLISHED', 'FAILED')),
    attempts        INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_error      TEXT,
    next_retry_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_outbox_pending
    ON outbox_events(status, next_retry_at)
    WHERE status = 'PENDING';

-- 5. Idempotent Consumer Store (Effectively-Once Guarantee for Pub/Sub)
CREATE TABLE IF NOT EXISTS processed_events (
    consumer_name   VARCHAR(80) NOT NULL,
    event_id        UUID NOT NULL,
    processed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (consumer_name, event_id)
);

-- 6. Dead Letter Queue (DLQ) for Fault Detection & Manual Replay
CREATE TABLE IF NOT EXISTS dead_letter_events (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    original_event_id   UUID NOT NULL,
    topic               VARCHAR(80) NOT NULL,
    consumer_name       VARCHAR(80) NOT NULL,
    payload             JSONB NOT NULL,
    error_message       TEXT NOT NULL,
    attempts            INTEGER NOT NULL DEFAULT 1,
    status              VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'REPROCESSED', 'DISCARDED')),
    reprocessed_at      TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dlq_status_created ON dead_letter_events(status, created_at DESC);

-- 7. Barcode-First Codes: Factory EAN-13 barcodes + short PLU codes for weighed items
INSERT INTO product_codes (product_id, code_value, code_type, pack_quantity, is_primary)
VALUES
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb08', '101', 'INTERNAL', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb09', '7801610001097', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb10', '7801610001103', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11', '7802900002022', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12', '7802900002039', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb13', '7802900002046', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb14', '7802575003040', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb15', '7802575003057', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb16', '7809990004029', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb17', '7809990004036', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb18', '7809990005026', 'EAN13', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb19', '102', 'INTERNAL', 1, TRUE),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb20', '103', 'INTERNAL', 1, TRUE)
ON CONFLICT (code_value) DO NOTHING;

-- Prefer EAN-13 / short PLU as primary barcode over legacy QR codes
UPDATE product_codes SET is_primary = FALSE WHERE code_type = 'QR' AND product_id IN (
    SELECT product_id FROM product_codes WHERE code_type IN ('EAN13', 'INTERNAL')
);
