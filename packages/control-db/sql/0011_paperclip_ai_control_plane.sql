-- ============================================================================
-- CashCall v2 — Control Plane Migration 0011 (Paperclip AI Board Control Plane)
-- Stores CashCall's Paperclip AI agent org chart, integer-cent spend guardrails
-- (<$300/mo pre-$5K MRR), Emergency STOP kill switch, Rule 5 Board Approval
-- Queue (external emails, WhatsApp, budget, hiring, pricing, releases), Sprint
-- tasks, and append-only agent heartbeat run logs.
-- Control Plane metadata ONLY — never touches customer tenant_* silos.
-- Idempotent & safe on every deployment.
-- ============================================================================

CREATE TABLE IF NOT EXISTS paperclip_board_controls (
    id                      TEXT PRIMARY KEY DEFAULT 'singleton',
    emergency_stop          BOOLEAN NOT NULL DEFAULT FALSE,
    hard_monthly_cap_cents  INTEGER NOT NULL DEFAULT 30000 CHECK (hard_monthly_cap_cents >= 0),
    wave2_unlock_mrr_cents  INTEGER NOT NULL DEFAULT 500000 CHECK (wave2_unlock_mrr_cents >= 0),
    wave3_unlock_mrr_cents  INTEGER NOT NULL DEFAULT 1000000 CHECK (wave3_unlock_mrr_cents >= 0),
    updated_by_email        TEXT,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO paperclip_board_controls (id, emergency_stop, hard_monthly_cap_cents, wave2_unlock_mrr_cents, wave3_unlock_mrr_cents)
VALUES ('singleton', FALSE, 30000, 500000, 1000000)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS paperclip_agents (
    slug                  TEXT PRIMARY KEY,
    display_name          TEXT NOT NULL,
    reports_to            TEXT NOT NULL,
    wave                  SMALLINT NOT NULL CHECK (wave IN (1, 2, 3)),
    status                TEXT NOT NULL CHECK (status IN ('ACTIVE', 'PAUSED_PENDING_APPROVAL', 'PAUSED_BY_BOARD')),
    monthly_budget_cents  INTEGER NOT NULL CHECK (monthly_budget_cents >= 0),
    month_spend_cents     INTEGER NOT NULL DEFAULT 0 CHECK (month_spend_cents >= 0),
    heartbeat_cron        TEXT NOT NULL,
    primary_metric        TEXT NOT NULL,
    charter_summary       TEXT NOT NULL,
    last_heartbeat_at     TIMESTAMPTZ,
    last_run_summary      TEXT,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS paperclip_tasks (
    id                  TEXT PRIMARY KEY,
    sprint_window       TEXT NOT NULL,
    title               TEXT NOT NULL,
    owner_slug          TEXT NOT NULL REFERENCES paperclip_agents(slug),
    deadline_label      TEXT NOT NULL,
    definition_of_done  TEXT NOT NULL,
    metric_moved        TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('PENDING', 'IN_PROGRESS', 'QUEUED_FOR_APPROVAL', 'DONE', 'KILLED')),
    deliverable_md      TEXT NOT NULL,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS paperclip_approval_queue (
    id                    TEXT PRIMARY KEY,
    category              TEXT NOT NULL CHECK (category IN (
                            'EXTERNAL_EMAIL',
                            'WHATSAPP_OUTREACH',
                            'MARKETING_CONTENT',
                            'BUDGET_SPEND',
                            'HIRING_AGENT',
                            'PRICING_CHANGE',
                            'PRODUCT_RELEASE'
                          )),
    requested_by_slug     TEXT NOT NULL REFERENCES paperclip_agents(slug),
    title                 TEXT NOT NULL,
    summary               TEXT NOT NULL,
    draft_content         TEXT NOT NULL,
    estimated_cost_cents  INTEGER NOT NULL DEFAULT 0 CHECK (estimated_cost_cents >= 0),
    metric_moved          TEXT NOT NULL,
    compliance_check      TEXT NOT NULL,
    status                TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    decided_by_email      TEXT,
    decided_at            TIMESTAMPTZ,
    decision_note         TEXT,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_paperclip_approval_status
    ON paperclip_approval_queue(status, created_at DESC);

CREATE TABLE IF NOT EXISTS paperclip_agent_runs (
    id           TEXT PRIMARY KEY,
    agent_slug   TEXT NOT NULL REFERENCES paperclip_agents(slug),
    action_type  TEXT NOT NULL,
    cost_cents   INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
    status       TEXT NOT NULL CHECK (status IN ('COMPLETED', 'BLOCKED_STOP', 'BLOCKED_BUDGET', 'BLOCKED_PAUSED', 'QUEUED_APPROVAL')),
    summary      TEXT NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_paperclip_agent_runs_recent
    ON paperclip_agent_runs(created_at DESC);
