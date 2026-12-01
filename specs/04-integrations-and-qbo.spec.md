# Normative Specification 04 — Certified POS, Payroll & Two-Way QBO/Xero Sync
- POS Connectors (AUD-072, AUD-073): Maghil HTTP, Square/Clover/SpotOn/Lightspeed/Revel OAuth, Dual-Mode Toast (Day-1 SFTP CSV + Daily Summary Email + Partner API track).
- Payroll Connectors (AUD-032, AUD-074): Gusto, QBO Payroll, 7shifts, ADP Run / Workforce Now SFTP/CSV register ingestion.
- Scale-to-Zero Webhook Coalescing (AUD-047, AUD-099): Buffer webhooks in Redis during active store hours + 1 consolidated `05:30` local morning batch (`<$1.80/tenant/mo`).
- Two-Way QBO & Xero Sync (AUD-075): Balanced Daily Sales Summary JEs, AP Bills, and Vendor Credits with strict `gl_sync_idempotency_key`.
- Hard Exit Gate: `npm run verify:stage-4` (30d QBO Trial Balance `Debits == Credits` exact penny under 3x retry chaos).
