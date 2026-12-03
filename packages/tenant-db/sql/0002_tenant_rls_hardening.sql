-- ============================================================================
-- CashCall v2 — Tenant Silo Migration 0002 (Defense-in-Depth RLS Hardening)
-- Extends intra-tenant Row-Level Security from 7 core tables to ALL 17
-- location-scoped tables and enforces FORCE ROW LEVEL SECURITY so even
-- table-owner queries respect location boundaries unless SYSTEM_WORKER / OWNER.
-- Idempotent & safe on every deployment.
-- ============================================================================

-- 1. Enforce FORCE ROW LEVEL SECURITY on the original 7 core tables
ALTER TABLE locations FORCE ROW LEVEL SECURITY;
ALTER TABLE daily_sales_ledgers FORCE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE daily_labor_ledgers FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_counts FORCE ROW LEVEL SECURITY;
ALTER TABLE price_spike_alerts FORCE ROW LEVEL SECURITY;
ALTER TABLE ap_payments FORCE ROW LEVEL SECURITY;

-- 2. Enable + FORCE RLS on the remaining 10 location-scoped & sensitive tables
ALTER TABLE invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_lines FORCE ROW LEVEL SECURITY;

ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees FORCE ROW LEVEL SECURITY;

ALTER TABLE labor_time_punches ENABLE ROW LEVEL SECURITY;
ALTER TABLE labor_time_punches FORCE ROW LEVEL SECURITY;

ALTER TABLE payroll_run_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_run_reconciliations FORCE ROW LEVEL SECURITY;

ALTER TABLE integration_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_connections FORCE ROW LEVEL SECURITY;

ALTER TABLE safe_cash_ledgers ENABLE ROW LEVEL SECURITY;
ALTER TABLE safe_cash_ledgers FORCE ROW LEVEL SECURITY;

ALTER TABLE tax_compliance_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_compliance_documents FORCE ROW LEVEL SECURITY;

ALTER TABLE short_pay_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE short_pay_claims FORCE ROW LEVEL SECURITY;

ALTER TABLE overhead_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE overhead_entries FORCE ROW LEVEL SECURITY;

ALTER TABLE delivery_channel_daily_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_channel_daily_sales FORCE ROW LEVEL SECURITY;

-- 3. Attach location-scoped policies (idempotent via duplicate_object guard in migrator)
CREATE POLICY rls_loc_invoice_lines ON invoice_lines
    USING (
        EXISTS (
            SELECT 1 FROM invoices i
            WHERE i.id = invoice_lines.invoice_id
              AND app_can_access_location(i.location_id)
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM invoices i
            WHERE i.id = invoice_lines.invoice_id
              AND app_can_access_location(i.location_id)
        )
    );

CREATE POLICY rls_loc_employees ON employees
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

CREATE POLICY rls_loc_labor_punches ON labor_time_punches
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

CREATE POLICY rls_loc_payroll_recon ON payroll_run_reconciliations
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

CREATE POLICY rls_loc_integrations ON integration_connections
    USING (location_id IS NULL OR app_can_access_location(location_id))
    WITH CHECK (location_id IS NULL OR app_can_access_location(location_id));

CREATE POLICY rls_loc_safe_cash ON safe_cash_ledgers
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

CREATE POLICY rls_loc_tax_docs ON tax_compliance_documents
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

CREATE POLICY rls_loc_short_pays ON short_pay_claims
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

CREATE POLICY rls_loc_overhead ON overhead_entries
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

CREATE POLICY rls_loc_delivery_sales ON delivery_channel_daily_sales
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));
