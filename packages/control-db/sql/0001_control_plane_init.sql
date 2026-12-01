-- ============================================================================
-- CashCall v2 — Control Plane Migration 0001 (PostgreSQL 16+)
-- 15 Tables. Strictly metadata, auth, MFA, wrapped DEKs, billing, HITL pointers,
-- fleet migrations, usage metering, and k>=5 regional commodity benchmarks.
-- Contains ZERO customer P&L, POS, payroll, or invoice line-item rows.
-- ============================================================================

CREATE TABLE IF NOT EXISTS tenants (
    id                      TEXT PRIMARY KEY,
    slug                    TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
    legal_name              TEXT NOT NULL,
    display_name            TEXT NOT NULL,
    isolation_tier          TEXT NOT NULL DEFAULT 'SILO_SERVERLESS'
                            CHECK (isolation_tier IN ('SILO_SERVERLESS', 'DEDICATED_CELL')),
    status                  TEXT NOT NULL DEFAULT 'PROVISIONING'
                            CHECK (status IN ('PROVISIONING', 'TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'OFFBOARDING', 'SHREDDED')),
    region_code             TEXT NOT NULL,
    inbound_email_token     TEXT NOT NULL UNIQUE,
    s3_bucket_name          TEXT NOT NULL DEFAULT 'cashcall-vault-prod',
    s3_prefix               TEXT NOT NULL UNIQUE,
    is_cpa_partner_firm     BOOLEAN NOT NULL DEFAULT FALSE,
    managing_cpa_tenant_id  TEXT REFERENCES tenants(id),
    offboard_grace_ends_at  TIMESTAMPTZ,
    shredded_at             TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenant_databases (
    tenant_id               TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
    neon_project_id         TEXT NOT NULL UNIQUE,
    neon_branch_id          TEXT NOT NULL,
    neon_region             TEXT NOT NULL DEFAULT 'aws-us-east-1',
    encrypted_conn_url      BYTEA NOT NULL,
    conn_url_iv             BYTEA NOT NULL,
    conn_url_auth_tag       BYTEA NOT NULL,
    wrapped_dek             BYTEA NOT NULL,
    kms_key_arn             TEXT NOT NULL,
    dek_version             INTEGER NOT NULL DEFAULT 1,
    schema_version          INTEGER NOT NULL DEFAULT 0,
    migration_ring          SMALLINT NOT NULL DEFAULT 2 CHECK (migration_ring IN (0, 1, 2, 3)),
    suspend_timeout_seconds INTEGER NOT NULL DEFAULT 300,
    last_migrated_at        TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
    tenant_id               TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT,
    stripe_customer_id      TEXT UNIQUE,
    stripe_subscription_id  TEXT UNIQUE,
    plan_code               TEXT NOT NULL CHECK (plan_code IN (
                                'TRIAL_30D', 'CORE_149_ANNUAL', 'CORE_169_M2M',
                                'PRO_219_ANNUAL', 'PRO_249_M2M',
                                'CPA_119_ANNUAL', 'CPA_139_M2M', 'INTERNAL_CANARY'
                            )),
    billing_interval        TEXT NOT NULL DEFAULT 'ANNUAL' CHECK (billing_interval IN ('MONTHLY', 'ANNUAL')),
    licensed_locations      INTEGER NOT NULL DEFAULT 1 CHECK (licensed_locations >= 1),
    onboarding_fee_waived   BOOLEAN NOT NULL DEFAULT FALSE,
    ocr_monthly_cap_per_loc INTEGER NOT NULL DEFAULT 500,
    trial_ends_at           TIMESTAMPTZ,
    current_period_start    TIMESTAMPTZ,
    current_period_end      TIMESTAMPTZ,
    cancel_at_period_end    BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
    id                      TEXT PRIMARY KEY,
    email                   TEXT NOT NULL UNIQUE,
    email_verified_at       TIMESTAMPTZ,
    password_hash           TEXT NOT NULL,
    full_name               TEXT NOT NULL,
    phone_e164              TEXT,
    is_super_admin          BOOLEAN NOT NULL DEFAULT FALSE,
    mfa_required            BOOLEAN NOT NULL DEFAULT FALSE,
    mfa_enrolled_at         TIMESTAMPTZ,
    password_rotated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status                  TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'LOCKED', 'DISABLED')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_mfa_factors (
    id                      TEXT PRIMARY KEY,
    user_id                 TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    factor_type             TEXT NOT NULL CHECK (factor_type IN ('TOTP', 'WEBAUTHN_PASSKEY', 'RECOVERY_CODE_SET')),
    encrypted_secret        BYTEA NOT NULL,
    secret_iv               BYTEA NOT NULL,
    secret_auth_tag         BYTEA NOT NULL,
    credential_id           TEXT UNIQUE,
    friendly_name           TEXT NOT NULL,
    verified_at             TIMESTAMPTZ,
    last_used_at            TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenant_memberships (
    id                      TEXT PRIMARY KEY,
    tenant_id               TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id                 TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role                    TEXT NOT NULL CHECK (role IN ('OWNER', 'CPA_ADVISOR', 'MULTI_UNIT_DIRECTOR', 'GM', 'CHEF', 'AP_CLERK', 'VIEWER')),
    allowed_location_ids    TEXT[] NOT NULL DEFAULT '{}',
    status                  TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('INVITED', 'ACTIVE', 'REVOKED')),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS auth_sessions (
    id                      TEXT PRIMARY KEY,
    user_id                 TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id               TEXT REFERENCES tenants(id) ON DELETE CASCADE,
    bound_host              TEXT NOT NULL,
    token_sha256            CHAR(64) NOT NULL UNIQUE,
    mfa_verified            BOOLEAN NOT NULL DEFAULT FALSE,
    ip_address              INET,
    user_agent              TEXT,
    expires_at              TIMESTAMPTZ NOT NULL,
    revoked_at              TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invite_tokens (
    id                      TEXT PRIMARY KEY,
    tenant_id               TEXT REFERENCES tenants(id) ON DELETE CASCADE,
    email                   TEXT NOT NULL,
    intended_role           TEXT NOT NULL,
    allowed_location_ids    TEXT[] NOT NULL DEFAULT '{}',
    token_sha256            CHAR(64) NOT NULL UNIQUE,
    single_use              BOOLEAN NOT NULL DEFAULT TRUE,
    created_by_user_id      TEXT NOT NULL REFERENCES users(id),
    expires_at              TIMESTAMPTZ NOT NULL,
    consumed_at             TIMESTAMPTZ,
    consumed_by_user_id     TEXT REFERENCES users(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_access_grants (
    id                      TEXT PRIMARY KEY,
    tenant_id               TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    granted_by_user_id      TEXT NOT NULL REFERENCES users(id),
    granted_to_admin_id     TEXT REFERENCES users(id),
    scope                   TEXT NOT NULL DEFAULT 'READ_ONLY' CHECK (scope IN ('READ_ONLY', 'HITL_INVOICE_ASSIST')),
    reason                  TEXT NOT NULL,
    expires_at              TIMESTAMPTZ NOT NULL,
    revoked_at              TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (expires_at <= created_at + INTERVAL '2 hours')
);

CREATE TABLE IF NOT EXISTS canonical_skus (
    id                      TEXT PRIMARY KEY,
    name                    TEXT NOT NULL UNIQUE,
    category                TEXT NOT NULL CHECK (category IN (
                                'PROTEIN', 'PRODUCE', 'DAIRY', 'DRY_GOODS', 'SPICES_OIL',
                                'BEVERAGE_NA', 'ALCOHOL', 'PAPER_PACKAGING', 'CHEMICAL_SUPPLIES', 'VENDOR_SURCHARGE'
                            )),
    default_gl_bucket       TEXT NOT NULL CHECK (default_gl_bucket IN (
                                'FOOD_COGS', 'BEVERAGE_COGS', 'PAPER_PACKAGING', 'SURCHARGE_FEE', 'SUPPLIES'
                            )),
    base_uom                TEXT NOT NULL CHECK (base_uom IN ('LB', 'OZ', 'GAL', 'FL_OZ', 'EA')),
    is_key_inventory_item   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS regional_commodity_benchmarks (
    region_code             TEXT NOT NULL,
    canonical_sku_id        TEXT NOT NULL REFERENCES canonical_skus(id),
    week_start              DATE NOT NULL,
    base_uom                TEXT NOT NULL,
    contributing_tenants    INTEGER NOT NULL CHECK (contributing_tenants >= 5),
    p25_unit_millicents     BIGINT NOT NULL CHECK (p25_unit_millicents > 0),
    p50_unit_millicents     BIGINT NOT NULL CHECK (p50_unit_millicents >= p25_unit_millicents),
    p75_unit_millicents     BIGINT NOT NULL CHECK (p75_unit_millicents >= p50_unit_millicents),
    computed_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (region_code, canonical_sku_id, week_start)
);

CREATE TABLE IF NOT EXISTS hitl_review_queue (
    id                      TEXT PRIMARY KEY,
    tenant_id               TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    tenant_invoice_id       TEXT NOT NULL,
    failure_reasons         TEXT[] NOT NULL,
    ocr_confidence_bps      INTEGER NOT NULL,
    priority                SMALLINT NOT NULL DEFAULT 5,
    status                  TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLAIMED', 'RESOLVED', 'ESCALATED_TO_TENANT')),
    assigned_reviewer_id    TEXT REFERENCES users(id),
    sla_due_at              TIMESTAMPTZ NOT NULL,
    resolved_at             TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, tenant_invoice_id)
);

CREATE TABLE IF NOT EXISTS fleet_migration_runs (
    id                      TEXT PRIMARY KEY,
    target_schema_version   INTEGER NOT NULL,
    ring                    SMALLINT NOT NULL CHECK (ring IN (0, 1, 2, 3)),
    tenant_id               TEXT NOT NULL REFERENCES tenants(id),
    pre_migration_branch_id TEXT NOT NULL,
    status                  TEXT NOT NULL CHECK (status IN ('RUNNING', 'SUCCEEDED', 'ROLLED_BACK', 'FAILED')),
    invariant_check_passed  BOOLEAN,
    error_detail            TEXT,
    started_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at            TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS control_audit_events (
    id                      TEXT PRIMARY KEY,
    tenant_id               TEXT REFERENCES tenants(id),
    actor_user_id           TEXT REFERENCES users(id),
    event_type              TEXT NOT NULL,
    severity                TEXT NOT NULL CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
    ip_address              INET,
    metadata_json           JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenant_monthly_usage (
    tenant_id               TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    usage_month             DATE NOT NULL,
    ocr_invoices_processed  INTEGER NOT NULL DEFAULT 0,
    edi_invoices_processed  INTEGER NOT NULL DEFAULT 0,
    llm_tokens_cost_millicents BIGINT NOT NULL DEFAULT 0,
    whatsapp_messages_sent  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (tenant_id, usage_month)
);

CREATE INDEX IF NOT EXISTS idx_memberships_user ON tenant_memberships(user_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS idx_sessions_user_active ON auth_sessions(user_id, bound_host) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_invites_email_open ON invite_tokens(email) WHERE consumed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hitl_open_sla ON hitl_review_queue(status, priority, sla_due_at) WHERE status IN ('OPEN', 'CLAIMED');
CREATE INDEX IF NOT EXISTS idx_audit_tenant_time ON control_audit_events(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_benchmarks_sku_week ON regional_commodity_benchmarks(canonical_sku_id, week_start DESC);
