import { URLSearchParams } from "node:url";
import {
  computeRatioBpsOrNull,
  divRoundHalfEven,
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import {
  computeRestaurantDailyKpisV2,
  type DayDataState
} from "@cashcall/domain-accounting";
import { computeDailyProfitDigestSummary, type DailyProfitDigestSummary } from "@cashcall/integrations";
import type { Sql } from "./server-auth";
import { resolveTenantSchemaName, tenantSchemaExists } from "./tenant-silo";

export interface TenantDailyDigestFormatted {
  readonly netSales: string;
  readonly cogs: string;
  readonly grossProfit: string;
  readonly grossMarginPct: string;
  readonly burdenedLabor: string;
  readonly primeCostPct: string;
  readonly foodCostPct: string;
  readonly laborCostPct: string;
  readonly ownerMadePerDay: string;
  readonly ownerDailyProfitMarginPct: string;
}

export interface TenantDailyDigestResult {
  readonly tenantId: string;
  readonly restaurantName: string;
  readonly businessDate: string;
  readonly dayState: DayDataState;
  readonly missingInputs: readonly string[];
  readonly isLiveData: boolean;
  readonly isReadyToSend: boolean;
  readonly summary: DailyProfitDigestSummary | null;
  readonly formatted: TenantDailyDigestFormatted;
  readonly htmlEmail: string;
  readonly plainText: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function daysInCalendarMonth(isoDate: string): bigint {
  const [yStr, mStr] = isoDate.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return 30n;
  return BigInt(new Date(Date.UTC(y, m, 0)).getUTCDate());
}

export function renderDailyProfitEmailHtml(params: {
  readonly summary: DailyProfitDigestSummary;
  readonly isLiveData: boolean;
  readonly dashboardUrl?: string | undefined;
}): string {
  const s = params.summary;
  const f = s.formatted;
  const rest = escapeHtml(s.restaurantName);
  const dateStr = escapeHtml(s.businessDate);
  const dashUrl = params.dashboardUrl || "https://cashcall.io/dashboard";
  const badge = params.isLiveData
    ? "LIVE STORE LEDGER · 6:00 AM PROFIT BRIEF"
    : "SAMPLE PREVIEW · CONNECT POS FOR LIVE STORE DATA";

  return `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:580px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:14px;">
    <div style="font-weight:800;font-size:18px;color:#34d399;margin-bottom:6px;">⚡ CashCall · 6:00 AM Daily Profit Brief</div>
    <div style="font-size:11px;letter-spacing:0.06em;color:#a7f3d0;font-weight:700;margin-bottom:14px;">${badge}</div>
    <h1 style="font-size:22px;margin:0 0 6px 0;color:#ffffff;">${rest}</h1>
    <div style="font-size:13px;color:#94a3b8;margin-bottom:18px;">Business Date: ${dateStr}</div>

    <div style="background:#064e3b;border:1px solid #10b981;border-radius:12px;padding:18px;margin-bottom:14px;">
      <div style="font-size:11px;font-weight:700;color:#a7f3d0;letter-spacing:0.05em;">YOU MADE YESTERDAY (DAILY OWNER EARNINGS)</div>
      <div style="font-size:32px;font-weight:900;color:#ecfdf5;margin-top:4px;">${escapeHtml(f.ownerMadePerDay)} <span style="font-size:14px;font-weight:600;color:#6ee7b7;">/ day</span></div>
      <div style="font-size:13px;color:#d1fae5;margin-top:4px;">${escapeHtml(f.ownerDailyProfitMarginPct)} net profit margin</div>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
      <tr>
        <td style="width:50%;padding:12px;background:#1e293b;border-radius:10px;vertical-align:top;">
          <div style="font-size:11px;color:#94a3b8;font-weight:700;">GROSS MARGIN %</div>
          <div style="font-size:24px;font-weight:800;color:#34d399;margin-top:4px;">${escapeHtml(f.grossMarginPct)}</div>
          <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">${escapeHtml(f.grossProfit)} gross on ${escapeHtml(f.netSales)} net sales</div>
        </td>
        <td style="width:10px;"></td>
        <td style="width:50%;padding:12px;background:#1e293b;border-radius:10px;vertical-align:top;">
          <div style="font-size:11px;color:#94a3b8;font-weight:700;">PRIME COST %</div>
          <div style="font-size:24px;font-weight:800;color:#f8fafc;margin-top:4px;">${escapeHtml(f.primeCostPct)}</div>
          <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">Food ${escapeHtml(f.foodCostPct)} · Labor ${escapeHtml(f.laborCostPct)}</div>
        </td>
      </tr>
    </table>

    <div style="margin:20px 0;">
      <a href="${dashUrl}" style="display:inline-block;background:#10b981;color:#022c22;font-weight:800;padding:12px 22px;border-radius:10px;text-decoration:none;">
        Open Live Store Command Center →
      </a>
    </div>

    <div style="font-size:11.5px;color:#64748b;border-top:1px solid #1e293b;padding-top:12px;">
      Sent from your isolated CashCall tenant database · Manage brief schedule at
      <a href="https://cashcall.io/settings/notifications" style="color:#34d399;">cashcall.io/settings/notifications</a>
    </div>
  </div>
  `.trim();
}

function renderPartialOrUnsyncedEmailHtml(params: {
  readonly restaurantName: string;
  readonly businessDate: string;
  readonly dayState: DayDataState;
  readonly missingInputs: readonly string[];
  readonly formatted: TenantDailyDigestFormatted;
  readonly dashboardUrl?: string | undefined;
}): string {
  const rest = escapeHtml(params.restaurantName);
  const dateStr = escapeHtml(params.businessDate);
  const dashUrl = params.dashboardUrl || "https://cashcall.io/dashboard";
  const missingLabel =
    params.missingInputs.length > 0 ? escapeHtml(params.missingInputs.join(", ")) : "none";
  const badge =
    params.dayState === "UNSYNCED"
      ? "NO DATA SYNCED · WAITING ON POS / INVOICE FEEDS"
      : `PARTIAL LEDGER · MISSING: ${missingLabel.toUpperCase()}`;

  return `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:580px;margin:0 auto;padding:24px;background:#0f172a;color:#f8fafc;border-radius:14px;">
    <div style="font-weight:800;font-size:18px;color:#34d399;margin-bottom:6px;">⚡ CashCall · 6:00 AM Daily Profit Brief</div>
    <div style="font-size:11px;letter-spacing:0.06em;color:#fde68a;font-weight:700;margin-bottom:14px;">${badge}</div>
    <h1 style="font-size:22px;margin:0 0 6px 0;color:#ffffff;">${rest}</h1>
    <div style="font-size:13px;color:#94a3b8;margin-bottom:18px;">Business Date: ${dateStr} · Status: ${escapeHtml(params.dayState)}</div>

    <div style="background:#1e293b;border:1px solid #f59e0b;border-radius:12px;padding:16px;margin-bottom:14px;">
      <div style="font-size:12px;font-weight:700;color:#fde68a;">PARTIAL / INCOMPLETE INPUTS (ZERO ESTIMATES APPLIED)</div>
      <div style="font-size:13px;color:#e2e8f0;margin-top:6px;">
        Missing data feeds: <strong>${missingLabel}</strong>. CashCall never substitutes default percentages or sample figures for missing ledgers.
      </div>
    </div>

    <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
      <tr>
        <td style="width:50%;padding:12px;background:#1e293b;border-radius:10px;vertical-align:top;">
          <div style="font-size:11px;color:#94a3b8;font-weight:700;">NET SALES</div>
          <div style="font-size:22px;font-weight:800;color:#34d399;margin-top:4px;">${escapeHtml(params.formatted.netSales)}</div>
        </td>
        <td style="width:10px;"></td>
        <td style="width:50%;padding:12px;background:#1e293b;border-radius:10px;vertical-align:top;">
          <div style="font-size:11px;color:#94a3b8;font-weight:700;">LABOR / FOOD / PRIME</div>
          <div style="font-size:14px;font-weight:700;color:#f8fafc;margin-top:6px;">
            Food: ${escapeHtml(params.formatted.foodCostPct)} · Labor: ${escapeHtml(params.formatted.laborCostPct)}<br/>
            Prime: ${escapeHtml(params.formatted.primeCostPct)} · Owner Net: ${escapeHtml(params.formatted.ownerMadePerDay)}
          </div>
        </td>
      </tr>
    </table>

    <div style="margin:20px 0;">
      <a href="${dashUrl}" style="display:inline-block;background:#10b981;color:#022c22;font-weight:800;padding:12px 22px;border-radius:10px;text-decoration:none;">
        Connect Missing Feeds in CashCall →
      </a>
    </div>
  </div>
  `.trim();
}

/**
 * Computes a tenant's daily profit brief strictly from stored tenant-silo ledgers.
 * Engineering rules:
 *   - Zero tenant-ID special cases (all tenants run through identical code).
 *   - Zero invented default percentages (never substitutes 26.4%, 28.0%, 14.97%, or $6,420).
 *   - Missing inputs are marked PARTIAL or UNSYNCED and named explicitly.
 */
export async function computeTenantDailyDigest(params: {
  readonly sql: Sql | null;
  readonly tenantId: string;
  readonly fallbackName?: string | undefined;
}): Promise<TenantDailyDigestResult> {
  let restaurantName = params.fallbackName || "Your Hospitality Group";
  let businessDate = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  let netSalesMc: bigint | null = null;
  let foodCostMc: bigint | null = null;
  let laborMc: bigint | null = null;
  let overheadMc: bigint | null = null;
  let totalHoursMicro: bigint | null = null;

  if (params.sql) {
    try {
      const tenantRows = (await params.sql`
        SELECT display_name FROM tenants WHERE id = ${params.tenantId} LIMIT 1
      `) as Array<{ display_name: string }>;
      if (tenantRows[0]?.display_name) {
        restaurantName = tenantRows[0].display_name;
      }

      const schemaName = resolveTenantSchemaName(params.tenantId);
      if (await tenantSchemaExists(params.sql, schemaName)) {
        const txRes = await params.sql.transaction([
          params.sql.query(`SET LOCAL app.role = 'SYSTEM_WORKER'`),
          params.sql.query(`SET LOCAL app.tenant_schema = '${schemaName}'`),
          params.sql.query(`
            SELECT
              business_date::text AS business_date,
              COUNT(*)::int AS row_cnt,
              COALESCE(SUM(true_net_sales_millicents), 0)::text AS sales_mc
            FROM "${schemaName}".daily_sales_ledgers
            GROUP BY business_date
            ORDER BY business_date DESC
            LIMIT 1
          `),
          params.sql.query(`
            SELECT
              COUNT(*)::int AS row_cnt,
              COALESCE(SUM(hourly_regular_millicents + hourly_overtime_millicents + salaried_prorated_millicents + employer_burden_millicents), 0)::text AS labor_mc,
              COALESCE(SUM(total_hours_micro), 0)::text AS hours_micro
            FROM "${schemaName}".daily_labor_ledgers
            WHERE business_date = (
              SELECT MAX(business_date) FROM "${schemaName}".daily_sales_ledgers
            )
          `),
          params.sql.query(`
            SELECT
              COUNT(*)::int AS row_cnt,
              COALESCE(SUM(food_subtotal_millicents), 0)::text AS food_mc
            FROM "${schemaName}".invoices
            WHERE math_verified = TRUE
              AND invoice_date = (
                SELECT MAX(business_date) FROM "${schemaName}".daily_sales_ledgers
              )
          `),
          params.sql.query(`
            SELECT
              COUNT(*)::int AS row_cnt,
              COALESCE(SUM(amount_millicents), 0)::text AS monthly_overhead_mc
            FROM "${schemaName}".overhead_entries
            WHERE date_trunc('month', period_month) = date_trunc(
              'month',
              (SELECT MAX(business_date) FROM "${schemaName}".daily_sales_ledgers)
            )
          `)
        ]);

        const salesRows = (txRes[2] ?? []) as Array<{
          business_date: string;
          row_cnt: number;
          sales_mc: string;
        }>;
        const laborRows = (txRes[3] ?? []) as Array<{
          row_cnt: number;
          labor_mc: string;
          hours_micro: string;
        }>;
        const foodRows = (txRes[4] ?? []) as Array<{
          row_cnt: number;
          food_mc: string;
        }>;
        const overheadRows = (txRes[5] ?? []) as Array<{
          row_cnt: number;
          monthly_overhead_mc: string;
        }>;

        if (salesRows[0] && salesRows[0].row_cnt > 0) {
          businessDate = salesRows[0].business_date;
          netSalesMc = BigInt(salesRows[0].sales_mc);

          if (laborRows[0] && laborRows[0].row_cnt > 0) {
            laborMc = BigInt(laborRows[0].labor_mc);
            totalHoursMicro = BigInt(laborRows[0].hours_micro);
          }
          if (foodRows[0] && foodRows[0].row_cnt > 0) {
            foodCostMc = BigInt(foodRows[0].food_mc);
          }
          if (overheadRows[0] && overheadRows[0].row_cnt > 0) {
            const monthDays = daysInCalendarMonth(businessDate);
            overheadMc = divRoundHalfEven(BigInt(overheadRows[0].monthly_overhead_mc), monthDays);
          }
        }
      }
    } catch {
      /* Leave inputs as null so result is marked UNSYNCED — never invent figures */
    }
  }

  const kpis = computeRestaurantDailyKpisV2({
    locationId: `rollup_${params.tenantId}`,
    businessDate,
    isSynced: netSalesMc !== null,
    trueNetSalesMillicents: netSalesMc,
    foodCostMillicents: foodCostMc,
    burdenedLaborMillicents: laborMc,
    dailyOverheadMillicents: overheadMc,
    totalHoursMicro
  });

  const grossProfitMc =
    netSalesMc !== null && foodCostMc !== null ? netSalesMc - foodCostMc : null;
  const grossMarginBps =
    grossProfitMc !== null && netSalesMc !== null
      ? computeRatioBpsOrNull(grossProfitMc, netSalesMc)
      : null;

  const formatted: TenantDailyDigestFormatted = {
    netSales: formatMillicentsToUsdOrNoData(kpis.trueNetSalesMillicents),
    cogs: formatMillicentsToUsdOrNoData(kpis.foodCostMillicents),
    grossProfit: formatMillicentsToUsdOrNoData(grossProfitMc),
    grossMarginPct: formatBpsPercentOrNoData(grossMarginBps),
    burdenedLabor: formatMillicentsToUsdOrNoData(kpis.burdenedLaborMillicents),
    primeCostPct: formatBpsPercentOrNoData(kpis.primeCostBps),
    foodCostPct: formatBpsPercentOrNoData(kpis.foodCostBps),
    laborCostPct: formatBpsPercentOrNoData(kpis.laborCostBps),
    ownerMadePerDay: formatMillicentsToUsdOrNoData(kpis.operatingProfitMillicents, {
      showPlusSign: true
    }),
    ownerDailyProfitMarginPct: formatBpsPercentOrNoData(kpis.operatingMarginBps)
  };

  if (
    kpis.dayState === "SYNCED" &&
    netSalesMc !== null &&
    foodCostMc !== null &&
    laborMc !== null &&
    overheadMc !== null
  ) {
    const summary = computeDailyProfitDigestSummary({
      restaurantName,
      businessDate,
      netSalesMillicents: netSalesMc,
      cogsMillicents: foodCostMc,
      burdenedLaborMillicents: laborMc,
      dailyOperatingOverheadMillicents: overheadMc
    });
    const htmlEmail = renderDailyProfitEmailHtml({ summary, isLiveData: true });
    const plainText = [
      `CashCall 6:00 AM Daily Profit Brief — ${summary.restaurantName} (${summary.businessDate})`,
      `You Made Yesterday: ${summary.formatted.ownerMadePerDay}/day (${summary.formatted.ownerDailyProfitMarginPct} net margin)`,
      `Gross Margin: ${summary.formatted.grossMarginPct} (${summary.formatted.grossProfit} on ${summary.formatted.netSales} net sales)`,
      `Prime Cost: ${summary.formatted.primeCostPct} (Food ${summary.formatted.foodCostPct} · Labor ${summary.formatted.laborCostPct})`,
      `Open Dashboard: https://cashcall.io/dashboard`
    ].join("\n");

    return {
      tenantId: params.tenantId,
      restaurantName,
      businessDate,
      dayState: kpis.dayState,
      missingInputs: kpis.missingInputs,
      isLiveData: true,
      isReadyToSend: true,
      summary,
      formatted,
      htmlEmail,
      plainText
    };
  }

  const htmlEmail = renderPartialOrUnsyncedEmailHtml({
    restaurantName,
    businessDate,
    dayState: kpis.dayState,
    missingInputs: kpis.missingInputs,
    formatted
  });

  const plainText = [
    `CashCall 6:00 AM Daily Profit Brief — ${restaurantName} (${businessDate}) [${kpis.dayState}]`,
    kpis.missingInputs.length > 0
      ? `Missing inputs (no estimates substituted): ${kpis.missingInputs.join(", ")}`
      : `Activity: ${kpis.dayState}`,
    `Net Sales: ${formatted.netSales}`,
    `Prime Cost: ${formatted.primeCostPct} (Food ${formatted.foodCostPct} · Labor ${formatted.laborCostPct})`,
    `Owner Earnings: ${formatted.ownerMadePerDay}`,
    `Open Dashboard: https://cashcall.io/dashboard`
  ].join("\n");

  return {
    tenantId: params.tenantId,
    restaurantName,
    businessDate,
    dayState: kpis.dayState,
    missingInputs: kpis.missingInputs,
    isLiveData: kpis.dayState !== "UNSYNCED",
    isReadyToSend: kpis.dayState === "PARTIAL" || kpis.dayState === "ZERO_ACTIVITY",
    summary: null,
    formatted,
    htmlEmail,
    plainText
  };
}

export async function sendDailyBriefEmailViaResend(params: {
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
}): Promise<{ sent: boolean; providerId?: string | undefined; reason?: string | undefined }> {
  const apiKey = process.env["RESEND_API_KEY"];
  if (!apiKey) return { sent: false, reason: "RESEND_API_KEY_MISSING" };
  const from = process.env["RESEND_FROM_EMAIL"] || "CashCall Daily Brief <onboarding@cashcall.io>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        reply_to: "support@cashcall.io",
        subject: params.subject,
        html: params.html,
        text: params.text
      })
    });
    if (!res.ok) {
      return { sent: false, reason: `RESEND_HTTP_${res.status}` };
    }
    const json = (await res.json().catch(() => ({}))) as { id?: string };
    return { sent: true, providerId: json.id };
  } catch {
    return { sent: false, reason: "RESEND_NETWORK_ERROR" };
  }
}

/**
 * Dispatches the 6:00 AM Daily Profit Brief via Twilio WhatsApp (preferred) or SMS fallback.
 * Activates automatically as soon as TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and either
 * TWILIO_WHATSAPP_FROM or TWILIO_SMS_FROM are configured in Vercel.
 */
export async function sendDailyBriefViaTwilio(params: {
  readonly toE164: string;
  readonly bodyText: string;
}): Promise<{ sent: boolean; channel?: "WHATSAPP" | "SMS" | undefined; sid?: string | undefined; reason?: string | undefined }> {
  const accountSid = process.env["TWILIO_ACCOUNT_SID"];
  const authToken = process.env["TWILIO_AUTH_TOKEN"];
  const waFrom = process.env["TWILIO_WHATSAPP_FROM"];
  const smsFrom = process.env["TWILIO_SMS_FROM"] || process.env["TWILIO_FROM_NUMBER"];

  if (!accountSid || !authToken) {
    return { sent: false, reason: "TWILIO_CREDENTIALS_MISSING" };
  }
  const cleanTo = params.toE164.trim();
  if (!/^\+\d{8,15}$/.test(cleanTo)) {
    return { sent: false, reason: "INVALID_E164_PHONE" };
  }

  const useWhatsapp = Boolean(waFrom);
  const fromVal = useWhatsapp
    ? waFrom!.startsWith("whatsapp:")
      ? waFrom!
      : `whatsapp:${waFrom!}`
    : smsFrom;
  if (!fromVal) {
    return { sent: false, reason: "TWILIO_FROM_NUMBER_MISSING" };
  }

  const toVal = useWhatsapp ? `whatsapp:${cleanTo}` : cleanTo;
  const basic = Buffer.from(`${accountSid}:${authToken}`, "utf8").toString("base64");
  const form = new URLSearchParams({
    From: fromVal,
    To: toVal,
    Body: params.bodyText
  });

  try {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: form.toString()
      }
    );
    if (!res.ok) {
      return { sent: false, reason: `TWILIO_HTTP_${res.status}` };
    }
    const json = (await res.json().catch(() => ({}))) as { sid?: string };
    return {
      sent: true,
      channel: useWhatsapp ? "WHATSAPP" : "SMS",
      sid: json.sid
    };
  } catch {
    return { sent: false, reason: "TWILIO_NETWORK_ERROR" };
  }
}
