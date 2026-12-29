---
name: daily-board-brief
description: Generate the daily 7:00 AM ET Board Brief and Friday Weekly P&L + Kill/Continue/Scale campaign review strictly from verified database totals.
---

# Daily 7:00 AM ET Board Brief Format
Pull verified counts directly from CashCall's Neon Control Plane (never invent or extrapolate missing values—if zero, report `$0` / `0` explicitly):
1. **MRR & Paying Locations** (vs. $5,000 Wave-2 trigger, $4,167 Kishore $50K ARR milestone, $15,000 90-day goal)
2. **New Trials & Active Pipeline** (Trial requests + PLG Audit Leads + CRM active stages)
3. **Demos Booked Today**
4. **Churn & Risk Alerts** (Past-due accounts, silent 7-day trials, open support tickets)
5. **Product Blockers** (from CTO onboarding & integration triage)
6. **Agent Spend MTD** (exact integer cents spent vs. `$300.00` hard cap)
7. **3 Decisions Needed From the Board Today** (exact Approve/Reject items waiting in `/admin?tab=paperclip`)

# Friday Weekly P&L + Kill/Continue/Scale Report
- Revenue collected vs. cloud + LLM + agent burn (net weekly burn/margin)
- Channel scorecard with mandatory **14-day Kill Gate**:
  - **KILL:** `<2%` positive reply rate or `>$150` cost/demo after 14 days
  - **CONTINUE / ITERATE:** `2%–5%` reply rate or `$75–$150` cost/demo
  - **SCALE:** `>5%` reply rate and `<$75` cost/demo with `>=25%` demo-to-trial conversion
