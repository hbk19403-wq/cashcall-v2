-- ============================================================================
-- CashCall v2 — Control Plane Migration 0003 (Stripe Card-Upfront Trial & Cancel Anytime)
-- Extends public.subscriptions with live Stripe status, card-on-file metadata,
-- checkout session tracking, pending post-trial plan, and cancellation timestamp.
-- Idempotent & safe on every deployment.
-- ============================================================================

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS stripe_status TEXT;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS stripe_checkout_session_id TEXT;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS stripe_payment_method_id TEXT;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS card_brand TEXT;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS card_last4 TEXT;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS canceled_at TIMESTAMPTZ;

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS pending_plan_code TEXT;

CREATE INDEX IF NOT EXISTS idx_subscriptions_stripe_customer
    ON subscriptions(stripe_customer_id)
    WHERE stripe_customer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_subscriptions_stripe_sub
    ON subscriptions(stripe_subscription_id)
    WHERE stripe_subscription_id IS NOT NULL;
