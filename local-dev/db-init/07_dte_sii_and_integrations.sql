-- ============================================================================
-- Kora POS - Migration 07:
-- 1. SII Electronic Tax Documents (DTE Boleta 39 / Factura 33 / NC 61)
-- 2. Integrated Card Payment Terminal Intents (Transbank / Getnet / MercadoPago)
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS dte_boleta_folio_seq START WITH 500001 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS dte_documents (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    sale_id             UUID NOT NULL UNIQUE REFERENCES sales(id) ON DELETE RESTRICT,
    document_type       VARCHAR(24) NOT NULL DEFAULT 'BOLETA_39' CHECK (document_type IN ('BOLETA_39', 'FACTURA_33', 'NOTA_CREDITO_61')),
    folio               BIGINT NOT NULL,
    provider            VARCHAR(32) NOT NULL DEFAULT 'SANDBOX',
    status              VARCHAR(24) NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('PENDING', 'ISSUED', 'ACCEPTED_SII', 'FAILED')),
    track_id            VARCHAR(80),
    ted_xml             TEXT,
    error_message       TEXT,
    issued_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dte_documents_tenant_created ON dte_documents(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dte_documents_branch ON dte_documents(branch_id, created_at DESC);

ALTER TABLE dte_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_dte_documents ON dte_documents;
CREATE POLICY tenant_isolation_dte_documents ON dte_documents
    USING (
        NULLIF(current_setting('app.current_tenant_id', true), '') IS NULL
        OR tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid
    );

CREATE TABLE IF NOT EXISTS payment_terminal_intents (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES tenants(id) ON DELETE RESTRICT,
    branch_id           UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    provider            VARCHAR(32) NOT NULL DEFAULT 'SANDBOX_TERMINAL',
    amount              NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    status              VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED', 'CANCELLED')),
    authorization_code  VARCHAR(64),
    card_last4          VARCHAR(8),
    reference_code      VARCHAR(100),
    performed_by        UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_terminal_intents_branch ON payment_terminal_intents(branch_id, created_at DESC);
