-- ============================================================================
-- CashCall v2 — Control Plane Migration 0004 (PLG Overcharge Audit Lead Capture)
-- Stores quantified metadata & lead contact info from /audit-free submissions
-- so super-admins can follow up and convert audit leads into 30-day trials
-- directly inside /admin. Raw uploaded invoice files are never persisted in DB.
-- Idempotent & safe on every deployment.
-- ============================================================================

CREATE TABLE IF NOT EXISTS plg_overcharge_audit_leads (
    id                                   TEXT PRIMARY KEY,
    work_email                           TEXT NOT NULL,
    restaurant_name                      TEXT,
    phone_e164                           TEXT,
    location_count                       INTEGER NOT NULL DEFAULT 1,
    source_mode                          TEXT NOT NULL DEFAULT 'FILE_UPLOAD',
    files_analyzed                       INTEGER NOT NULL DEFAULT 0,
    extraction_mode                      TEXT NOT NULL DEFAULT 'DETERMINISTIC_TEXT_PARSE',
    detected_vendors_json                JSONB NOT NULL DEFAULT '[]'::jsonb,
    findings_json                        JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_spend_analyzed_millicents      BIGINT NOT NULL DEFAULT 0,
    avoidable_surcharges_annual_mc       BIGINT NOT NULL DEFAULT 0,
    price_creep_annual_mc                BIGINT NOT NULL DEFAULT 0,
    gpo_rebate_annual_mc                 BIGINT NOT NULL DEFAULT 0,
    total_recoverable_annual_mc          BIGINT NOT NULL DEFAULT 0,
    status                               TEXT NOT NULL DEFAULT 'NEW',
    notes                                TEXT,
    ip_address                           INET,
    expires_at                           TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
    created_at                           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plg_audit_leads_created
    ON plg_overcharge_audit_leads(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_plg_audit_leads_email
    ON plg_overcharge_audit_leads(lower(work_email));

CREATE INDEX IF NOT EXISTS idx_plg_audit_leads_status
    ON plg_overcharge_audit_leads(status, created_at DESC);
