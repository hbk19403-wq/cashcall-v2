# CashCall.io — Paperclip AI Company Package (`agentcompanies/v1`)

This directory packages CashCall.io's autonomous 10-agent operating company for **[Paperclip AI (`github.com/paperclipai/paperclip`)](https://github.com/paperclipai/paperclip)** and wires it directly into CashCall's live Board Command Center at `https://cashcall.io/admin?tab=paperclip`.

## Architecture (Two Connected Layers)
1. **Self-Hosted Paperclip Control Plane (`paperclip/`):** Runs locally on macOS, Docker, or a dedicated VPS via `paperclipai`. Executes scheduled agent heartbeats, tracks token burn against the `$300/month` hard cap (pre-`$5,000 MRR`), and organizes all tasks under `projects/90-day-100-locations/tasks/`.
2. **CashCall Live Board Bridge (`https://cashcall.io/api/webhooks/paperclip` + `/admin?tab=paperclip`):**
   - Authenticated with HMAC-SHA256 (`x-paperclip-signature` + `x-paperclip-timestamp` ±5m replay guard) using `PAPERCLIP_WEBHOOK_SECRET` (fail-closed if unset).
   - Reads real Neon Control Plane MRR, active trials, and sales CRM counts (never invents metrics).
   - Enforces **Rule 5 Human Approval Gates**: external emails, WhatsApp messages, spend requests, hiring requests, pricing changes, and product releases can ONLY enqueue into `public.paperclip_approval_queue` as `PENDING` until the Founder/Board clicks **Approve** in `/admin?tab=paperclip`.
   - Enforces **Emergency STOP**: 1-click kill switch in `/admin?tab=paperclip` immediately blocks all incoming agent heartbeats (`423 Locked`).

## Quickstart (Import into Paperclip AI)
```bash
# 1. Start or initialize Paperclip AI (Node.js 20+)
npx paperclipai onboard --yes

# 2. Dry-run import of the CashCall AI company blueprint
npx paperclipai company import ./paperclip --target new --dry-run

# 3. Apply import (Wave 2 & Wave 3 agents stay paused until Board approval)
npx paperclipai company import ./paperclip --target new
```

## Required Environment Variables (Vercel + Paperclip Host)
- `PAPERCLIP_WEBHOOK_SECRET` (32+ random hex chars, identical in Vercel env vars and Paperclip HTTP adapter headers)
- `CASHCALL_PAPERCLIP_BRIDGE_URL=https://cashcall.io/api/webhooks/paperclip`
