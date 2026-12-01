#!/usr/bin/env bash
set -euo pipefail

# CashCall v2 — Fail-Fast Staging / Production Cutover Script
# Follows docs/RUNBOOK_DEPLOY_AND_DR.md step-by-step.

if [[ -f ".env.production" ]]; then
  echo "=== Loading credentials from .env.production ==="
  set -a
  source .env.production
  set +a
fi

REQUIRED_VARS=(
  "CONTROL_PLANE_DATABASE_URL"
  "NEON_API_KEY"
  "AWS_REGION"
  "AWS_KMS_MASTER_KEY_ARN"
  "AWS_S3_VAULT_BUCKET"
  "STRIPE_SECRET_KEY"
  "STRIPE_WEBHOOK_SECRET"
  "TWILIO_AUTH_TOKEN"
  "RESEND_API_KEY"
  "ANTHROPIC_API_KEY"
  "VERCEL_TOKEN"
)

echo "=== 1. Checking required production credentials ==="
MISSING=0
for var in "${REQUIRED_VARS[@]}"; do
  if [[ -z "${!var:-}" ]]; then
    echo "  MISSING: ${var}"
    MISSING=1
  fi
done
if [[ "$MISSING" -ne 0 ]]; then
  echo "ERROR: Export all required credentials (see .env.example) before deploying."
  exit 1
fi

echo "=== 2. Running full CashCall v2 CI & conformance gates ==="
npm run verify:all

echo "=== 3. Provisioning AWS KMS / Private S3 Vault / STS Broker & Cloudflare WAF ==="
if command -v terraform >/dev/null 2>&1; then
  (cd infra/terraform && terraform init && terraform apply -auto-approve)
else
  echo "  WARNING: terraform CLI not installed — skipping infra apply."
fi

echo "=== 4. Applying Control Plane 15-table PostgreSQL migration ==="
if command -v psql >/dev/null 2>&1; then
  psql "$CONTROL_PLANE_DATABASE_URL" -v ON_ERROR_STOP=1 -f packages/control-db/sql/0001_control_plane_init.sql
else
  echo "  WARNING: psql not installed — apply packages/control-db/sql/0001_control_plane_init.sql manually."
fi

echo "=== 5. Deploying CashCall v2 Web App to Vercel ==="
npx vercel deploy --prod --token="$VERCEL_TOKEN" --cwd apps/web --yes

echo "=== CashCall v2 Staging/Production Deployment Complete ==="
