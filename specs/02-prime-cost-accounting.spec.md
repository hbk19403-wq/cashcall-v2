# Normative Specification 02 — CPA-Grade Prime Cost & Burdened Labor
- True Net Sales (AUD-053, AUD-054, AUD-094): `(gross_pos - discounts - comps - refunds) + catering_net + (delivery_gross - delivery_comm - delivery_promo - delivery_adjustments)`, strictly excluding sales tax, tips liability, and gift card loads.
- Progressive Food Costing (AUD-052, AUD-056): Mode A (7-day rolling delivery-cadence-smoothed Flash CoGS), Mode B (15-min weekly Key-Item Inventory `Beg + Purch - Credits - End`), Level 3 (AvT protein variance).
- Fully Burdened Labor (AUD-055): Regular + FLSA 40h/wk + state daily OT (e.g. CA >8h 1.5x / >12h 2.0x) + leap-year salaried proration + configurable employer burden %, strictly excluding pass-through tips.
- Forecasting (AUD-059): 8-week trailing same-weekday recency-weighted average + holiday multipliers.
- HBK Migration & Period Locking (AUD-016, AUD-050, AUD-102): 6 HBK stores migrated as Tenant #1 (`hbk.app.cashcall.io`) including Safe Cash Tab 8; closed periods & audit logs enforced via DB triggers.
- Hard Exit Gate: `npm run verify:stage-2` (`0.00%` CPA QBO variance + deterministic `/sandbox`).
