-- ============================================================================
-- CashCall v2.0 — Control Plane Migration 0009 (Phase 7: Read-Only CPA &
-- Lender / Franchisor Viewer Roles)
--
-- Extends `tenant_memberships.role` CHECK constraint to include `CPA_READONLY`
-- and `LENDER_VIEWER` (strictly read-only across middleware, APIs, and Postgres RLS).
-- Idempotent & safe on every deployment.
-- ============================================================================

ALTER TABLE tenant_memberships
    DROP CONSTRAINT IF EXISTS tenant_memberships_role_check;

ALTER TABLE tenant_memberships
    ADD CONSTRAINT tenant_memberships_role_check
    CHECK (role IN (
        'OWNER',
        'CPA_ADVISOR',
        'CPA_READONLY',
        'LENDER_VIEWER',
        'MULTI_UNIT_DIRECTOR',
        'GM',
        'CHEF',
        'AP_CLERK',
        'VIEWER'
    ));
