/**
 * CashCall — Professional Branded HTML Email Signatures & Outreach Templates
 * Engineered with table-based inline CSS for pixel-perfect rendering in Microsoft Outlook
 * (Web, Mac, Windows Classic/New), Apple Mail, and Gmail dark/light modes.
 */

export type CashCallMailboxPersona = "founder" | "support" | "info";

export interface SignaturePersonaConfig {
  readonly key: CashCallMailboxPersona;
  readonly label: string;
  readonly fullName: string;
  readonly roleTitle: string;
  readonly email: string;
  readonly secondaryLine: string;
  readonly tagline: string;
}

export const CASHCALL_SIGNATURE_PERSONAS: Record<CashCallMailboxPersona, SignaturePersonaConfig> = {
  founder: {
    key: "founder",
    label: "founder@cashcall.io (Syam Ameya)",
    fullName: "Syam Ameya",
    roleTitle: "Founder & CEO",
    email: "founder@cashcall.io",
    secondaryLine: "support@cashcall.io · https://cashcall.io",
    tagline: "Built by 35+ unit restaurant operators · Know your exact daily profit at 6:00 AM"
  },
  support: {
    key: "support",
    label: "support@cashcall.io (Customer Onboarding)",
    fullName: "CashCall Onboarding & Support",
    roleTitle: "Restaurant Success Team",
    email: "support@cashcall.io",
    secondaryLine: "https://cashcall.io/settings/integrations · https://cashcall.io",
    tagline: "Dedicated isolated database silos · ±$0.02 verified QBO/Xero accounting"
  },
  info: {
    key: "info",
    label: "info@cashcall.io (Partnerships & CPA Desk)",
    fullName: "CashCall Partnerships",
    roleTitle: "Hospitality & CPA Channel Desk",
    email: "info@cashcall.io",
    secondaryLine: "https://cashcall.io/partners · https://cashcall.io",
    tagline: "$119/loc/mo wholesale CPA partner tier · Automated AP & vendor price-guard"
  }
};

function escHtml(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates an Outlook-safe table-layout rich HTML email signature using CashCall's hosted logo
 * (`https://cashcall.io/cashcall-logo.png`), Slate (#0F172A) & Emerald (#059669 / #10B981) palette.
 */
export function buildOutlookSignatureHtml(persona: CashCallMailboxPersona): string {
  const p = CASHCALL_SIGNATURE_PERSONAS[persona];
  return [
    `<table cellpadding="0" cellspacing="0" border="0" style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:540px;border-collapse:collapse;margin-top:16px;color:#0f172a;">`,
    `  <tr>`,
    `    <td style="padding-bottom:12px;border-bottom:2px solid #10b981;">`,
    `      <table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">`,
    `        <tr>`,
    `          <td style="vertical-align:top;padding-right:14px;">`,
    `            <a href="https://cashcall.io" style="text-decoration:none;">`,
    `              <img src="https://cashcall.io/cashcall-logo.png" alt="CashCall" width="52" height="52" style="display:block;width:52px;height:52px;border-radius:10px;border:1px solid #cbd5e1;" />`,
    `            </a>`,
    `          </td>`,
    `          <td style="vertical-align:top;">`,
    `            <div style="font-size:16px;font-weight:800;color:#0f172a;line-height:1.25;margin:0;">${escHtml(p.fullName)}</div>`,
    `            <div style="font-size:12.5px;font-weight:600;color:#059669;line-height:1.35;margin:2px 0 4px 0;">${escHtml(p.roleTitle)} &nbsp;|&nbsp; <span style="color:#0f172a;">CashCall</span></div>`,
    `            <div style="font-size:12px;color:#334155;line-height:1.4;">`,
    `              <a href="mailto:${escHtml(p.email)}" style="color:#0f172a;text-decoration:none;font-weight:600;">${escHtml(p.email)}</a>`,
    `              &nbsp;&middot;&nbsp;`,
    `              <a href="https://cashcall.io" style="color:#059669;text-decoration:none;font-weight:600;">cashcall.io</a>`,
    `              &nbsp;&middot;&nbsp;`,
    `              <span style="color:#64748b;">GA &middot; TX &middot; NJ &middot; PA &middot; FL</span>`,
    `            </div>`,
    `          </td>`,
    `        </tr>`,
    `      </table>`,
    `    </td>`,
    `  </tr>`,
    `  <tr>`,
    `    <td style="padding-top:10px;">`,
    `      <div style="font-size:11.5px;color:#475569;margin-bottom:8px;">${escHtml(p.tagline)}</div>`,
    `      <table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">`,
    `        <tr>`,
    `          <td style="padding-right:6px;">`,
    `            <a href="https://cashcall.io/sandbox" style="display:inline-block;background-color:#0f172a;color:#ffffff;font-size:11px;font-weight:700;padding:5px 10px;border-radius:6px;text-decoration:none;">30-Sec Live Demo &rarr;</a>`,
    `          </td>`,
    `          <td style="padding-right:6px;">`,
    `            <a href="https://cashcall.io/audit-free" style="display:inline-block;background-color:#059669;color:#ffffff;font-size:11px;font-weight:700;padding:5px 10px;border-radius:6px;text-decoration:none;">Free Invoice Audit</a>`,
    `          </td>`,
    `          <td>`,
    `            <a href="https://cashcall.io/partners" style="display:inline-block;background-color:#ecfdf5;color:#065f46;border:1px solid #10b981;font-size:11px;font-weight:700;padding:4px 9px;border-radius:6px;text-decoration:none;">CPA Partners ($119/loc)</a>`,
    `          </td>`,
    `        </tr>`,
    `      </table>`,
    `    </td>`,
    `  </tr>`,
    `  <tr>`,
    `    <td style="padding-top:8px;font-size:10px;color:#94a3b8;line-height:1.35;">`,
    `      Bank-grade per-tenant database isolation &middot; Zero vendor pricing data resale &middot; Need help? <a href="mailto:support@cashcall.io" style="color:#64748b;text-decoration:underline;">support@cashcall.io</a>`,
    `    </td>`,
    `  </tr>`,
    `</table>`
  ].join("\n");
}

export function buildOutlookSignaturePlainText(persona: CashCallMailboxPersona): string {
  const p = CASHCALL_SIGNATURE_PERSONAS[persona];
  return [
    `${p.fullName}`,
    `${p.roleTitle} | CashCall`,
    `${p.email} · https://cashcall.io`,
    `30-Sec Demo: https://cashcall.io/sandbox | Free Audit: https://cashcall.io/audit-free`
  ].join("\n");
}

export interface ProfessionalEmailTemplate {
  readonly id: string;
  readonly name: string;
  readonly audience: string;
  readonly recommendedFrom: CashCallMailboxPersona;
  readonly subject: string;
  readonly plainBody: string;
  readonly htmlBody: string;
}

export function getCashCallEmailTemplates(): readonly ProfessionalEmailTemplate[] {
  const founderSigHtml = buildOutlookSignatureHtml("founder");
  const supportSigHtml = buildOutlookSignatureHtml("support");
  const founderSigPlain = buildOutlookSignaturePlainText("founder");
  const supportSigPlain = buildOutlookSignaturePlainText("support");

  const wrapHtml = (inner: string, sigHtml: string) =>
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.65;color:#0f172a;max-width:600px;">${inner}${sigHtml}</div>`;

  return [
    {
      id: "tpl_multi_unit_operator",
      name: "1. Multi-Unit Restaurant Group — Free Overcharge Audit",
      audience: "Founders, CEOs & CFOs (3–50+ locations)",
      recommendedFrom: "founder",
      subject: "Peer operator note — free 30-day vendor overcharge check for {{Restaurant Group}}",
      plainBody: [
        "Hi {{First Name}},",
        "",
        "Fellow multi-unit restaurateur here — our team operates 35+ locations across GA, TX, NJ, PA, and FL, and I've followed {{Restaurant Group}} closely.",
        "",
        "Across our own kitchens, we built CashCall (https://cashcall.io) to close the two biggest margin leaks between delivery day and the month-end P&L:",
        "• Silent Vendor Price Creep: Auto-reads Sysco, US Foods, PFG, Restaurant Depot & specialty purveyor invoices, catches SKU hikes line-by-line, and drafts 1-tap vendor credit disputes.",
        "• 6:00 AM Daily Profit Brief: Shows exact owner earnings ($/day), Gross Margin %, and Prime Cost % per store — synced cleanly to QuickBooks Online / Xero within ±$0.02 inside a dedicated isolated database.",
        "",
        "No sales call needed — explore our 30-second live interactive demo (no login) at https://cashcall.io/sandbox, or drop 1–10 recent invoices into https://cashcall.io/audit-free for an instant quantified recovery report.",
        "",
        "Best regards,",
        founderSigPlain
      ].join("\n"),
      htmlBody: wrapHtml(
        [
          `<p style="margin:0 0 12px 0;">Hi {{First Name}},</p>`,
          `<p style="margin:0 0 12px 0;">Fellow multi-unit restaurateur here &mdash; our team operates <strong>35+ locations across GA, TX, NJ, PA, and FL</strong>, and I&apos;ve followed <strong>{{Restaurant Group}}</strong> closely.</p>`,
          `<p style="margin:0 0 10px 0;">Across our own kitchens, we built <a href="https://cashcall.io" style="color:#059669;font-weight:700;text-decoration:none;">CashCall</a> to close the two biggest margin leaks between delivery day and the month-end P&amp;L:</p>`,
          `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f8fafc;border-left:3px solid #10b981;margin:0 0 14px 0;">`,
          `  <tr><td style="padding:12px 14px;font-size:13.5px;color:#1e293b;">`,
          `    <div style="margin-bottom:6px;"><strong>&bull; Silent Vendor Price Creep:</strong> Auto-reads Sysco, US Foods, PFG, Restaurant Depot &amp; specialty purveyor invoices, flags SKU hikes line-by-line, and drafts 1-tap credit disputes.</div>`,
          `    <div><strong>&bull; 6:00 AM Daily Profit Brief:</strong> Shows exact owner earnings (<strong>$/day</strong>), <strong>Gross Margin %</strong>, and Prime Cost % per store &mdash; synced to QuickBooks/Xero (&plusmn;$0.02) in a dedicated isolated database.</div>`,
          `  </td></tr>`,
          `</table>`,
          `<p style="margin:0 0 14px 0;">No sales call needed &mdash; preview the <a href="https://cashcall.io/sandbox" style="color:#059669;font-weight:700;">30-second live demo (no login)</a> or drop 1&ndash;10 recent invoices into our <a href="https://cashcall.io/audit-free" style="color:#059669;font-weight:700;">Free Vendor Overcharge Audit</a> for an instant quantified recovery report.</p>`,
          `<p style="margin:0 0 4px 0;">Best regards,</p>`
        ].join(""),
        founderSigHtml
      )
    },
    {
      id: "tpl_cpa_wholesale",
      name: "2. Hospitality CPA / Bookkeeping Firm — $119/loc Wholesale Partner",
      audience: "Managing Partners & Fractional Restaurant CFOs",
      recommendedFrom: "founder",
      subject: "$119/loc wholesale AP + ±$0.02 QBO sync for {{Firm Name}}'s restaurant clients",
      plainBody: [
        "Hi {{First Name}},",
        "",
        "Big fan of {{Firm Name}}'s hospitality accounting focus. We operate 35+ restaurant rooftops across GA, TX, NJ, PA, and FL and built CashCall (https://cashcall.io/partners) after getting tired of paying $350–$450/store for bloated ERPs that still left bookkeepers manually coding broadliner PDFs.",
        "",
        "What your firm gets on our Wholesale CPA Partner Tier ($119/location/month, $0 onboarding):",
        "• ±$0.02 Math-Verified OCR: Invoices never auto-post to QuickBooks Online or Xero unless line items + tax + surcharges balance within two cents.",
        "• Dedicated Isolated Client Databases: Every client sits in its own isolated PostgreSQL schema with a per-tenant encryption key (zero vendor data resale).",
        "• Multi-Client Partner Switcher + 6:00 AM Owner Briefs: Owners wake up to yesterday's exact profit ($/day) & Gross Margin % — cutting ad-hoc P&L emails to your team.",
        "",
        "Open to testing a free 30-day pilot on 1–3 of your messiest multi-unit restaurant clients this month?",
        "",
        "Best regards,",
        founderSigPlain
      ].join("\n"),
      htmlBody: wrapHtml(
        [
          `<p style="margin:0 0 12px 0;">Hi {{First Name}},</p>`,
          `<p style="margin:0 0 12px 0;">Big fan of <strong>{{Firm Name}}</strong>&apos;s hospitality accounting focus. We operate 35+ restaurant rooftops across GA, TX, NJ, PA, and FL and built <a href="https://cashcall.io/partners" style="color:#059669;font-weight:700;text-decoration:none;">CashCall</a> after getting tired of $350&ndash;$450/store ERPs that still left bookkeepers manually coding broadliner PDFs.</p>`,
          `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f8fafc;border-left:3px solid #0f172a;margin:0 0 14px 0;">`,
          `  <tr><td style="padding:12px 14px;font-size:13.5px;color:#1e293b;">`,
          `    <div style="margin-bottom:6px;"><strong>&bull; $119/loc/mo Wholesale ($0 onboarding):</strong> Saves clients $3,500+/store/yr vs. Restaurant365.</div>`,
          `    <div style="margin-bottom:6px;"><strong>&bull; &plusmn;$0.02 Math-Verified OCR:</strong> Auto-isolates fuel/drop fees out of Food COGS before posting to QBO/Xero.</div>`,
          `    <div><strong>&bull; Isolated Per-Client Silos:</strong> Dedicated schema + per-tenant AES-256-GCM encryption key (zero distributor data resale).</div>`,
          `  </td></tr>`,
          `</table>`,
          `<p style="margin:0 0 14px 0;">Open to running a <strong>free 30-day pilot on 1&ndash;3 client rooftops</strong> this month? Full partner breakdown here: <a href="https://cashcall.io/partners" style="color:#059669;font-weight:700;">cashcall.io/partners</a>.</p>`,
          `<p style="margin:0 0 4px 0;">Best regards,</p>`
        ].join(""),
        founderSigHtml
      )
    },
    {
      id: "tpl_day3_followup",
      name: "3. Day-3 Quick Follow-Up Bump (70% of Replies)",
      audience: "No-reply follow-up on same thread",
      recommendedFrom: "founder",
      subject: "Re: Peer operator note — free 30-day vendor overcharge check for {{Company}}",
      plainBody: [
        "Hi {{First Name}},",
        "",
        "Quick bump in case this got buried during service — figured I'd share our 30-second interactive sandbox directly so you don't even need a call to see how the 6:00 AM daily profit brief & vendor price-creep alerts look:",
        "https://cashcall.io/sandbox",
        "",
        "If you'd like me to unlock a private 30-day free trial ($0 due today, 1-click cancel anytime) for one {{Company}} store, just reply 'yes' and I'll send your isolated workspace link.",
        "",
        "Best,",
        founderSigPlain
      ].join("\n"),
      htmlBody: wrapHtml(
        [
          `<p style="margin:0 0 12px 0;">Hi {{First Name}},</p>`,
          `<p style="margin:0 0 12px 0;">Quick bump in case this got buried during service &mdash; figured I&apos;d share our <a href="https://cashcall.io/sandbox" style="color:#059669;font-weight:700;">30-second interactive sandbox</a> so you don&apos;t even need a call to see how the <strong>6:00 AM daily profit brief</strong> &amp; vendor price-creep alerts look.</p>`,
          `<p style="margin:0 0 14px 0;">If you&apos;d like a private <strong>30-day free trial</strong> ($0 due today, cancel anytime in 1 click) for one {{Company}} store, just reply &ldquo;yes&rdquo; and I&apos;ll send over your isolated workspace link.</p>`,
          `<p style="margin:0 0 4px 0;">Best,</p>`
        ].join(""),
        founderSigHtml
      )
    },
    {
      id: "tpl_trial_welcome_support",
      name: "4. White-Glove 30-Day Trial Welcome & Onboarding",
      audience: "Approved trial customers & newly signed CPA pilots",
      recommendedFrom: "support",
      subject: "Welcome to CashCall — Your 15-Minute Setup Checklist ({{Restaurant Name}})",
      plainBody: [
        "Hi {{First Name}},",
        "",
        "Welcome to CashCall! Your isolated database silo for {{Restaurant Name}} is provisioned and ready.",
        "",
        "Here is your 15-minute setup checklist (zero recipe entry required):",
        "1. Connect POS & Accounting (3 min): https://cashcall.io/settings/integrations (Square OAuth, Toast Day-1 email/CSV, QuickBooks Online)",
        "2. Sync Latest Payroll Register (2 min): Upload your ADP / Gusto / Paychex CSV on the same page for true burdened labor %",
        "3. Upload 3 Recent Vendor Invoices (3 min): https://cashcall.io/dashboard/invoices (Sysco, US Foods, PFG, Restaurant Depot)",
        "4. Send Your First 6:00 AM Profit Brief (1 min): https://cashcall.io/settings/notifications",
        "",
        "Reply directly to this email anytime and our team will jump on a quick Zoom to walk through setup with you.",
        "",
        "Warm regards,",
        supportSigPlain
      ].join("\n"),
      htmlBody: wrapHtml(
        [
          `<p style="margin:0 0 12px 0;">Hi {{First Name}},</p>`,
          `<p style="margin:0 0 12px 0;">Welcome to <strong>CashCall</strong>! Your dedicated, isolated database silo for <strong>{{Restaurant Name}}</strong> is live and ready.</p>`,
          `<p style="margin:0 0 8px 0;"><strong>Your 15-Minute Day-1 Setup Checklist</strong> (zero recipe entry required):</p>`,
          `<ol style="margin:0 0 14px 0;padding-left:20px;color:#1e293b;font-size:13.5px;">`,
          `  <li style="margin-bottom:6px;"><strong>Connect POS &amp; Accounting (3 min):</strong> <a href="https://cashcall.io/settings/integrations" style="color:#059669;font-weight:600;">Open Integrations</a> (Square, Toast, QuickBooks Online, Xero, Clover)</li>`,
          `  <li style="margin-bottom:6px;"><strong>Upload Latest Payroll Register (2 min):</strong> Drop an ADP / Gusto / Paychex CSV for exact burdened labor %</li>`,
          `  <li style="margin-bottom:6px;"><strong>Upload 3 Recent Invoices (3 min):</strong> <a href="https://cashcall.io/dashboard/invoices" style="color:#059669;font-weight:600;">Open Invoices &amp; OCR</a> (Sysco, US Foods, Depot, local purveyors)</li>`,
          `  <li><strong>Trigger Your First 6:00 AM Profit Brief (1 min):</strong> <a href="https://cashcall.io/settings/notifications" style="color:#059669;font-weight:600;">Open Brief Settings</a></li>`,
          `</ol>`,
          `<p style="margin:0 0 14px 0;">Just reply to this email anytime and we&apos;ll happily walk through setup with you on a 10-minute screen share.</p>`,
          `<p style="margin:0 0 4px 0;">Warm regards,</p>`
        ].join(""),
        supportSigHtml
      )
    }
  ];
}

/** Builds an Outlook on the Web (`outlook.office.com`) pre-filled compose deeplink. */
export function buildOutlookComposeUrl(params: {
  readonly to?: string | undefined;
  readonly subject: string;
  readonly body: string;
}): string {
  const parts: string[] = [];
  if (params.to) parts.push(`to=${encodeURIComponent(params.to)}`);
  parts.push(`subject=${encodeURIComponent(params.subject)}`);
  parts.push(`body=${encodeURIComponent(params.body)}`);
  return `https://outlook.office.com/mail/deeplink/compose?${parts.join("&")}`;
}
