-- ============================================================================
-- CashCall v2.0 — Tenant Silo Migration 0008 (Phase 6: Dual-Vertical Alerts &
-- Anomaly Detection — Pack-Size Shrink, Price Creep, Substitutions, Short-Ships,
-- Hotel Utility $/Occupied-Room Spikes & Labor Overtime Drift)
--
-- Adds 1 tenant table (total = 53 tenant tables, 53/53 = 100% FORCE RLS):
--   1. operational_anomaly_alerts — unified, idempotent anomaly ledger across
--      both RESTAURANT and HOTEL verticals.
--
-- Extends `locations` with configurable anomaly baseline window & thresholds.
-- ============================================================================

-- 1. Configurable per-location anomaly detection thresholds
ALTER TABLE locations
    ADD COLUMN IF NOT EXISTS baseline_window_days INTEGER NOT NULL DEFAULT 90
        CHECK (baseline_window_days IN (30, 60, 90)),
    ADD COLUMN IF NOT EXISTS utility_spike_threshold_bps INTEGER NOT NULL DEFAULT 1500
        CHECK (utility_spike_threshold_bps >= 100 AND utility_spike_threshold_bps <= 10000),
    ADD COLUMN IF NOT EXISTS labor_ot_drift_threshold_bps INTEGER NOT NULL DEFAULT 1500
        CHECK (labor_ot_drift_threshold_bps >= 100 AND labor_ot_drift_threshold_bps <= 10000);

-- 2. Unified Operational Anomaly Alerts (Table #53 — Idempotent per Location/Category/Ref)
CREATE TABLE IF NOT EXISTS operational_anomaly_alerts (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    vertical                    TEXT NOT NULL CHECK (vertical IN ('RESTAURANT', 'HOTEL')),
    business_date               DATE NOT NULL,
    alert_category              TEXT NOT NULL
                                CHECK (alert_category IN (
                                    'PRICE_CREEP',
                                    'PACK_SIZE_SHRINK',
                                    'SUBSTITUTION_UPCHARGE',
                                    'SHORT_SHIP',
                                    'UTILITY_PER_OCC_ROOM_SPIKE',
                                    'LABOR_OVERTIME_DRIFT'
                                )),
    severity                    TEXT NOT NULL CHECK (severity IN ('WARN', 'CRITICAL')),
    reference_key               TEXT NOT NULL,
    vendor_name                 TEXT,
    item_label                  TEXT NOT NULL,
    current_metric_millicents   BIGINT NOT NULL DEFAULT 0,
    baseline_metric_millicents  BIGINT NOT NULL DEFAULT 0,
    variance_bps                INTEGER,
    estimated_impact_millicents BIGINT NOT NULL DEFAULT 0,
    threshold_bps               INTEGER,
    summary_text                TEXT NOT NULL,
    evidence_json               JSONB NOT NULL DEFAULT '{}'::jsonb,
    status                      TEXT NOT NULL DEFAULT 'OPEN'
                                CHECK (status IN (
                                    'OPEN', 'ACKNOWLEDGED', 'DISPUTED', 'RESOLVED', 'DISMISSED'
                                )),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, alert_category, reference_key)
);

CREATE INDEX IF NOT EXISTS idx_operational_anomalies_loc_status
    ON operational_anomaly_alerts (location_id, status, business_date DESC);

-- 3. Enable + FORCE Row-Level Security + Policy (53 / 53 = 100%)
ALTER TABLE operational_anomaly_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_anomaly_alerts FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_operational_anomaly_alerts ON operational_anomaly_alerts
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));
