-- ============================================================================
-- CashCall v2.0 — Tenant Silo Migration 0005 (Phase 3: Hotel Cost Side,
-- OpEx vs. CapEx/PIP Split, Service-Period Accruals & Housekeeping Metrics)
--
-- Adds 2 tenant tables (total = 47 tenant tables, 47/47 = 100% FORCE RLS):
--   1. daily_cost_accruals       — daily accrued slices of utilities, linens,
--                                  breakfast F&B, maintenance & housekeeping payroll
--   2. housekeeping_daily_metrics — worked minutes, OT, burdened labor, checkouts/
--                                  stayovers, minutes-per-room & threshold alert flag
--
-- Extends `invoices` & `invoice_lines` with `expense_classification`,
-- `service_period_start/end`, `opex_subtotal_millicents`, `capex_pip_subtotal_millicents`.
-- ============================================================================

-- 1. Extend `invoices` and `invoice_lines` for OpEx vs. CapEx/PIP & Service Periods
ALTER TABLE invoices
    ADD COLUMN IF NOT EXISTS expense_classification TEXT NOT NULL DEFAULT 'OPEX'
        CHECK (expense_classification IN ('OPEX', 'CAPEX_PIP', 'MIXED')),
    ADD COLUMN IF NOT EXISTS service_period_start DATE,
    ADD COLUMN IF NOT EXISTS service_period_end DATE,
    ADD COLUMN IF NOT EXISTS opex_subtotal_millicents BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS capex_pip_subtotal_millicents BIGINT NOT NULL DEFAULT 0;

ALTER TABLE invoices
    ADD CONSTRAINT chk_invoices_service_period_order
    CHECK (
        service_period_start IS NULL
        OR service_period_end IS NULL
        OR service_period_end >= service_period_start
    );

ALTER TABLE invoice_lines
    ADD COLUMN IF NOT EXISTS expense_classification TEXT NOT NULL DEFAULT 'OPEX'
        CHECK (expense_classification IN ('OPEX', 'CAPEX_PIP'));

-- 2. Daily Cost Accruals (Table #46 — Zero Lump Spikes, Zero Penny Drift)
CREATE TABLE IF NOT EXISTS daily_cost_accruals (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    business_date               DATE NOT NULL,
    source_type                 TEXT NOT NULL CHECK (source_type IN ('INVOICE', 'PAYROLL')),
    source_id                   TEXT NOT NULL,
    cpor_bucket                 TEXT NOT NULL
                                CHECK (cpor_bucket IN (
                                    'HOUSEKEEPING_LABOR',
                                    'LINENS_AMENITIES',
                                    'BREAKFAST_FNB',
                                    'ROOM_UTILITIES',
                                    'MAINTENANCE_OPEX',
                                    'CAPEX_PIP'
                                )),
    expense_classification      TEXT NOT NULL CHECK (expense_classification IN ('OPEX', 'CAPEX_PIP')),
    accrued_millicents          BIGINT NOT NULL,
    service_period_start        DATE NOT NULL,
    service_period_end          DATE NOT NULL,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, source_type, source_id, cpor_bucket, business_date),
    CHECK (service_period_end >= service_period_start)
);

CREATE INDEX IF NOT EXISTS idx_daily_cost_accruals_loc_date_bucket
    ON daily_cost_accruals (location_id, business_date DESC, cpor_bucket);

CREATE TRIGGER trg_lock_daily_cost_accruals
    BEFORE INSERT OR UPDATE OR DELETE ON daily_cost_accruals
    FOR EACH ROW EXECUTE FUNCTION enforce_open_accounting_period();

-- 3. Housekeeping Daily Metrics (Table #47 — Minutes-per-Room & Overtime Drift)
CREATE TABLE IF NOT EXISTS housekeeping_daily_metrics (
    id                                  TEXT PRIMARY KEY,
    location_id                         TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    business_date                       DATE NOT NULL,
    payroll_import_sha256               CHAR(64),
    worked_minutes                      INTEGER NOT NULL CHECK (worked_minutes >= 0),
    overtime_minutes                    INTEGER NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0),
    burdened_labor_millicents           BIGINT NOT NULL,
    checkouts_count                     INTEGER NOT NULL DEFAULT 0 CHECK (checkouts_count >= 0),
    stayovers_count                     INTEGER NOT NULL DEFAULT 0 CHECK (stayovers_count >= 0),
    target_min_per_checkout             INTEGER NOT NULL DEFAULT 30 CHECK (target_min_per_checkout > 0),
    target_min_per_stayover             INTEGER NOT NULL DEFAULT 15 CHECK (target_min_per_stayover >= 0),
    alert_threshold_min_per_checkout    INTEGER NOT NULL DEFAULT 35 CHECK (alert_threshold_min_per_checkout > 0),
    expected_total_minutes              INTEGER NOT NULL DEFAULT 0,
    variance_minutes                    INTEGER NOT NULL DEFAULT 0,
    actual_min_per_room_tenths          INTEGER,
    min_per_checkout_eq_tenths          INTEGER,
    is_over_threshold                   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, business_date)
);

CREATE INDEX IF NOT EXISTS idx_housekeeping_metrics_loc_date
    ON housekeeping_daily_metrics (location_id, business_date DESC);

CREATE TRIGGER trg_lock_housekeeping_daily_metrics
    BEFORE INSERT OR UPDATE OR DELETE ON housekeeping_daily_metrics
    FOR EACH ROW EXECUTE FUNCTION enforce_open_accounting_period();

-- 4. Enable + FORCE Row-Level Security + Policies on BOTH New Tables (47 / 47 = 100%)
ALTER TABLE daily_cost_accruals ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_cost_accruals FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_daily_cost_accruals ON daily_cost_accruals
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

ALTER TABLE housekeeping_daily_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE housekeeping_daily_metrics FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_housekeeping_daily_metrics ON housekeeping_daily_metrics
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));
