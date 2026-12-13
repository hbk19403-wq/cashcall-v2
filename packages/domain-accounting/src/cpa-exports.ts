/**
 * CashCall v2.0 — Phase 7 Lender-Ready Monthly P&L (OpEx vs. CapEx/PIP),
 * Deterministic Period-Close SHA-256 Control Hash & Sales / Occupancy Tax Exports.
 *
 * Engineering Rules enforced:
 *   - Integer minor units (BigInt millicents) end-to-end; ZERO floating point.
 *   - Round half-even only at final steps (`divRoundHalfEven`, `computeRatioBpsOrNull`).
 *   - Zero denominator -> `null` ("No data"), NEVER `0%` or `$0.00`.
 *   - Roll-ups sum underlying amounts first, then recompute ratios (never average %).
 *   - Routine OpEx is strictly separated from below-the-line CapEx / Franchise PIP.
 *   - CSV renderers strictly neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`).
 */

import crypto from "node:crypto";
import {
  computeRatioBpsOrNull,
  divRoundHalfEven,
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";

export interface PnlLineItem {
  readonly code: string;
  readonly label: string;
  readonly section: "REVENUE" | "OPEX" | "CAPEX_PIP";
  readonly amountMillicents: bigint;
  readonly pctOfRevenueBps: number | null;
}

export interface HotelMonthlyPnlInput {
  readonly vertical: "HOTEL";
  readonly locationId: string;
  readonly locationName: string;
  readonly stateCode: string;
  readonly periodStart: string; // YYYY-MM-DD
  readonly periodEnd: string; // YYYY-MM-DD
  readonly daysWithData: number;
  readonly availableRoomNights: number;
  readonly occupiedRoomNights: number;
  readonly roomRevenueMillicents: bigint;
  readonly resortFeesIncludedMillicents: bigint;
  readonly nonRoomRevenueMillicents: bigint;
  /** Pass-through occupancy tax — shown for disclosure, excluded from operating revenue. */
  readonly occupancyTaxCollectedMillicents: bigint;
  // Routine OpEx buckets (strictly excluding CapEx / PIP)
  readonly housekeepingLaborMillicents: bigint;
  readonly linensAmenitiesMillicents: bigint;
  readonly breakfastFnbMillicents: bigint;
  readonly roomUtilitiesMillicents: bigint;
  readonly routineMaintenanceMillicents: bigint;
  readonly otaCommissionsMillicents: bigint;
  readonly isolatedSurchargesMillicents: bigint;
  // Below-the-line Capital Expenditures / Franchise PIP
  readonly capexPipFfeMillicents: bigint;
  readonly capexPipPtacMillicents: bigint;
  readonly capexPipSignageMillicents: bigint;
  readonly capexPipBeddingMillicents: bigint;
  readonly capexPipOtherMillicents?: bigint;
}

export interface RestaurantMonthlyPnlInput {
  readonly vertical: "RESTAURANT";
  readonly locationId: string;
  readonly locationName: string;
  readonly stateCode: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly daysWithData: number;
  readonly trueNetSalesMillicents: bigint;
  readonly deliveryGrossMillicents: bigint;
  /** Pass-through sales tax — shown for disclosure, excluded from net sales. */
  readonly salesTaxCollectedMillicents: bigint;
  // Routine OpEx buckets
  readonly foodAndBevCogsMillicents: bigint;
  readonly paperAndSuppliesMillicents: bigint;
  readonly burdenedLaborMillicents: bigint;
  readonly deliveryCommissionsMillicents: bigint;
  readonly allocatedOverheadMillicents: bigint;
  readonly isolatedSurchargesMillicents: bigint;
  // Below-the-line CapEx / Remodel
  readonly capexRemodelMillicents: bigint;
}

export type MonthlyLenderPnlInput = HotelMonthlyPnlInput | RestaurantMonthlyPnlInput;

export interface MonthlyLenderPnlReport {
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly locationId: string;
  readonly locationName: string;
  readonly stateCode: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly daysWithData: number;
  readonly revenueLines: readonly PnlLineItem[];
  readonly totalOperatingRevenueMillicents: bigint;
  readonly opexLines: readonly PnlLineItem[];
  readonly totalOpexMillicents: bigint;
  readonly opexRatioBps: number | null;
  readonly noiMillicents: bigint;
  readonly noiMarginBps: number | null;
  readonly capexPipLines: readonly PnlLineItem[];
  readonly totalCapexPipMillicents: bigint;
  readonly netCashFlowAfterCapexMillicents: bigint;
  readonly passThroughTaxCollectedMillicents: bigint;
  readonly hotelKpis?: {
    readonly availableRoomNights: number;
    readonly occupiedRoomNights: number;
    readonly occupancyBps: number | null;
    readonly adrMillicents: bigint | null;
    readonly revparMillicents: bigint | null;
    readonly cporMillicents: bigint | null;
    readonly netRevparOperatingMillicents: bigint | null;
    readonly netRevparPostOtaMillicents: bigint | null;
  };
  readonly restaurantKpis?: {
    readonly primeCostMillicents: bigint;
    readonly primeCostBps: number | null;
    readonly foodCostBps: number | null;
    readonly laborCostBps: number | null;
  };
}

/**
 * Pure, lender-ready Monthly P&L builder separating Routine OpEx from Below-the-Line
 * CapEx / Franchise PIP for both Hotels & Motels (USALI 12th Ed.) and Restaurants.
 */
export function buildMonthlyLenderPnl(
  input: MonthlyLenderPnlInput
): MonthlyLenderPnlReport {
  if (input.vertical === "HOTEL") {
    const effectiveRoomRev = input.roomRevenueMillicents + input.resortFeesIncludedMillicents;
    const totalRev = effectiveRoomRev + input.nonRoomRevenueMillicents;

    const line = (
      code: string,
      label: string,
      section: PnlLineItem["section"],
      amountMillicents: bigint
    ): PnlLineItem => ({
      code,
      label,
      section,
      amountMillicents,
      pctOfRevenueBps: computeRatioBpsOrNull(amountMillicents, totalRev)
    });

    const revenueLines: PnlLineItem[] = [
      line("REV_ROOMS", "Room Revenue (Excl. Occupancy Tax)", "REVENUE", input.roomRevenueMillicents),
      line("REV_RESORT_FEES", "Included Resort / Amenity Fees", "REVENUE", input.resortFeesIncludedMillicents),
      line("REV_NON_ROOM", "Non-Room / F&B / Other Operating Revenue", "REVENUE", input.nonRoomRevenueMillicents)
    ];

    const opexLines: PnlLineItem[] = [
      line("OPEX_HK_LABOR", "Housekeeping & Rooms Labor (Accrued)", "OPEX", input.housekeepingLaborMillicents),
      line("OPEX_LINENS", "Linens, Laundry & Guest Amenities", "OPEX", input.linensAmenitiesMillicents),
      line("OPEX_BREAKFAST", "Breakfast & Complimentary F&B", "OPEX", input.breakfastFnbMillicents),
      line("OPEX_UTILITIES", "Room Utilities (Water, Sewer, Electric, Gas — Accrued)", "OPEX", input.roomUtilitiesMillicents),
      line("OPEX_MAINTENANCE", "Routine Property Maintenance & Repairs", "OPEX", input.routineMaintenanceMillicents),
      line("OPEX_OTA_COMM", "OTA Commissions & Distribution Fees", "OPEX", input.otaCommissionsMillicents),
      line("OPEX_SURCHARGES", "Isolated Vendor Freight / Fuel Surcharges", "OPEX", input.isolatedSurchargesMillicents)
    ];

    const totalOpex = opexLines.reduce((acc, l) => acc + l.amountMillicents, 0n);
    const noi = totalRev - totalOpex;

    const capexPipOther = input.capexPipOtherMillicents ?? 0n;
    const capexPipLines: PnlLineItem[] = [
      line("CAPEX_PIP_FFE", "CapEx / Franchise PIP — FF&E & Renovations", "CAPEX_PIP", input.capexPipFfeMillicents),
      line("CAPEX_PIP_PTAC", "CapEx / Franchise PIP — PTAC / HVAC Units", "CAPEX_PIP", input.capexPipPtacMillicents),
      line("CAPEX_PIP_SIGNAGE", "CapEx / Franchise PIP — Brand Signage", "CAPEX_PIP", input.capexPipSignageMillicents),
      line("CAPEX_PIP_BEDDING", "CapEx / Franchise PIP — Bedding & Mattresses", "CAPEX_PIP", input.capexPipBeddingMillicents),
      ...(capexPipOther > 0n
        ? [line("CAPEX_PIP_OTHER", "CapEx / Franchise PIP — Other Capital Projects", "CAPEX_PIP", capexPipOther)]
        : [])
    ];
    const totalCapexPip = capexPipLines.reduce((acc, l) => acc + l.amountMillicents, 0n);

    const avail = BigInt(input.availableRoomNights);
    const occ = BigInt(input.occupiedRoomNights);
    const directCporCost =
      input.housekeepingLaborMillicents +
      input.linensAmenitiesMillicents +
      input.breakfastFnbMillicents +
      input.roomUtilitiesMillicents;

    return {
      vertical: "HOTEL",
      locationId: input.locationId,
      locationName: input.locationName,
      stateCode: input.stateCode,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      daysWithData: input.daysWithData,
      revenueLines,
      totalOperatingRevenueMillicents: totalRev,
      opexLines,
      totalOpexMillicents: totalOpex,
      opexRatioBps: computeRatioBpsOrNull(totalOpex, totalRev),
      noiMillicents: noi,
      noiMarginBps: computeRatioBpsOrNull(noi, totalRev),
      capexPipLines,
      totalCapexPipMillicents: totalCapexPip,
      netCashFlowAfterCapexMillicents: noi - totalCapexPip,
      passThroughTaxCollectedMillicents: input.occupancyTaxCollectedMillicents,
      hotelKpis: {
        availableRoomNights: input.availableRoomNights,
        occupiedRoomNights: input.occupiedRoomNights,
        occupancyBps: computeRatioBpsOrNull(occ, avail),
        adrMillicents: divRoundHalfEven(effectiveRoomRev, occ),
        revparMillicents: divRoundHalfEven(effectiveRoomRev, avail),
        cporMillicents: divRoundHalfEven(directCporCost, occ),
        netRevparOperatingMillicents: divRoundHalfEven(effectiveRoomRev - directCporCost, avail),
        netRevparPostOtaMillicents: divRoundHalfEven(
          effectiveRoomRev - directCporCost - input.otaCommissionsMillicents,
          avail
        )
      }
    };
  }

  // RESTAURANT Monthly P&L
  const totalRev = input.trueNetSalesMillicents;
  const line = (
    code: string,
    label: string,
    section: PnlLineItem["section"],
    amountMillicents: bigint
  ): PnlLineItem => ({
    code,
    label,
    section,
    amountMillicents,
    pctOfRevenueBps: computeRatioBpsOrNull(amountMillicents, totalRev)
  });

  const revenueLines: PnlLineItem[] = [
    line("REV_TRUE_NET_SALES", "True Net Sales (Excl. Tax, Tips & Gift Card Loads)", "REVENUE", input.trueNetSalesMillicents)
  ];

  const opexLines: PnlLineItem[] = [
    line("OPEX_FOOD_BEV", "Food & Beverage CoGS", "OPEX", input.foodAndBevCogsMillicents),
    line("OPEX_PAPER_SUPPLIES", "Paper & Disposables", "OPEX", input.paperAndSuppliesMillicents),
    line("OPEX_LABOR", "Fully Burdened Labor (Wages + OT + Payroll Taxes)", "OPEX", input.burdenedLaborMillicents),
    line("OPEX_3PD_COMM", "Third-Party Delivery Commissions (DoorDash / Uber Eats / Grubhub)", "OPEX", input.deliveryCommissionsMillicents),
    line("OPEX_OVERHEAD", "Operating Overhead (Rent, Utilities, Merchant Fees)", "OPEX", input.allocatedOverheadMillicents),
    line("OPEX_SURCHARGES", "Isolated Vendor Freight / Fuel Surcharges", "OPEX", input.isolatedSurchargesMillicents)
  ];

  const totalOpex = opexLines.reduce((acc, l) => acc + l.amountMillicents, 0n);
  const noi = totalRev - totalOpex;

  const capexPipLines: PnlLineItem[] = [
    line("CAPEX_REMODEL_EQUIP", "CapEx — Kitchen Equipment & Remodel (Excluded from OpEx)", "CAPEX_PIP", input.capexRemodelMillicents)
  ];
  const totalCapexPip = input.capexRemodelMillicents;
  const primeCost = input.foodAndBevCogsMillicents + input.burdenedLaborMillicents;

  return {
    vertical: "RESTAURANT",
    locationId: input.locationId,
    locationName: input.locationName,
    stateCode: input.stateCode,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    daysWithData: input.daysWithData,
    revenueLines,
    totalOperatingRevenueMillicents: totalRev,
    opexLines,
    totalOpexMillicents: totalOpex,
    opexRatioBps: computeRatioBpsOrNull(totalOpex, totalRev),
    noiMillicents: noi,
    noiMarginBps: computeRatioBpsOrNull(noi, totalRev),
    capexPipLines,
    totalCapexPipMillicents: totalCapexPip,
    netCashFlowAfterCapexMillicents: noi - totalCapexPip,
    passThroughTaxCollectedMillicents: input.salesTaxCollectedMillicents,
    restaurantKpis: {
      primeCostMillicents: primeCost,
      primeCostBps: computeRatioBpsOrNull(primeCost, totalRev),
      foodCostBps: computeRatioBpsOrNull(input.foodAndBevCogsMillicents, totalRev),
      laborCostBps: computeRatioBpsOrNull(input.burdenedLaborMillicents, totalRev)
    }
  };
}

export interface PeriodCloseDailyFingerprint {
  readonly businessDate: string;
  readonly revenueMillicents: bigint;
  readonly taxMillicents: bigint;
  readonly operatingCostMillicents: bigint;
}

export interface PeriodCloseInvoiceFingerprint {
  readonly invoiceId: string;
  readonly invoiceDate: string;
  readonly fileSha256: string;
  readonly opexSubtotalMillicents: bigint;
  readonly capexPipSubtotalMillicents: bigint;
  readonly surchargesMillicents: bigint;
  readonly taxMillicents: bigint;
  readonly totalMillicents: bigint;
}

export interface PeriodCloseControlHashResult {
  readonly ledgerSha256Checksum: string; // 64-char hex SHA-256
  readonly canonicalPayload: Record<string, unknown>;
}

/**
 * Computes a deterministic, tamper-evident 64-char SHA-256 Period Close Control Hash
 * over sorted daily ledgers, verified invoices, and the monthly lender P&L totals.
 * Any 1-millicent mutation to a single day or invoice produces a distinct control hash.
 */
export function computePeriodCloseControlHash(params: {
  readonly pnl: MonthlyLenderPnlReport;
  readonly dailyFingerprints: readonly PeriodCloseDailyFingerprint[];
  readonly invoiceFingerprints: readonly PeriodCloseInvoiceFingerprint[];
}): PeriodCloseControlHashResult {
  const sortedDays = [...params.dailyFingerprints]
    .sort((a, b) => a.businessDate.localeCompare(b.businessDate))
    .map((d) => ({
      d: d.businessDate,
      rev: d.revenueMillicents.toString(),
      tax: d.taxMillicents.toString(),
      cost: d.operatingCostMillicents.toString()
    }));

  const sortedInvoices = [...params.invoiceFingerprints]
    .sort((a, b) => a.invoiceId.localeCompare(b.invoiceId))
    .map((inv) => ({
      id: inv.invoiceId,
      dt: inv.invoiceDate,
      sha: inv.fileSha256,
      opex: inv.opexSubtotalMillicents.toString(),
      capex: inv.capexPipSubtotalMillicents.toString(),
      sur: inv.surchargesMillicents.toString(),
      tax: inv.taxMillicents.toString(),
      tot: inv.totalMillicents.toString()
    }));

  const canonicalPayload = {
    schemaVersion: "cashcall.period_close.v2",
    locationId: params.pnl.locationId,
    vertical: params.pnl.vertical,
    periodStart: params.pnl.periodStart,
    periodEnd: params.pnl.periodEnd,
    totals: {
      operatingRevenueMc: params.pnl.totalOperatingRevenueMillicents.toString(),
      opexMc: params.pnl.totalOpexMillicents.toString(),
      noiMc: params.pnl.noiMillicents.toString(),
      capexPipMc: params.pnl.totalCapexPipMillicents.toString(),
      netCashFlowAfterCapexMc: params.pnl.netCashFlowAfterCapexMillicents.toString(),
      passThroughTaxMc: params.pnl.passThroughTaxCollectedMillicents.toString()
    },
    dailyCount: sortedDays.length,
    invoiceCount: sortedInvoices.length,
    days: sortedDays,
    invoices: sortedInvoices
  };

  const ledgerSha256Checksum = crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalPayload), "utf8")
    .digest("hex");

  return { ledgerSha256Checksum, canonicalPayload };
}

export interface DailyTaxRowInput {
  readonly businessDate: string;
  readonly taxableBaseMillicents: bigint;
  readonly nonTaxableOrOtherMillicents: bigint;
  readonly collectedTaxMillicents: bigint;
  /** Tax collected and remitted directly by a marketplace facilitator / OTA. */
  readonly platformRemittedTaxMillicents: bigint;
}

export interface TaxExportDayRow {
  readonly businessDate: string;
  readonly taxableBaseMillicents: bigint;
  readonly nonTaxableOrOtherMillicents: bigint;
  readonly collectedTaxMillicents: bigint;
  readonly expectedTaxAtConfiguredRateMillicents: bigint;
  readonly platformRemittedTaxMillicents: bigint;
  readonly netDirectRemittanceDueMillicents: bigint;
  readonly effectiveTaxRateBps: number | null;
}

export interface TaxExportReport {
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly taxKind: "OCCUPANCY_TAX" | "SALES_TAX";
  readonly locationId: string;
  readonly locationName: string;
  readonly stateCode: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly configuredTaxRateBps: number;
  readonly rows: readonly TaxExportDayRow[];
  readonly totals: {
    readonly taxableBaseMillicents: bigint;
    readonly nonTaxableOrOtherMillicents: bigint;
    readonly collectedTaxMillicents: bigint;
    readonly expectedTaxAtConfiguredRateMillicents: bigint;
    readonly platformRemittedTaxMillicents: bigint;
    readonly netDirectRemittanceDueMillicents: bigint;
    readonly effectiveTaxRateBps: number | null;
  };
}

/**
 * Builds a Sales Tax (Restaurant) or Occupancy / Transient Tax (Hotel) filing export
 * strictly using integer millicents and round half-even.
 */
export function buildTaxExportReport(params: {
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly locationId: string;
  readonly locationName: string;
  readonly stateCode: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly configuredTaxRateBps: number;
  readonly dailyRows: readonly DailyTaxRowInput[];
}): TaxExportReport {
  const sorted = [...params.dailyRows].sort((a, b) =>
    a.businessDate.localeCompare(b.businessDate)
  );

  let sumBase = 0n;
  let sumOther = 0n;
  let sumCollected = 0n;
  let sumExpected = 0n;
  let sumPlatform = 0n;
  let sumNetDue = 0n;

  const rows: TaxExportDayRow[] = sorted.map((d) => {
    const expected =
      divRoundHalfEven(
        d.taxableBaseMillicents * BigInt(params.configuredTaxRateBps),
        10_000n
      ) ?? 0n;
    const netDue = d.collectedTaxMillicents - d.platformRemittedTaxMillicents;
    sumBase += d.taxableBaseMillicents;
    sumOther += d.nonTaxableOrOtherMillicents;
    sumCollected += d.collectedTaxMillicents;
    sumExpected += expected;
    sumPlatform += d.platformRemittedTaxMillicents;
    sumNetDue += netDue;

    return {
      businessDate: d.businessDate,
      taxableBaseMillicents: d.taxableBaseMillicents,
      nonTaxableOrOtherMillicents: d.nonTaxableOrOtherMillicents,
      collectedTaxMillicents: d.collectedTaxMillicents,
      expectedTaxAtConfiguredRateMillicents: expected,
      platformRemittedTaxMillicents: d.platformRemittedTaxMillicents,
      netDirectRemittanceDueMillicents: netDue,
      effectiveTaxRateBps: computeRatioBpsOrNull(
        d.collectedTaxMillicents,
        d.taxableBaseMillicents
      )
    };
  });

  return {
    vertical: params.vertical,
    taxKind: params.vertical === "HOTEL" ? "OCCUPANCY_TAX" : "SALES_TAX",
    locationId: params.locationId,
    locationName: params.locationName,
    stateCode: params.stateCode,
    periodStart: params.periodStart,
    periodEnd: params.periodEnd,
    configuredTaxRateBps: params.configuredTaxRateBps,
    rows,
    totals: {
      taxableBaseMillicents: sumBase,
      nonTaxableOrOtherMillicents: sumOther,
      collectedTaxMillicents: sumCollected,
      expectedTaxAtConfiguredRateMillicents: sumExpected,
      platformRemittedTaxMillicents: sumPlatform,
      netDirectRemittanceDueMillicents: sumNetDue,
      effectiveTaxRateBps: computeRatioBpsOrNull(sumCollected, sumBase)
    }
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) in text CSV cells and applies RFC-4180 quoting.
 */
export function escapeSafeCsvText(raw: string): string {
  const cleaned = raw.replace(/\r\n/g, " ").replace(/[\r\n]/g, " ");
  const safe = /^[=+\-@\t]/.test(cleaned) ? `'${cleaned}` : cleaned;
  if (safe.includes(",") || safe.includes('"')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function csvMoneyOrPctCell(formatted: string): string {
  // Formatted strictly by server integer formatters (digits, $, %, commas, dot, optional +/-)
  if (formatted.includes(",") || formatted.includes('"')) {
    return `"${formatted.replace(/"/g, '""')}"`;
  }
  return formatted;
}

function csvRow(cells: readonly string[]): string {
  return cells.join(",");
}

/** Renders a Lender-Ready Monthly P&L (OpEx vs. CapEx/PIP) as a formula-safe RFC-4180 CSV. */
export function renderLenderPnlCsv(
  report: MonthlyLenderPnlReport,
  controlHash?: string | null
): string {
  const out: string[] = [
    csvRow(["Section", "Line Code", "Description", "Amount (USD)", "% of Revenue"]),
    csvRow([
      "META",
      "LOCATION",
      escapeSafeCsvText(`${report.locationName} (${report.vertical} · ${report.stateCode})`),
      escapeSafeCsvText(`${report.periodStart} to ${report.periodEnd}`),
      controlHash ? escapeSafeCsvText(`SHA256:${controlHash}`) : "OPEN_PERIOD"
    ])
  ];

  for (const l of report.revenueLines) {
    out.push(
      csvRow([
        "REVENUE",
        l.code,
        escapeSafeCsvText(l.label),
        csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(l.amountMillicents)),
        csvMoneyOrPctCell(formatBpsPercentOrNoData(l.pctOfRevenueBps, { decimals: 2 }))
      ])
    );
  }
  out.push(
    csvRow([
      "REVENUE_TOTAL",
      "TOTAL_OPERATING_REVENUE",
      "Total Operating Revenue",
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.totalOperatingRevenueMillicents)),
      "100.00%"
    ])
  );

  for (const l of report.opexLines) {
    out.push(
      csvRow([
        "OPEX",
        l.code,
        escapeSafeCsvText(l.label),
        csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(l.amountMillicents)),
        csvMoneyOrPctCell(formatBpsPercentOrNoData(l.pctOfRevenueBps, { decimals: 2 }))
      ])
    );
  }
  out.push(
    csvRow([
      "OPEX_TOTAL",
      "TOTAL_OPEX",
      "Total Routine Operating Expenses (Excl. CapEx/PIP)",
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.totalOpexMillicents)),
      csvMoneyOrPctCell(formatBpsPercentOrNoData(report.opexRatioBps, { decimals: 2 }))
    ])
  );
  out.push(
    csvRow([
      "NOI",
      "NET_OPERATING_INCOME",
      "Net Operating Income (NOI / Operating EBITDA)",
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.noiMillicents)),
      csvMoneyOrPctCell(formatBpsPercentOrNoData(report.noiMarginBps, { decimals: 2 }))
    ])
  );

  for (const l of report.capexPipLines) {
    out.push(
      csvRow([
        "CAPEX_PIP",
        l.code,
        escapeSafeCsvText(l.label),
        csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(l.amountMillicents)),
        csvMoneyOrPctCell(formatBpsPercentOrNoData(l.pctOfRevenueBps, { decimals: 2 }))
      ])
    );
  }
  out.push(
    csvRow([
      "CAPEX_PIP_TOTAL",
      "TOTAL_CAPEX_PIP",
      "Total Below-the-Line CapEx / Franchise PIP",
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.totalCapexPipMillicents)),
      csvMoneyOrPctCell(
        formatBpsPercentOrNoData(
          computeRatioBpsOrNull(report.totalCapexPipMillicents, report.totalOperatingRevenueMillicents),
          { decimals: 2 }
        )
      )
    ])
  );
  out.push(
    csvRow([
      "CASH_FLOW",
      "NET_CASH_FLOW_AFTER_CAPEX",
      "Net Cash Flow After CapEx / PIP",
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.netCashFlowAfterCapexMillicents)),
      ""
    ])
  );

  return out.join("\n") + "\n";
}

/** Renders a Sales Tax (Restaurant) or Occupancy Tax (Hotel) filing report as a formula-safe CSV. */
export function renderTaxExportCsv(report: TaxExportReport): string {
  const baseCol = report.taxKind === "OCCUPANCY_TAX" ? "Taxable Room Revenue" : "Taxable Net Sales";
  const otherCol = report.taxKind === "OCCUPANCY_TAX" ? "Resort & Non-Room Revenue" : "Non-Taxable / Other";
  const platCol =
    report.taxKind === "OCCUPANCY_TAX" ? "OTA-Remitted Occupancy Tax" : "Marketplace-Remitted Tax";

  const out: string[] = [
    csvRow([
      "Location",
      "State",
      "Tax Type",
      "Business Date",
      baseCol,
      otherCol,
      "Collected Tax",
      `Expected Tax (${formatBpsPercentOrNoData(report.configuredTaxRateBps, { decimals: 2 })})`,
      platCol,
      "Net Direct Remittance Due",
      "Effective Rate"
    ])
  ];

  for (const r of report.rows) {
    out.push(
      csvRow([
        escapeSafeCsvText(report.locationName),
        escapeSafeCsvText(report.stateCode),
        report.taxKind,
        r.businessDate,
        csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(r.taxableBaseMillicents)),
        csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(r.nonTaxableOrOtherMillicents)),
        csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(r.collectedTaxMillicents)),
        csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(r.expectedTaxAtConfiguredRateMillicents)),
        csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(r.platformRemittedTaxMillicents)),
        csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(r.netDirectRemittanceDueMillicents)),
        csvMoneyOrPctCell(formatBpsPercentOrNoData(r.effectiveTaxRateBps, { decimals: 2 }))
      ])
    );
  }

  out.push(
    csvRow([
      escapeSafeCsvText(report.locationName),
      escapeSafeCsvText(report.stateCode),
      report.taxKind,
      "PERIOD_TOTAL",
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.totals.taxableBaseMillicents)),
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.totals.nonTaxableOrOtherMillicents)),
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.totals.collectedTaxMillicents)),
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.totals.expectedTaxAtConfiguredRateMillicents)),
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.totals.platformRemittedTaxMillicents)),
      csvMoneyOrPctCell(formatMillicentsToUsdOrNoData(report.totals.netDirectRemittanceDueMillicents)),
      csvMoneyOrPctCell(formatBpsPercentOrNoData(report.totals.effectiveTaxRateBps, { decimals: 2 }))
    ])
  );

  return out.join("\n") + "\n";
}
