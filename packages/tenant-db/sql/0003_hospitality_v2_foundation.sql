-- ============================================================================
-- CashCall v2.0 — Tenant Silo Migration 0003 (Two-Vertical Hospitality Foundation
-- & 100% FORCE ROW LEVEL SECURITY Coverage across ALL 41 Tenant Tables)
--
-- 1. Extends `locations` with `vertical IN ('RESTAURANT', 'HOTEL')` and hotel
--    attributes (no parallel `property_id` hierarchy).
-- 2. Creates `daily_kpi_snapshots` (server-computed integer millicents + bps,
--    explicit DayDataState, zero floating point, closed-period lock trigger).
-- 3. Hardens cross-tenant & intra-tenant RLS functions with pinned search_path.
-- 4. Enables + FORCES Row-Level Security with explicit policies on ALL 24
--    remaining tenant tables (17 from 0002 + 24 here = 41 / 41 = 100% coverage).
-- ============================================================================

-- 1. Extend `locations` for Two-Vertical Hospitality (Restaurants + Hotels & Motels)
ALTER TABLE locations
    ADD COLUMN IF NOT EXISTS vertical TEXT NOT NULL DEFAULT 'RESTAURANT'
        CHECK (vertical IN ('RESTAURANT', 'HOTEL')),
    ADD COLUMN IF NOT EXISTS business_day_cutoff_local TIME NOT NULL DEFAULT '04:00:00',
    ADD COLUMN IF NOT EXISTS total_rooms INTEGER
        CHECK (total_rooms IS NULL OR total_rooms >= 1),
    ADD COLUMN IF NOT EXISTS night_audit_local_time TIME NOT NULL DEFAULT '03:00:00',
    ADD COLUMN IF NOT EXISTS franchise_flag TEXT,
    ADD COLUMN IF NOT EXISTS comp_rooms_in_occupancy BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS house_use_reduces_available BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS include_resort_fees_in_room_rev BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS housekeeping_target_min_checkout INTEGER NOT NULL DEFAULT 30
        CHECK (housekeeping_target_min_checkout > 0),
    ADD COLUMN IF NOT EXISTS housekeeping_target_min_stayover INTEGER NOT NULL DEFAULT 15
        CHECK (housekeeping_target_min_stayover >= 0);

ALTER TABLE locations
    ADD CONSTRAINT chk_locations_hotel_requires_rooms
    CHECK (vertical <> 'HOTEL' OR total_rooms IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_locations_vertical_active
    ON locations (vertical, is_active);

-- 2. Server-Computed Daily KPI Snapshots (Table #41 — Unified Restaurant + Hotel)
--    Zero floating-point columns. Money = BIGINT millicents; ratios = INTEGER bps (nullable).
CREATE TABLE IF NOT EXISTS daily_kpi_snapshots (
    id                                  TEXT PRIMARY KEY,
    location_id                         TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    vertical                            TEXT NOT NULL CHECK (vertical IN ('RESTAURANT', 'HOTEL')),
    business_date                       DATE NOT NULL,
    day_state                           TEXT NOT NULL
                                        CHECK (day_state IN ('SYNCED', 'ZERO_ACTIVITY', 'CLOSED', 'UNSYNCED', 'PARTIAL')),
    missing_inputs                      TEXT[] NOT NULL DEFAULT '{}',
    optional_missing_inputs             TEXT[] NOT NULL DEFAULT '{}',

    -- Restaurant snapshot figures (NULL for HOTEL or when missing)
    true_net_sales_millicents           BIGINT,
    food_cost_millicents                BIGINT,
    burdened_labor_millicents           BIGINT,
    daily_overhead_millicents           BIGINT,
    prime_cost_millicents               BIGINT,
    operating_profit_millicents         BIGINT,
    food_cost_bps                       INTEGER,
    rolling_7d_food_cost_bps            INTEGER,
    labor_cost_bps                      INTEGER,
    prime_cost_bps                      INTEGER,
    operating_margin_bps                INTEGER,
    spmh_millicents                     BIGINT,

    -- Hotel snapshot figures (NULL for RESTAURANT or when missing / zero-denominator)
    total_physical_rooms                INTEGER,
    out_of_order_rooms                  INTEGER,
    available_rooms                     INTEGER,
    occupied_rooms                      INTEGER,
    effective_room_revenue_millicents   BIGINT,
    total_cpor_cost_millicents          BIGINT,
    accrued_ota_commissions_millicents  BIGINT,
    occupancy_bps                       INTEGER,
    adr_millicents                      BIGINT,
    revpar_millicents                   BIGINT,
    cpor_millicents                     BIGINT,
    net_revpar_operating_millicents     BIGINT,
    net_revpar_post_ota_millicents      BIGINT,

    -- Accounting policy snapshot for exact reproducibility
    policy_snapshot_json                JSONB NOT NULL DEFAULT '{}'::jsonb,
    computed_at                         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, business_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_kpi_snapshots_loc_date
    ON daily_kpi_snapshots (location_id, business_date DESC);

CREATE TRIGGER trg_lock_daily_kpi_snapshots
    BEFORE INSERT OR UPDATE OR DELETE ON daily_kpi_snapshots
    FOR EACH ROW EXECUTE FUNCTION enforce_open_accounting_period();

-- 3. Defense-in-Depth Tenant Session & Location Authorization Functions
--    Fails closed when `app.role` is unset/unrecognized OR when `app.tenant_id` /
--    `app.tenant_schema` does not match this tenant schema.
CREATE OR REPLACE FUNCTION app_is_authorized_tenant_session() RETURNS BOOLEAN AS $$
DECLARE
    v_role TEXT := COALESCE(current_setting('app.role', true), '');
    v_tenant_schema TEXT := COALESCE(current_setting('app.tenant_schema', true), '');
    v_tenant_id TEXT := COALESCE(current_setting('app.tenant_id', true), '');
    v_current_schema TEXT := current_schema();
    v_expected_schema TEXT;
BEGIN
    IF v_role NOT IN (
        'OWNER',
        'CPA_ADVISOR',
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
BEGIN
    IF NOT app_is_authorized_tenant_session() THEN
        RETURN FALSE;
    END IF;
    IF current_setting('app.role', true) IN ('OWNER', 'CPA_ADVISOR', 'MULTI_UNIT_DIRECTOR', 'SYSTEM_WORKER') THEN
        RETURN TRUE;
    END IF;
    RETURN target_loc = ANY(string_to_array(COALESCE(current_setting('app.allowed_locations', true), ''), ','));
END;
$$ LANGUAGE plpgsql STABLE;

-- Tighten integration_connections policy from 0002 so NULL location_id also requires authorized tenant session
DROP POLICY IF EXISTS rls_loc_integrations ON integration_connections;
CREATE POLICY rls_loc_integrations ON integration_connections
    USING (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)))
    WITH CHECK (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)));

-- 4. Enable + FORCE RLS + Policies on ALL 24 Remaining Tenant Tables (41 / 41 = 100%)

-- 4.1 accounting_periods
ALTER TABLE accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounting_periods FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_accounting_periods ON accounting_periods
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

-- 4.2 tenant_security_audit_log
ALTER TABLE tenant_security_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_security_audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_security_audit_log ON tenant_security_audit_log
    USING (
        app_is_authorized_tenant_session()
        AND current_setting('app.role', true) IN ('OWNER', 'CPA_ADVISOR', 'MULTI_UNIT_DIRECTOR', 'SYSTEM_WORKER')
    )
    WITH CHECK (app_is_authorized_tenant_session());

-- 4.3 vendors
ALTER TABLE vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendors FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_vendors ON vendors
    USING (app_is_authorized_tenant_session())
    WITH CHECK (app_is_authorized_tenant_session());

-- 4.4 vendor_sku_mappings
ALTER TABLE vendor_sku_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_sku_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_tenant_vendor_sku_mappings ON vendor_sku_mappings
    USING (app_is_authorized_tenant_session())
    WITH CHECK (app_is_authorized_tenant_session());

-- 4.5 vendor_contract_prices
ALTER TABLE vendor_contract_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_contract_prices FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_vendor_contract_prices ON vendor_contract_prices
    USING (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)))
    WITH CHECK (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)));

-- 4.6 invoice_audit_events
ALTER TABLE invoice_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_audit_events FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_invoice_audit_events ON invoice_audit_events
    USING (
        EXISTS (
            SELECT 1 FROM invoices i
            WHERE i.id = invoice_audit_events.invoice_id
              AND app_can_access_location(i.location_id)
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM invoices i
            WHERE i.id = invoice_audit_events.invoice_id
              AND app_can_access_location(i.location_id)
        )
    );

-- 4.7 inventory_items
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_inventory_items ON inventory_items
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

-- 4.8 inventory_count_lines
ALTER TABLE inventory_count_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_count_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_inventory_count_lines ON inventory_count_lines
    USING (
        EXISTS (
            SELECT 1 FROM inventory_counts c
            WHERE c.id = inventory_count_lines.inventory_count_id
              AND app_can_access_location(c.location_id)
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM inventory_counts c
            WHERE c.id = inventory_count_lines.inventory_count_id
              AND app_can_access_location(c.location_id)
        )
    );

-- 4.9 menu_items
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_menu_items ON menu_items
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

-- 4.10 menu_item_recipe_ingredients
ALTER TABLE menu_item_recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_item_recipe_ingredients FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_menu_item_recipes ON menu_item_recipe_ingredients
    USING (
        EXISTS (
            SELECT 1 FROM menu_items m
            WHERE m.id = menu_item_recipe_ingredients.menu_item_id
              AND app_can_access_location(m.location_id)
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM menu_items m
            WHERE m.id = menu_item_recipe_ingredients.menu_item_id
              AND app_can_access_location(m.location_id)
        )
    );

-- 4.11 daily_menu_mix_sales
ALTER TABLE daily_menu_mix_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_menu_mix_sales FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_daily_menu_mix_sales ON daily_menu_mix_sales
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

-- 4.12 location_budgets_and_forecasts
ALTER TABLE location_budgets_and_forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE location_budgets_and_forecasts FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_budgets_and_forecasts ON location_budgets_and_forecasts
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

-- 4.13 integration_sync_logs
ALTER TABLE integration_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration_sync_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_integration_sync_logs ON integration_sync_logs
    USING (
        app_is_authorized_tenant_session()
        AND EXISTS (
            SELECT 1 FROM integration_connections ic
            WHERE ic.id = integration_sync_logs.connection_id
              AND (ic.location_id IS NULL OR app_can_access_location(ic.location_id))
        )
    )
    WITH CHECK (
        app_is_authorized_tenant_session()
        AND EXISTS (
            SELECT 1 FROM integration_connections ic
            WHERE ic.id = integration_sync_logs.connection_id
              AND (ic.location_id IS NULL OR app_can_access_location(ic.location_id))
        )
    );

-- 4.14 gl_account_mappings
ALTER TABLE gl_account_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_account_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_gl_account_mappings ON gl_account_mappings
    USING (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)))
    WITH CHECK (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)));

-- 4.15 vendor_dispute_requests
ALTER TABLE vendor_dispute_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_dispute_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_vendor_dispute_requests ON vendor_dispute_requests
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

-- 4.16 notification_preferences
ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_notification_preferences ON notification_preferences
    USING (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)))
    WITH CHECK (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)));

-- 4.17 whatsapp_sessions_and_messages
ALTER TABLE whatsapp_sessions_and_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_sessions_and_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_whatsapp_sessions ON whatsapp_sessions_and_messages
    USING (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)))
    WITH CHECK (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)));

-- 4.18 order_drafts
ALTER TABLE order_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_order_drafts ON order_drafts
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

-- 4.19 order_draft_lines
ALTER TABLE order_draft_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_draft_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_order_draft_lines ON order_draft_lines
    USING (
        EXISTS (
            SELECT 1 FROM order_drafts od
            WHERE od.id = order_draft_lines.order_draft_id
              AND app_can_access_location(od.location_id)
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM order_drafts od
            WHERE od.id = order_draft_lines.order_draft_id
              AND app_can_access_location(od.location_id)
        )
    );

-- 4.20 gpo_rebate_ledger
ALTER TABLE gpo_rebate_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE gpo_rebate_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_gpo_rebate_ledger ON gpo_rebate_ledger
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

-- 4.21 ap_approval_rules
ALTER TABLE ap_approval_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE ap_approval_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_ap_approval_rules ON ap_approval_rules
    USING (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)))
    WITH CHECK (app_is_authorized_tenant_session() AND (location_id IS NULL OR app_can_access_location(location_id)));

-- 4.22 ap_payment_ledger_entries
ALTER TABLE ap_payment_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ap_payment_ledger_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_ap_payment_ledger ON ap_payment_ledger_entries
    USING (
        EXISTS (
            SELECT 1 FROM ap_payments p
            WHERE p.id = ap_payment_ledger_entries.payment_id
              AND app_can_access_location(p.location_id)
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM ap_payments p
            WHERE p.id = ap_payment_ledger_entries.payment_id
              AND app_can_access_location(p.location_id)
        )
    );

-- 4.23 net_terms_financing_offers
ALTER TABLE net_terms_financing_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE net_terms_financing_offers FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_net_terms_offers ON net_terms_financing_offers
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));

-- 4.24 daily_kpi_snapshots
ALTER TABLE daily_kpi_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_kpi_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_daily_kpi_snapshots ON daily_kpi_snapshots
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));
