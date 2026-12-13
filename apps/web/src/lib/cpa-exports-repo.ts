/**
 * CashCall v2.0 — Phase 7 Neon PostgreSQL Tenant-Silo Repository for:
 *   - Lender-Ready Monthly P&L (Routine OpEx vs. Below-the-Line CapEx/PIP)
 *   - Sales Tax (Restaurant) & Occupancy Tax (Hotel) Exports
 *   - PostgreSQL Period Close & Lock with Tamper-Evident SHA-256 Control Hash
 *
 * All queries execute inside explicit RLS transactions (53/53 FORCE RLS +
 * RESTRICTIVE read-only write barriers for CPA_READONLY / LENDER_VIEWER / VIEWER).
 */

import crypto from "node:crypto";
import {
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import {
  buildMonthlyLenderPnl,
  buildTaxExportReport,
  computePeriodCloseControlHash,
  type DailyTaxRowInput,
  type MonthlyLenderPnlReport,
  type PeriodCloseDailyFingerprint,
  type PeriodCloseInvoiceFingerprint,
  type TaxExportReport
} from "@cashcall/domain-accounting";
import { isReadOnlyRole, type SessionClaims } from "./auth-core";
import type { Sql } from "./server-auth";
import { resolveTenantSchemaName, tenantSchemaExists } from "./tenant-silo";

function rlsQueries(sql: Sql, schemaName: string, session: SessionClaims) {
  return [
    sql.query(`SELECT set_config('app.role', $1, true)`, [session.role]),
    sql.query(`SELECT set_config('app.tenant_schema', $1, true)`, [schemaName]),
    sql.query(`SELECT set_config('app.allowed_locations', $1, true)`, [
      session.locations.join(",")
    ])
  ];
}

export function canReadCpaExports(session: SessionClaims): boolean {
  return (
    session.role === "OWNER" ||
    session.role === "CPA_ADVISOR" ||
    session.role === "CPA_READONLY" ||
    session.role === "LENDER_VIEWER" ||
    session.role === "MULTI_UNIT_DIRECTOR"
  );
}

export function canCloseAccountingPeriod(session: SessionClaims): boolean {
  if (isReadOnlyRole(session.role)) return false;
  return (
    session.role === "OWNER" ||
    session.role === "CPA_ADVISOR" ||
    session.role === "MULTI_UNIT_DIRECTOR"
  );
}

export interface ComputedPeriodBundle {
  readonly pnl: MonthlyLenderPnlReport;
  readonly taxReport: TaxExportReport;
  readonly dailyFingerprints: readonly PeriodCloseDailyFingerprint[];
  readonly invoiceFingerprints: readonly PeriodCloseInvoiceFingerprint[];
  readonly controlHash: string;
  readonly canonicalHashPayload: Record<string, unknown>;
  readonly periodLockStatus: "OPEN" | "SOFT_CLOSED" | "LOCKED";
  readonly storedControlHash: string | null;
  readonly lockedAt: string | null;
}

/**
 * Loads live tenant-silo financial records for one location & date range and computes:
 *   1. Lender-Ready Monthly P&L (OpEx vs. CapEx/PIP)
 *   2. Sales Tax (Restaurant) or Occupancy Tax (Hotel) Export
 *   3. Deterministic SHA-256 Period-Close Control Hash
 */
export async function computeLocationPeriodBundle(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly locationId: string;
  readonly periodStart: string;
  readonly periodEnd: string;
}): Promise<ComputedPeriodBundle | null> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!(await tenantSchemaExists(params.sql, schemaName))) return null;

  const locTx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, name, vertical, state_code, sales_tax_bps, include_resort_fees_in_room_rev
       FROM "${schemaName}".locations
       WHERE id = $1
       LIMIT 1`,
      [params.locationId]
    ),
    params.sql.query(
      `SELECT status, ledger_sha256_checksum, locked_at::text AS locked_at
       FROM "${schemaName}".accounting_periods
       WHERE location_id = $1 AND period_start = $2::date AND period_end = $3::date
       LIMIT 1`,
      [params.locationId, params.periodStart, params.periodEnd]
    )
  ]);

  const loc = ((locTx[3] ?? []) as Array<{
    id: string;
    name: string;
    vertical: "HOTEL" | "RESTAURANT";
    state_code: string;
    sales_tax_bps: number;
    include_resort_fees_in_room_rev: boolean;
  }>)[0];
  if (!loc) return null;

  const lockRow = ((locTx[4] ?? []) as Array<{
    status: "OPEN" | "SOFT_CLOSED" | "LOCKED";
    ledger_sha256_checksum: string | null;
    locked_at: string | null;
  }>)[0];

  // Fetch verified invoices in period (for control hash, surcharges & CapEx/PIP line breakdown)
  const invTx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, invoice_date::text AS invoice_date, file_sha256,
              opex_subtotal_millicents::text AS opex_mc,
              capex_pip_subtotal_millicents::text AS capex_mc,
              food_subtotal_millicents::text AS food_mc,
              beverage_subtotal_millicents::text AS bev_mc,
              paper_subtotal_millicents::text AS paper_mc,
              supplies_subtotal_millicents::text AS sup_mc,
              surcharges_millicents::text AS sur_mc,
              tax_millicents::text AS tax_mc,
              total_millicents::text AS tot_mc
       FROM "${schemaName}".invoices
       WHERE location_id = $1
         AND math_verified = TRUE
         AND status <> 'PENDING_HITL_REVIEW'
         AND invoice_date BETWEEN $2::date AND $3::date
       ORDER BY id ASC`,
      [params.locationId, params.periodStart, params.periodEnd]
    ),
    params.sql.query(
      `SELECT il.gl_bucket, COALESCE(SUM(il.extended_millicents), 0)::text AS ext_mc
       FROM "${schemaName}".invoice_lines il
       JOIN "${schemaName}".invoices i ON i.id = il.invoice_id
       WHERE i.location_id = $1
         AND i.math_verified = TRUE
         AND i.status <> 'PENDING_HITL_REVIEW'
         AND i.invoice_date BETWEEN $2::date AND $3::date
       GROUP BY il.gl_bucket`,
      [params.locationId, params.periodStart, params.periodEnd]
    )
  ]);

  const invRows = (invTx[3] ?? []) as Array<{
    id: string;
    invoice_date: string;
    file_sha256: string;
    opex_mc: string;
    capex_mc: string;
    food_mc: string;
    bev_mc: string;
    paper_mc: string;
    sup_mc: string;
    sur_mc: string;
    tax_mc: string;
    tot_mc: string;
  }>;
  const lineBuckets = new Map<string, bigint>();
  for (const r of (invTx[4] ?? []) as Array<{ gl_bucket: string; ext_mc: string }>) {
    lineBuckets.set(r.gl_bucket, BigInt(r.ext_mc));
  }

  const invoiceFingerprints: PeriodCloseInvoiceFingerprint[] = invRows.map((r) => ({
    invoiceId: r.id,
    invoiceDate: r.invoice_date,
    fileSha256: r.file_sha256,
    opexSubtotalMillicents: BigInt(r.opex_mc),
    capexPipSubtotalMillicents: BigInt(r.capex_mc),
    surchargesMillicents: BigInt(r.sur_mc),
    taxMillicents: BigInt(r.tax_mc),
    totalMillicents: BigInt(r.tot_mc)
  }));

  const totalSurchargesMc = invRows.reduce((acc, r) => acc + BigInt(r.sur_mc), 0n);
  const totalCapexFromInvoicesMc = invRows.reduce((acc, r) => acc + BigInt(r.capex_mc), 0n);

  if (loc.vertical === "HOTEL") {
    const hTx = await params.sql.transaction([
      ...rlsQueries(params.sql, schemaName, params.session),
      params.sql.query(
        `SELECT business_date::text AS business_date, available_rooms, paid_occupied_rooms,
                room_revenue_millicents::text AS room_mc,
                resort_fees_millicents::text AS resort_mc,
                occupancy_tax_millicents::text AS occ_tax_mc,
                non_room_revenue_millicents::text AS non_room_mc
         FROM "${schemaName}".hotel_daily_night_audits
         WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date
         ORDER BY business_date ASC`,
        [params.locationId, params.periodStart, params.periodEnd]
      ),
      params.sql.query(
        `SELECT business_date::text AS business_date, cpor_bucket, expense_classification,
                COALESCE(SUM(accrued_millicents), 0)::text AS acc_mc
         FROM "${schemaName}".daily_cost_accruals
         WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date
         GROUP BY business_date, cpor_bucket, expense_classification`,
        [params.locationId, params.periodStart, params.periodEnd]
      ),
      params.sql.query(
        `SELECT business_date::text AS business_date,
                COALESCE(SUM(commission_millicents), 0)::text AS comm_mc,
                COALESCE(SUM(tax_remitted_by_ota_millicents), 0)::text AS ota_tax_mc
         FROM "${schemaName}".ota_payout_lines
         WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date
         GROUP BY business_date`,
        [params.locationId, params.periodStart, params.periodEnd]
      )
    ]);

    const audits = (hTx[3] ?? []) as Array<{
      business_date: string;
      available_rooms: number;
      paid_occupied_rooms: number;
      room_mc: string;
      resort_mc: string;
      occ_tax_mc: string;
      non_room_mc: string;
    }>;
    const accruals = (hTx[4] ?? []) as Array<{
      business_date: string;
      cpor_bucket: string;
      expense_classification: string;
      acc_mc: string;
    }>;
    const otaByDay = new Map<string, { comm: bigint; otaTax: bigint }>();
    for (const o of (hTx[5] ?? []) as Array<{ business_date: string; comm_mc: string; ota_tax_mc: string }>) {
      otaByDay.set(o.business_date, { comm: BigInt(o.comm_mc), otaTax: BigInt(o.ota_tax_mc) });
    }

    let availNights = 0;
    let occNights = 0;
    let sumRoom = 0n;
    let sumResortInc = 0n;
    let sumNonRoom = 0n;
    let sumOccTax = 0n;

    const opexByDate = new Map<string, bigint>();
    let hkLabor = 0n;
    let linens = 0n;
    let breakfast = 0n;
    let utilities = 0n;
    let maintenance = 0n;

    for (const a of accruals) {
      if (a.expense_classification === "CAPEX_PIP" || a.cpor_bucket === "CAPEX_PIP") continue;
      const mc = BigInt(a.acc_mc);
      opexByDate.set(a.business_date, (opexByDate.get(a.business_date) ?? 0n) + mc);
      if (a.cpor_bucket === "HOUSEKEEPING_LABOR") hkLabor += mc;
      else if (a.cpor_bucket === "LINENS_AMENITIES") linens += mc;
      else if (a.cpor_bucket === "BREAKFAST_FNB") breakfast += mc;
      else if (a.cpor_bucket === "ROOM_UTILITIES") utilities += mc;
      else if (a.cpor_bucket === "MAINTENANCE_OPEX") maintenance += mc;
    }

    let sumOtaComm = 0n;
    for (const v of otaByDay.values()) sumOtaComm += v.comm;

    const dailyFingerprints: PeriodCloseDailyFingerprint[] = [];
    const dailyTaxRows: DailyTaxRowInput[] = [];

    for (const a of audits) {
      const roomMc = BigInt(a.room_mc);
      const resortMc = BigInt(a.resort_mc);
      const nonRoomMc = BigInt(a.non_room_mc);
      const taxMc = BigInt(a.occ_tax_mc);
      const incResort = loc.include_resort_fees_in_room_rev ? resortMc : 0n;
      const ota = otaByDay.get(a.business_date);

      availNights += a.available_rooms;
      occNights += a.paid_occupied_rooms;
      sumRoom += roomMc;
      sumResortInc += incResort;
      sumNonRoom += nonRoomMc;
      sumOccTax += taxMc;

      dailyFingerprints.push({
        businessDate: a.business_date,
        revenueMillicents: roomMc + incResort + nonRoomMc,
        taxMillicents: taxMc,
        operatingCostMillicents: (opexByDate.get(a.business_date) ?? 0n) + (ota?.comm ?? 0n)
      });

      dailyTaxRows.push({
        businessDate: a.business_date,
        taxableBaseMillicents: roomMc + incResort,
        nonTaxableOrOtherMillicents: (loc.include_resort_fees_in_room_rev ? 0n : resortMc) + nonRoomMc,
        collectedTaxMillicents: taxMc,
        platformRemittedTaxMillicents: ota?.otaTax ?? 0n
      });
    }

    const ffe = lineBuckets.get("CAPEX_PIP_FFE") ?? 0n;
    const ptac = lineBuckets.get("CAPEX_PIP_PTAC") ?? 0n;
    const signage = lineBuckets.get("CAPEX_PIP_SIGNAGE") ?? 0n;
    const bedding = lineBuckets.get("CAPEX_PIP_BEDDING") ?? 0n;
    const itemizedCapex = ffe + ptac + signage + bedding;
    const otherCapex =
      totalCapexFromInvoicesMc > itemizedCapex ? totalCapexFromInvoicesMc - itemizedCapex : 0n;

    const pnl = buildMonthlyLenderPnl({
      vertical: "HOTEL",
      locationId: loc.id,
      locationName: loc.name,
      stateCode: loc.state_code,
      periodStart: params.periodStart,
      periodEnd: params.periodEnd,
      daysWithData: audits.length,
      availableRoomNights: availNights,
      occupiedRoomNights: occNights,
      roomRevenueMillicents: sumRoom,
      resortFeesIncludedMillicents: sumResortInc,
      nonRoomRevenueMillicents: sumNonRoom,
      occupancyTaxCollectedMillicents: sumOccTax,
      housekeepingLaborMillicents: hkLabor,
      linensAmenitiesMillicents: linens,
      breakfastFnbMillicents: breakfast,
      roomUtilitiesMillicents: utilities,
      routineMaintenanceMillicents: maintenance,
      otaCommissionsMillicents: sumOtaComm,
      isolatedSurchargesMillicents: totalSurchargesMc,
      capexPipFfeMillicents: ffe,
      capexPipPtacMillicents: ptac,
      capexPipSignageMillicents: signage,
      capexPipBeddingMillicents: bedding,
      capexPipOtherMillicents: otherCapex
    });

    const taxReport = buildTaxExportReport({
      vertical: "HOTEL",
      locationId: loc.id,
      locationName: loc.name,
      stateCode: loc.state_code,
      periodStart: params.periodStart,
      periodEnd: params.periodEnd,
      configuredTaxRateBps: loc.sales_tax_bps,
      dailyRows: dailyTaxRows
    });

    const hash = computePeriodCloseControlHash({
      pnl,
      dailyFingerprints,
      invoiceFingerprints
    });

    return {
      pnl,
      taxReport,
      dailyFingerprints,
      invoiceFingerprints,
      controlHash: hash.ledgerSha256Checksum,
      canonicalHashPayload: hash.canonicalPayload,
      periodLockStatus: lockRow?.status ?? "OPEN",
      storedControlHash: lockRow?.ledger_sha256_checksum ?? null,
      lockedAt: lockRow?.locked_at ?? null
    };
  }

  // RESTAURANT branch
  const rTx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT business_date::text AS business_date,
              true_net_sales_millicents::text AS net_mc,
              sales_tax_millicents::text AS tax_mc,
              delivery_gross_millicents::text AS del_gross_mc,
              delivery_comm_millicents::text AS del_comm_mc
       FROM "${schemaName}".daily_sales_ledgers
       WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date
       ORDER BY business_date ASC`,
      [params.locationId, params.periodStart, params.periodEnd]
    ),
    params.sql.query(
      `SELECT business_date::text AS business_date,
              (hourly_regular_millicents + hourly_overtime_millicents + salaried_prorated_millicents + employer_burden_millicents)::text AS labor_mc
       FROM "${schemaName}".daily_labor_ledgers
       WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date`,
      [params.locationId, params.periodStart, params.periodEnd]
    ),
    params.sql.query(
      `SELECT COALESCE(SUM(amount_millicents), 0)::text AS ovh_mc
       FROM "${schemaName}".overhead_entries
       WHERE location_id = $1 AND period_month BETWEEN date_trunc('month', $2::date) AND date_trunc('month', $3::date)`,
      [params.locationId, params.periodStart, params.periodEnd]
    ),
    params.sql.query(
      `SELECT COALESCE(SUM(provider_reported_tax_millicents), 0)::text AS mkt_tax_mc
       FROM "${schemaName}".delivery_payout_statements
       WHERE location_id = $1 AND status = 'COMMITTED'
         AND statement_period_start >= $2::date AND statement_period_end <= $3::date`,
      [params.locationId, params.periodStart, params.periodEnd]
    )
  ]);

  const salesRows = (rTx[3] ?? []) as Array<{
    business_date: string;
    net_mc: string;
    tax_mc: string;
    del_gross_mc: string;
    del_comm_mc: string;
  }>;
  const laborByDay = new Map<string, bigint>();
  let sumLabor = 0n;
  for (const l of (rTx[4] ?? []) as Array<{ business_date: string; labor_mc: string }>) {
    const mc = BigInt(l.labor_mc);
    laborByDay.set(l.business_date, mc);
    sumLabor += mc;
  }
  const sumOverhead = BigInt(((rTx[5] ?? []) as Array<{ ovh_mc: string }>)[0]?.ovh_mc ?? "0");
  const mktTaxTotal = BigInt(((rTx[6] ?? []) as Array<{ mkt_tax_mc: string }>)[0]?.mkt_tax_mc ?? "0");

  let sumNetSales = 0n;
  let sumDelGross = 0n;
  let sumDelComm = 0n;
  let sumSalesTax = 0n;
  const dailyFingerprints: PeriodCloseDailyFingerprint[] = [];
  const dailyTaxRows: DailyTaxRowInput[] = [];

  for (let i = 0; i < salesRows.length; i++) {
    const s = salesRows[i]!;
    const netMc = BigInt(s.net_mc);
    const taxMc = BigInt(s.tax_mc);
    const delGrossMc = BigInt(s.del_gross_mc);
    const delCommMc = BigInt(s.del_comm_mc);
    sumNetSales += netMc;
    sumDelGross += delGrossMc;
    sumDelComm += delCommMc;
    sumSalesTax += taxMc;

    dailyFingerprints.push({
      businessDate: s.business_date,
      revenueMillicents: netMc,
      taxMillicents: taxMc,
      operatingCostMillicents: (laborByDay.get(s.business_date) ?? 0n) + delCommMc
    });

    dailyTaxRows.push({
      businessDate: s.business_date,
      taxableBaseMillicents: netMc,
      nonTaxableOrOtherMillicents: 0n,
      collectedTaxMillicents: taxMc,
      platformRemittedTaxMillicents: i === salesRows.length - 1 ? mktTaxTotal : 0n
    });
  }

  const foodBevMc = invRows.reduce(
    (acc, r) => acc + BigInt(r.food_mc) + BigInt(r.bev_mc),
    0n
  );
  const paperSupMc = invRows.reduce(
    (acc, r) => acc + BigInt(r.paper_mc) + BigInt(r.sup_mc),
    0n
  );

  const pnl = buildMonthlyLenderPnl({
    vertical: "RESTAURANT",
    locationId: loc.id,
    locationName: loc.name,
    stateCode: loc.state_code,
    periodStart: params.periodStart,
    periodEnd: params.periodEnd,
    daysWithData: salesRows.length,
    trueNetSalesMillicents: sumNetSales,
    deliveryGrossMillicents: sumDelGross,
    salesTaxCollectedMillicents: sumSalesTax,
    foodAndBevCogsMillicents: foodBevMc,
    paperAndSuppliesMillicents: paperSupMc,
    burdenedLaborMillicents: sumLabor,
    deliveryCommissionsMillicents: sumDelComm,
    allocatedOverheadMillicents: sumOverhead,
    isolatedSurchargesMillicents: totalSurchargesMc,
    capexRemodelMillicents: totalCapexFromInvoicesMc
  });

  const taxReport = buildTaxExportReport({
    vertical: "RESTAURANT",
    locationId: loc.id,
    locationName: loc.name,
    stateCode: loc.state_code,
    periodStart: params.periodStart,
    periodEnd: params.periodEnd,
    configuredTaxRateBps: loc.sales_tax_bps,
    dailyRows: dailyTaxRows
  });

  const hash = computePeriodCloseControlHash({
    pnl,
    dailyFingerprints,
    invoiceFingerprints
  });

  return {
    pnl,
    taxReport,
    dailyFingerprints,
    invoiceFingerprints,
    controlHash: hash.ledgerSha256Checksum,
    canonicalHashPayload: hash.canonicalPayload,
    periodLockStatus: lockRow?.status ?? "OPEN",
    storedControlHash: lockRow?.ledger_sha256_checksum ?? null,
    lockedAt: lockRow?.locked_at ?? null
  };
}

/**
 * Formats a `ComputedPeriodBundle` into server-formatted strings (zero browser math).
 */
export function formatPnlBundleForJson(bundle: ComputedPeriodBundle) {
  const { pnl, taxReport } = bundle;
  return {
    vertical: pnl.vertical,
    locationId: pnl.locationId,
    locationName: pnl.locationName,
    stateCode: pnl.stateCode,
    periodStart: pnl.periodStart,
    periodEnd: pnl.periodEnd,
    daysWithData: pnl.daysWithData,
    periodLockStatus: bundle.periodLockStatus,
    computedControlHash: bundle.controlHash,
    storedControlHash: bundle.storedControlHash,
    lockedAt: bundle.lockedAt,
    revenueLines: pnl.revenueLines.map((l) => ({
      code: l.code,
      label: l.label,
      amountFormatted: formatMillicentsToUsdOrNoData(l.amountMillicents),
      pctOfRevenueFormatted: formatBpsPercentOrNoData(l.pctOfRevenueBps, { decimals: 2 })
    })),
    totalOperatingRevenueFormatted: formatMillicentsToUsdOrNoData(pnl.totalOperatingRevenueMillicents),
    opexLines: pnl.opexLines.map((l) => ({
      code: l.code,
      label: l.label,
      amountFormatted: formatMillicentsToUsdOrNoData(l.amountMillicents),
      pctOfRevenueFormatted: formatBpsPercentOrNoData(l.pctOfRevenueBps, { decimals: 2 })
    })),
    totalOpexFormatted: formatMillicentsToUsdOrNoData(pnl.totalOpexMillicents),
    opexRatioFormatted: formatBpsPercentOrNoData(pnl.opexRatioBps, { decimals: 2 }),
    noiFormatted: formatMillicentsToUsdOrNoData(pnl.noiMillicents),
    noiMarginFormatted: formatBpsPercentOrNoData(pnl.noiMarginBps, { decimals: 2 }),
    capexPipLines: pnl.capexPipLines.map((l) => ({
      code: l.code,
      label: l.label,
      amountFormatted: formatMillicentsToUsdOrNoData(l.amountMillicents),
      pctOfRevenueFormatted: formatBpsPercentOrNoData(l.pctOfRevenueBps, { decimals: 2 })
    })),
    totalCapexPipFormatted: formatMillicentsToUsdOrNoData(pnl.totalCapexPipMillicents),
    netCashFlowAfterCapexFormatted: formatMillicentsToUsdOrNoData(pnl.netCashFlowAfterCapexMillicents),
    passThroughTaxFormatted: formatMillicentsToUsdOrNoData(pnl.passThroughTaxCollectedMillicents),
    hotelKpis: pnl.hotelKpis
      ? {
          availableRoomNights: pnl.hotelKpis.availableRoomNights,
          occupiedRoomNights: pnl.hotelKpis.occupiedRoomNights,
          occupancyFormatted: formatBpsPercentOrNoData(pnl.hotelKpis.occupancyBps, { decimals: 2 }),
          adrFormatted: formatMillicentsToUsdOrNoData(pnl.hotelKpis.adrMillicents),
          revparFormatted: formatMillicentsToUsdOrNoData(pnl.hotelKpis.revparMillicents),
          cporFormatted: formatMillicentsToUsdOrNoData(pnl.hotelKpis.cporMillicents),
          netRevparOperatingFormatted: formatMillicentsToUsdOrNoData(
            pnl.hotelKpis.netRevparOperatingMillicents
          ),
          netRevparPostOtaFormatted: formatMillicentsToUsdOrNoData(
            pnl.hotelKpis.netRevparPostOtaMillicents
          )
        }
      : null,
    restaurantKpis: pnl.restaurantKpis
      ? {
          primeCostFormatted: formatMillicentsToUsdOrNoData(pnl.restaurantKpis.primeCostMillicents),
          primeCostPctFormatted: formatBpsPercentOrNoData(pnl.restaurantKpis.primeCostBps, { decimals: 2 }),
          foodCostPctFormatted: formatBpsPercentOrNoData(pnl.restaurantKpis.foodCostBps, { decimals: 2 }),
          laborCostPctFormatted: formatBpsPercentOrNoData(pnl.restaurantKpis.laborCostBps, { decimals: 2 })
        }
      : null,
    taxSummary: {
      taxKind: taxReport.taxKind,
      configuredTaxRateFormatted: formatBpsPercentOrNoData(taxReport.configuredTaxRateBps, { decimals: 2 }),
      taxableBaseFormatted: formatMillicentsToUsdOrNoData(taxReport.totals.taxableBaseMillicents),
      collectedTaxFormatted: formatMillicentsToUsdOrNoData(taxReport.totals.collectedTaxMillicents),
      platformRemittedTaxFormatted: formatMillicentsToUsdOrNoData(
        taxReport.totals.platformRemittedTaxMillicents
      ),
      netDirectRemittanceDueFormatted: formatMillicentsToUsdOrNoData(
        taxReport.totals.netDirectRemittanceDueMillicents
      ),
      effectiveRateFormatted: formatBpsPercentOrNoData(taxReport.totals.effectiveTaxRateBps, { decimals: 2 })
    }
  };
}

/**
 * Closes & locks an accounting period in PostgreSQL `accounting_periods` with its
 * deterministic 64-char SHA-256 control hash. Once LOCKED, Postgres triggers block
 * all mutations to daily sales, night audits, cost accruals, and KPI snapshots.
 */
export async function lockAccountingPeriodInDb(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly locationId: string;
  readonly periodStart: string;
  readonly periodEnd: string;
}): Promise<
  | { readonly ok: true; readonly periodId: string; readonly ledgerSha256Checksum: string; readonly bundle: ComputedPeriodBundle }
  | { readonly ok: false; readonly code: "LOCATION_NOT_FOUND" | "ALREADY_LOCKED"; readonly existingChecksum?: string | null }
> {
  const bundle = await computeLocationPeriodBundle(params);
  if (!bundle) return { ok: false, code: "LOCATION_NOT_FOUND" };
  if (bundle.periodLockStatus === "LOCKED") {
    return {
      ok: false,
      code: "ALREADY_LOCKED",
      existingChecksum: bundle.storedControlHash
    };
  }

  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  const periodId = `acp_${crypto.randomBytes(8).toString("hex")}`;

  await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `INSERT INTO "${schemaName}".accounting_periods (
         id, location_id, period_start, period_end, status, vertical,
         revenue_total_millicents, opex_total_millicents,
         capex_pip_total_millicents, tax_total_millicents,
         locked_by_user_id, locked_at, ledger_sha256_checksum, control_hash_payload_json
       ) VALUES (
         $1, $2, $3::date, $4::date, 'LOCKED', $5,
         $6::bigint, $7::bigint, $8::bigint, $9::bigint,
         $10, NOW(), $11, $12::jsonb
       )
       ON CONFLICT (location_id, period_start, period_end)
       DO UPDATE SET
         status = 'LOCKED',
         vertical = EXCLUDED.vertical,
         revenue_total_millicents = EXCLUDED.revenue_total_millicents,
         opex_total_millicents = EXCLUDED.opex_total_millicents,
         capex_pip_total_millicents = EXCLUDED.capex_pip_total_millicents,
         tax_total_millicents = EXCLUDED.tax_total_millicents,
         locked_by_user_id = EXCLUDED.locked_by_user_id,
         locked_at = NOW(),
         ledger_sha256_checksum = EXCLUDED.ledger_sha256_checksum,
         control_hash_payload_json = EXCLUDED.control_hash_payload_json`,
      [
        periodId,
        params.locationId,
        params.periodStart,
        params.periodEnd,
        bundle.pnl.vertical,
        bundle.pnl.totalOperatingRevenueMillicents.toString(),
        bundle.pnl.totalOpexMillicents.toString(),
        bundle.pnl.totalCapexPipMillicents.toString(),
        bundle.pnl.passThroughTaxCollectedMillicents.toString(),
        params.session.uid,
        bundle.controlHash,
        JSON.stringify(bundle.canonicalHashPayload)
      ]
    )
  ]);

  return {
    ok: true,
    periodId,
    ledgerSha256Checksum: bundle.controlHash,
    bundle
  };
}

/** Loads all accessible locations and closed accounting periods from PostgreSQL. */
export async function loadCpaPortalOverview(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return {
      role: params.session.role,
      readOnly: isReadOnlyRole(params.session.role),
      locations: [] as Array<{ id: string; code: string; name: string; vertical: string; stateCode: string }>,
      closedPeriods: [] as Array<{
        id: string;
        locationId: string;
        vertical: string;
        periodStart: string;
        periodEnd: string;
        status: string;
        revenueFormatted: string;
        opexFormatted: string;
        capexPipFormatted: string;
        taxFormatted: string;
        ledgerSha256Checksum: string | null;
        lockedAt: string | null;
      }>
    };
  }

  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, code, name, vertical, state_code
       FROM "${schemaName}".locations
       WHERE is_active = TRUE
       ORDER BY vertical ASC, name ASC`
    ),
    params.sql.query(
      `SELECT id, location_id, vertical,
              period_start::text AS period_start, period_end::text AS period_end,
              status, revenue_total_millicents::text AS rev_mc,
              opex_total_millicents::text AS opex_mc,
              capex_pip_total_millicents::text AS capex_mc,
              tax_total_millicents::text AS tax_mc,
              ledger_sha256_checksum, locked_at::text AS locked_at
       FROM "${schemaName}".accounting_periods
       ORDER BY period_end DESC, locked_at DESC NULLS LAST
       LIMIT 50`
    )
  ]);

  const locs = (tx[3] ?? []) as Array<{
    id: string;
    code: string;
    name: string;
    vertical: string;
    state_code: string;
  }>;
  const periods = (tx[4] ?? []) as Array<{
    id: string;
    location_id: string;
    vertical: string;
    period_start: string;
    period_end: string;
    status: string;
    rev_mc: string;
    opex_mc: string;
    capex_mc: string;
    tax_mc: string;
    ledger_sha256_checksum: string | null;
    locked_at: string | null;
  }>;

  return {
    role: params.session.role,
    readOnly: isReadOnlyRole(params.session.role),
    locations: locs.map((l) => ({
      id: l.id,
      code: l.code,
      name: l.name,
      vertical: l.vertical,
      stateCode: l.state_code
    })),
    closedPeriods: periods.map((p) => ({
      id: p.id,
      locationId: p.location_id,
      vertical: p.vertical,
      periodStart: p.period_start,
      periodEnd: p.period_end,
      status: p.status,
      revenueFormatted: formatMillicentsToUsdOrNoData(BigInt(p.rev_mc)),
      opexFormatted: formatMillicentsToUsdOrNoData(BigInt(p.opex_mc)),
      capexPipFormatted: formatMillicentsToUsdOrNoData(BigInt(p.capex_mc)),
      taxFormatted: formatMillicentsToUsdOrNoData(BigInt(p.tax_mc)),
      ledgerSha256Checksum: p.ledger_sha256_checksum,
      lockedAt: p.locked_at
    }))
  };
}
