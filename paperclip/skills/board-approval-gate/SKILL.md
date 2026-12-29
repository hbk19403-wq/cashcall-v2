---
name: board-approval-gate
description: Enforce Rule 5 human-in-the-loop approvals via CashCall's signed Paperclip webhook bridge.
---

# Board Approval Gate Protocol
Before ANY agent triggers:
1. External email or cold sequence
2. External WhatsApp/SMS outreach or template
3. Paid ad spend, enrichment spend, or software purchase
4. Hiring/unpausing Wave 2 or Wave 3 agents
5. Pricing or trial-length changes
6. Production code release or feature promise

The agent MUST POST a signed HMAC-SHA256 payload (`action: "enqueue_approval"`) to `https://cashcall.io/api/webhooks/paperclip` containing the complete, ready-to-use draft, QA compliance notes, and expected metric impact, and wait until the Board marks it `APPROVED` in `/admin?tab=paperclip`.
