-- ============================================================================
-- CashCall v2 — Per-Subscriber Silo Migration 0001 (PostgreSQL 16+)
-- 40 Tables + Indexes + Defense-in-Depth RLS + Closed Period & Audit Triggers.
-- Monetary unit: BIGINT millicents (1 USD = 100,000); Quantities: BIGINT micro-units.
-- ============================================================================

CREATE TABLE IF NOT EXISTS locations (
    id                                  TEXT PRIMARY KEY,
    code                                TEXT NOT NULL UNIQUE,
    name                                TEXT NOT NULL,
    legal_entity_name                   TEXT,
    timezone                            TEXT NOT NULL DEFAULT 'America/New_York',
    state_code                          CHAR(2) NOT NULL,
    address_line1                       TEXT,
    city                                TEXT,
    postal_code                         TEXT,
    operating_open_local                TIME NOT NULL DEFAULT '10:00:00',
    operating_close_local               TIME NOT NULL DEFAULT '23:00:00',
    sales_tax_bps                       INTEGER NOT NULL CHECK (sales_tax_bps BETWEEN 0 AND 2500),
    payroll_burden_bps                  INTEGER NOT NULL DEFAULT 1250 CHECK (payroll_burden_bps BETWEEN 0 AND 5000),
    prime_cost_target_bps               INTEGER NOT NULL DEFAULT 5800 CHECK (prime_cost_target_bps BETWEEN 2000 AND 9000),
    food_cost_mode                      TEXT NOT NULL DEFAULT 'FLASH_7D_SMOOTHED'
                                        CHECK (food_cost_mode IN ('FLASH_7D_SMOOTHED', 'KEY_ITEM_INVENTORY', 'AVT_RECIPES')),
    price_alert_threshold_bps           INTEGER NOT NULL DEFAULT 300,
    price_alert_min_impact_millicents   BIGINT NOT NULL DEFAULT 2500000,
    ocr_auto_post_min_confidence_bps    INTEGER NOT NULL DEFAULT 9700 CHECK (ocr_auto_post_min_confidence_bps BETWEEN 9500 AND 9999),
    qbo_class_id                        TEXT,
    qbo_department_id                   TEXT,
    is_active                           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS accounting_periods (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    period_start            DATE NOT NULL,
    period_end              DATE NOT NULL,
    status                  TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SOFT_CLOSED', 'LOCKED')),
    locked_by_user_id       TEXT,
    locked_at               TIMESTAMPTZ,
    ledger_sha256_checksum  CHAR(64),
    CHECK (period_end >= period_start),
    UNIQUE (location_id, period_start, period_end)
);

CREATE TABLE IF NOT EXISTS tenant_security_audit_log (
    id                      TEXT PRIMARY KEY,
    actor_user_id           TEXT NOT NULL,
    actor_role              TEXT NOT NULL,
    is_support_impersonation BOOLEAN NOT NULL DEFAULT FALSE,
    support_grant_id        TEXT,
    action                  TEXT NOT NULL,
    resource_type           TEXT NOT NULL,
    resource_id             TEXT,
    before_state            JSONB,
    after_state             JSONB,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tax_compliance_documents (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    tax_year                SMALLINT NOT NULL,
    document_type           TEXT NOT NULL CHECK (document_type IN ('SALES_TAX_RETURN', 'FORM_941', 'W2_SUMMARY', '1099_NEC', 'W9_VENDOR', 'CPA_WORKPAPER')),
    title                   TEXT NOT NULL,
    s3_object_key           TEXT NOT NULL,
    file_sha256             CHAR(64) NOT NULL,
    uploaded_by_user_id     TEXT NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendors (
    id                      TEXT PRIMARY KEY,
    name                    TEXT NOT NULL,
    normalized_name         TEXT NOT NULL UNIQUE,
    vendor_type             TEXT NOT NULL DEFAULT 'BROADLINE',
    rep_name                TEXT,
    rep_email               TEXT,
    rep_phone_e164          TEXT,
    ap_remit_email          TEXT,
    payment_terms_days      SMALLINT NOT NULL DEFAULT 7,
    accepts_virtual_card    BOOLEAN NOT NULL DEFAULT FALSE,
    w9_status               TEXT NOT NULL DEFAULT 'MISSING',
    is_1099_eligible        BOOLEAN NOT NULL DEFAULT FALSE,
    qbo_vendor_id           TEXT,
    xero_contact_id         TEXT,
    edi_trading_partner_id  TEXT,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendor_sku_mappings (
    id                      TEXT PRIMARY KEY,
    vendor_id               TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    vendor_sku              TEXT NOT NULL,
    vendor_description      TEXT NOT NULL,
    canonical_sku_id        TEXT NOT NULL,
    pack_spec_raw           TEXT NOT NULL,
    pack_count              INTEGER NOT NULL CHECK (pack_count > 0),
    unit_size_micro         BIGINT NOT NULL CHECK (unit_size_micro > 0),
    base_uom                TEXT NOT NULL,
    is_catch_weight         BOOLEAN NOT NULL DEFAULT FALSE,
    default_gl_bucket       TEXT NOT NULL,
    verified_by_human       BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (vendor_id, vendor_sku)
);

CREATE TABLE IF NOT EXISTS vendor_contract_prices (
    id                              TEXT PRIMARY KEY,
    location_id                     TEXT REFERENCES locations(id) ON DELETE CASCADE,
    vendor_id                       TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    canonical_sku_id                TEXT NOT NULL,
    contracted_unit_cost_millicents BIGINT NOT NULL CHECK (contracted_unit_cost_millicents > 0),
    base_uom                        TEXT NOT NULL,
    effective_from                  DATE NOT NULL,
    effective_to                    DATE,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoices (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    vendor_id                   TEXT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    invoice_number              TEXT NOT NULL,
    invoice_date                DATE NOT NULL,
    due_date                    DATE,
    ingestion_channel           TEXT NOT NULL,
    s3_object_key               TEXT NOT NULL,
    file_sha256                 CHAR(64) NOT NULL,
    status                      TEXT NOT NULL,
    food_subtotal_millicents    BIGINT NOT NULL DEFAULT 0,
    beverage_subtotal_millicents BIGINT NOT NULL DEFAULT 0,
    paper_subtotal_millicents   BIGINT NOT NULL DEFAULT 0,
    supplies_subtotal_millicents BIGINT NOT NULL DEFAULT 0,
    surcharges_millicents       BIGINT NOT NULL DEFAULT 0,
    discounts_millicents        BIGINT NOT NULL DEFAULT 0,
    tax_millicents              BIGINT NOT NULL DEFAULT 0,
    total_millicents            BIGINT NOT NULL,
    computed_lines_sum_millicents BIGINT NOT NULL DEFAULT 0,
    math_variance_millicents    BIGINT GENERATED ALWAYS AS (
        total_millicents - (computed_lines_sum_millicents + tax_millicents + surcharges_millicents - discounts_millicents)
    ) STORED,
    math_verified               BOOLEAN NOT NULL DEFAULT FALSE,
    ocr_confidence_bps          INTEGER NOT NULL DEFAULT 0,
    ocr_model_version           TEXT,
    ocr_token_cost_millicents   BIGINT NOT NULL DEFAULT 0,
    has_handwritten_short_marks BOOLEAN NOT NULL DEFAULT FALSE,
    qbo_bill_id                 TEXT,
    xero_invoice_id             TEXT,
    gl_sync_idempotency_key     TEXT UNIQUE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (vendor_id, invoice_number, invoice_date, total_millicents)
);

CREATE TABLE IF NOT EXISTS invoice_lines (
    id                              TEXT PRIMARY KEY,
    invoice_id                      TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    line_number                     INTEGER NOT NULL,
    vendor_sku                      TEXT,
    raw_description                 TEXT NOT NULL,
    canonical_sku_id                TEXT,
    gl_bucket                       TEXT NOT NULL,
    gl_account_id                   TEXT,
    quantity_micro                  BIGINT NOT NULL,
    catch_weight_micro              BIGINT,
    pack_spec_raw                   TEXT,
    pack_parse_status               TEXT NOT NULL DEFAULT 'PARSED',
    pack_base_uom                   TEXT NOT NULL,
    normalized_base_qty_micro       BIGINT,
    unit_price_millicents           BIGINT NOT NULL,
    normalized_unit_cost_millicents BIGINT,
    allocated_freight_millicents    BIGINT NOT NULL DEFAULT 0,
    extended_millicents             BIGINT NOT NULL,
    line_tax_flag                   BOOLEAN NOT NULL DEFAULT FALSE,
    line_confidence_bps             INTEGER NOT NULL DEFAULT 10000,
    shorted_qty_micro               BIGINT NOT NULL DEFAULT 0,
    bounding_box_json               JSONB,
    UNIQUE (invoice_id, line_number)
);

CREATE TABLE IF NOT EXISTS short_pay_claims (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    invoice_id                  TEXT NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    invoice_line_id             TEXT REFERENCES invoice_lines(id) ON DELETE SET NULL,
    vendor_id                   TEXT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    claim_reason                TEXT NOT NULL,
    claimed_amount_millicents   BIGINT NOT NULL CHECK (claimed_amount_millicents > 0),
    evidence_s3_key             TEXT,
    status                      TEXT NOT NULL DEFAULT 'SHORT_REPORTED',
    credit_memo_invoice_id      TEXT REFERENCES invoices(id),
    credit_amount_millicents    BIGINT NOT NULL DEFAULT 0,
    last_nudged_at              TIMESTAMPTZ,
    nudge_count                 SMALLINT NOT NULL DEFAULT 0,
    next_nudge_at               TIMESTAMPTZ,
    qbo_vendor_credit_id        TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoice_audit_events (
    id                      TEXT PRIMARY KEY,
    invoice_id              TEXT NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    actor_type              TEXT NOT NULL,
    actor_id                TEXT NOT NULL,
    event_type              TEXT NOT NULL,
    previous_status         TEXT,
    new_status              TEXT,
    diff_json               JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS daily_sales_ledgers (
    id                              TEXT PRIMARY KEY,
    location_id                     TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    business_date                   DATE NOT NULL,
    gross_pos_millicents            BIGINT NOT NULL DEFAULT 0,
    discounts_millicents            BIGINT NOT NULL DEFAULT 0,
    comps_millicents                BIGINT NOT NULL DEFAULT 0,
    refunds_millicents              BIGINT NOT NULL DEFAULT 0,
    voids_millicents                BIGINT NOT NULL DEFAULT 0,
    sales_tax_millicents            BIGINT NOT NULL DEFAULT 0,
    tips_liability_millicents       BIGINT NOT NULL DEFAULT 0,
    gift_card_loads_millicents      BIGINT NOT NULL DEFAULT 0,
    gift_card_redemptions_millicents BIGINT NOT NULL DEFAULT 0,
    cash_tender_millicents          BIGINT NOT NULL DEFAULT 0,
    card_tender_millicents          BIGINT NOT NULL DEFAULT 0,
    other_tender_millicents         BIGINT NOT NULL DEFAULT 0,
    catering_net_millicents         BIGINT NOT NULL DEFAULT 0,
    delivery_gross_millicents       BIGINT NOT NULL DEFAULT 0,
    delivery_comm_millicents        BIGINT NOT NULL DEFAULT 0,
    delivery_promo_millicents       BIGINT NOT NULL DEFAULT 0,
    delivery_adjustments_millicents BIGINT NOT NULL DEFAULT 0,
    true_net_sales_millicents       BIGINT GENERATED ALWAYS AS (
        (gross_pos_millicents - discounts_millicents - comps_millicents - refunds_millicents)
        + catering_net_millicents
        + (delivery_gross_millicents - delivery_comm_millicents - delivery_promo_millicents - delivery_adjustments_millicents)
    ) STORED,
    source_system                   TEXT NOT NULL,
    qbo_journal_entry_id            TEXT,
    xero_manual_journal_id          TEXT,
    gl_sync_idempotency_key         TEXT UNIQUE,
    is_locked                       BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, business_date)
);

CREATE TABLE IF NOT EXISTS delivery_channel_daily_sales (
    id                      TEXT PRIMARY KEY,
    daily_sales_ledger_id   TEXT NOT NULL REFERENCES daily_sales_ledgers(id) ON DELETE CASCADE,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    business_date           DATE NOT NULL,
    channel                 TEXT NOT NULL CHECK (channel IN ('UBER_EATS', 'DOORDASH', 'GRUBHUB', 'EZCATER', 'OTHER_3PD')),
    gross_millicents        BIGINT NOT NULL DEFAULT 0,
    commission_millicents   BIGINT NOT NULL DEFAULT 0,
    promo_millicents        BIGINT NOT NULL DEFAULT 0,
    adjustment_millicents   BIGINT NOT NULL DEFAULT 0,
    net_payout_millicents   BIGINT GENERATED ALWAYS AS (gross_millicents - commission_millicents - promo_millicents - adjustment_millicents) STORED,
    UNIQUE (location_id, business_date, channel)
);

CREATE TABLE IF NOT EXISTS inventory_items (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    canonical_sku_id        TEXT NOT NULL,
    display_name            TEXT NOT NULL,
    count_uom               TEXT NOT NULL,
    conversion_to_base_micro BIGINT NOT NULL DEFAULT 1000000,
    par_level_micro         BIGINT,
    is_key_item             BOOLEAN NOT NULL DEFAULT TRUE,
    storage_zone            TEXT,
    sort_order              INTEGER NOT NULL DEFAULT 0,
    UNIQUE (location_id, canonical_sku_id)
);

CREATE TABLE IF NOT EXISTS inventory_counts (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    count_date              DATE NOT NULL,
    count_scope             TEXT NOT NULL DEFAULT 'KEY_ITEMS',
    status                  TEXT NOT NULL DEFAULT 'DRAFT',
    total_valuation_millicents BIGINT NOT NULL DEFAULT 0,
    counted_by_user_id      TEXT NOT NULL,
    finalized_at            TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, count_date, count_scope)
);

CREATE TABLE IF NOT EXISTS inventory_count_lines (
    id                      TEXT PRIMARY KEY,
    inventory_count_id      TEXT NOT NULL REFERENCES inventory_counts(id) ON DELETE CASCADE,
    inventory_item_id       TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    counted_qty_micro       BIGINT NOT NULL CHECK (counted_qty_micro >= 0),
    unit_cost_millicents    BIGINT NOT NULL CHECK (unit_cost_millicents >= 0),
    extended_millicents     BIGINT NOT NULL CHECK (extended_millicents >= 0),
    UNIQUE (inventory_count_id, inventory_item_id)
);

CREATE TABLE IF NOT EXISTS menu_items (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    pos_item_id             TEXT NOT NULL,
    name                    TEXT NOT NULL,
    category                TEXT,
    menu_price_millicents   BIGINT NOT NULL DEFAULT 0,
    UNIQUE (location_id, pos_item_id)
);

CREATE TABLE IF NOT EXISTS menu_item_recipe_ingredients (
    id                      TEXT PRIMARY KEY,
    menu_item_id            TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    canonical_sku_id        TEXT NOT NULL,
    portion_base_qty_micro  BIGINT NOT NULL CHECK (portion_base_qty_micro > 0),
    yield_loss_bps          INTEGER NOT NULL DEFAULT 0,
    UNIQUE (menu_item_id, canonical_sku_id)
);

CREATE TABLE IF NOT EXISTS daily_menu_mix_sales (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    business_date           DATE NOT NULL,
    menu_item_id            TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
    units_sold              INTEGER NOT NULL DEFAULT 0,
    net_sales_millicents    BIGINT NOT NULL DEFAULT 0,
    UNIQUE (location_id, business_date, menu_item_id)
);

CREATE TABLE IF NOT EXISTS employees (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    external_payroll_id         TEXT,
    external_pos_employee_id    TEXT,
    full_name                   TEXT NOT NULL,
    department                  TEXT NOT NULL,
    pay_type                    TEXT NOT NULL,
    hourly_rate_millicents      BIGINT,
    annual_salary_millicents    BIGINT,
    is_tipped                   BOOLEAN NOT NULL DEFAULT FALSE,
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS labor_time_punches (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    employee_id                 TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    business_date               DATE NOT NULL,
    job_code                    TEXT NOT NULL,
    clock_in_at                 TIMESTAMPTZ NOT NULL,
    clock_out_at                TIMESTAMPTZ,
    regular_minutes             INTEGER NOT NULL DEFAULT 0,
    overtime_minutes            INTEGER NOT NULL DEFAULT 0,
    double_time_minutes         INTEGER NOT NULL DEFAULT 0,
    scheduled_minutes           INTEGER,
    regular_wages_millicents    BIGINT NOT NULL DEFAULT 0,
    overtime_wages_millicents   BIGINT NOT NULL DEFAULT 0,
    declared_tips_millicents    BIGINT NOT NULL DEFAULT 0,
    external_punch_id           TEXT,
    UNIQUE (location_id, external_punch_id)
);

CREATE TABLE IF NOT EXISTS daily_labor_ledgers (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    business_date               DATE NOT NULL,
    hourly_regular_millicents   BIGINT NOT NULL DEFAULT 0,
    hourly_overtime_millicents  BIGINT NOT NULL DEFAULT 0,
    salaried_prorated_millicents BIGINT NOT NULL DEFAULT 0,
    gross_wages_millicents      BIGINT GENERATED ALWAYS AS (
        hourly_regular_millicents + hourly_overtime_millicents + salaried_prorated_millicents
    ) STORED,
    employer_burden_bps         INTEGER NOT NULL,
    employer_burden_millicents  BIGINT NOT NULL DEFAULT 0,
    fully_burdened_labor_millicents BIGINT GENERATED ALWAYS AS (
        hourly_regular_millicents + hourly_overtime_millicents + salaried_prorated_millicents + employer_burden_millicents
    ) STORED,
    pass_through_tips_millicents BIGINT NOT NULL DEFAULT 0,
    total_hours_micro           BIGINT NOT NULL DEFAULT 0,
    source_system               TEXT NOT NULL,
    UNIQUE (location_id, business_date)
);

CREATE TABLE IF NOT EXISTS payroll_run_reconciliations (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    pay_period_start            DATE NOT NULL,
    pay_period_end              DATE NOT NULL,
    pay_date                    DATE NOT NULL,
    provider                    TEXT NOT NULL,
    gross_wages_millicents      BIGINT NOT NULL,
    employer_taxes_millicents   BIGINT NOT NULL,
    employer_benefits_millicents BIGINT NOT NULL DEFAULT 0,
    external_run_id             TEXT,
    qbo_journal_entry_id        TEXT,
    UNIQUE (location_id, provider, pay_period_start, pay_period_end)
);

CREATE TABLE IF NOT EXISTS overhead_entries (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    period_month            DATE NOT NULL,
    category                TEXT NOT NULL,
    description             TEXT,
    amount_millicents       BIGINT NOT NULL,
    prorate_daily           BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS safe_cash_ledgers (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    business_date           DATE NOT NULL,
    opening_safe_millicents BIGINT NOT NULL,
    cash_sales_in_millicents BIGINT NOT NULL DEFAULT 0,
    paid_outs_millicents    BIGINT NOT NULL DEFAULT 0,
    bank_deposit_millicents BIGINT NOT NULL DEFAULT 0,
    closing_safe_millicents BIGINT NOT NULL,
    variance_millicents     BIGINT GENERATED ALWAYS AS (
        closing_safe_millicents - (opening_safe_millicents + cash_sales_in_millicents - paid_outs_millicents - bank_deposit_millicents)
    ) STORED,
    notes                   TEXT,
    UNIQUE (location_id, business_date)
);

CREATE TABLE IF NOT EXISTS location_budgets_and_forecasts (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    target_date                 DATE NOT NULL,
    record_type                 TEXT NOT NULL,
    projected_net_sales_millicents BIGINT NOT NULL,
    projected_food_millicents   BIGINT NOT NULL,
    projected_labor_millicents  BIGINT NOT NULL,
    projected_overhead_millicents BIGINT NOT NULL DEFAULT 0,
    model_version               TEXT NOT NULL DEFAULT '8WK_SAME_WEEKDAY_WEIGHTED',
    holiday_flag                TEXT,
    generated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (location_id, target_date, record_type)
);

CREATE TABLE IF NOT EXISTS integration_connections (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT REFERENCES locations(id) ON DELETE CASCADE,
    category                    TEXT NOT NULL,
    provider                    TEXT NOT NULL,
    external_account_id         TEXT,
    encrypted_credentials       BYTEA NOT NULL,
    credentials_iv              BYTEA NOT NULL,
    credentials_auth_tag        BYTEA NOT NULL,
    dek_version                 INTEGER NOT NULL DEFAULT 1,
    scopes                      TEXT[],
    status                      TEXT NOT NULL DEFAULT 'CONNECTED',
    last_synced_at              TIMESTAMPTZ,
    last_error                  TEXT,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS integration_sync_logs (
    id                      TEXT PRIMARY KEY,
    connection_id           TEXT NOT NULL REFERENCES integration_connections(id) ON DELETE CASCADE,
    sync_mode               TEXT NOT NULL,
    started_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at            TIMESTAMPTZ,
    status                  TEXT NOT NULL,
    records_ingested        INTEGER NOT NULL DEFAULT 0,
    error_message           TEXT
);

CREATE TABLE IF NOT EXISTS gl_account_mappings (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT REFERENCES locations(id) ON DELETE CASCADE,
    internal_bucket         TEXT NOT NULL,
    provider                TEXT NOT NULL,
    external_account_id     TEXT NOT NULL,
    external_account_name   TEXT NOT NULL,
    UNIQUE (location_id, provider, internal_bucket)
);

CREATE TABLE IF NOT EXISTS price_spike_alerts (
    id                              TEXT PRIMARY KEY,
    location_id                     TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    invoice_id                      TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    invoice_line_id                 TEXT NOT NULL REFERENCES invoice_lines(id) ON DELETE CASCADE,
    vendor_id                       TEXT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    canonical_sku_id                TEXT NOT NULL,
    alert_type                      TEXT NOT NULL,
    current_unit_cost_millicents    BIGINT NOT NULL,
    baseline_unit_cost_millicents   BIGINT NOT NULL,
    peer_p50_unit_cost_millicents   BIGINT,
    variance_bps                    INTEGER NOT NULL,
    est_weekly_impact_millicents    BIGINT NOT NULL,
    inflation_classification        TEXT NOT NULL DEFAULT 'UNKNOWN',
    status                          TEXT NOT NULL DEFAULT 'OPEN',
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendor_dispute_requests (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    price_spike_alert_id    TEXT REFERENCES price_spike_alerts(id) ON DELETE SET NULL,
    short_pay_claim_id      TEXT REFERENCES short_pay_claims(id) ON DELETE SET NULL,
    vendor_id               TEXT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    recipient_email         TEXT NOT NULL,
    cc_emails               TEXT[] NOT NULL DEFAULT '{}',
    subject                 TEXT NOT NULL,
    body_markdown           TEXT NOT NULL,
    cropped_invoice_s3_key  TEXT,
    triggered_via           TEXT NOT NULL,
    resend_message_id       TEXT,
    sent_at                 TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_preferences (
    id                      TEXT PRIMARY KEY,
    user_id                 TEXT NOT NULL,
    location_id             TEXT REFERENCES locations(id) ON DELETE CASCADE,
    whatsapp_enabled        BOOLEAN NOT NULL DEFAULT TRUE,
    whatsapp_phone_e164     TEXT,
    sms_fallback_enabled    BOOLEAN NOT NULL DEFAULT TRUE,
    email_enabled           BOOLEAN NOT NULL DEFAULT TRUE,
    daily_brief_local_time  TIME NOT NULL DEFAULT '07:00:00',
    alert_on_price_spike    BOOLEAN NOT NULL DEFAULT TRUE,
    alert_on_overtime       BOOLEAN NOT NULL DEFAULT TRUE,
    alert_on_ap_approval    BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (user_id, location_id)
);

CREATE TABLE IF NOT EXISTS whatsapp_sessions_and_messages (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT REFERENCES locations(id) ON DELETE SET NULL,
    user_id                 TEXT,
    phone_e164              TEXT NOT NULL,
    direction               TEXT NOT NULL,
    twilio_message_sid      TEXT UNIQUE,
    body_text               TEXT NOT NULL,
    action_bindings_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    expires_at              TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_drafts (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    vendor_id               TEXT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    status                  TEXT NOT NULL DEFAULT 'DRAFT',
    expected_delivery_date  DATE,
    est_total_millicents    BIGINT NOT NULL DEFAULT 0,
    created_by_user_id      TEXT NOT NULL,
    sent_at                 TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_draft_lines (
    id                              TEXT PRIMARY KEY,
    order_draft_id                  TEXT NOT NULL REFERENCES order_drafts(id) ON DELETE CASCADE,
    canonical_sku_id                TEXT NOT NULL,
    vendor_sku                      TEXT,
    suggested_qty_micro             BIGINT,
    ordered_qty_micro               BIGINT NOT NULL CHECK (ordered_qty_micro > 0),
    quoted_unit_cost_millicents     BIGINT NOT NULL,
    cheapest_alt_vendor_id          TEXT REFERENCES vendors(id),
    cheapest_alt_unit_millicents    BIGINT
);

CREATE TABLE IF NOT EXISTS gpo_rebate_ledger (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    partner_provider        TEXT NOT NULL DEFAULT 'DINING_ALLIANCE',
    enrollment_id           TEXT NOT NULL,
    period_quarter          TEXT NOT NULL,
    eligible_spend_millicents BIGINT NOT NULL DEFAULT 0,
    operator_rebate_millicents BIGINT NOT NULL DEFAULT 0,
    status                  TEXT NOT NULL,
    paid_at                 TIMESTAMPTZ,
    UNIQUE (location_id, partner_provider, period_quarter)
);

CREATE TABLE IF NOT EXISTS ap_approval_rules (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT REFERENCES locations(id) ON DELETE CASCADE,
    min_amount_millicents       BIGINT NOT NULL DEFAULT 250000000,
    required_approver_role      TEXT NOT NULL DEFAULT 'OWNER',
    require_dual_control        BOOLEAN NOT NULL DEFAULT TRUE,
    allow_whatsapp_approval     BOOLEAN NOT NULL DEFAULT TRUE,
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS ap_payments (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    vendor_id                   TEXT NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
    invoice_id                  TEXT NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    rail                        TEXT NOT NULL CHECK (rail IN ('ACH_FREE', 'VIRTUAL_CARD', 'PHYSICAL_CHECK', 'RTP_FEDNOW', 'NET_TERMS_PARTNER')),
    gross_invoice_millicents    BIGINT NOT NULL,
    credit_applied_millicents   BIGINT NOT NULL DEFAULT 0,
    net_payment_millicents      BIGINT GENERATED ALWAYS AS (gross_invoice_millicents - credit_applied_millicents) STORED,
    operator_fee_millicents     BIGINT NOT NULL DEFAULT 0,
    plaid_balance_verified_at   TIMESTAMPTZ,
    approved_by_user_id         TEXT,
    approved_at                 TIMESTAMPTZ,
    second_approver_user_id     TEXT,
    second_approved_at          TIMESTAMPTZ,
    provider_transfer_id        TEXT UNIQUE,
    qbo_bill_payment_id         TEXT,
    status                      TEXT NOT NULL CHECK (status IN ('PENDING_APPROVAL', 'SCHEDULED', 'SUBMITTED', 'SETTLED', 'NSF_RETURNED', 'FAILED', 'CANCELLED')),
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ap_payment_ledger_entries (
    id                      TEXT PRIMARY KEY,
    payment_id              TEXT NOT NULL REFERENCES ap_payments(id) ON DELETE RESTRICT,
    entry_group_id          TEXT NOT NULL,
    account_code            TEXT NOT NULL,
    debit_millicents        BIGINT NOT NULL DEFAULT 0 CHECK (debit_millicents >= 0),
    credit_millicents       BIGINT NOT NULL DEFAULT 0 CHECK (credit_millicents >= 0),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((debit_millicents > 0 AND credit_millicents = 0) OR (credit_millicents > 0 AND debit_millicents = 0))
);

CREATE TABLE IF NOT EXISTS net_terms_financing_offers (
    id                          TEXT PRIMARY KEY,
    location_id                 TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    invoice_id                  TEXT NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    partner_provider            TEXT NOT NULL,
    principal_millicents        BIGINT NOT NULL,
    flat_fee_bps                INTEGER NOT NULL CHECK (flat_fee_bps BETWEEN 50 AND 500),
    extension_days              SMALLINT NOT NULL CHECK (extension_days IN (30, 45, 60)),
    tenant_data_consent_at      TIMESTAMPTZ NOT NULL,
    status                      TEXT NOT NULL,
    partner_loan_id             TEXT UNIQUE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- High-Frequency Performance Indexes (100% Parity with Target Architecture)
CREATE INDEX IF NOT EXISTS idx_invoices_loc_date_status ON invoices(location_id, invoice_date DESC, status);
CREATE INDEX IF NOT EXISTS idx_invoices_sha256 ON invoices(file_sha256);
CREATE INDEX IF NOT EXISTS idx_invoice_lines_canonical ON invoice_lines(canonical_sku_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_daily_sales_loc_date ON daily_sales_ledgers(location_id, business_date DESC);
CREATE INDEX IF NOT EXISTS idx_daily_labor_loc_date ON daily_labor_ledgers(location_id, business_date DESC);
CREATE INDEX IF NOT EXISTS idx_punches_emp_date ON labor_time_punches(employee_id, business_date DESC);
CREATE INDEX IF NOT EXISTS idx_price_alerts_open ON price_spike_alerts(location_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_short_pay_nudge ON short_pay_claims(status, next_nudge_at) WHERE status = 'CREDIT_REQUESTED';
CREATE INDEX IF NOT EXISTS idx_whatsapp_phone_time ON whatsapp_sessions_and_messages(phone_e164, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_ledger_group ON ap_payment_ledger_entries(entry_group_id);

-- Defense-in-Depth Intra-Tenant RLS Policies (All 7 Location-Scoped Core Tables)
ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_sales_ledgers ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_labor_ledgers ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_spike_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ap_payments ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION app_can_access_location(target_loc TEXT) RETURNS BOOLEAN AS $$
BEGIN
    IF current_setting('app.role', true) IN ('OWNER', 'CPA_ADVISOR', 'MULTI_UNIT_DIRECTOR', 'SYSTEM_WORKER') THEN
        RETURN TRUE;
    END IF;
    RETURN target_loc = ANY(string_to_array(COALESCE(current_setting('app.allowed_locations', true), ''), ','));
END;
$$ LANGUAGE plpgsql STABLE;

CREATE POLICY rls_loc_locations ON locations USING (app_can_access_location(id)) WITH CHECK (app_can_access_location(id));
CREATE POLICY rls_loc_invoices ON invoices USING (app_can_access_location(location_id)) WITH CHECK (app_can_access_location(location_id));
CREATE POLICY rls_loc_daily_sales ON daily_sales_ledgers USING (app_can_access_location(location_id)) WITH CHECK (app_can_access_location(location_id));
CREATE POLICY rls_loc_daily_labor ON daily_labor_ledgers USING (app_can_access_location(location_id)) WITH CHECK (app_can_access_location(location_id));
CREATE POLICY rls_loc_inventory_counts ON inventory_counts USING (app_can_access_location(location_id)) WITH CHECK (app_can_access_location(location_id));
CREATE POLICY rls_loc_price_alerts ON price_spike_alerts USING (app_can_access_location(location_id)) WITH CHECK (app_can_access_location(location_id));
CREATE POLICY rls_loc_ap_payments ON ap_payments USING (app_can_access_location(location_id)) WITH CHECK (app_can_access_location(location_id));

-- Closed Accounting Period Guard & Audit Immutability Triggers
CREATE OR REPLACE FUNCTION enforce_open_accounting_period() RETURNS TRIGGER AS $$
DECLARE
    v_loc TEXT;
    v_date DATE;
BEGIN
    v_loc  := COALESCE(NEW.location_id, OLD.location_id);
    v_date := COALESCE(NEW.business_date, OLD.business_date);
    IF EXISTS (
        SELECT 1 FROM accounting_periods
        WHERE location_id = v_loc AND status = 'LOCKED'
          AND v_date BETWEEN period_start AND period_end
    ) THEN
        RAISE EXCEPTION 'ACCOUNTING_PERIOD_LOCKED: Cannot modify locked period (% / %)', v_loc, v_date;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_lock_daily_sales BEFORE INSERT OR UPDATE OR DELETE ON daily_sales_ledgers FOR EACH ROW EXECUTE FUNCTION enforce_open_accounting_period();
CREATE TRIGGER trg_lock_daily_labor BEFORE INSERT OR UPDATE OR DELETE ON daily_labor_ledgers FOR EACH ROW EXECUTE FUNCTION enforce_open_accounting_period();

CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'AUDIT_LOG_IMMUTABLE: UPDATE and DELETE are prohibited on audit tables';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_invoice_audit BEFORE UPDATE OR DELETE ON invoice_audit_events FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER trg_immutable_security_audit BEFORE UPDATE OR DELETE ON tenant_security_audit_log FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
