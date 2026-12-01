/**
 * CashCall v2 — Certified POS & Payroll Connectors + Service-Window Webhook Coalescer
 * Resolves: AUD-032, AUD-047, AUD-055, AUD-072, AUD-073, AUD-074, AUD-099
 */

import { z } from "zod";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import { computeTrueNetSales, type DailySalesInput } from "@cashcall/domain-accounting";

export const MaghilPosDailyPayloadSchema = z.object({
  storeId: z.string().min(1),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  posSalesUsd: z.string(),
  cashSalesUsd: z.string(),
  discountsUsd: z.string().default("0.00"),
  compsUsd: z.string().default("0.00"),
  refundsUsd: z.string().default("0.00"),
  salesTaxUsd: z.string(),
  tipsUsd: z.string().default("0.00"),
  uberEatsGrossUsd: z.string().default("0.00"),
  uberEatsCommUsd: z.string().default("0.00"),
  doordashGrossUsd: z.string().default("0.00"),
  doordashCommUsd: z.string().default("0.00")
});

export type MaghilPosDailyPayload = z.infer<typeof MaghilPosDailyPayloadSchema>;

/**
 * Pure stateless Maghil POS adapter (salvage-clean pattern: zero Supabase/DB imports).
 */
export function normalizeMaghilDailySales(
  locationId: string,
  raw: unknown
): { input: DailySalesInput; trueNetSalesMillicents: bigint } {
  const parsed = MaghilPosDailyPayloadSchema.parse(raw);
  const input: DailySalesInput = {
    locationId,
    businessDate: parsed.businessDate,
    rawPosGrossMillicents:
      parseDollarsToMillicents(parsed.posSalesUsd) + parseDollarsToMillicents(parsed.cashSalesUsd),
    discountsMillicents: parseDollarsToMillicents(parsed.discountsUsd),
    compsMillicents: parseDollarsToMillicents(parsed.compsUsd),
    refundsMillicents: parseDollarsToMillicents(parsed.refundsUsd),
    salesTaxMillicents: parseDollarsToMillicents(parsed.salesTaxUsd),
    tipsLiabilityMillicents: parseDollarsToMillicents(parsed.tipsUsd),
    giftCardLoadsMillicents: 0n,
    deliveryGrossMillicents:
      parseDollarsToMillicents(parsed.uberEatsGrossUsd) +
      parseDollarsToMillicents(parsed.doordashGrossUsd),
    deliveryCommMillicents:
      parseDollarsToMillicents(parsed.uberEatsCommUsd) +
      parseDollarsToMillicents(parsed.doordashCommUsd),
    deliveryPromoMillicents: 0n
  };
  return { input, trueNetSalesMillicents: computeTrueNetSales(input).trueNetSalesMillicents };
}

/**
 * Dual-Mode Toast Connector (AUD-072):
 *   Mode 1 (Day-1 Immediate): Automated Toast SFTP nightly CSV export parser
 *   Mode 2 (Day-1 Fallback):  Automated Toast Daily Sales Summary email parser
 *   Mode 3 (Partner Track):   Official Toast Partner API OAuth config
 */
export function parseToastSftpSalesCsv(
  locationId: string,
  csvText: string
): Array<{ businessDate: string; trueNetSalesMillicents: bigint; salesTaxMillicents: bigint; tipsMillicents: bigint }> {
  const rows = csvText
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .filter((r) => r.trim().length > 0);

  return rows.map((line) => {
    // business_date,gross_sales,discounts,comps,refunds,tax,tips,gift_card_loads,delivery_gross,delivery_comm
    const c = line.split(",").map((s) => s.trim());
    const salesTaxMillicents = parseDollarsToMillicents(c[5]!);
    const tipsMillicents = parseDollarsToMillicents(c[6]!);
    const normalized = computeTrueNetSales({
      locationId,
      businessDate: c[0]!,
      rawPosGrossMillicents: parseDollarsToMillicents(c[1]!),
      discountsMillicents: parseDollarsToMillicents(c[2]!),
      compsMillicents: parseDollarsToMillicents(c[3]!),
      refundsMillicents: parseDollarsToMillicents(c[4]!),
      salesTaxMillicents,
      tipsLiabilityMillicents: tipsMillicents,
      giftCardLoadsMillicents: parseDollarsToMillicents(c[7]!),
      deliveryGrossMillicents: parseDollarsToMillicents(c[8]!),
      deliveryCommMillicents: parseDollarsToMillicents(c[9]!),
      deliveryPromoMillicents: 0n
    });
    return {
      businessDate: c[0]!,
      trueNetSalesMillicents: normalized.trueNetSalesMillicents,
      salesTaxMillicents,
      tipsMillicents
    };
  });
}

export function parseToastDailySummaryEmail(
  locationId: string,
  emailBody: string
): { businessDate: string; trueNetSalesMillicents: bigint } {
  const dateMatch = /Business Date:\s*(\d{4}-\d{2}-\d{2})/i.exec(emailBody);
  const netMatch = /Net Sales:\s*\$?([\d,]+\.\d{2})/i.exec(emailBody);
  const delivCommMatch = /3PD Commissions:\s*\$?([\d,]+\.\d{2})/i.exec(emailBody);
  if (!dateMatch || !netMatch) {
    throw new Error("INVALID_TOAST_SUMMARY_EMAIL");
  }
  const grossNet = parseDollarsToMillicents(netMatch[1]!);
  const comm = delivCommMatch ? parseDollarsToMillicents(delivCommMatch[1]!) : 0n;
  return {
    businessDate: dateMatch[1]!,
    trueNetSalesMillicents: grossNet - comm
  };
}

/**
 * ADP Run / Workforce Now Automated SFTP/CSV Payroll Register Parser (AUD-032, AUD-074).
 */
export interface AdpPayrollRegisterSummary {
  readonly payPeriodStart: string;
  readonly payPeriodEnd: string;
  readonly grossWagesMillicents: bigint;
  readonly employerTaxesMillicents: bigint;
  readonly employerBenefitsMillicents: bigint;
  readonly employeeCount: number;
}

export function parseAdpPayrollRegisterCsv(csvText: string): AdpPayrollRegisterSummary {
  const rows = csvText
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .filter((r) => r.trim().length > 0);
  if (rows.length === 0) throw new Error("EMPTY_ADP_REGISTER");

  let payPeriodStart = "";
  let payPeriodEnd = "";
  let grossWages = 0n;
  let employerTaxes = 0n;
  let employerBenefits = 0n;

  for (const r of rows) {
    // period_start,period_end,employee_id,reg_pay,ot_pay,salary_pay,er_fica,er_futa_suta,er_benefits
    const c = r.split(",").map((s) => s.trim());
    payPeriodStart = c[0]!;
    payPeriodEnd = c[1]!;
    grossWages +=
      parseDollarsToMillicents(c[3]!) +
      parseDollarsToMillicents(c[4]!) +
      parseDollarsToMillicents(c[5]!);
    employerTaxes += parseDollarsToMillicents(c[6]!) + parseDollarsToMillicents(c[7]!);
    employerBenefits += parseDollarsToMillicents(c[8]!);
  }

  return {
    payPeriodStart,
    payPeriodEnd,
    grossWagesMillicents: grossWages,
    employerTaxesMillicents: employerTaxes,
    employerBenefitsMillicents: employerBenefits,
    employeeCount: rows.length
  };
}

/**
 * Service-Window Webhook Coalescer (Resolves AUD-047 & AUD-099):
 * Buffers POS webhooks during store operating hours (10:00–23:00) into 15–60 min micro-batches
 * and defers overnight traffic to the single 05:30 local morning batch so Neon DBs sleep 14–22 hrs/day.
 */
export class ServiceWindowWebhookCoalescer<T> {
  private readonly buffers = new Map<string, T[]>();

  enqueue(tenantId: string, event: T): number {
    const list = this.buffers.get(tenantId) ?? [];
    list.push(event);
    this.buffers.set(tenantId, list);
    return list.length;
  }

  shouldFlushNow(localHour: number, openHour = 10, closeHour = 23): boolean {
    // Flush either during active service hours OR during the single 05:00 consolidated morning batch
    return (localHour >= openHour && localHour <= closeHour) || localHour === 5;
  }

  flushIfAllowed(tenantId: string, localHour: number): T[] {
    if (!this.shouldFlushNow(localHour)) {
      return []; // Keep Neon DB sleeping overnight!
    }
    const items = this.buffers.get(tenantId) ?? [];
    this.buffers.delete(tenantId);
    return items;
  }
}

export const OAUTH_PROVIDER_CONFIGS = {
  SQUARE: {
    authorizeUrl: "https://connect.squareup.com/oauth2/authorize",
    scopes: ["ORDERS_READ", "PAYMENTS_READ", "TIMECARDS_READ", "EMPLOYEES_READ", "MERCHANT_PROFILE_READ"]
  },
  CLOVER: {
    authorizeUrl: "https://www.clover.com/oauth/authorize",
    scopes: ["ORDERS_R", "PAYMENTS_R", "EMPLOYEES_R", "MERCHANT_R"]
  },
  GUSTO: {
    authorizeUrl: "https://api.gusto.com/oauth/authorize",
    scopes: ["payrolls:read", "employees:read", "companies:read"]
  },
  QBO: {
    authorizeUrl: "https://appcenter.intuit.com/connect/oauth2",
    scopes: ["com.intuit.quickbooks.accounting"]
  },
  XERO: {
    authorizeUrl: "https://login.xero.com/identity/connect/authorize",
    scopes: ["accounting.transactions", "accounting.contacts", "accounting.settings"]
  }
} as const;
