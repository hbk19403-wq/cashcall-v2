-- ============================================================================
-- CashCall v2.0 — Tenant Silo Migration 0006 (Phase 4: OTA & Delivery Payout
-- Reconciliation — Booking.com / Expedia / Airbnb / Vrbo / Card Processor +
-- DoorDash / Uber Eats / Grubhub)
--
-- Adds 4 tenant tables (total = 51 tenant tables, 51/51 = 100% FORCE RLS):
--   1. ota_payout_statements            — idempotent on (location_id, file_sha256)
--   2. ota_payout_lines                 — individual reservations / VCCs / settlements
--   3. delivery_payout_statements       — restaurant 3PD statements (idempotent SHA-256)
--   4. payout_reconciliation_mismatches — typed mismatches + clean matches + evidence
--
-- Engineering Rules enforced:
--   - Zero floating-point columns (BIGINT millicents, INTEGER bps).
--   - Provider-stated vs computed totals persisted on every import run.
--   - ENABLE + FORCE ROW LEVEL SECURITY + location-scoped policies on ALL 4 tables.
-- ============================================================================

-- 1. OTA & Merchant Card Processor Payout Statements (Table #48)
CREATE TABLE IF NOT EXISTS ota_payout_statements (
    id                                          TEXT PRIMARY KEY,
    location_id                                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    provider                                    TEXT NOT NULL
                                                CHECK (provider IN (
                                                    'EXPEDIA', 'BOOKING_COM', 'AIRBNB', 'VRBO', 'CARD_PROCESSOR'
                                                )),
    source_format                               TEXT NOT NULL CHECK (source_format IN ('CSV', 'PDF', 'API')),
    source_filename                             TEXT NOT NULL,
    file_sha256                                 CHAR(64) NOT NULL,
    statement_period_start                      DATE,
    statement_period_end                        DATE,
    contracted_commission_bps                   INTEGER NOT NULL DEFAULT 1800
                                                CHECK (contracted_commission_bps >= 0 AND contracted_commission_bps <= 5000),
    status                                      TEXT NOT NULL
                                                CHECK (status IN ('COMMITTED', 'REJECTED', 'DUPLICATE_NOOP')),
    provider_reported_gross_millicents          BIGINT,
    provider_reported_commission_millicents     BIGINT,
    provider_reported_net_millicents            BIGINT,
    computed_gross_millicents                   BIGINT,
    computed_commission_millicents              BIGINT,
    computed_net_millicents                     BIGINT,
    reconciliation_diff_millicents              BIGINT,
    lines_ingested                              INTEGER NOT NULL DEFAULT 0,
    mismatches_found                            INTEGER NOT NULL DEFAULT 0,
    rejection_code                              TEXT,
    rejection_reason                            TEXT,
    payload_shape_json                          JSONB NOT NULL DEFAULT '{}'::jsonb,
    imported_by_user_id                         TEXT NOT NULL,
    created_at                                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, file_sha256)
);

CREATE INDEX IF NOT EXISTS idx_ota_payout_statements_loc_created
    ON ota_payout_statements (location_id, created_at DESC);

-- 2. OTA & Merchant Payout Lines (Table #49)
CREATE TABLE IF NOT EXISTS ota_payout_lines (
    id                                  TEXT PRIMARY KEY,
    statement_id                        TEXT NOT NULL REFERENCES ota_payout_statements(id) ON DELETE CASCADE,
    location_id                         TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    provider                            TEXT NOT NULL
                                        CHECK (provider IN (
                                            'EXPEDIA', 'BOOKING_COM', 'AIRBNB', 'VRBO', 'CARD_PROCESSOR'
                                        )),
    business_date                       DATE NOT NULL,
    external_confirmation_id            TEXT NOT NULL,
    reservation_id                      TEXT,
    guest_name                          TEXT,
    booking_status                      TEXT NOT NULL DEFAULT 'STAYED'
                                        CHECK (booking_status IN ('STAYED', 'NO_SHOW', 'CANCELLED', 'ADJUSTMENT')),
    payment_rail                        TEXT NOT NULL DEFAULT 'OTA_VIRTUAL_CARD'
                                        CHECK (payment_rail IN ('OTA_VIRTUAL_CARD', 'BANK_PAYOUT', 'CARD_SETTLEMENT')),
    vcc_last4                           TEXT,
    gross_booking_millicents            BIGINT NOT NULL,
    commission_millicents               BIGINT NOT NULL DEFAULT 0,
    commission_rate_bps                 INTEGER,
    tax_remitted_by_ota_millicents      BIGINT NOT NULL DEFAULT 0,
    adjustments_millicents              BIGINT NOT NULL DEFAULT 0,
    net_payout_millicents               BIGINT NOT NULL,
    vcc_charged_millicents              BIGINT NOT NULL DEFAULT 0,
    matched_folio_id                    TEXT REFERENCES hotel_folios(id) ON DELETE SET NULL,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, statement_id, external_confirmation_id, business_date)
);

CREATE INDEX IF NOT EXISTS idx_ota_payout_lines_loc_date_provider
    ON ota_payout_lines (location_id, business_date DESC, provider);

-- 3. Restaurant 3PD Delivery Payout Statements (Table #50)
CREATE TABLE IF NOT EXISTS delivery_payout_statements (
    id                                          TEXT PRIMARY KEY,
    location_id                                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    channel                                     TEXT NOT NULL
                                                CHECK (channel IN ('DOORDASH', 'UBER_EATS', 'GRUBHUB')),
    source_format                               TEXT NOT NULL CHECK (source_format IN ('CSV', 'PDF', 'API')),
    source_filename                             TEXT NOT NULL,
    file_sha256                                 CHAR(64) NOT NULL,
    statement_period_start                      DATE,
    statement_period_end                        DATE,
    contracted_commission_bps                   INTEGER NOT NULL DEFAULT 2500
                                                CHECK (contracted_commission_bps >= 0 AND contracted_commission_bps <= 5000),
    status                                      TEXT NOT NULL
                                                CHECK (status IN ('COMMITTED', 'REJECTED', 'DUPLICATE_NOOP')),
    provider_reported_gross_millicents          BIGINT,
    provider_reported_commission_millicents     BIGINT,
    provider_reported_tax_millicents            BIGINT,
    provider_reported_refunds_millicents        BIGINT,
    provider_reported_net_millicents            BIGINT,
    computed_gross_millicents                   BIGINT,
    computed_net_millicents                     BIGINT,
    reconciliation_diff_millicents              BIGINT,
    days_ingested                               INTEGER NOT NULL DEFAULT 0,
    mismatches_found                            INTEGER NOT NULL DEFAULT 0,
    rejection_code                              TEXT,
    rejection_reason                            TEXT,
    payload_shape_json                          JSONB NOT NULL DEFAULT '{}'::jsonb,
    imported_by_user_id                         TEXT NOT NULL,
    created_at                                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, file_sha256)
);

CREATE INDEX IF NOT EXISTS idx_delivery_payout_statements_loc_created
    ON delivery_payout_statements (location_id, created_at DESC);

-- 4. Unified Payout Reconciliation Mismatches & Clean Match Ledger (Table #51)
CREATE TABLE IF NOT EXISTS payout_reconciliation_mismatches (
    id                                  TEXT PRIMARY KEY,
    location_id                         TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    vertical                            TEXT NOT NULL CHECK (vertical IN ('RESTAURANT', 'HOTEL')),
    statement_source_type               TEXT NOT NULL
                                        CHECK (statement_source_type IN ('OTA_STATEMENT', 'DELIVERY_STATEMENT')),
    statement_id                        TEXT NOT NULL,
    provider                            TEXT NOT NULL,
    business_date                       DATE NOT NULL,
    reference_id                        TEXT NOT NULL,
    classification                      TEXT NOT NULL
                                        CHECK (classification IN (
                                            'CLEAN_MATCH',
                                            'UNCHARGED_VCC',
                                            'PARTIAL_VCC_CHARGE',
                                            'COMMISSION_CREEP',
                                            'NOSHOW_DISPUTE',
                                            'CANCELLATION_DISPUTE',
                                            'WITHHELD_REFUND',
                                            'TAX_DISCREPANCY',
                                            'GROSS_SALES_MISMATCH',
                                            'UNMATCHED_PAYOUT_LINE',
                                            'UNMATCHED_FOLIO',
                                            'UNMATCHED_POS_CHANNEL_DAY'
                                        )),
    severity                            TEXT NOT NULL CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
    expected_millicents                 BIGINT NOT NULL DEFAULT 0,
    actual_millicents                   BIGINT NOT NULL DEFAULT 0,
    variance_millicents                 BIGINT NOT NULL DEFAULT 0,
    contracted_rate_bps                 INTEGER,
    actual_rate_bps                     INTEGER,
    summary_text                        TEXT NOT NULL,
    evidence_json                       JSONB NOT NULL DEFAULT '{}'::jsonb,
    status                              TEXT NOT NULL DEFAULT 'OPEN'
                                        CHECK (status IN ('MATCHED', 'OPEN', 'DISPUTED', 'RESOLVED')),
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, statement_id, reference_id, classification)
);

CREATE INDEX IF NOT EXISTS idx_payout_mismatches_loc_vert_status
    ON payout_reconciliation_mismatches (location_id, vertical, status, business_date DESC);

-- 5. Enable + FORCE Row-Level Security + Policies on ALL 4 New Tables (51 / 51 = 100%)
ALTER TABLE ota_payout_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE ota_payout_statements FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_ota_payout_statements ON ota_payout_statements
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

ALTER TABLE ota_payout_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE ota_payout_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_ota_payout_lines ON ota_payout_lines
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

ALTER TABLE delivery_payout_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_payout_statements FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_delivery_payout_statements ON delivery_payout_statements
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

ALTER TABLE payout_reconciliation_mismatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE payout_reconciliation_mismatches FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_payout_reconciliation_mismatches ON payout_reconciliation_mismatches
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));
