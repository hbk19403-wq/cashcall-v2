-- ============================================================================
-- CashCall v2.0 — Tenant Silo Migration 0004 (Phase 2: Hotel Night-Audit Ingestion)
--
-- Adds 4 tenant tables (total = 45 tenant tables, 45/45 = 100% FORCE RLS):
--   1. pms_import_runs          — idempotent on (location_id, file_sha256); stores
--                                 provider-reported vs computed totals & shape-only errors
--   2. pms_field_mappings       — per-location / per-PMS saved column & label mappings
--   3. hotel_daily_night_audits — frozen daily PMS night-audit figures on business_date
--   4. hotel_folios             — folio & OTA/VCC records (feeds Phase 4 reconciliation)
--
-- Engineering Rules enforced:
--   - Zero floating-point columns (BIGINT millicents, INTEGER counts/bps).
--   - Closed accounting period trigger on hotel_daily_night_audits.
--   - ENABLE + FORCE ROW LEVEL SECURITY + location-scoped policies on ALL 4 tables.
-- ============================================================================

-- 1. PMS Import Runs (Idempotent file ingestion & reconciliation audit log)
CREATE TABLE IF NOT EXISTS pms_import_runs (
    id                                  TEXT PRIMARY KEY,
    location_id                         TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    pms_provider                        TEXT NOT NULL
                                        CHECK (pms_provider IN (
                                            'CLOUDBEDS', 'OPERA', 'MEWS', 'MAESTRO', 'CUSTOM_CSV'
                                        )),
    source_format                       TEXT NOT NULL CHECK (source_format IN ('CSV', 'PDF', 'API')),
    source_filename                     TEXT NOT NULL,
    file_sha256                         CHAR(64) NOT NULL,
    business_date_start                 DATE,
    business_date_end                   DATE,
    status                              TEXT NOT NULL
                                        CHECK (status IN ('COMMITTED', 'REJECTED', 'DUPLICATE_NOOP')),
    provider_reported_total_millicents  BIGINT,
    computed_total_millicents           BIGINT,
    reconciliation_diff_millicents      BIGINT,
    records_ingested                    INTEGER NOT NULL DEFAULT 0,
    folios_ingested                     INTEGER NOT NULL DEFAULT 0,
    rejection_code                      TEXT,
    rejection_reason                    TEXT,
    payload_shape_json                  JSONB NOT NULL DEFAULT '{}'::jsonb,
    imported_by_user_id                 TEXT NOT NULL,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, file_sha256)
);

CREATE INDEX IF NOT EXISTS idx_pms_import_runs_loc_created
    ON pms_import_runs (location_id, created_at DESC);

-- 2. Saved Per-PMS Field Mappings (maps arbitrary motel/hotel CSV headers or PDF row labels)
CREATE TABLE IF NOT EXISTS pms_field_mappings (
    id                                  TEXT PRIMARY KEY,
    location_id                         TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    pms_provider                        TEXT NOT NULL
                                        CHECK (pms_provider IN (
                                            'CLOUDBEDS', 'OPERA', 'MEWS', 'MAESTRO', 'CUSTOM_CSV'
                                        )),
    report_kind                         TEXT NOT NULL
                                        CHECK (report_kind IN ('NIGHT_AUDIT_SUMMARY', 'FOLIO_JOURNAL')),
    mapping_json                        JSONB NOT NULL,
    updated_by_user_id                  TEXT NOT NULL,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, pms_provider, report_kind)
);

-- 3. Hotel Daily Night Audits (Frozen PMS End-of-Day snapshot on PMS business_date)
CREATE TABLE IF NOT EXISTS hotel_daily_night_audits (
    id                                  TEXT PRIMARY KEY,
    location_id                         TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    import_run_id                       TEXT NOT NULL REFERENCES pms_import_runs(id) ON DELETE RESTRICT,
    pms_provider                        TEXT NOT NULL
                                        CHECK (pms_provider IN (
                                            'CLOUDBEDS', 'OPERA', 'MEWS', 'MAESTRO', 'CUSTOM_CSV'
                                        )),
    business_date                       DATE NOT NULL,
    total_physical_rooms                INTEGER NOT NULL CHECK (total_physical_rooms >= 0),
    out_of_order_rooms                  INTEGER NOT NULL DEFAULT 0 CHECK (out_of_order_rooms >= 0),
    out_of_service_rooms                INTEGER NOT NULL DEFAULT 0 CHECK (out_of_service_rooms >= 0),
    available_rooms                     INTEGER NOT NULL CHECK (available_rooms >= 0),
    paid_occupied_rooms                 INTEGER NOT NULL CHECK (paid_occupied_rooms >= 0),
    comp_rooms                          INTEGER NOT NULL DEFAULT 0 CHECK (comp_rooms >= 0),
    house_use_rooms                     INTEGER NOT NULL DEFAULT 0 CHECK (house_use_rooms >= 0),
    checkouts_count                     INTEGER NOT NULL DEFAULT 0 CHECK (checkouts_count >= 0),
    stayovers_count                     INTEGER NOT NULL DEFAULT 0 CHECK (stayovers_count >= 0),
    arrivals_count                      INTEGER NOT NULL DEFAULT 0 CHECK (arrivals_count >= 0),
    no_shows_count                      INTEGER NOT NULL DEFAULT 0 CHECK (no_shows_count >= 0),
    room_revenue_millicents             BIGINT NOT NULL,
    resort_fees_millicents              BIGINT NOT NULL DEFAULT 0,
    occupancy_tax_millicents            BIGINT NOT NULL DEFAULT 0,
    non_room_revenue_millicents         BIGINT NOT NULL DEFAULT 0,
    total_revenue_millicents            BIGINT NOT NULL,
    provider_reported_total_millicents  BIGINT NOT NULL,
    provider_reported_adr_millicents    BIGINT,
    provider_reported_revpar_millicents BIGINT,
    provider_reported_occupancy_bps     INTEGER,
    is_locked                           BOOLEAN NOT NULL DEFAULT FALSE,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, business_date)
);

CREATE INDEX IF NOT EXISTS idx_hotel_night_audits_loc_date
    ON hotel_daily_night_audits (location_id, business_date DESC);

CREATE TRIGGER trg_lock_hotel_daily_night_audits
    BEFORE INSERT OR UPDATE OR DELETE ON hotel_daily_night_audits
    FOR EACH ROW EXECUTE FUNCTION enforce_open_accounting_period();

-- 4. Hotel Folios (Captures reservation folios & OTA virtual credit cards for Phase 4 reconciliation)
CREATE TABLE IF NOT EXISTS hotel_folios (
    id                                  TEXT PRIMARY KEY,
    location_id                         TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    import_run_id                       TEXT NOT NULL REFERENCES pms_import_runs(id) ON DELETE RESTRICT,
    pms_provider                        TEXT NOT NULL
                                        CHECK (pms_provider IN (
                                            'CLOUDBEDS', 'OPERA', 'MEWS', 'MAESTRO', 'CUSTOM_CSV'
                                        )),
    business_date                       DATE NOT NULL,
    folio_number                        TEXT NOT NULL,
    reservation_id                      TEXT NOT NULL,
    external_ota_confirmation           TEXT,
    booking_channel                     TEXT NOT NULL DEFAULT 'DIRECT',
    guest_name                          TEXT,
    check_in_date                       DATE,
    check_out_date                      DATE,
    folio_status                        TEXT NOT NULL DEFAULT 'IN_HOUSE'
                                        CHECK (folio_status IN (
                                            'IN_HOUSE', 'CHECKED_OUT', 'NO_SHOW', 'CANCELLED', 'CITY_LEDGER'
                                        )),
    payment_method                      TEXT NOT NULL DEFAULT 'CARD'
                                        CHECK (payment_method IN (
                                            'CARD', 'OTA_VIRTUAL_CARD', 'CASH', 'DIRECT_BILL', 'OTHER'
                                        )),
    room_charges_millicents             BIGINT NOT NULL DEFAULT 0,
    tax_charges_millicents              BIGINT NOT NULL DEFAULT 0,
    fee_charges_millicents              BIGINT NOT NULL DEFAULT 0,
    other_charges_millicents            BIGINT NOT NULL DEFAULT 0,
    payments_collected_millicents       BIGINT NOT NULL DEFAULT 0,
    balance_millicents                  BIGINT NOT NULL DEFAULT 0,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, pms_provider, folio_number)
);

CREATE INDEX IF NOT EXISTS idx_hotel_folios_loc_date_channel
    ON hotel_folios (location_id, business_date DESC, booking_channel);

-- 5. Enable + FORCE Row-Level Security + Policies on ALL 4 New Tables (45 / 45 = 100%)
ALTER TABLE pms_import_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE pms_import_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_pms_import_runs ON pms_import_runs
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

ALTER TABLE pms_field_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE pms_field_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_pms_field_mappings ON pms_field_mappings
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

ALTER TABLE hotel_daily_night_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel_daily_night_audits FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_hotel_daily_night_audits ON hotel_daily_night_audits
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

ALTER TABLE hotel_folios ENABLE ROW LEVEL SECURITY;
ALTER TABLE hotel_folios FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_hotel_folios ON hotel_folios
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));
