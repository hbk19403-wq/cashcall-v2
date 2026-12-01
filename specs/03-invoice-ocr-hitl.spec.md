# Normative Specification 03 — Multimodal + Deterministic Invoice OCR & HITL Queue
- Dedup Gate (AUD-062): SHA-256 file hash + composite `(vendor_id, invoice_number, invoice_date, total_millicents)`.
- Ingestion Channels (AUD-064): Mobile PWA camera, web PDF drop, `$0` LLM broadliner EDI/CSV, DKIM-verified `ap+<token>@ingest.cashcall.io`.
- Deterministic Math & Surcharge Split (AUD-057, AUD-061, AUD-097): Line & header math within `±$0.02`; Fuel/Drop/Split-Case surcharges routed to `SURCHARGE_FEE`; any math mismatch or `<9700 bps` confidence routes to `PENDING_HITL_REVIEW` in `ops.cashcall.io`.
- Short-Pay State Machine (AUD-066): `SHORT_REPORTED -> CREDIT_REQUESTED -> CREDIT_MEMO_MATCHED -> CLOSED` with 7-day rep auto-nudge.
- Hard Exit Gate: `npm run verify:stage-3` (50-invoice golden corpus: `0.0%` false auto-post, `>=90%` STP, `<$0.04/invoice`).
