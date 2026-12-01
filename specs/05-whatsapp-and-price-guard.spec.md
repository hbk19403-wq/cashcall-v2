# Normative Specification 05 — Price Guard, K-Anonymity, 7:00 AM WhatsApp & GPO
- Price Guard (AUD-068, AUD-096): Normalized `$/base-unit` variance `>3%` (`300 bps`) vs 90-day trailing median + `$25/wk` minimum dollar impact floor + bid-sheet contract variance auditing.
- K-Anonymous Peer Benchmarks (AUD-069): Hard `contributing_tenants >= 5` DB and service invariant (`INSUFFICIENT_PEER_SAMPLE` when `<5`).
- Interactive 7:00 AM WhatsApp Loop (AUD-031, AUD-070, AUD-076): Timezone-windowed Twilio dispatch, `X-Twilio-Signature` HMAC-SHA1 verification, `MessageSid` replay dedup, Reply `1` = 1-click Vendor Dispute email w/ invoice crop & owner CC, Reply `2` = yesterday's shift OT breakdown.
- GPO & Smart Ordering (AUD-029, AUD-030, AUD-079, AUD-080): Dining Alliance / Buyers Edge partner API + Par-Based cross-vendor Smart Order Guides.
- Hard Exit Gate: `npm run verify:stage-5` (K-Anonymity proof + Twilio signature/replay/3-timezone tests).
