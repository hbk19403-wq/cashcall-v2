/**
 * CashCall.io — Paperclip AI Seed Data (10-Agent Org Chart, Day 1–7 Sprint Tasks,
 * and Ready-to-Approve Board Queue Drafts).
 *
 * Wave 1 (ACTIVE Day 1): ceo ($55), cmo ($50), sales-sdr ($70), cto ($70) = $245/mo (< $300 cap).
 * Wave 2 (PAUSED until $5,000 MRR): customer-success, partnerships, content-creative, qa-compliance.
 * Wave 3 (PAUSED until $10,000 MRR): engineer, data-finance.
 *
 * All external comms, spend, hiring, pricing, and releases start strictly as PENDING in the
 * Board Approval Queue — zero auto-sending or auto-spending.
 */

export type PaperclipAgentStatus = "ACTIVE" | "PAUSED_PENDING_APPROVAL" | "PAUSED_BY_BOARD";
export type PaperclipTaskStatus = "PENDING" | "IN_PROGRESS" | "QUEUED_FOR_APPROVAL" | "DONE" | "KILLED";
export type PaperclipApprovalCategory =
  | "EXTERNAL_EMAIL"
  | "WHATSAPP_OUTREACH"
  | "MARKETING_CONTENT"
  | "BUDGET_SPEND"
  | "HIRING_AGENT"
  | "PRICING_CHANGE"
  | "PRODUCT_RELEASE";

export interface SeedPaperclipAgent {
  readonly slug: string;
  readonly displayName: string;
  readonly reportsTo: string;
  readonly wave: 1 | 2 | 3;
  readonly status: PaperclipAgentStatus;
  readonly monthlyBudgetCents: number;
  readonly heartbeatCron: string;
  readonly primaryMetric: string;
  readonly charterSummary: string;
}

export interface SeedPaperclipTask {
  readonly id: string;
  readonly sprintWindow: string;
  readonly title: string;
  readonly ownerSlug: string;
  readonly deadlineLabel: string;
  readonly definitionOfDone: string;
  readonly metricMoved: string;
  readonly status: PaperclipTaskStatus;
  readonly deliverableMd: string;
}

export interface SeedPaperclipApproval {
  readonly id: string;
  readonly category: PaperclipApprovalCategory;
  readonly requestedBySlug: string;
  readonly title: string;
  readonly summary: string;
  readonly draftContent: string;
  readonly estimatedCostCents: number;
  readonly metricMoved: string;
  readonly complianceCheck: string;
}

export const PAPERCLIP_SEED_AGENTS: readonly SeedPaperclipAgent[] = [
  {
    slug: "ceo",
    displayName: "CEO Agent",
    reportsTo: "board",
    wave: 1,
    status: "ACTIVE",
    monthlyBudgetCents: 5500,
    heartbeatCron: "30 6 * * *",
    primaryMetric: "Paying Locations, MRR & Agent Burn < $300/mo",
    charterSummary:
      "Runs CashCall through department heads. Delivers 7:00 AM ET Board Brief & Friday Weekly P&L + 14-day Kill/Continue/Scale campaign report."
  },
  {
    slug: "cmo",
    displayName: "CMO Agent",
    reportsTo: "ceo",
    wave: 1,
    status: "ACTIVE",
    monthlyBudgetCents: 5000,
    heartbeatCron: "0 8 * * 1-5",
    primaryMetric: "Inbound Demo Leads & Hook CTR",
    charterSummary:
      "Owns money-leak positioning, LinkedIn, Instagram Reels, YouTube Shorts, SEO, and ICP filters. Covers Content hooks in Wave 1."
  },
  {
    slug: "sales-sdr",
    displayName: "Head of Sales / SDR Agent",
    reportsTo: "ceo",
    wave: 1,
    status: "ACTIVE",
    monthlyBudgetCents: 7000,
    heartbeatCron: "0 9,14 * * 1-5",
    primaryMetric: "Qualified Demos Booked (Target: 300 in 90d)",
    charterSummary:
      "Builds 2,000-owner ICP list criteria (PA, NJ, NY, TX, FL, CA, IL, GA), drafts 3-touch sequences, and books 15-min demos. Never sends without Board approval."
  },
  {
    slug: "cto",
    displayName: "CTO / Product Agent",
    reportsTo: "ceo",
    wave: 1,
    status: "ACTIVE",
    monthlyBudgetCents: 7000,
    heartbeatCron: "0 10 * * 1-5",
    primaryMetric: "Time-to-Live < 30 min & Zero Security Regressions",
    charterSummary:
      "Audits <30-min onboarding friction, prioritizes POS/PMS connectors (Toast, Square, Clover, Lightspeed, Opera, Cloudbeds, Choice, Wyndham), triages bugs."
  },
  {
    slug: "customer-success",
    displayName: "Customer Success Agent",
    reportsTo: "ceo",
    wave: 2,
    status: "PAUSED_PENDING_APPROVAL",
    monthlyBudgetCents: 5500,
    heartbeatCron: "0 11 * * 1-5",
    primaryMetric: "Trial-to-Paid %, Churn < 3%, Brief Open Rate > 85%",
    charterSummary:
      "Wave 2 ($5,000 MRR unlock). White-glove POS/PMS onboarding, 6:00 AM Brief training, churn saves, and demo brief walkthroughs."
  },
  {
    slug: "partnerships",
    displayName: "Partnerships Agent",
    reportsTo: "ceo",
    wave: 2,
    status: "PAUSED_PENDING_APPROVAL",
    monthlyBudgetCents: 5500,
    heartbeatCron: "0 10 * * 1,4",
    primaryMetric: "Partner-Sourced Paying Locations (CPAs, AAHOA, POS Resellers)",
    charterSummary:
      "Wave 2 ($5,000 MRR unlock). Works the 50-partner pipeline: AAHOA chapters, state restaurant associations, hospitality CPAs, POS resellers, SBA lenders."
  },
  {
    slug: "content-creative",
    displayName: "Content & Creative Agent",
    reportsTo: "cmo",
    wave: 2,
    status: "PAUSED_PENDING_APPROVAL",
    monthlyBudgetCents: 5500,
    heartbeatCron: "0 9 * * 1,3,5",
    primaryMetric: "Short-Form Views & Demo Landing CVR",
    charterSummary:
      "Wave 2 ($5,000 MRR unlock). Ad copy, landing pages, dollar-saved case studies, testimonial scripts, and trade-show QR flyers."
  },
  {
    slug: "qa-compliance",
    displayName: "QA / Compliance Agent",
    reportsTo: "ceo",
    wave: 2,
    status: "PAUSED_PENDING_APPROVAL",
    monthlyBudgetCents: 4500,
    heartbeatCron: "0 12 * * 1-5",
    primaryMetric: "Zero Compliance Violations & 100% Claim Accuracy",
    charterSummary:
      "Wave 2 ($5,000 MRR unlock). Checks every external message for honest financial math, privacy, and strict TCPA/WhatsApp opt-in compliance."
  },
  {
    slug: "engineer",
    displayName: "Engineer Agent",
    reportsTo: "cto",
    wave: 3,
    status: "PAUSED_PENDING_APPROVAL",
    monthlyBudgetCents: 10500,
    heartbeatCron: "0 11 * * 1-5",
    primaryMetric: "Feature Velocity & 100% Green Security/Formula Tests",
    charterSummary:
      "Wave 3 ($10,000 MRR unlock). Builds features, connector fixes, and tests. Deploys strictly after CTO review + Board approval."
  },
  {
    slug: "data-finance",
    displayName: "Data / Finance Agent",
    reportsTo: "ceo",
    wave: 3,
    status: "PAUSED_PENDING_APPROVAL",
    monthlyBudgetCents: 5000,
    heartbeatCron: "0 7 * * 1,5",
    primaryMetric: "MRR, CAC, LTV, Unit Economics & OCR Accuracy > 98%",
    charterSummary:
      "Wave 3 ($10,000 MRR unlock). Tracks real MRR, CAC payback, LTV, vendor OCR arithmetic accuracy, and food/labor/CPOR benchmarks."
  }
];

export const PAPERCLIP_SEED_TASKS: readonly SeedPaperclipTask[] = [
  {
    id: "task_d1_2_icp",
    sprintWindow: "Day 1-2",
    title: "Build ICP List Criteria & Sourcing Playbook (1,000 Restaurants + 1,000 Motels)",
    ownerSlug: "sales-sdr",
    deadlineLabel: "Day 2 · 6:00 PM ET",
    definitionOfDone:
      "Exact 8-state (PA, NJ, NY, TX, FL, CA, IL, GA) filter queries, owner-operator scoring rubric, CSV schema, and TCPA-safe mobile/WhatsApp opt-in capture path documented in paperclip/projects/90-day-100-locations/tasks/day-1-2-icp-lead-lists/TASK.md.",
    metricMoved: "Top-of-Funnel Qualified Demo Pool (2,000 Owners)",
    status: "DONE",
    deliverableMd:
      "Completed in `paperclip/projects/90-day-100-locations/tasks/day-1-2-icp-lead-lists/TASK.md`: State-by-state quota split (250/state across PA, NJ, NY, TX, FL, CA, IL, GA), NAICS 722511/721110 + Google Maps/State Lodging Registry + Apollo owner filters targeting family-owned Indian, Mexican, Chinese, pizza, diner, and 20–150 key motel operators, plus CSV import template."
  },
  {
    id: "task_d1_3_hooks",
    sprintWindow: "Day 1-3",
    title: "Create 10 Ready-to-Film Money-Leak Hooks (Owner Language)",
    ownerSlug: "cmo",
    deadlineLabel: "Day 3 · 6:00 PM ET",
    definitionOfDone:
      "10 ready-to-shoot 30–45s vertical video scripts & LinkedIn/Reels/Shorts headlines anchored on exact dollars lost yesterday, queued in Board Approval Queue.",
    metricMoved: "Inbound Demo Leads & Hook CTR",
    status: "QUEUED_FOR_APPROVAL",
    deliverableMd:
      "Completed & queued (`apr_ten_money_leak_hooks`): 10 full hooks including 'You lost $212 yesterday on a chicken price hike', 'DoorDash & Uber Eats took 31% yesterday', 'Your night audit is lying to you', '3 Expedia virtual cards sat uncharged ($642)', and 6 more owner-language scripts in `paperclip/projects/90-day-100-locations/tasks/day-1-3-ten-money-leak-hooks/TASK.md`."
  },
  {
    id: "task_d3_5_sequence",
    sprintWindow: "Day 3-5",
    title: "Draft 3-Touch Outreach Sequences (Email + Opt-In WhatsApp + 15-Min Call Script)",
    ownerSlug: "sales-sdr",
    deadlineLabel: "Day 5 · 6:00 PM ET",
    definitionOfDone:
      "Complete Restaurant track + Motel/Hotel track copy (3 emails, TCPA-compliant WhatsApp opt-in flow, 15-min demo call script + 6 objection handlers) queued for Board approval.",
    metricMoved: "Qualified Demos Booked (Target: 300 in 90d)",
    status: "QUEUED_FOR_APPROVAL",
    deliverableMd:
      "Completed & queued (`apr_restaurant_3touch_seq`, `apr_motel_3touch_seq`, `apr_whatsapp_optin_templates`). Full copy stored in `paperclip/projects/90-day-100-locations/tasks/day-3-5-three-touch-outreach-sequence/TASK.md`."
  },
  {
    id: "task_d3_7_cto_audit",
    sprintWindow: "Day 3-7",
    title: "CTO <30-Minute Onboarding Friction Audit (Live Codebase Review)",
    ownerSlug: "cto",
    deadlineLabel: "Day 7 · 12:00 PM ET",
    definitionOfDone:
      "Real code-level audit of /signup, /invite/[token], /settings/integrations, /dashboard/invoices, /dashboard/hotel, and /settings/notifications identifying every blocker to <30-min time-to-value.",
    metricMoved: "Time-to-Live < 30 min & Trial-to-Paid %",
    status: "DONE",
    deliverableMd:
      "Completed in `paperclip/projects/90-day-100-locations/tasks/day-3-7-cto-onboarding-friction-audit/TASK.md`: Identified 6 real code friction points (e.g., manual admin approval gate on /signup before workspace access, 2FA setup timing during first mobile scan, missing guided 3-step /welcome wizard chaining POS/PMS -> 1 invoice photo -> WhatsApp opt-in, and TRIAL_30D vs 14-day copy alignment)."
  },
  {
    id: "task_d5_7_brief_samples",
    sprintWindow: "Day 5-7",
    title: "Create 6:00 AM Brief Demo Samples (1 Restaurant + 1 Motel)",
    ownerSlug: "ceo",
    deadlineLabel: "Day 7 · 12:00 PM ET",
    definitionOfDone:
      "Two exact WhatsApp/SMS demo scripts (Spice Garden Grill in Edison, NJ + Pinecrest Inn 64-key Motel in Harrisburg, PA) showing dollars leaked yesterday, labeled clearly as sample demo fixtures.",
    metricMoved: "Demo-to-Trial Close Rate",
    status: "DONE",
    deliverableMd:
      "Completed in `paperclip/projects/90-day-100-locations/tasks/day-5-7-six-am-brief-demo-samples/TASK.md` (labeled sample demo fixtures per engineering honesty rules; zero database writes)."
  },
  {
    id: "task_d7_board_packet",
    sprintWindow: "Day 7",
    title: "Day 7 Board Packet: Pipeline, 30-Day Content Calendar, 50 Target Partners & Blockers",
    ownerSlug: "ceo",
    deadlineLabel: "Day 7 · 7:00 AM ET",
    definitionOfDone:
      "Complete 30-day multi-channel content calendar, 50 named hospitality partnership targets (AAHOA chapters, state associations, CPA firms, POS resellers, SBA lenders), and prioritized product blockers.",
    metricMoved: "Paying Locations (Path to 100 in 90d)",
    status: "DONE",
    deliverableMd:
      "Completed in `paperclip/projects/90-day-100-locations/tasks/day-7-ceo-board-packet/TASK.md` with all 50 partnership targets, 30-day calendar, and ranked CTO blockers."
  }
];

export const PAPERCLIP_SEED_APPROVALS: readonly SeedPaperclipApproval[] = [
  {
    id: "apr_ag_fintax_close",
    category: "EXTERNAL_EMAIL",
    requestedBySlug: "sales-sdr",
    title: "WARM DEAL ($21.4K+ ARR): Close AG FinTax (Anil Grandhi · 15 Mixed Restaurant + Hotel Locations)",
    summary:
      "Anil Grandhi (anil@agfintax.com, 206-665-9906) applied for a 15-location Mixed Restaurants + Hotels CPA Wholesale Pilot. Closing this single firm delivers ~$1,785-$2,235 MRR (>42% of Kishore's $50K ARR milestone). Approve to unlock 1-click Resend delivery.",
    draftContent:
      "TO: anil@agfintax.com\nSUBJECT: Your AG FinTax 15-location pilot (Mixed Restaurants + Hotels fixed + ready)\n\nHi Anil,\n\nSaw your wholesale pilot submission come through on cashcall.io/partners — first, apologies if our form threw an error when you selected 'Mixed Restaurants + Hotels.' We caught that immediately and deployed the fix live.\n\nI'm Syam, founder of CashCall. We operate 35+ hospitality locations ourselves and built CashCall specifically for firms like AG FinTax serving both independent restaurants and 20-150 key hotels/motels:\n- Zero manual invoice entry: Clients snap Sysco, US Foods, Restaurant Depot, HD Supply, or utility bills on their phone; we verify line-item math and sync clean GL bills to QuickBooks Online / Xero (±$0.02).\n- Dual-vertical 6:00 AM WhatsApp Brief: Restaurant clients get Prime Cost, Food/Labor % & DoorDash/Uber Eats leaks; hotel/motel clients get Occupancy, ADR, RevPAR, CPOR, Net RevPAR & uncharged Expedia/Booking virtual cards.\n- Lender-ready P&L & strict read-only CPA access: Routine OpEx cleanly separated from CapEx/PIP, dedicated isolated PostgreSQL schema per client (55/55 RLS tables), and CPA_READONLY access.\n- Wholesale Pilot Terms: Start with 1-5 pilot locations free for 30 days ($0 setup fee), then $119/loc/mo (Restaurants) and $149/prop/mo (Hotels) wholesale.\n\nAre you open to a quick 15-minute screen-share tomorrow to activate 1 restaurant + 1 hotel pilot client together?\n\nBest,\nSyam\nFounder, CashCall.io · founder@cashcall.io",
    estimatedCostCents: 0,
    metricMoved: "Paying Locations (+15) & $21,420+ External ARR",
    complianceCheck:
      "PASS: Warm inbound opt-in applicant from /partners, accurate live wholesale pricing ($119/$149), honest product capabilities."
  },
  {
    id: "apr_pricing_trial_align",
    category: "PRICING_CHANGE",
    requestedBySlug: "ceo",
    title: "Board Decision: Align Live cashcall.io Trial (30d -> 14d) & First-50 No-Setup Banner",
    summary:
      "Live cashcall.io currently displays 30-Day Guided Trial and $149/$179 Annual ($169/$199 M2M). Board charter specifies 14-day free trial and flat $149/$179 with $0 setup fee for first 50 customers. Approve to authorize CTO PR updating packages/pricing-config & Stripe trial_period_days.",
    draftContent:
      "PROPOSED CHANGE (NOT YET APPLIED):\n- Trial length: 30 days -> 14-day free trial (TRIAL_14D display + Stripe checkout trial_period_days: 14)\n- Founding Cohort Banner: 'First 50 Founding Locations: $0 Setup Fee'\n- Headline rates: Restaurants $149/location/mo · Hotels/Motels (20-150 keys) $179/property/mo\n\nReject this item if you want to keep live 30-day trial + Annual/M2M tiers as-is.",
    estimatedCostCents: 0,
    metricMoved: "Trial-to-Paid Conversion Speed (14d vs 30d)",
    complianceCheck:
      "Single-source-of-truth check: must update packages/pricing-config/src/index.ts, /pricing, /signup, Stripe checkout session, and pricing unit tests in one atomic PR."
  },
  {
    id: "apr_restaurant_3touch_seq",
    category: "EXTERNAL_EMAIL",
    requestedBySlug: "sales-sdr",
    title: "Restaurant 3-Touch Cold Email Sequence + 15-Min Demo Script (PA/NJ/NY/TX/FL/CA/IL/GA)",
    summary:
      "Ready-to-send 3-email sequence + 15-minute phone demo script targeting independent Indian, Mexican, Chinese, pizza & diner owners using plain dollar-leak language.",
    draftContent:
      "EMAIL 1 (Day 1) — Subject: Quick question on your chicken & oil invoices at {{restaurant_name}}\n\nHi {{first_name}},\n\nQuick question — did Sysco or Restaurant Depot quietly raise your chicken, oil, or cheese price by $0.20-$0.40/lb this month without telling you?\n\nWe run 35+ restaurants ourselves and built CashCall because we hated waiting 45 days for a P&L only to find out we leaked $3,000+ in food cost, overtime, and DoorDash fees.\n\nEvery morning at 6:00 AM on WhatsApp, CashCall texts you yesterday's sales, real food & labor %, and exact dollar leaks like: 'You lost $212 yesterday on a chicken breast price hike.' Zero spreadsheets.\n\nWant me to run 1 of your last vendor invoices through it free and text you what a 6:00 AM brief looks like for {{restaurant_name}}?\n\n— Syam, Founder at CashCall.io ($149/mo · $0 setup fee for our first 50 owners)\n\n---\nEMAIL 2 (Day 3) — Subject: DoorDash took 31% yesterday?\n\nHi {{first_name}},\n\nMost owners I talk to think delivery apps take 20-25%. Once promos, missed-item chargebacks, and marketplace tax mismatches hit, we routinely see 29-33% walk out the door.\n\nCashCall matches your POS sales to DoorDash/Uber Eats payouts automatically and flags every dollar missing before 6:00 AM.\n\nWorth a 15-minute screen-share this week? Reply 'DEMO' or grab a 1-min test at cashcall.io/sandbox.\n\n---\nEMAIL 3 (Day 7) — Subject: Should I close the file for {{restaurant_name}}?\n\nHi {{first_name}}, last note — we're waiving setup fees for our first 50 independent restaurants ($149/loc/mo after a free trial). If you'd rather just see a sample 6:00 AM WhatsApp brief for a store like yours, reply 'SAMPLE' and I'll send it over.",
    estimatedCostCents: 0,
    metricMoved: "Qualified Restaurant Demos Booked",
    complianceCheck:
      "PASS: Zero invented customer claims, accurate pricing, plain owner language, CAN-SPAM unsubscribe footer required before send."
  },
  {
    id: "apr_motel_3touch_seq",
    category: "EXTERNAL_EMAIL",
    requestedBySlug: "sales-sdr",
    title: "Motel & Hotel (20-150 Keys) 3-Touch Cold Email Sequence + 15-Min Call Script",
    summary:
      "Ready-to-send 3-email sequence targeting family-owned independent & limited-service motels/hotels (20-150 keys) focused on uncharged Expedia/Booking VCCs, housekeeping overtime, and night-audit leakage.",
    draftContent:
      "EMAIL 1 (Day 1) — Subject: Uncharged Expedia/Booking virtual cards at {{property_name}}?\n\nHi {{first_name}},\n\nWhen we audit 40-100 room motels and hotels, the #1 silent leak we catch isn't occupancy — it's Expedia/Booking.com virtual credit cards that never got charged at check-in, OTA commissions creeping past 18-22%, and housekeeping running 45+ minutes per checkout.\n\nWe built CashCall.io so you don't have to dig through night-audit PDFs or spreadsheets. Drop in your night audit + vendor bills, and every morning at 6:00 AM on WhatsApp you get: Occupancy, ADR, RevPAR, Cost Per Occupied Room (CPOR), Net RevPAR, and exact dollar leaks from yesterday.\n\nCan I show you a 15-minute walkthrough using a real 64-key motel brief this week?\n\n— Syam, Founder at CashCall.io ($179/property/mo · $0 setup fee for first 50 properties)\n\n---\nEMAIL 2 (Day 3) — Subject: Your night audit is only half the story\n\nHi {{first_name}},\n\nYour PMS tells you ADR and Occupancy — it doesn't tell you if electric/water per occupied room jumped 19%, if HD Supply raised linen prices, or if a virtual card expired uncollected.\n\nCashCall pulls it into one 6:00 AM WhatsApp text + a lender-ready P&L separating OpEx from PIP/CapEx. Reply 'DEMO' for a quick 15-min look.\n\n---\nEMAIL 3 (Day 7) — Subject: Free 6:00 AM brief sample for {{property_name}}\n\nHi {{first_name}}, closing the loop — if you want to test CashCall with one night-audit export + one utility or HD Supply bill (takes <30 min, $0 setup fee for first 50 properties), reply 'YES' and I'll set it up personally.",
    estimatedCostCents: 0,
    metricMoved: "Qualified Hotel/Motel Demos Booked",
    complianceCheck:
      "PASS: Honest PMS import positioning (Night Audit CSV/PDF live Day 1, no fake API claims), accurate $179/property pricing."
  },
  {
    id: "apr_whatsapp_optin_templates",
    category: "WHATSAPP_OUTREACH",
    requestedBySlug: "sales-sdr",
    title: "TCPA-Compliant Opt-In WhatsApp Demo Templates (Restaurant + Motel)",
    summary:
      "Meta/TCPA-compliant WhatsApp messages sent ONLY after an owner explicitly opts in via email reply, /signup, /audit-free, phone call, or trade-show QR scan.",
    draftContent:
      "[TRIGGER: SENT ONLY AFTER EXPLICIT OWNER OPT-IN]\n\nTEMPLATE 1 (Restaurant Sample Brief Preview):\nHi {{first_name}} — Syam from CashCall.io here as requested! Here's what a 6:00 AM brief looks like:\n\n📍 SAMPLE STORE — Yesterday\n• Net Sales: $6,840\n• Food Cost (7d): 33.8% (Target 29%) 🔴\n• Labor: 28.4% (3.2 hrs OT on Dinner) ⚠️\n• Alerts: You lost $212 yesterday on a Sysco chicken breast hike ($2.89 -> $3.42/lb) + DoorDash took 31.2% ($418).\n\nWant to run your store's numbers in a quick 15-min Zoom? Reply 1 for today or 2 for tomorrow. (Reply STOP anytime)\n\n---\nTEMPLATE 2 (Motel/Hotel 20-150 Keys Sample Brief Preview):\nHi {{first_name}} — Syam from CashCall.io as requested! Here's a 6:00 AM motel brief sample:\n\n🏨 SAMPLE 64-KEY MOTEL — Night Audit\n• Occ: 78.1% (50/64) | ADR: $104.50 | RevPAR: $81.64\n• CPOR: $28.40 | Net RevPAR: $59.46\n• Alerts: 2 Expedia virtual cards uncharged ($386) 🔴 + Housekeeping ran 42 min/room (+4.5 hrs OT).\n\nReply 1 for a 15-min walkthrough on your property's night audit. (Reply STOP anytime)",
    estimatedCostCents: 0,
    metricMoved: "WhatsApp Demo Reply Rate & Booked Demos",
    complianceCheck:
      "PASS: Opt-in trigger enforced, explicit 'SAMPLE' labels, STOP opt-out included, zero cold WhatsApp blasting."
  },
  {
    id: "apr_ten_money_leak_hooks",
    category: "MARKETING_CONTENT",
    requestedBySlug: "cmo",
    title: "10 Owner-Language Short-Form Video & Ad Hooks (Reels / Shorts / LinkedIn)",
    summary:
      "10 scroll-stopping hooks targeting family restaurant & motel owners around silent cash leakage—ready to film or post once approved.",
    draftContent:
      "1. 'You lost $212 yesterday on a chicken breast price hike — and your bookkeeper won't tell you for 45 days.'\n2. 'DoorDash and Uber Eats took 31% of your sales yesterday. Here's the exact line item they hid.'\n3. 'Your motel night audit is lying to you — it shows 82% occupancy while 3 Expedia virtual cards sit uncharged.'\n4. 'Why family restaurant owners who work 70 hours a week still wonder where the cash went on Friday.'\n5. 'Your Sysco rep didn't raise your case price — they shrunk the case from 40 lbs to 35 lbs.'\n6. 'Housekeeping just took 46 minutes per room on 28 checkouts. That quiet overtime cost you $340 this week.'\n7. 'If you check WhatsApp before coffee, why is your P&L trapped in a 12-tab spreadsheet you open once a quarter?'\n8. 'One running toilet in Room 214 spiked your water cost per occupied room 24% — here's how to catch it in 48 hours.'\n9. 'Stop letting your CPA charge you $600/mo just to tell you last month was bad. Fix Tuesday on Wednesday at 6:00 AM.'\n10. 'Built by operators running 35+ locations: 1 vendor invoice photo + POS login = live in under 30 minutes.'",
    estimatedCostCents: 0,
    metricMoved: "Inbound Demo Leads & Hook CTR",
    complianceCheck:
      "PASS: Illustrative operator scenarios; ensure on-screen caption labels sample numbers as illustrative where shown."
  },
  {
    id: "apr_enrichment_budget_49",
    category: "BUDGET_SPEND",
    requestedBySlug: "sales-sdr",
    title: "Spend Request: $49 Email & Owner Verification Credits (2,000 ICP Leads)",
    summary:
      "Verify direct owner emails & business phone lines for the first 1,000 independent restaurants + 1,000 motels across PA, NJ, NY, TX, FL, CA, IL, GA. Keeps total Wave 1 monthly burn at $294/mo (under $300 hard cap).",
    draftContent:
      "BUDGET LINE ITEM:\n- Vendor: MillionVerifier / Apollo Starter Enrichment Credits\n- Amount: $49.00 one-time / Month 1 (4,900 cents)\n- Expected Yield: 1,600+ deliverable owner emails (<2% bounce rate to protect sender domain reputation)\n- Total Wave 1 Monthly Ceiling Check: $245.00 agent caps + $49.00 = $294.00 <= $300.00 hard Board cap.",
    estimatedCostCents: 4900,
    metricMoved: "Deliverability > 98% & Qualified Demos Booked",
    complianceCheck:
      "PASS: Within $300/month hard pre-$5K MRR budget cap ($6.00 reserve remaining). Requires Board click before any purchase."
  }
];
