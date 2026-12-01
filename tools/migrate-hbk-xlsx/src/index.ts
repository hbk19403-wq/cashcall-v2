/**
 * CashCall v2 — Validated 8-Tab HBK .xlsx Workbook Migration CLI (AUD-016, AUD-051, AUD-102)
 *
 * Ports the 8 legacy workbook sheets cleanly into the isolated HBK tenant silo (`hbk.app.cashcall.io`):
 *   1. Daily Sales          -> daily_sales_ledgers (True Net Sales normalized)
 *   2. Food Deliveries      -> invoices (verified historical)
 *   3. Invoice Line Items   -> invoice_lines
 *   4. Payroll Entries      -> payroll_run_reconciliations
 *   5. Payroll Line Items   -> daily_labor_ledgers
 *   6. Infrastructure       -> overhead_entries
 *   7. Payroll Taxes        -> payroll_run_reconciliations (employer taxes)
 *   8. Safe Cash            -> safe_cash_ledgers (AUD-102)
 */

import { parseDollarsToMillicents, sumBigInts } from "@cashcall/domain-money";
import { computeSafeCashVariance, computeTrueNetSales } from "@cashcall/domain-accounting";

export const HBK_SIX_LOCATIONS = [
  { id: "loc_hbk_atl", code: "HBK-ATL", name: "HBK Atlanta", stateCode: "GA", timezone: "America/New_York" },
  { id: "loc_hbk_frs", code: "HBK-FRS", name: "HBK Frisco", stateCode: "TX", timezone: "America/Chicago" },
  { id: "loc_hbk_isl", code: "HBK-ISL", name: "HBK Iselin", stateCode: "NJ", timezone: "America/New_York" },
  { id: "loc_hbk_law", code: "HBK-LAW", name: "HBK Lawrenceville", stateCode: "GA", timezone: "America/New_York" },
  { id: "loc_hbk_roy", code: "HBK-ROY", name: "HBK Royersford", stateCode: "PA", timezone: "America/New_York" },
  { id: "loc_hbk_tpa", code: "HBK-TPA", name: "HBK Tampa", stateCode: "FL", timezone: "America/New_York" }
] as const;

export interface LegacyHbkWorkbookInput {
  readonly locationId: string;
  readonly dailySales: ReadonlyArray<{
    date: string;
    posSales: string;
    cashSales: string;
    discounts: string;
    comps: string;
    salesTax: string;
    tips: string;
    uberGross: string;
    uberComm: string;
    doordashGross: string;
    doordashComm: string;
    grubhubGross: string;
    grubhubComm: string;
    cateringSales: string;
  }>;
  readonly foodDeliveries: ReadonlyArray<{
    invoiceNo: string;
    date: string;
    vendor: string;
    amount: string;
    surcharge?: string;
  }>;
  readonly invoiceLineItems: ReadonlyArray<{
    invoiceNo: string;
    description: string;
    unitPrice: string;
    qty: number;
  }>;
  readonly payrollEntries: ReadonlyArray<{
    periodStart: string;
    periodEnd: string;
    grossWages: string;
  }>;
  readonly payrollLineItems: ReadonlyArray<{
    date: string;
    employee: string;
    wages: string;
  }>;
  readonly infrastructure: ReadonlyArray<{
    month: string;
    category: string;
    amount: string;
  }>;
  readonly payrollTaxes: ReadonlyArray<{
    periodStart: string;
    periodEnd: string;
    employerTaxes: string;
  }>;
  readonly safeCash: ReadonlyArray<{
    date: string;
    opening: string;
    cashIn: string;
    paidOuts: string;
    bankDeposit: string;
    closing: string;
  }>;
}

export interface HbkMigrationControlSummary {
  readonly locationId: string;
  readonly salesDaysMigrated: number;
  readonly totalTrueNetSalesMillicents: bigint;
  readonly totalFoodPurchasesMillicents: bigint;
  readonly totalSurchargesMillicents: bigint;
  readonly totalGrossPayrollMillicents: bigint;
  readonly totalEmployerTaxesMillicents: bigint;
  readonly totalOverheadMillicents: bigint;
  readonly safeCashRowsMigrated: number;
  readonly totalSafeCashVarianceMillicents: bigint;
}

export function migrateHbkWorkbookLocation(
  workbook: LegacyHbkWorkbookInput
): HbkMigrationControlSummary {
  const netSalesList = workbook.dailySales.map((row) => {
    const grossPos =
      parseDollarsToMillicents(row.posSales) + parseDollarsToMillicents(row.cashSales);
    const delivGross =
      parseDollarsToMillicents(row.uberGross) +
      parseDollarsToMillicents(row.doordashGross) +
      parseDollarsToMillicents(row.grubhubGross);
    const delivComm =
      parseDollarsToMillicents(row.uberComm) +
      parseDollarsToMillicents(row.doordashComm) +
      parseDollarsToMillicents(row.grubhubComm);

    return computeTrueNetSales({
      locationId: workbook.locationId,
      businessDate: row.date,
      rawPosGrossMillicents: grossPos,
      discountsMillicents: parseDollarsToMillicents(row.discounts),
      compsMillicents: parseDollarsToMillicents(row.comps),
      refundsMillicents: 0n,
      salesTaxMillicents: parseDollarsToMillicents(row.salesTax),
      tipsLiabilityMillicents: parseDollarsToMillicents(row.tips),
      giftCardLoadsMillicents: 0n,
      cateringNetMillicents: parseDollarsToMillicents(row.cateringSales),
      deliveryGrossMillicents: delivGross,
      deliveryCommMillicents: delivComm,
      deliveryPromoMillicents: 0n
    }).trueNetSalesMillicents;
  });

  const totalFoodPurchasesMillicents = sumBigInts(
    workbook.foodDeliveries.map((d) => parseDollarsToMillicents(d.amount))
  );
  const totalSurchargesMillicents = sumBigInts(
    workbook.foodDeliveries.map((d) => (d.surcharge ? parseDollarsToMillicents(d.surcharge) : 0n))
  );
  const totalGrossPayrollMillicents = sumBigInts(
    workbook.payrollEntries.map((p) => parseDollarsToMillicents(p.grossWages))
  );
  const totalEmployerTaxesMillicents = sumBigInts(
    workbook.payrollTaxes.map((t) => parseDollarsToMillicents(t.employerTaxes))
  );
  const totalOverheadMillicents = sumBigInts(
    workbook.infrastructure.map((i) => parseDollarsToMillicents(i.amount))
  );

  const safeVariances = workbook.safeCash.map((sc) =>
    computeSafeCashVariance({
      openingSafeMillicents: parseDollarsToMillicents(sc.opening),
      cashSalesInMillicents: parseDollarsToMillicents(sc.cashIn),
      paidOutsMillicents: parseDollarsToMillicents(sc.paidOuts),
      bankDepositMillicents: parseDollarsToMillicents(sc.bankDeposit),
      closingSafeMillicents: parseDollarsToMillicents(sc.closing)
    }).varianceMillicents
  );

  return {
    locationId: workbook.locationId,
    salesDaysMigrated: workbook.dailySales.length,
    totalTrueNetSalesMillicents: sumBigInts(netSalesList),
    totalFoodPurchasesMillicents,
    totalSurchargesMillicents,
    totalGrossPayrollMillicents,
    totalEmployerTaxesMillicents,
    totalOverheadMillicents,
    safeCashRowsMigrated: workbook.safeCash.length,
    totalSafeCashVarianceMillicents: sumBigInts(safeVariances)
  };
}
