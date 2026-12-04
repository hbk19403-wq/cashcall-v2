-- ============================================================================
-- CashCall v2 — Control Plane Migration 0005 (Founding-Sales CRM & Outreach Tracker)
-- Stores the 40 verified CPA firm & multi-unit restaurant targets plus any custom
-- prospects added in /admin, tracking outreach touches, next follow-ups, and stage.
-- Idempotent & safe on every deployment.
-- ============================================================================

CREATE TABLE IF NOT EXISTS admin_sales_crm_accounts (
    id                  TEXT PRIMARY KEY,
    batch               TEXT NOT NULL,
    segment             TEXT NOT NULL,
    company_name        TEXT NOT NULL,
    website_url         TEXT NOT NULL,
    geography           TEXT NOT NULL,
    state_code          TEXT NOT NULL,
    decision_maker      TEXT NOT NULL,
    concepts_summary    TEXT NOT NULL,
    est_rooftops        INTEGER NOT NULL DEFAULT 1,
    target_url          TEXT NOT NULL DEFAULT 'https://cashcall.io/audit-free',
    email_subject       TEXT NOT NULL,
    email_body          TEXT NOT NULL,
    dm_body             TEXT NOT NULL,
    stage               TEXT NOT NULL DEFAULT 'NOT_STARTED',
    last_touched_at     TIMESTAMPTZ,
    next_followup_at    TIMESTAMPTZ,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_sales_crm_stage
    ON admin_sales_crm_accounts(stage, next_followup_at);

CREATE INDEX IF NOT EXISTS idx_admin_sales_crm_batch
    ON admin_sales_crm_accounts(batch, state_code);
