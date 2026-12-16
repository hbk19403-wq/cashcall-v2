-- ============================================================================
-- CashCall v2.0 — Control Plane Migration 0010 (Dual-Vertical Trial Requests)
--
-- Extends `trial_access_requests.current_pos` CHECK constraint to include
-- Hotel & Motel PMS providers alongside Restaurant POS systems.
-- Idempotent & non-destructive; safe on every deployment.
-- ============================================================================

ALTER TABLE trial_access_requests
    DROP CONSTRAINT IF EXISTS trial_access_requests_current_pos_check;

ALTER TABLE trial_access_requests
    ADD CONSTRAINT trial_access_requests_current_pos_check
    CHECK (current_pos IN (
        'Toast',
        'Clover',
        'Square',
        'Maghil',
        'Cloudbeds',
        'Oracle OPERA',
        'Mews',
        'Maestro',
        'Mixed',
        'Other'
    ));
