# CashCall v2 — Single-Truth 14-Slide Seed Investor Deck
*Replaces both legacy PDFs (`CashCall-pitchdeck.pdf` & `CashCall_PitchDeck_Final.pdf`). 100% mathematically locked to `packages/pricing-config` and live `cashcall.io` (`AUD-083`–`AUD-092`, `AUD-098`).*

---

## Slide 1 — Title
**CashCall — The Financial & AP Command Center for 1–20 Unit Independent Restaurant Groups**
- CPA-reconciled daily Prime Cost, deterministic AI invoice auditing, 2-way QuickBooks/Xero sync, and 1-tap WhatsApp vendor credit recovery — in 15 minutes of setup at half the cost of MarginEdge.
- **Seed Round (Option A):** \$1.25M at \$5.5M Pre-Money (\$6.75M Post-Money · 20+ Months Runway)
- Contact: `founders@cashcall.io` · `cashcall.io`

## Slide 2 — Founder Origin (The 6:00 AM Problem)
- Born inside **HBK Restaurant Group** (6 active multi-unit stores across GA, TX, NJ, PA, and FL).
- Operators discover **+34% Sysco produce jumps** (`Fresh Tomato 5x6`: \$43.95 vs. \$32.80), **+46.7% fuel surcharge creep** (`SVM Foods LLC`), and unscheduled overtime **weeks after cash has already left the bank**.

## Slide 3 — Why Operators Still Run on Spreadsheets
- **Restaurant365 (\$430–\$500+/mo):** Forces migrating GL off QuickBooks Online; 4–12 week onboarding.
- **MarginEdge (~\$350/mo):** \$4,200/yr/store prices out 1–5 unit independents.
- **MarketMan (\$249+/mo):** 40+ hours of recipe & pantry homework drives >30% churn.
- **xtraCHEF by Toast (\$149–\$349/mo):** Locked to Toast — useless for Maghil, Clover, Square, SpotOn, and Lightspeed groups.

## Slide 4 — The CashCall v2 Solution (15-Minute Setup, Zero Homework)
1. Connect POS + Payroll + QuickBooks Online/Xero + forward broadliner invoices (`ap+<token>@ingest.cashcall.io`).
2. **Day 3 Margin Leak Audit:** Auto-backfill 60–90 days of invoices & sales to quantify exact recoverable dollars during trial.
3. **7:00 AM Interactive WhatsApp Brief:** Reply `1` to send a vendor credit dispute with cropped invoice proof; Reply `2` for shift-by-shift overtime.

## Slide 5 — Deep-Dive 1: Deterministic + Multimodal Invoice Engine
- **Zero-LLM Broadliner EDI/CSV** (\$0 OCR cost) + **Multimodal Vision LLM** + **Deterministic Math Gate** (`±\$0.02` tolerance, `0.0%` false auto-post rate).
- **Canonical SKU & UOM Normalization** (`4/10 LB`, `6/#10 CAN`, `1/40 LB AVG` → exact `\$/lb` & `\$/gal`) catching pack-size shrinkflation and isolating Fuel/Drop surcharges out of Food CoGS.
- Confidence-gated (`≥97%`) **HITL Exception Queue** + **4-State Short-Pay & Credit Memo Tracker** with 7-day auto-nudge.

## Slide 6 — Deep-Dive 2: CPA-Grade Prime Cost & 2-Way QuickBooks Sync
- **True Net Sales:** Strips 15%–30% 3PD commissions/promos, sales tax, tips liability, and gift card loads.
- **Progressive Food Costing:** Mode A (7-day rolling smoothed Flash CoGS) → Mode B (15-min Sunday Key-Item Inventory CoGS) → Level 3 (AvT protein variance).
- **Fully Burdened Daily Labor:** FLSA 40h/wk + state daily OT + prorated salary + employer burden %, excluding pass-through tips.
- **Idempotent 2-Way QBO/Xero Sync:** Balanced Daily Sales JEs, verified AP Bills, Vendor Credits, and SHA-256 locked accounting periods.

## Slide 7 — Deep-Dive 3: 5-Layer Micro-SaaS Per-Client Isolation
- Every subscribing group gets its **own isolated Neon Postgres project**, **per-tenant AWS KMS DEK (`EncryptionContext`)**, **900s AWS STS private S3 prefix**, **`__Host-` subdomain-pinned cookies**, and **consent-gated 2-hour support access** — at **~\$1.18/store/month** infrastructure cost.

## Slide 8 — Live Production Proof (HBK 6-Store Case Study — Exhibit A)
- All 6 HBK stores migrated onto `hbk.app.cashcall.io` (`Tenant #1`, Ring 1 Canary) with **0.00% variance** vs. CPA QuickBooks P&Ls and Safe Cash control totals.
- Real broadliner overcharges caught automatically (`Sysco Allentown` +34.0% tomatoes, `SVM Foods` +46.7% fuel surcharges) while eliminating hours of weekly 8-tab `.xlsx` bookkeeping.

## Slide 9 — Three-Horizon Monetization (87% → 92% Gross Margin)
- **Published SaaS Pricing (POS & Payroll Sync Included on Every Tier):**
  - **Core:** \$149/mo annual (\$169 m2m) · **Pro:** \$219/mo annual (\$249 m2m) · **CPA Wholesale:** \$119/mo annual (\$139 m2m) · \$199 onboarding (waived annual/CPA).
- **Horizon 1 (Today):** \$178/mo blended SaaS ARPU at **87.0% gross margin** (\$23.10 COGS/rooftop).
- **Horizon 2 (M10–M18):** +\$32/mo Dining Alliance GPO partner rev-share + \$58/mo Free ACH / vCard interchange / Kanmon Net-30 partner share = **\$275/mo blended ARPU (\$3,300/yr) at 91.9% gross margin**.

## Slide 10 — Market Opportunity (Bottom-Up US SAM)
- **350,000** US independent & emerging multi-unit rooftops (\$1M–\$10M/store) × **\$3,300/yr** blended ARPU = **\$1.155B US SAM**.
- Underserved beachhead: Multi-unit independent & ethnic dining groups running **Maghil, Clover, Square, SpotOn, and Lightspeed** alongside QuickBooks Online.

## Slide 11 — Competitive Positioning
- Half the cost of MarginEdge (\$149–\$219 vs. \$350/mo), 60% cheaper than R365 (\$450+/mo), zero forced GL migration off QuickBooks, 15-minute setup, POS-agnostic (including Day-1 Toast SFTP/Email + native Maghil), actionable WhatsApp dispute loop, and physical per-tenant database isolation.

## Slide 12 — Aligned Go-To-Market Engine (Zero Broadliner Channel Reliance)
1. **Multi-Unit Ethnic & Regional Beachhead:** 4.5 stores/group average (`~\$11K` ACV) — only ~33 groups to hit 150 rooftops.
2. **Wholesale Restaurant CPA & Bookkeeper Channel (\$119/mo):** 10–40 rooftops per accounting firm signed at near-zero CAC.
3. **Free 90-Day Broadliner Overcharge Audit PLG Hook:** Upload 10 PDFs before paying \$1 to quantify exact annual recovery.

## Slide 13 — Reconciled 36-Month Financial Projections
| Metric | M6 | M12 (End Y1) | M18 (Series A Gate) | M24 (End Y2) | M36 (End Y3) |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **Active Paying Rooftops** | 65 | 210 | **550** | 1,050 | 2,600 |
| **Total ARR** | \$138.8K | \$534.2K | **\$1.65M** | \$3.46M | \$8.58M |
| **Blended Gross Margin** | 85.2% | 87.6% | **90.1%** | 91.4% | 91.9% |
| **Monthly Burn / (Profit)** | (\$58K) | (\$52K) | **+\$8.5K Breakeven** | +\$82K | +\$295K |

- **Blended CAC:** \$600/rooftop · **CAC Payback:** 3.9 mos (Y1) → 2.4 mos (Y2+) · **LTV:CAC:** >14:1.

## Slide 14 — The Ask & Test-Gated Milestones
- **Raising \$1.25M Seed** at **\$5.5M Pre-Money** (20+ months runway through M18 cash-flow breakeven & \$1.65M Series-A-ready ARR). *(Option B immediate Pre-Seed: \$400K–\$500K SAFE at \$4.0M cap.)*
- **Use of Funds:** **48% (\$600K)** Engineering, AI Accuracy & Isolation · **34% (\$425K)** GTM & CPA Channel · **18% (\$225K)** FinTech Compliance, Legal & Ops.
