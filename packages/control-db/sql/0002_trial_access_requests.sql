-- ============================================================================
-- CashCall v2 — Control Plane Migration 0002 (Invite-Only 30-Day Trial Flow)
-- Adds public.trial_access_requests + trial lifecycle columns on invite_tokens
-- and subscriptions. Idempotent & safe on every deployment.
-- ============================================================================

CREATE TABLE IF NOT EXISTS trial_access_requests (
    id                      TEXT PRIMARY KEY,
    full_name               TEXT NOT NULL,
    work_email              TEXT NOT NULL,
    phone_e164              TEXT,
    restaurant_name         TEXT NOT NULL,
    location_count          INTEGER NOT NULL DEFAULT 1 CHECK (location_count >= 1 AND location_count <= 500),
    current_pos             TEXT NOT NULL CHECK (current_pos IN ('Toast', 'Clover', 'Square', 'Maghil', 'Other')),
    current_payroll         TEXT NOT NULL CHECK (current_payroll IN ('ADP', 'Gusto', 'QuickBooks Payroll', 'Paychex', 'Other')),
    status                  TEXT NOT NULL DEFAULT 'PENDING'
                            CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'REDEEMED')),
    invite_token_id         TEXT REFERENCES invite_tokens(id) ON DELETE SET NULL,
    reviewed_by_user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at             TIMESTAMPTZ,
    rejection_reason        TEXT,
    ip_address              INET,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trial_requests_status_time
    ON trial_access_requests(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trial_requests_email_lower
    ON trial_access_requests(lower(work_email));

ALTER TABLE invite_tokens
    ADD COLUMN IF NOT EXISTS trial_request_id TEXT REFERENCES trial_access_requests(id) ON DELETE SET NULL;

ALTER TABLE invite_tokens
    ADD COLUMN IF NOT EXISTS trial_days INTEGER NOT NULL DEFAULT 30;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS trial_starts_at TIMESTAMPTZ;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS trial_reminder_23_sent_at TIMESTAMPTZ;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS trial_reminder_28_sent_at TIMESTAMPTZ;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS trial_locked_at TIMESTAMPTZ;
