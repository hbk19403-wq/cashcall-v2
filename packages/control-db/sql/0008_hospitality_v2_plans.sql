-- ============================================================================
-- CashCall v2.0 — Control Plane Migration 0008 (Two-Vertical Subscription Plans)
-- Expands `subscriptions.plan_code` to include separate competitive Hotels & Motels
-- tiers alongside existing Restaurant tiers. Idempotent & non-destructive.
-- ============================================================================

ALTER TABLE subscriptions
    DROP CONSTRAINT IF EXISTS subscriptions_plan_code_check;

ALTER TABLE subscriptions
    ADD CONSTRAINT subscriptions_plan_code_check
    CHECK (plan_code IN (
        'TRIAL_30D',
        'CORE_149_ANNUAL', 'CORE_169_M2M',
        'PRO_219_ANNUAL', 'PRO_249_M2M',
        'CPA_119_ANNUAL', 'CPA_139_M2M',
        'HOTEL_CORE_179_ANNUAL', 'HOTEL_CORE_199_M2M',
        'HOTEL_PRO_299_ANNUAL', 'HOTEL_PRO_339_M2M',
        'HOTEL_CPA_149_ANNUAL', 'HOTEL_CPA_169_M2M',
        'INTERNAL_CANARY'
    ));
