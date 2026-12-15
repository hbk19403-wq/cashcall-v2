-- ============================================================================
-- CashCall v2.0 — Tenant Silo Migration 0010 (Phase 9: Fintech Hooks Only)
--
-- Scope (Strictly Hooks — ZERO Money Movement, Credit, or Third-Party Sharing):
--   1. Hardens `vendors` with W-9/1099 compliance metadata & KMS-wrapped remit
--      metadata placeholder (never stores plaintext SSN/EIN or routing numbers).
--   2. Adds explicit `payable_status` lifecycle columns on `invoices`.
--   3. Creates append-only `fintech_double_entry_ledger` enforced by both an
--      immutability trigger (blocks UPDATE/DELETE) and `enforce_open_accounting_period()`
--      (blocks INSERT into LOCKED accounting periods); also attaches the
--      append-only trigger to `ap_payment_ledger_entries`.
--   4. Creates append-only `tenant_consent_ledger` enforced by an immutability
--      trigger so revoking consent appends a new REVOKED row and historical
--      records can never be altered or deleted.
--   5. Applies ENABLE + FORCE ROW LEVEL SECURITY + RESTRICTIVE read-only write
--      barriers (55/55 tenant tables = 100% FORCE RLS).
-- ============================================================================

-- 1. Harden `vendors` entity with W-9/1099 & compliance hook metadata
ALTER TABLE vendors
    ADD COLUMN IF NOT EXISTS w9_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS w9_verified_by_user_id TEXT,
    ADD COLUMN IF NOT EXISTS tax_id_last4 CHAR(4)
        CHECK (tax_id_last4 IS NULL OR tax_id_last4 ~ '^[0-9]{4}$'),
    ADD COLUMN IF NOT EXISTS tax_classification TEXT
        CHECK (
            tax_classification IS NULL OR tax_classification IN (
                'INDIVIDUAL', 'SOLE_PROP', 'LLC', 'C_CORP', 'S_CORP', 'PARTNERSHIP', 'EXEMPT'
            )
        ),
    ADD COLUMN IF NOT EXISTS payable_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS encrypted_remit_metadata_b64 TEXT;

-- 2. Add payable status lifecycle hooks on `invoices`
ALTER TABLE invoices
    ADD COLUMN IF NOT EXISTS payable_status TEXT NOT NULL DEFAULT 'NOT_PAYABLE'
        CHECK (
            payable_status IN (
                'NOT_PAYABLE',
                'PENDING_APPROVAL',
                'APPROVED_PAYABLE',
                'HOLD_DISPUTED',
                'PAID_EXTERNAL',
                'VOID'
            )
        ),
    ADD COLUMN IF NOT EXISTS payable_approved_by_user_id TEXT,
    ADD COLUMN IF NOT EXISTS payable_approved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS payable_second_approver_user_id TEXT,
    ADD COLUMN IF NOT EXISTS payable_second_approved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS external_payment_ref TEXT;

CREATE INDEX IF NOT EXISTS idx_invoices_loc_payable_status
    ON invoices(location_id, payable_status, invoice_date DESC);

-- 3. Append-only immutability trigger function (corrections must be appended as reversals)
CREATE OR REPLACE FUNCTION enforce_append_only_record() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'APPEND_ONLY_RECORD_IMMUTABLE: % on % is forbidden; append a reversing or superseding entry instead.',
        TG_OP, TG_TABLE_NAME
        USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

-- 4. Append-only double-entry general ledger hook (54th tenant table)
CREATE TABLE IF NOT EXISTS fintech_double_entry_ledger (
    id                      TEXT PRIMARY KEY,
    entry_group_id          TEXT NOT NULL,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    business_date           DATE NOT NULL,
    source_type             TEXT NOT NULL CHECK (
                                source_type IN (
                                    'INVOICE_ACCRUAL',
                                    'PAYABLE_APPROVAL',
                                    'EXTERNAL_SETTLEMENT_RECORD',
                                    'REVERSAL',
                                    'PERIOD_ADJUSTMENT'
                                )
                            ),
    source_id               TEXT NOT NULL,
    account_code            TEXT NOT NULL,
    account_name            TEXT NOT NULL,
    debit_millicents        BIGINT NOT NULL DEFAULT 0 CHECK (debit_millicents >= 0),
    credit_millicents       BIGINT NOT NULL DEFAULT 0 CHECK (credit_millicents >= 0),
    memo                    TEXT,
    entry_group_sha256      CHAR(64) NOT NULL,
    created_by_user_id      TEXT NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (
        (debit_millicents > 0 AND credit_millicents = 0)
        OR (credit_millicents > 0 AND debit_millicents = 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_fintech_ledger_loc_date
    ON fintech_double_entry_ledger(location_id, business_date DESC, entry_group_id);
CREATE INDEX IF NOT EXISTS idx_fintech_ledger_group
    ON fintech_double_entry_ledger(entry_group_id);

-- Immutability + Closed-Period Lock triggers on `fintech_double_entry_ledger`
DROP TRIGGER IF EXISTS trg_append_only_fintech_ledger ON fintech_double_entry_ledger;
CREATE TRIGGER trg_append_only_fintech_ledger
    BEFORE UPDATE OR DELETE ON fintech_double_entry_ledger
    FOR EACH ROW EXECUTE FUNCTION enforce_append_only_record();

DROP TRIGGER IF EXISTS trg_lock_fintech_ledger ON fintech_double_entry_ledger;
CREATE TRIGGER trg_lock_fintech_ledger
    BEFORE INSERT ON fintech_double_entry_ledger
    FOR EACH ROW EXECUTE FUNCTION enforce_open_accounting_period();

-- Also enforce append-only immutability on legacy `ap_payment_ledger_entries`
DROP TRIGGER IF EXISTS trg_append_only_ap_payment_ledger ON ap_payment_ledger_entries;
CREATE TRIGGER trg_append_only_ap_payment_ledger
    BEFORE UPDATE OR DELETE ON ap_payment_ledger_entries
    FOR EACH ROW EXECUTE FUNCTION enforce_append_only_record();

-- 5. Append-only tenant consent ledger (55th tenant table)
CREATE TABLE IF NOT EXISTS tenant_consent_ledger (
    id                      TEXT PRIMARY KEY,
    consent_scope           TEXT NOT NULL CHECK (
                                consent_scope IN (
                                    'AP_PAYMENTS_ROADMAP',
                                    'GPO_REBATE_BENCHMARKING',
                                    'WORKING_CAPITAL_UNDERWRITING',
                                    'PIP_FINANCING_UNDERWRITING',
                                    'CPA_LENDER_DATA_EXPORT'
                                )
                            ),
    action                  TEXT NOT NULL CHECK (action IN ('GRANTED', 'REVOKED')),
    actor_user_id           TEXT NOT NULL,
    actor_role              TEXT NOT NULL,
    policy_version          TEXT NOT NULL,
    consent_text_sha256     CHAR(64) NOT NULL,
    ip_address              INET,
    partner_name            TEXT,
    notes                   TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tenant_consent_scope_time
    ON tenant_consent_ledger(consent_scope, created_at DESC);

DROP TRIGGER IF EXISTS trg_append_only_tenant_consent ON tenant_consent_ledger;
CREATE TRIGGER trg_append_only_tenant_consent
    BEFORE UPDATE OR DELETE ON tenant_consent_ledger
    FOR EACH ROW EXECUTE FUNCTION enforce_append_only_record();

-- 6. Enable + Force RLS and attach RESTRICTIVE read-only write barriers (55/55 = 100%)
ALTER TABLE fintech_double_entry_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE fintech_double_entry_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_fintech_double_entry_ledger ON fintech_double_entry_ledger
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));
CREATE POLICY rls_ro_block_ins_fintech_ledger ON fintech_double_entry_ledger AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_fintech_ledger ON fintech_double_entry_ledger AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_fintech_ledger ON fintech_double_entry_ledger AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

ALTER TABLE tenant_consent_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_consent_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_consent_ledger ON tenant_consent_ledger
    USING (app_is_authorized_tenant_session())
    WITH CHECK (app_is_authorized_tenant_session());
CREATE POLICY rls_ro_block_ins_tenant_consent ON tenant_consent_ledger AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_tenant_consent ON tenant_consent_ledger AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_tenant_consent ON tenant_consent_ledger AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

-- Restrictive read-only write barriers on `vendors` as well
CREATE POLICY rls_ro_block_ins_vendors ON vendors AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_vendors ON vendors AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_vendors ON vendors AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());
