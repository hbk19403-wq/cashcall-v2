-- ============================================================================
-- CashCall v2.0 — Tenant Silo Migration 0009 (Phase 7: Read-Only CPA/Lender
-- PostgreSQL RESTRICTIVE RLS & Auditable Period-Close Control Hash Storage)
--
-- 1. Updates `app_is_authorized_tenant_session()` and `app_can_access_location()`
--    to support `CPA_READONLY` and `LENDER_VIEWER`.
-- 2. Adds `app_can_mutate_tenant_data()` + RESTRICTIVE write-denial policies
--    so `CPA_READONLY`, `LENDER_VIEWER`, and `VIEWER` are strictly SELECT-only
--    even at the PostgreSQL database kernel layer.
-- 3. Extends `accounting_periods` with lender-auditable period totals and
--    `control_hash_payload_json` matching `ledger_sha256_checksum`.
-- ============================================================================

-- 1. Extend `accounting_periods` for auditable lender-ready period close snapshots
ALTER TABLE accounting_periods
    ADD COLUMN IF NOT EXISTS vertical TEXT NOT NULL DEFAULT 'RESTAURANT'
        CHECK (vertical IN ('RESTAURANT', 'HOTEL')),
    ADD COLUMN IF NOT EXISTS revenue_total_millicents BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS opex_total_millicents BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS capex_pip_total_millicents BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_total_millicents BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS control_hash_payload_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. Update tenant session & location RLS functions to include CPA_READONLY and LENDER_VIEWER
CREATE OR REPLACE FUNCTION app_is_authorized_tenant_session() RETURNS BOOLEAN AS $$
DECLARE
    v_role TEXT := COALESCE(current_setting('app.role', true), '');
    v_tenant_schema TEXT := COALESCE(current_setting('app.tenant_schema', true), '');
    v_tenant_id TEXT := COALESCE(current_setting('app.tenant_id', true), '');
    v_current_schema TEXT := current_schema();
    v_expected_schema TEXT;
BEGIN
    IF v_role = '' THEN
        RETURN FALSE;
    END IF;

    IF v_role NOT IN (
        'OWNER',
        'CPA_ADVISOR',
        'CPA_READONLY',
        'LENDER_VIEWER',
        'MULTI_UNIT_DIRECTOR',
        'GM',
        'CHEF',
        'AP_CLERK',
        'VIEWER',
        'SYSTEM_WORKER'
    ) THEN
        RETURN FALSE;
    END IF;

    IF v_tenant_schema <> '' AND v_current_schema <> 'public' THEN
        IF v_current_schema <> v_tenant_schema THEN
            RETURN FALSE;
        END IF;
    ELSIF v_tenant_id <> '' AND v_current_schema <> 'public' THEN
        v_expected_schema := 'tenant_' || lower(replace(v_tenant_id, '-', '_'));
        IF v_current_schema <> v_expected_schema THEN
            RETURN FALSE;
        END IF;
    END IF;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app_can_access_location(target_loc TEXT) RETURNS BOOLEAN AS $$
DECLARE
    v_role TEXT := COALESCE(current_setting('app.role', true), '');
    v_allowed TEXT := COALESCE(current_setting('app.allowed_locations', true), '');
BEGIN
    IF NOT app_is_authorized_tenant_session() THEN
        RETURN FALSE;
    END IF;
    IF v_role IN ('OWNER', 'CPA_ADVISOR', 'MULTI_UNIT_DIRECTOR', 'SYSTEM_WORKER') THEN
        RETURN TRUE;
    END IF;
    -- CPA_READONLY and LENDER_VIEWER read all locations when unrestricted, or only assigned locations
    IF v_role IN ('CPA_READONLY', 'LENDER_VIEWER') AND v_allowed = '' THEN
        RETURN TRUE;
    END IF;
    RETURN target_loc = ANY(string_to_array(v_allowed, ','));
END;
$$ LANGUAGE plpgsql STABLE;

-- 3. Strict Read-Only Write Barrier Function (blocks INSERT / UPDATE / DELETE for read-only roles)
CREATE OR REPLACE FUNCTION app_can_mutate_tenant_data() RETURNS BOOLEAN AS $$
BEGIN
    RETURN app_is_authorized_tenant_session()
       AND current_setting('app.role', true) NOT IN ('CPA_READONLY', 'LENDER_VIEWER', 'VIEWER');
END;
$$ LANGUAGE plpgsql STABLE;

-- 4. Attach PostgreSQL RESTRICTIVE write policies on core financial & operational tables
CREATE POLICY rls_ro_block_ins_locations ON locations AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_locations ON locations AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_locations ON locations AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

CREATE POLICY rls_ro_block_ins_periods ON accounting_periods AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_periods ON accounting_periods AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_periods ON accounting_periods AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

CREATE POLICY rls_ro_block_ins_invoices ON invoices AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_invoices ON invoices AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_invoices ON invoices AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

CREATE POLICY rls_ro_block_ins_sales ON daily_sales_ledgers AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_sales ON daily_sales_ledgers AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_sales ON daily_sales_ledgers AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

CREATE POLICY rls_ro_block_ins_snapshots ON daily_kpi_snapshots AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_snapshots ON daily_kpi_snapshots AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_snapshots ON daily_kpi_snapshots AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

CREATE POLICY rls_ro_block_ins_night_audits ON hotel_daily_night_audits AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_night_audits ON hotel_daily_night_audits AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_night_audits ON hotel_daily_night_audits AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

CREATE POLICY rls_ro_block_ins_cost_accruals ON daily_cost_accruals AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_cost_accruals ON daily_cost_accruals AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_cost_accruals ON daily_cost_accruals AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

CREATE POLICY rls_ro_block_ins_mismatches ON payout_reconciliation_mismatches AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_mismatches ON payout_reconciliation_mismatches AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_mismatches ON payout_reconciliation_mismatches AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());

CREATE POLICY rls_ro_block_ins_anomalies ON operational_anomaly_alerts AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_upd_anomalies ON operational_anomaly_alerts AS RESTRICTIVE FOR UPDATE USING (app_can_mutate_tenant_data()) WITH CHECK (app_can_mutate_tenant_data());
CREATE POLICY rls_ro_block_del_anomalies ON operational_anomaly_alerts AS RESTRICTIVE FOR DELETE USING (app_can_mutate_tenant_data());
