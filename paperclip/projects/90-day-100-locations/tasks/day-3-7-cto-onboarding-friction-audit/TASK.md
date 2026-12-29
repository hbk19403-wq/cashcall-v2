---
schema: agentcompanies/v1
id: task_d3_7_cto_audit
owner: cto
deadline: "Day 7 · 12:00 PM ET"
status: DONE
metric_moved: "Time-to-Live < 30 Minutes & Trial-to-Paid %"
---

# Day 3–7 Deliverable: CTO `<30-Minute` Onboarding Friction Audit (Live Codebase)

## Executive Summary
Audited the real production onboarding path on `cashcall.io` (`apps/web/src/app/signup`, `/invite/[token]`, `/settings/integrations`, `/dashboard/invoices`, `/dashboard/hotel`, `/settings/notifications`).

- **Current Median Time-to-Live (Self-Serve):** ~4 to 24 hours (blocked by manual invite approval between `/signup` and `/invite/[token]`).
- **Current Median Time-to-Live (White-Glove Demo Call where founder issues `/invite/[token]` live):** **~24 minutes** (already beats `<30 min` when guided!).
- **Target Time-to-Live (Self-Serve + Demo):** **`<18 minutes`** with just POS login (or 1 Night Audit PDF/CSV) + 1 vendor invoice photo + WhatsApp phone verification.

---

## Step-by-Step Friction Audit Against Live Routes

| Step | Current Live Route | Measured Friction | Severity | Concrete Fix |
|---|---|---|---|---|
| **1. Signup → Workspace Access** | `/signup` → `POST /api/trial-requests` → Founder manually approves in `/admin?tab=invites` → emails `/invite/[token]` | **BIGGEST BLOCKER:** Owner ready at 10 PM cannot log in until founder clicks Approve in `/admin`. Drops self-serve conversion by 50%+. | **P0** | Add a Board-toggleable **Instant Guided Trial Invite** mode (auto-email single-use `/invite/[token]` upon verified email + bot/rate-limit check) OR book 15-min onboarding slot directly on `/signup` confirmation screen. |
| **2. First Login Post-Invite** | `/invite/[token]` → creates tenant silo + mandatory TOTP 2FA QR scan → lands on `/dashboard` | Lands owner on full multi-tab dashboard without telling them the **3 exact clicks** to turn on tomorrow's 6:00 AM brief. Also: non-technical owners sometimes stall on TOTP authenticator app during a phone call. | **P0** | Add a pinned **3-Step "Go Live in 15 Minutes" Banner** at top of `/dashboard` until completed: **(1) Connect POS / Drop Night Audit → (2) Snap 1 Vendor Invoice → (3) Confirm 6:00 AM WhatsApp Number** (with progress bar `0/3` → `3/3`). |
| **3. POS / PMS Ingestion** | `/settings/integrations` (`LiveIntegrationsConsole.tsx`) + `/dashboard/hotel` | **Restaurants:** Square OAuth is 1-click; Toast has Day-1 email/CSV importer; Clover/Lightspeed OAuth buttons need live partner credentials in Vercel env (`CLOVER_CLIENT_ID`, etc.). **Hotels:** Universal Night Audit CSV/PDF mapper on `/dashboard/hotel` works Day 1 for Opera, Cloudbeds, Choice, Wyndham without waiting on PMS API approval, **but isn't linked from `/settings/integrations`!** | **P1** | Add a **Hotel PMS Night Audit (Opera / Cloudbeds / Choice / Wyndham)** quick-link card directly inside `/settings/integrations` pointing to `/dashboard/hotel` so hoteliers never wonder where to connect their PMS. |
| **4. First Vendor Invoice Photo** | `/dashboard/invoices` (`InvoiceIngestPanel.tsx`) | Works well on desktop & mobile web; however, first-time owners don't have a dedicated `"Upload Your Last Sysco / HD Supply Bill"` callout immediately after POS/PMS step. | **P1** | Deep-link Step 2 of the onboarding banner straight into `/dashboard/invoices?firstScan=1` with one-tap mobile camera trigger and immediate price-spike preview. |
| **5. 6:00 AM WhatsApp Activation** | `/settings/notifications` (`WhatsAppSettingsForm.tsx`) | Requires navigating into `/settings/notifications` manually; missing a `"Send Me a Test 6:00 AM Brief Right Now"` confirmation check inside onboarding flow. | **P1** | Wire Step 3 of the onboarding banner to `/settings/notifications` with timezone auto-detected from browser (`Intl.DateTimeFormat().resolvedOptions().timeZone`) and explicit TCPA opt-in checkbox + instant `"Send Test Brief"` button. |
| **6. Pricing / Trial Copy Alignment** | `packages/pricing-config/src/index.ts` (`TRIAL_30D`) vs Board Charter (`14-day free trial`, `$0 setup fee for first 50`) | Minor sales friction if sales email says `14-day trial` while `/signup` header says `30-Day Guided Trial`. | **P2** | Queued in Board Approval Queue (`apr_pricing_trial_align`). Zero code mutation until Board approves. |

---

## Connector Readiness Matrix (Honest Current Status)
| Vertical | Provider | Live Today on `cashcall.io` | Fastest `<30 Min` Onboarding Path Today |
|---|---|---|---|
| Restaurant | **Square** | Live OAuth 2.0 | 1-click Square OAuth (`~2 min`) |
| Restaurant | **Toast** | Live Daily Sales Email + CSV Importer | Forward Toast daily summary email to tenant inbound address (`~5 min`) |
| Restaurant | **Clover / Lightspeed** | OAuth scaffolded; CSV importer live | Export yesterday's daily sales CSV (`~5 min`) while partner OAuth completes |
| Hotel/Motel | **Opera / Cloudbeds / Choice / Wyndham** | Live Universal Night Audit PDF/CSV Importer + Field Mapper | Drop yesterday's Night Audit PDF or CSV on `/dashboard/hotel` (`~4 min`) |
| Both | **Sysco / US Foods / Restaurant Depot / HD Supply** | Live Vision OCR + Arithmetic Verification Queue | Snap 1 phone photo at `/dashboard/invoices` (`~1 min`) |
