-- ============================================================================
-- CashCall v2 — Control Plane Migration 0007 (Sales CRM Verified Public Contacts)
-- Adds public_email and contact_page_url to admin_sales_crm_accounts so founders
-- can launch 1-click prefilled Gmail compose windows straight from /admin?tab=crm.
-- Idempotent & safe on every deployment.
-- ============================================================================

ALTER TABLE admin_sales_crm_accounts
    ADD COLUMN IF NOT EXISTS public_email TEXT;

ALTER TABLE admin_sales_crm_accounts
    ADD COLUMN IF NOT EXISTS contact_page_url TEXT;
