/**
 * CashCall v2.0 — Phase 3 Hotel Service-Period Utility & Vendor Cost Accrual Engine
 *
 * Spreads monthly utility bills (electric, gas, water, sewer) and multi-day vendor
 * invoices cleanly across [servicePeriodStart, servicePeriodEnd] using Hamilton
 * largest-remainder allocation so SUM(daily accruals) === invoice bucket total
 * with ZERO penny drift and ZERO single-day CPOR spikes.
 *
 * Strictly isolates CapEx/PIP and surcharges out of CPOR while reconciling
 * SUM(OpEx) + SUM(CapEx/PIP) + SUM(Surcharges + Tax - Discounts) === SUM(Invoices).
 */

import { sumBigInts } from "@cashcall/domain-money";
import { accrueAmountOverServicePeriod } from "@cashcall/domain-accounting";
import type {
  ExpenseClassification,
  HotelCporBucket,
  ProcessedHotelInvoiceResult
} from "@cashcall/ocr-pipeline";

export interface DailyCostAccrualEntry {
  readonly locationId: string;
  readonly businessDate: string; // YYYY-MM-DD
  readonly sourceType: "INVOICE" | "PAYROLL";
  readonly sourceId: string;
  readonly cporBucket: HotelCporBucket;
  readonly expenseClassification: ExpenseClassification;
  readonly accruedMillicents: bigint;
  readonly servicePeriodStart: string;
  readonly servicePeriodEnd: string;
}

/**
 * Generates exact daily accrual rows for a verified hotel invoice.
 * Unverified / HITL-routed invoices (`eligibleForPnlAndCpor === false`) produce ZERO accruals.
 */
export function buildDailyAccrualsForVerifiedHotelInvoice(
  locationId: string,
  invoice: ProcessedHotelInvoiceResult
): DailyCostAccrualEntry[] {
  if (!invoice.eligibleForPnlAndCpor) {
    return [];
  }

  const bucketAmounts: Array<{
    cporBucket: HotelCporBucket;
    expenseClassification: ExpenseClassification;
    amountMillicents: bigint;
  }> = [
    {
      cporBucket: "LINENS_AMENITIES",
      expenseClassification: "OPEX",
      amountMillicents: invoice.opexLinensAmenitiesMillicents
    },
    {
      cporBucket: "BREAKFAST_FNB",
      expenseClassification: "OPEX",
      amountMillicents: invoice.opexBreakfastFnbMillicents
    },
    {
      cporBucket: "ROOM_UTILITIES",
      expenseClassification: "OPEX",
      amountMillicents: invoice.opexUtilitiesMillicents
    },
    {
      cporBucket: "MAINTENANCE_OPEX",
      expenseClassification: "OPEX",
      amountMillicents: invoice.opexMaintenanceMillicents
    },
    {
      cporBucket: "CAPEX_PIP",
      expenseClassification: "CAPEX_PIP",
      amountMillicents: invoice.capexPipSubtotalMillicents
    }
  ];

  const entries: DailyCostAccrualEntry[] = [];
  for (const item of bucketAmounts) {
    if (item.amountMillicents === 0n) continue;
    const slices = accrueAmountOverServicePeriod({
      totalAmountMillicents: item.amountMillicents,
      servicePeriodStart: invoice.servicePeriodStart,
      servicePeriodEnd: invoice.servicePeriodEnd
    });
    for (const s of slices) {
      entries.push({
        locationId,
        businessDate: s.businessDate,
        sourceType: "INVOICE",
        sourceId: invoice.invoiceId,
        cporBucket: item.cporBucket,
        expenseClassification: item.expenseClassification,
        accruedMillicents: s.accruedMillicents,
        servicePeriodStart: invoice.servicePeriodStart,
        servicePeriodEnd: invoice.servicePeriodEnd
      });
    }
  }
  return entries;
}

export interface OpexCapexReconciliationSummary {
  readonly verifiedInvoiceCount: number;
  readonly excludedHitlInvoiceCount: number;
  readonly opexLinensAmenitiesMillicents: bigint;
  readonly opexBreakfastFnbMillicents: bigint;
  readonly opexUtilitiesMillicents: bigint;
  readonly opexMaintenanceMillicents: bigint;
  readonly totalOpexMillicents: bigint;
  readonly totalCapexPipMillicents: bigint;
  readonly totalSurchargesMillicents: bigint;
  readonly totalTaxMillicents: bigint;
  readonly totalDiscountsMillicents: bigint;
  readonly reconciledPartsTotalMillicents: bigint;
  readonly printedInvoicesTotalMillicents: bigint;
  readonly varianceMillicents: bigint;
  readonly reconcilesExact: boolean;
}

/**
 * Reconciles OpEx, CapEx/PIP, Surcharges, Tax, and Discounts back to printed invoice totals
 * across any batch or fiscal month of hotel invoices. Excludes HITL-pending invoices.
 */
export function reconcileHotelInvoiceOpexCapex(
  invoices: readonly ProcessedHotelInvoiceResult[]
): OpexCapexReconciliationSummary {
  const verified = invoices.filter((inv) => inv.eligibleForPnlAndCpor);
  const excludedHitlInvoiceCount = invoices.length - verified.length;

  const opexLinensAmenitiesMillicents = sumBigInts(
    verified.map((i) => i.opexLinensAmenitiesMillicents)
  );
  const opexBreakfastFnbMillicents = sumBigInts(
    verified.map((i) => i.opexBreakfastFnbMillicents)
  );
  const opexUtilitiesMillicents = sumBigInts(verified.map((i) => i.opexUtilitiesMillicents));
  const opexMaintenanceMillicents = sumBigInts(verified.map((i) => i.opexMaintenanceMillicents));
  const totalOpexMillicents =
    opexLinensAmenitiesMillicents +
    opexBreakfastFnbMillicents +
    opexUtilitiesMillicents +
    opexMaintenanceMillicents;

  const totalCapexPipMillicents = sumBigInts(verified.map((i) => i.capexPipSubtotalMillicents));
  const totalSurchargesMillicents = sumBigInts(verified.map((i) => i.surchargesMillicents));
  const totalTaxMillicents = sumBigInts(verified.map((i) => i.taxMillicents));
  const totalDiscountsMillicents = sumBigInts(verified.map((i) => i.discountsMillicents));

  const reconciledPartsTotalMillicents =
    totalOpexMillicents +
    totalCapexPipMillicents +
    totalSurchargesMillicents +
    totalTaxMillicents -
    totalDiscountsMillicents;

  const printedInvoicesTotalMillicents = sumBigInts(verified.map((i) => i.totalMillicents));
  const varianceMillicents = printedInvoicesTotalMillicents - reconciledPartsTotalMillicents;

  return {
    verifiedInvoiceCount: verified.length,
    excludedHitlInvoiceCount,
    opexLinensAmenitiesMillicents,
    opexBreakfastFnbMillicents,
    opexUtilitiesMillicents,
    opexMaintenanceMillicents,
    totalOpexMillicents,
    totalCapexPipMillicents,
    totalSurchargesMillicents,
    totalTaxMillicents,
    totalDiscountsMillicents,
    reconciledPartsTotalMillicents,
    printedInvoicesTotalMillicents,
    varianceMillicents,
    reconcilesExact: varianceMillicents === 0n
  };
}
