---
schema: agentcompanies/v1
id: task_d2_ag_fintax_top10
owner: sales-sdr
collaborator: ceo
deadline: "Day 2 · Today"
status: QUEUED_FOR_APPROVAL
approval_id: apr_ag_fintax_close
metric_moved: "First $21,420-$50,000 External ARR (15-30 Paying Locations)"
---

# AG FinTax Closing Playbook + Top 10 NJ/PA/TX/GA Outreach Pack

> **Rule 5 Gate:** Zero external emails or WhatsApp messages have been sent automatically. AG FinTax's email draft is also seeded into `/admin?tab=paperclip` (`apr_ag_fintax_close`) for 1-click Approve → Send via Resend.

---

## PRIORITY #1 WARM DEAL — AG FinTax (`Anil Grandhi` · 15 Mixed Restaurant + Hotel Locations)
- **Contact:** Anil Grandhi · `anil@agfintax.com` · Direct Phone/WhatsApp: `206-665-9906`
- **Deal Value:** `15 locations × $119/loc` (Restaurants) to `$149/prop` (Hotels) = **`$1,785–$2,235 MRR` (`$21,420–$26,820 ARR`)** — **43%–53% of Kishore's `$50K` external ARR milestone in a single partner account.**
- **Context:** Anil submitted CashCall's `/partners` form selecting `Mixed Restaurants + Hotels` and `15 locations`. That validation bug is now fixed live on `cashcall.io`.

### 1A. Ready-to-Send Email to Anil (`anil@agfintax.com`)
**Subject:** Your AG FinTax 15-location pilot (Mixed Restaurants + Hotels fixed + ready)

Hi Anil,

Saw your wholesale pilot submission come through on `cashcall.io/partners` — first, apologies if our form threw an error when you selected "Mixed Restaurants + Hotels." We caught that immediately and deployed the fix live.

I'm Syam, founder of CashCall. We operate 35+ hospitality locations ourselves and built CashCall specifically for firms like AG FinTax serving both independent restaurants and 20–150 key hotels/motels:
- **Zero manual invoice entry:** Clients snap Sysco, US Foods, Restaurant Depot, HD Supply, or utility bills on their phone; we verify line-item math and sync clean GL bills to QuickBooks Online / Xero (`±$0.02`).
- **Dual-vertical 6:00 AM WhatsApp Brief:** Restaurant clients get Prime Cost, Food/Labor % & DoorDash/Uber Eats leaks; hotel/motel clients get Occupancy, ADR, RevPAR, CPOR, Net RevPAR & uncharged Expedia/Booking virtual cards.
- **Lender-ready P&L & strict read-only CPA access:** Routine OpEx cleanly separated from CapEx/PIP, dedicated isolated PostgreSQL schema per client (55/55 RLS tables), and `CPA_READONLY` access so your staff never risks altering client books.
- **Wholesale Pilot Terms:** Start with 1–5 pilot locations free for 30 days (`$0` setup fee), then `$119/loc/mo` (Restaurants) and `$149/prop/mo` (Hotels) wholesale so AG FinTax can bundle advisory at `$250–$400/client/mo`.

Are you open to a quick 15-minute screen-share tomorrow to activate 1 restaurant + 1 hotel pilot client together?

Best,  
Syam  
Founder, CashCall.io · `founder@cashcall.io`

### 1B. Ready-to-Send WhatsApp Message (`+1-206-665-9906` — Opt-In via `/partners` Form)
> Hi Anil — Syam here, founder of CashCall.io. Saw your AG FinTax application for our 15-location CPA pilot (Mixed Restaurants + Hotels) — we fixed that form hiccup right away! Happy to spin up a free 30-day pilot workspace for 1 of your restaurant clients + 1 hotel/motel client in 15 minutes this week (`$0` setup fee, `$119/$149` wholesale). Do you have 15 mins tomorrow morning or afternoon?

### 1C. 15-Minute AG FinTax Closing Call Agenda
1. **Min 0–3 (Discovery):** Ask which of AG FinTax's 15 clients are the biggest bookkeeping headache (shoebox Sysco/Depot bills, DoorDash payouts, or motel night audits + PIP vs. OpEx tracking).
2. **Min 3–7 (Live Dual-Vertical Walkthrough):** Show `https://cashcall.io/sandbox` (toggle Restaurant ↔ Hotel/Motel) + show the **6:00 AM WhatsApp Brief** and **Lender-Ready Monthly P&L (OpEx vs. CapEx/PIP)**.
3. **Min 7–11 (CPA Security & Margin Math):** Show `/admin` isolation (`55/55 FORCE RLS`, `CPA_READONLY` role, per-client DB schema) and walk through wholesale economics:
   - AG FinTax wholesale cost: `$119/loc` (Restaurants) / `$149/prop` (Hotels)
   - Typical client advisory bundle: `$299–$399/mo`
   - **AG FinTax net new recurring advisory margin on 15 clients:** `~$2,500–$3,500/month` + 50% less invoice chasing.
4. **Min 11–15 (Close On The Call):** Pick **2 pilot clients right now** (1 restaurant + 1 motel), generate their invite links live in `/admin?tab=invites` (selecting `CPA_READONLY` or `CPA_ADVISOR` + `TRIAL_30D`), and schedule a 10-minute Day-7 check-in to roll out the remaining 13 locations.

---

## TOP 10 NJ / PA / TX / GA READY-TO-SEND OUTREACH DRAFTS

### 1. Great Restaurants NJ (`NJ` · ~10 Rooftops · `rob@metrocafenj.com`)
**Subject:** Fellow Central NJ operator — catching chicken & oil price hikes at Great Restaurants NJ  
Hi Robert, Joseph & Dennis — fellow Central NJ restaurant operator here (we run in Iselin alongside 35+ rooftops across NJ, PA, GA, TX & FL). Huge respect for what you've built across Metropolitan Café, Nonna's, and your 10 NJ venues. We built CashCall.io because we got tired of finding out 45 days late that Sysco quietly bumped protein or cheese by $0.30/lb. Every morning at 6:00 AM on WhatsApp, CashCall texts yesterday's net sales, rolling 7-day food cost, overtime drift, and exact dollar leaks — zero spreadsheets. Want to run 1 recent Sysco/US Foods invoice through `cashcall.io/audit-free` or grab 15 minutes this week? — Syam (`$149/loc/mo`, `$0` setup fee for first 50 operators).

### 2. Tiffin Indian Cuisine / Narula Group (`PA/NJ` · ~10 Rooftops · `catering@tiffin.com`)
**Subject:** Neighboring Philly/NJ Indian operator — 31% delivery fees & 6:00 AM margin brief  
Hi Munish — fellow Philly/NJ Indian restaurateur here (Royersford PA & Iselin NJ). Huge respect for scaling Tiffin to 10+ kitchens. With heavy DoorDash/Uber Eats volume and constant chicken, ghee, and cooking oil swings, we built CashCall.io so owners get a 15-second 6:00 AM WhatsApp text showing exact dollars leaked yesterday (like `"You lost $212 yesterday on chicken breast"` or `"DoorDash effective take rate hit 31.2%"`). Happy to test 1 store free for 30 days (`$0` setup fee) — open to a quick 15-min look? — Syam

### 3. 33 Restaurant Group (`TX` · 7 Rooftops · `info@33restaurants.com`)
**Subject:** Neighboring Frisco/Plano operator — 6:00 AM store-by-store Prime Cost brief  
Hi Preston — fellow North Texas operator (Frisco) and huge fan of Union Bear, Taverna Rossa, and Suburban Yacht Club. Across 7 venues, catching a $0.35/lb vendor hike or Friday dinner overtime drift before month-end saves thousands. CashCall texts your exact store-by-store Prime Cost and vendor overcharges at 6:00 AM on WhatsApp and syncs clean bills to QBO (`±$0.02`). Worth a 15-minute peek at `cashcall.io/sandbox` or a quick walkthrough this week? — Syam

### 4. Chai Pani Restaurant Group (`GA` · 5 Rooftops · `info@chaipani.com`)
**Subject:** Neighboring Atlanta Indian operator — zero-spreadsheet 6:00 AM food & labor brief  
Hi Meherwan & Molly — neighboring Metro Atlanta Indian restaurateur here, huge admirer of Chai Pani and Botiwalla. We built CashCall.io across our 35+ locations so chefs and GMs snap vendor invoices at the back door and owners wake up at 6:00 AM to a WhatsApp brief flagging silent price creep, pack-size shrinks, and shift overtime before Friday dinner hits. Would love to show you a live 60-second demo (`cashcall.io/sandbox`) or test 1 store free. — Syam

### 5. NaanStop (`GA` · 3 Rooftops · `info@gonaanstop.com`)
**Subject:** Fellow Atlanta operator — catching protein/oil creep & 3PD leaks across NaanStop  
Hi Neal & Samir — fellow Metro Atlanta Indian restaurant operator here. Given Samir's CFO lens across Buckhead, Atlantic Station, and Downtown, I think you'd appreciate CashCall: isolated Postgres DB per client, line-item invoice math verification, DoorDash/Uber Eats payout matching, and a 6:00 AM WhatsApp Prime Cost brief (`$149/store`, `$0` setup fee for first 50). Open to 15 minutes this week? — Syam

### 6. Windham Brannon — Hospitality CPA Practice (`GA` · 20+ Clients · `info@windhambrannon.com`)
**Subject:** $119/$149 CPA wholesale margin & night-audit layer for Windham Brannon hospitality clients  
Hi Windham Brannon Hospitality Team — fellow Atlanta-based hospitality operators (35+ locations). We built CashCall.io (`cashcall.io/partners`) so hospitality CPA practices stop losing hours chasing restaurant vendor invoices and hotel night-audit PDFs: automated OCR with arithmetic verification, ±$0.02 QBO sync, read-only `CPA_READONLY` portal, and separate OpEx vs. CapEx/PIP lender P&Ls at `$119/loc` (Restaurants) and `$149/prop` (Hotels) wholesale. Open to a free 30-day pilot on 1–2 client accounts? — Syam

### 7. The CJ Group / Cornwell Jackson (`TX` · 20+ Clients · `contact@thecjgroup.com`)
**Subject:** DFW restaurant & hotel back-office automation ($119/$149 CPA wholesale)  
Hi CJ Group Restaurant Advisory Team — fellow DFW operators right next door in Frisco. Saw your dedicated Dallas restaurant back-office practice and wanted to share CashCall.io: every client sits in an isolated schema (55/55 RLS), gets automated Sysco/US Foods/Depot invoice OCR + 3PD payout matching, and wakes up to a 6:00 AM WhatsApp brief while your team gets clean ±$0.02 QBO bills. Happy to spin up a free 30-day pilot on 1–2 DFW clients (`cashcall.io/partners`). — Syam

### 8. NJ / PA Hospitality CPA Partner Track (`NJ/PA` · Target: Edison/Iselin/Philly CPA Firms)
**Subject:** Cutting monthly restaurant & motel bookkeeping prep in half ($119/$149 wholesale)  
Hi `{{first_name}}` — we operate right here in Iselin NJ and Royersford PA and built CashCall.io for independent restaurant and 20–150 key motel owners. Instead of chasing paper Sysco bills and hotel night-audit packets on the 15th of next month, your clients drop them in daily, get a 6:00 AM WhatsApp cash-leak brief, and your firm logs into a read-only CPA portal with verified GL totals and OpEx vs. PIP/CapEx splits (`$119/loc` Restaurants · `$149/prop` Hotels, 30-day free pilot). Worth a 15-min look? — Syam

### 9. PA / NJ Independent & Flagged Motel Owner Track (`PA/NJ` · 20–150 Keys · I-76 / I-81 / Route 1)
**Subject:** Uncharged Expedia/Booking virtual cards at `{{property_name}}`?  
Hi `{{first_name}}` — quick question for `{{property_name}}`: how often does the front desk miss charging an Expedia or Booking.com virtual card before checkout, or does housekeeping creep to 45+ minutes per room without anyone noticing until payday? We built CashCall.io for 20–150 key motels: drop yesterday's Night Audit PDF/CSV (Opera, Cloudbeds, Choice, Wyndham — takes 4 minutes) + 1 utility or HD Supply bill, and every morning at 6:00 AM on WhatsApp you get Occupancy, ADR, RevPAR, CPOR, Net RevPAR, and exact dollar leaks. Can I text you a 64-key Harrisburg motel sample brief? (`$179/property/mo`, `$0` setup fee for first 50 properties). — Syam

### 10. TX / GA AAHOA Motel & Boutique Hotel Owner Track (`TX/GA` · 20–150 Keys · DFW / Houston / Atlanta)
**Subject:** 6:00 AM WhatsApp RevPAR, CPOR & utility-leak brief for `{{property_name}}`  
Hi `{{first_name}}` — fellow Texas & Georgia hospitality operator here. Your PMS tells you occupancy and ADR, but it doesn't alert you at 6:00 AM when electric/water per occupied room jumps 19%, when an OTA commission creeps above contracted rate, or when PIP/CapEx invoices get mixed into routine OpEx before a lender review. CashCall runs off your existing Night Audit CSV/PDF in under 15 minutes (`$179/property/mo`, `$0` setup fee for first 50 properties). Open to a 15-minute live walkthrough this week? — Syam
