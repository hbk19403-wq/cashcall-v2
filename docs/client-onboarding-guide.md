# CashCall v2.0 — Client Onboarding Guide (Step-by-Step)

**Audience:** CashCall onboarding team, independent restaurant & multi-unit owners, hotel/motel operators (20–150 keys), and hospitality CPA firms.  
**Portal:** `https://cashcall.io` · **Support:** `support@cashcall.io`

CashCall sits **above** your existing POS or Hotel PMS—you do not replace your POS, PMS, or accounting software. Every client receives a **dedicated isolated PostgreSQL schema (`55` tables with 100% `FORCE RLS`)**, per-organization **AWS KMS envelope encryption**, and a **30-day free trial (`$0.00` due today, cancel anytime in 1 click)**.

---

## Before You Start — 10-Minute Client Prep Checklist

- [ ] **Owner work email** and mobile number for WhatsApp/SMS alerts.
- [ ] **Authenticator app** installed (Google Authenticator, Authy, or 1Password) for 2FA.
- [ ] **Local timezone** of each location/property (for accurate 6:00 AM delivery and business-day cutoff).
- [ ] **Restaurants:** POS login or daily sales export (Toast, Square, Clover), payroll/timeclock export (ADP, Gusto, QuickBooks Payroll), 2–3 recent vendor invoice PDFs (Sysco, US Foods, Restaurant Depot, Costco), and 1 recent DoorDash/Uber Eats/Grubhub payout CSV.
- [ ] **Hotels & Motels (20–150 Keys):** Room count & franchise flag (if any), 1–7 recent PMS night-audit exports (Cloudbeds CSV, Oracle OPERA PDF, Mews/Maestro, or custom CSV), 1 recent monthly electric/water bill PDF, 1 housekeeping timeclock/payroll CSV, and 1 Expedia or Booking.com payout CSV.
- [ ] **Billing card (optional during initial call):** Required to complete the `$0.00` 30-day Stripe trial authorization (`cancel anytime in 1 click`).

---

## Step 1 — Issue a Private Invite Link (CashCall Admin · 2 Minutes)

### Option A: Client Requested Access Online
1. Operator submits **`https://cashcall.io/signup`** (or CPA firm submits **`https://cashcall.io/partners`**).
2. Sign in to **`https://cashcall.io/admin?tab=invites`** as Super-Admin.
3. Locate the client under **Trial Access Requests** and click **Approve** to generate their 72-hour single-use invite link.

### Option B: Direct Invite Minting (Fastest for Live Onboarding Calls)
1. Go to **`https://cashcall.io/admin?tab=invites`**.
2. Under **Mint Single or Bulk 256-Bit Beta / Operator Invites**:
   - Paste the client's **real work email** *(so trial history converts cleanly into production)*.
   - Select **Role** (`OWNER` for a new client; `CPA_READONLY`, `LENDER_VIEWER`, `GM`, or `CHEF` when adding a seat to an existing client).
   - Select **Target Tenant Organization** (`New Isolated Hospitality Tenant (30-Day Trial)` for a new client, or `Attach to Existing: ...` for an additional seat).
   - Click **Mint Secure Invite Link(s)** and copy the one-time `/invite/<token>` link (or click **Copy WhatsApp Invite**).

> **Internal Pilot Tip:** To test before inviting an outside customer, mint an invite for a separate email or `+` alias (e.g., `you+hotelpilot@cashcall.io`) and open it in an **Incognito window** so test data stays 100% isolated from your live workspace.

---

## Step 2 — Activate Workspace, 2FA & Plan Selection (Client · 3 Minutes)

1. Open **`https://cashcall.io/invite/<token>`**.
2. Complete the activation form:
   - **Full Name**, **Restaurant / Hotel or Group Name**, **Number of Locations / Properties**, and **Local Timezone** (never UTC).
   - **Post-Trial Plan** *(billed only after Day 30)*:
     - **Restaurants (Annual / M2M):** Core `$149` / `$169`, Pro `$219` / `$249`, CPA Wholesale `$119` / `$139` per location/mo.
     - **Hotels & Motels, 20–150 Keys (Annual / M2M):** Core `$179` / `$199`, Pro `$299` / `$339`, CPA Wholesale `$149` / `$169` per property/mo.
   - *(Hotel plans only)* Enter **Rooms / Keys per Property** to auto-seed starter `HOTEL` properties.
   - **Create Strong Password** (minimum 12 characters).
3. Click **Continue to Stripe Card Setup (`$0.00` Due Today) →**.
4. **Save the 2FA Key (Shown Once):** Add the TOTP secret key to Google Authenticator, Authy, or 1Password.
5. **Stripe 30-Day Trial (`$0.00` Today):** Complete Stripe PCI-DSS card setup (`$0.00` due today, 1-click cancel anytime in `/settings/billing`) or click **Open Dashboard First** to load data first and add a card later.

---

## Step 3A — Restaurant Client Setup (10 Minutes)

1. **Connect POS, Payroll & Accounting (`/settings/integrations`):**
   - Authorize **Square** or **Clover** via OAuth 2.0, or configure **Toast** daily sales CSV/email ingestion. *True Net Sales* excludes sales tax, tips, and gift-card loads, and subtracts discounts, comps, refunds, and voids.
   - Connect **Gusto** via OAuth or upload **ADP / QuickBooks Payroll** registers (spread across pay periods by hours worked).
   - Optionally connect **QuickBooks Online** (Intuit OAuth 2.0).
2. **Ingest Vendor Invoices (`/dashboard/invoices`):**
   - Upload 2–3 recent invoices (Sysco, US Foods, Restaurant Depot, Costco, specialty purveyors).
   - Every line item (`qty × unit price`) and total must pass the deterministic **`±$0.02` math gate** before touching the P&L; mismatches route to the Human Review Queue. Fuel, delivery, split-case fees, tax, and freight are isolated out of Food CoGS.
3. **Reconcile 3PD Delivery Payouts (`/dashboard/reconciliation`):**
   - Upload a **DoorDash**, **Uber Eats**, or **Grubhub** payout CSV to catch commission overcharges, withheld refunds, and marketplace sales-tax gaps.
4. **Verify Daily Prime Cost & Price Guard (`/dashboard` & `/dashboard/price-guard`):**
   - Check True Net Sales, Rolling 7-Day Food Cost %, Burdened Labor %, Prime Cost % vs. target (55%–60%), pack-size shrink alerts, and 1-tap vendor dispute drafts.

---

## Step 3B — Hotel & Motel Client Setup (20–150 Keys · 10 Minutes)

1. **Confirm Property & KPI Policy (`/dashboard/hotel`):**
   - Verify auto-seeded property (or add properties): Total Physical Rooms, State, Timezone, Franchise Flag, Housekeeping Target (default `25–35` min/checkout), and policy flags (OOO always excluded from Available Rooms; configurable treatment for complimentary rooms, house-use rooms, and resort fees).
2. **Import PMS Night Audit (`/dashboard/hotel`):**
   - Choose **Cloudbeds (CSV)**, **Oracle OPERA (PDF)**, **Mews / Maestro (CSV)**, or **Custom CSV** (save column mapping once per property).
   - Preview checks exact reconciliation to the PMS stated total before writing (malformed/partial files write nothing; re-imports are idempotent). Commit and confirm **Occupancy %**, **ADR**, and **RevPAR**.
3. **Upload Hotel Costs, Utilities & Housekeeping Labor (`/dashboard/hotel` → Cost Panel):**
   - Upload utility bills (electric, water, sewer, gas) with **service period dates** so monthly bills accrue evenly across each day—preventing single-day CPOR spikes.
   - Tag FF&E, bedding, PTAC units, and franchise signage as **CapEx / PIP** separate from routine OpEx.
   - Upload housekeeping timeclock/payroll hours alongside PMS check-outs & stayovers to track **Housekeeping Minutes per Room**, **CPOR**, **Operating Net RevPAR**, and **Post-OTA Net RevPAR**.
4. **Reconcile OTA Payouts & Virtual Cards (`/dashboard/reconciliation`):**
   - Upload **Expedia Partner Central** or **Booking.com** statements to catch uncharged Virtual Credit Cards (VCCs), commission creep above contracted %, and no-show/cancellation disputes (unmatched items are always listed, never dropped).

---

## Step 4 — Enable the 6:00 AM Local-Time Brief (`/settings/notifications` · 2 Minutes)

1. Configure each recipient's **WhatsApp / SMS number**, **email**, **local timezone**, and preferred delivery hour (default **6:00 AM local time**, DST-aware).
2. Verify role-based redaction and click **Preview Digest**.
3. **Explicit Day States (Zero Invented Numbers):** `SYNCED`, `PARTIAL` (names missing inputs and displays `No data` for dependent ratios), `ZERO_ACTIVITY`, `CLOSED`, or `UNSYNCED` (digest skipped rather than sending fabricated figures).

---

## Step 5 — Add Team Members, CPAs & Lenders (3 Minutes)

| Role | Access Scope | Can Modify Data? |
|---|---|---|
| `OWNER` | Full tenant access across all units, billing, support grants, consent ledger | Yes |
| `MULTI_UNIT_DIRECTOR` | Multi-location operational rollups & alerts | Scoped |
| `GM` | Assigned location(s) only; restricted financial totals redacted | Scoped |
| `CHEF` | Kitchen food cost, invoices, inventory & vendor disputes only | Scoped |
| `CPA_READONLY` | Strictly read-only (middleware + API + Postgres RLS): Lender P&L, Period Close, Tax CSVs | **No (403 blocked)** |
| `LENDER_VIEWER` | Strictly read-only underwriting view: Lender P&L (OpEx vs. CapEx/PIP) & period hashes | **No (403 blocked)** |

- **Month-End Close (`/dashboard/cpa` & `/dashboard/tax-docs`):** Export Lender-Ready Monthly P&L separating OpEx (NOI) from CapEx/PIP, close periods with a deterministic **SHA-256 control hash**, and download **Sales & Occupancy Tax CSVs**.

---

## Step 6 — Mobile App Setup (`CashCall` iOS & Android · 3 Minutes)

1. Install **CashCall** (`io.cashcall.app`, Android API 26–35 / iOS, tablet split-pane at `>= 600dp`).
2. Sign in with email, password, and 6-digit TOTP code (session stored in hardware **Android Keystore / iOS Keychain**).
3. Enable **Face ID / Fingerprint Unlock** and test offline multi-page camera capture (SHA-256 encrypted local queue auto-syncs once back online).

---

## Day 1–7 Go-Live Acceptance Checklist

- [ ] **Day 1:** Owner signed in with 2FA; all locations/properties configured in local timezones.
- [ ] **Day 1:** First POS/PMS night-audit totals reconcile exactly to source report.
- [ ] **Day 1:** First 2+ vendor/utility invoices pass `±$0.02` math gate (or review queue).
- [ ] **Day 2:** First **6:00 AM local-time** SMS/WhatsApp digest received with working deep links.
- [ ] **Day 3:** First OTA (Expedia/Booking) or 3PD (DoorDash/Uber Eats) payout statement reconciled.
- [ ] **Day 5:** CPA or GM invited with scoped role (`CPA_READONLY` verified read-only).
- [ ] **Day 7:** Stripe 30-day free trial card confirmed (`$0.00` billed until Day 30; cancel anytime active).

---

## Governance, Billing & FinTech Roadmap Disclosures

- **Consent-Gated Support Access (`/security`):** Support cannot access client dashboards by default; an authenticated `OWNER` may grant a revocable, immutably logged **2-hour read-only support pass**.
- **Cancel Anytime & Export (`/settings/billing`):** Export invoices, P&Ls, and tax CSVs anytime and cancel in 1 click before Day 30 with `$0` billed.
- **FinTech Roadmap Notice (`/dashboard/bill-pay`, `/dashboard/gpo`, `/dashboard/financing`):** CashCall v2.0 currently provides **accounting and governance hooks only** (Vendor W-9 master, invoice payable status, append-only double-entry ledger, and append-only consent ledger). Live ACH/virtual-card Bill Pay, GPO rebate payouts, and working-capital/PIP financing do **not** move money, originate credit, or share data with third parties today and activate only once licensed partners are contracted.
