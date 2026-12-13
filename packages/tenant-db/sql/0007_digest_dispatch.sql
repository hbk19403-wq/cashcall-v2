-- ============================================================================
-- CashCall v2.0 — Tenant Silo Migration 0007 (Phase 5: Dual-Vertical 6:00 AM
-- Local-Time Digest Dispatch Log & Persistent Notification Preferences)
--
-- Adds 1 tenant table (total = 52 tenant tables, 52/52 = 100% FORCE RLS):
--   1. digest_dispatch_log — database-enforced idempotency on
--      UNIQUE (user_id, location_id, business_date, channel), recording
--      day_state, local send time, IANA timezone, role redaction, and deep links.
--
-- Extends `notification_preferences` with default 06:00 local send time,
-- `skip_when_partial`, `timezone_override`, and `sms_phone_e164`.
-- ============================================================================

-- 1. Extend `notification_preferences` for per-user local 6:00 AM digest scheduling
ALTER TABLE notification_preferences
    ALTER COLUMN daily_brief_local_time SET DEFAULT '06:00:00';

ALTER TABLE notification_preferences
    ADD COLUMN IF NOT EXISTS skip_when_partial BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS timezone_override TEXT,
    ADD COLUMN IF NOT EXISTS sms_phone_e164 TEXT;

-- 2. Digest Dispatch Log (Table #52 — Strictly Idempotent per User, Location, Day, Channel)
CREATE TABLE IF NOT EXISTS digest_dispatch_log (
    id                      TEXT PRIMARY KEY,
    location_id             TEXT NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
    user_id                 TEXT NOT NULL,
    user_role               TEXT NOT NULL,
    vertical                TEXT NOT NULL CHECK (vertical IN ('RESTAURANT', 'HOTEL')),
    business_date           DATE NOT NULL,
    channel                 TEXT NOT NULL CHECK (channel IN ('EMAIL', 'WHATSAPP', 'SMS')),
    day_state               TEXT NOT NULL
                            CHECK (day_state IN (
                                'SYNCED', 'PARTIAL', 'ZERO_ACTIVITY', 'CLOSED', 'UNSYNCED'
                            )),
    status                  TEXT NOT NULL
                            CHECK (status IN (
                                'SENT', 'SKIPPED_MISSING_DATA', 'SKIPPED_OUTSIDE_WINDOW', 'FAILED'
                            )),
    recipient_address       TEXT NOT NULL,
    local_send_time         TIME NOT NULL DEFAULT '06:00:00',
    location_timezone       TEXT NOT NULL,
    provider_message_id     TEXT,
    deep_link_url           TEXT NOT NULL,
    redacted_fields         TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, location_id, business_date, channel)
);

CREATE INDEX IF NOT EXISTS idx_digest_dispatch_loc_date
    ON digest_dispatch_log (location_id, business_date DESC, created_at DESC);

-- 3. Enable + FORCE Row-Level Security + Policy (52 / 52 = 100%)
ALTER TABLE digest_dispatch_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE digest_dispatch_log FORCE ROW LEVEL SECURITY;
CREATE POLICY rls_loc_digest_dispatch_log ON digest_dispatch_log
    USING (app_can_access_location(location_id))
    WITH CHECK (app_can_access_location(location_id));
