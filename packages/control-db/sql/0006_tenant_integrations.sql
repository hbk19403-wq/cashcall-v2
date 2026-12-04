-- ============================================================================
-- CashCall v2 — Control Plane Migration 0006 (Live QBO, Square & Toast Connections)
-- Stores per-tenant encrypted OAuth 2.0 tokens (AES-256-GCM bound to tenant_id
-- + provider AAD) and single-use CSRF OAuth state nonces with 15-minute TTL.
-- Zero plaintext access/refresh tokens are ever persisted.
-- Idempotent & safe on every deployment.
-- ============================================================================

CREATE TABLE IF NOT EXISTS tenant_integration_connections (
    id                        TEXT PRIMARY KEY,
    tenant_id                 TEXT NOT NULL,
    provider                  TEXT NOT NULL,
    status                    TEXT NOT NULL DEFAULT 'CONNECTED',
    external_account_id       TEXT,
    external_account_name     TEXT,
    environment               TEXT NOT NULL DEFAULT 'PRODUCTION',
    scopes                    TEXT,
    token_ct_hex              TEXT NOT NULL,
    token_iv_hex              TEXT NOT NULL,
    token_tag_hex             TEXT NOT NULL,
    access_token_expires_at   TIMESTAMPTZ,
    refresh_token_expires_at  TIMESTAMPTZ,
    last_sync_at              TIMESTAMPTZ,
    last_sync_status          TEXT,
    last_sync_summary_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    connected_by_user_id      TEXT,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_tenant_integrations_tenant
    ON tenant_integration_connections(tenant_id, provider);

CREATE TABLE IF NOT EXISTS oauth_state_nonces (
    state_sha256    TEXT PRIMARY KEY,
    tenant_id       TEXT NOT NULL,
    user_id         TEXT NOT NULL,
    provider        TEXT NOT NULL,
    return_to       TEXT NOT NULL DEFAULT '/settings/integrations',
    expires_at      TIMESTAMPTZ NOT NULL,
    consumed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_oauth_state_nonces_exp
    ON oauth_state_nonces(expires_at);
