# Normative Specification 00 — Money & Broadliner UOM Primitives
- Monetary Scale (AUD-041, AUD-093): `1 USD = 100,000 millicents` (`1 cent = 1,000 millicents`, BigInt only; zero IEEE-754 float math).
- Quantity Scale: `1 base unit (LB/OZ/GAL/FL_OZ/EA) = 1,000,000 micro-units`.
- Allocation Invariant (AUD-060): Hamilton largest-remainder allocation guarantees `SUM(lines) === total` across 10,000 `fast-check` runs.
- UOM Parser (AUD-063): Normalizes 200+ broadliner shorthand formats (`4/5 LB`, `6/#10 CAN`, `1/40 LB AVG`, `24/12 OZ`); rejects ambiguous count-to-weight conversions (`12 EA -> WEIGHT`) with `UNPARSEABLE_PACK_SPEC`.
- Hard Exit Gate: `npm run verify:stage-0` (100% branch coverage on `@cashcall/domain-money`).
