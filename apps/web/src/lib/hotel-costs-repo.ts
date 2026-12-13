/**
 * CashCall v2.0 — Phase 3 Neon PostgreSQL Tenant-Silo Repository for Hotel Costs,
 * Service-Period Accruals, Housekeeping Metrics & Daily CPOR / Net RevPAR Recompute.
 *
 * Every query executes inside an explicit transaction setting `app.role`,
 * `app.tenant_schema`, and `app.allowed_locations` (47/47 FORCE RLS).
 */

import crypto from "node:crypto";
import {
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import type {
  ExpenseClassification,
  HotelCporBucket,
  ProcessedHotelInvoiceResult
} from "@cashcall/ocr-pipeline";
import {
  buildDailyAccrualsForVerifiedHotelInvoice,
  evaluateHousekeepingDayMetric,
  recomputeHotelDailySnapshotsWithCosts,
  type DailyCostAccrualEntry,
  type DailyHousekeepingWorkRow,
  type HousekeepingDayEvaluation,
  type NormalizedHotelNightAuditRecord
} from "@cashcall/integrations";
import type { SessionClaims } from "./auth-core";
import type { Sql } from "./server-auth";
import { resolveTenantSchemaName, tenantSchemaExists } from "./tenant-silo";

export function formatTenthsMinutes(tenths: number | null): string {
  if (tenths === null) return "No data";
  const sign = tenths < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(tenths));
  const whole = Math.floor(abs / 10);
  const frac = abs % 10;
  return `${sign}${whole}.${frac} min`;
}

function rlsQueries(sql: Sql, schemaName: string, session: SessionClaims) {
  return [
    sql.query(`SELECT set_config('app.role', $1, true)`, [session.role]),
    sql.query(`SELECT set_config('app.tenant_schema', $1, true)`, [schemaName]),
    sql.query(`SELECT set_config('app.allowed_locations', $1, true)`, [
      session.locations.join(",")
    ])
  ];
}

/**
 * Recomputes and upserts `daily_kpi_snapshots` for the given location and date range
 * directly from stored `hotel_daily_night_audits` + `daily_cost_accruals`.
 */
export async function recomputeAndPersistHotelSnapshotsForDates(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly locationId: string;
  readonly startDate: string;
  readonly endDate: string;
}): Promise<number> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);

  const readTx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT comp_rooms_in_occupancy, house_use_reduces_available, include_resort_fees_in_room_rev
       FROM "${schemaName}".locations WHERE id = $1 LIMIT 1`,
      [params.locationId]
    ),
    params.sql.query(
      `SELECT business_date::text AS business_date, total_physical_rooms, out_of_order_rooms,
              out_of_service_rooms, available_rooms, paid_occupied_rooms, comp_rooms, house_use_rooms,
              checkouts_count, stayovers_count, arrivals_count, no_shows_count,
              room_revenue_millicents::text AS room_rev_mc,
              resort_fees_millicents::text AS resort_mc,
              occupancy_tax_millicents::text AS tax_mc,
              non_room_revenue_millicents::text AS non_room_mc,
              total_revenue_millicents::text AS total_mc,
              provider_reported_total_millicents::text AS reported_mc,
              provider_reported_adr_millicents::text AS reported_adr_mc,
              provider_reported_revpar_millicents::text AS reported_revpar_mc,
              provider_reported_occupancy_bps
       FROM "${schemaName}".hotel_daily_night_audits
       WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date
       ORDER BY business_date ASC`,
      [params.locationId, params.startDate, params.endDate]
    ),
    params.sql.query(
      `SELECT business_date::text AS business_date, source_type, source_id,
              cpor_bucket, expense_classification, accrued_millicents::text AS accrued_mc,
              service_period_start::text AS sp_start, service_period_end::text AS sp_end
       FROM "${schemaName}".daily_cost_accruals
       WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date`,
      [params.locationId, params.startDate, params.endDate]
    ),
    params.sql.query(
      `SELECT business_date::text AS business_date, COALESCE(SUM(commission_millicents), 0)::text AS ota_comm_mc
       FROM "${schemaName}".ota_payout_lines
       WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date
       GROUP BY business_date`,
      [params.locationId, params.startDate, params.endDate]
    )
  ]);

  const locRows = (readTx[3] ?? []) as Array<{
    comp_rooms_in_occupancy: boolean;
    house_use_reduces_available: boolean;
    include_resort_fees_in_room_rev: boolean;
  }>;
  const auditRows = (readTx[4] ?? []) as Array<{
    business_date: string;
    total_physical_rooms: number;
    out_of_order_rooms: number;
    out_of_service_rooms: number;
    available_rooms: number;
    paid_occupied_rooms: number;
    comp_rooms: number;
    house_use_rooms: number;
    checkouts_count: number;
    stayovers_count: number;
    arrivals_count: number;
    no_shows_count: number;
    room_rev_mc: string;
    resort_mc: string;
    tax_mc: string;
    non_room_mc: string;
    total_mc: string;
    reported_mc: string;
    reported_adr_mc: string | null;
    reported_revpar_mc: string | null;
    provider_reported_occupancy_bps: number | null;
  }>;
  const accrualRows = (readTx[5] ?? []) as Array<{
    business_date: string;
    source_type: "INVOICE" | "PAYROLL";
    source_id: string;
    cpor_bucket: HotelCporBucket;
    expense_classification: ExpenseClassification;
    accrued_mc: string;
    sp_start: string;
    sp_end: string;
  }>;
  const otaCommRows = (readTx[6] ?? []) as Array<{
    business_date: string;
    ota_comm_mc: string;
  }>;

  if (auditRows.length === 0) return 0;

  const nightAudits: NormalizedHotelNightAuditRecord[] = auditRows.map((a) => ({
    businessDate: a.business_date,
    totalPhysicalRooms: a.total_physical_rooms,
    outOfOrderRooms: a.out_of_order_rooms,
    outOfServiceRooms: a.out_of_service_rooms,
    availableRooms: a.available_rooms,
    paidOccupiedRooms: a.paid_occupied_rooms,
    compRooms: a.comp_rooms,
    houseUseRooms: a.house_use_rooms,
    checkoutsCount: a.checkouts_count,
    stayoversCount: a.stayovers_count,
    arrivalsCount: a.arrivals_count,
    noShowsCount: a.no_shows_count,
    roomRevenueMillicents: BigInt(a.room_rev_mc),
    resortFeesMillicents: BigInt(a.resort_mc),
    occupancyTaxMillicents: BigInt(a.tax_mc),
    nonRoomRevenueMillicents: BigInt(a.non_room_mc),
    computedTotalRevenueMillicents: BigInt(a.total_mc),
    providerReportedTotalMillicents: BigInt(a.reported_mc),
    providerReportedAdrMillicents: a.reported_adr_mc ? BigInt(a.reported_adr_mc) : null,
    providerReportedRevparMillicents: a.reported_revpar_mc
      ? BigInt(a.reported_revpar_mc)
      : null,
    providerReportedOccupancyBps: a.provider_reported_occupancy_bps
  }));

  const dailyAccruals: DailyCostAccrualEntry[] = accrualRows.map((r) => ({
    locationId: params.locationId,
    businessDate: r.business_date,
    sourceType: r.source_type,
    sourceId: r.source_id,
    cporBucket: r.cpor_bucket,
    expenseClassification: r.expense_classification,
    accruedMillicents: BigInt(r.accrued_mc),
    servicePeriodStart: r.sp_start,
    servicePeriodEnd: r.sp_end
  }));

  const policy = locRows[0]
    ? {
        compRoomsInOccupancy: locRows[0].comp_rooms_in_occupancy,
        houseUseReducesAvailable: locRows[0].house_use_reduces_available,
        includeResortFeesInRoomRev: locRows[0].include_resort_fees_in_room_rev
      }
    : undefined;

  const otaCommissionsByDate = new Map<string, bigint>();
  for (const r of otaCommRows) {
    const val = BigInt(r.ota_comm_mc);
    if (val > 0n) otaCommissionsByDate.set(r.business_date, val);
  }

  const recomputed = recomputeHotelDailySnapshotsWithCosts({
    locationId: params.locationId,
    nightAudits,
    dailyAccruals,
    ...(otaCommissionsByDate.size > 0 ? { otaCommissionsByDate } : {}),
    ...(policy ? { policy } : {})
  });

  const writeQueries = [...rlsQueries(params.sql, schemaName, params.session)];
  for (const snap of recomputed.dailySnapshots) {
    const snapId = `kpi_${crypto.randomBytes(8).toString("hex")}`;
    writeQueries.push(
      params.sql.query(
        `INSERT INTO "${schemaName}".daily_kpi_snapshots (
           id, location_id, vertical, business_date, day_state,
           missing_inputs, optional_missing_inputs,
           total_physical_rooms, out_of_order_rooms, available_rooms, occupied_rooms,
           effective_room_revenue_millicents, total_cpor_cost_millicents,
           accrued_ota_commissions_millicents, occupancy_bps, adr_millicents,
           revpar_millicents, cpor_millicents, net_revpar_operating_millicents,
           net_revpar_post_ota_millicents, policy_snapshot_json
         ) VALUES (
           $1, $2, 'HOTEL', $3::date, $4,
           $5::text[], $6::text[],
           $7, $8, $9, $10,
           $11::bigint, $12::bigint, $13::bigint, $14, $15::bigint,
           $16::bigint, $17::bigint, $18::bigint, $19::bigint, $20::jsonb
         )
         ON CONFLICT (location_id, business_date)
         DO UPDATE SET
           day_state = EXCLUDED.day_state,
           missing_inputs = EXCLUDED.missing_inputs,
           optional_missing_inputs = EXCLUDED.optional_missing_inputs,
           total_cpor_cost_millicents = EXCLUDED.total_cpor_cost_millicents,
           accrued_ota_commissions_millicents = EXCLUDED.accrued_ota_commissions_millicents,
           cpor_millicents = EXCLUDED.cpor_millicents,
           net_revpar_operating_millicents = EXCLUDED.net_revpar_operating_millicents,
           net_revpar_post_ota_millicents = EXCLUDED.net_revpar_post_ota_millicents,
           computed_at = NOW()`,
        [
          snapId,
          snap.locationId,
          snap.businessDate,
          snap.dayState,
          snap.missingInputs,
          snap.optionalMissingInputs,
          snap.totalPhysicalRooms,
          snap.outOfOrderRooms,
          snap.availableRooms,
          snap.occupiedRooms,
          snap.effectiveRoomRevenueMillicents?.toString() ?? null,
          snap.totalCporCostMillicents?.toString() ?? null,
          snap.accruedOtaCommissionsMillicents?.toString() ?? null,
          snap.occupancyBps,
          snap.adrMillicents?.toString() ?? null,
          snap.revparMillicents?.toString() ?? null,
          snap.cporMillicents?.toString() ?? null,
          snap.netRevparOperatingMillicents?.toString() ?? null,
          snap.netRevparPostOtaMillicents?.toString() ?? null,
          JSON.stringify(snap.policy)
        ]
      )
    );
  }
  await params.sql.transaction(writeQueries);
  return recomputed.dailySnapshots.length;
}

/**
 * Persists a processed hotel vendor/utility/CapEx invoice (plus daily accruals if math-verified)
 * and recomputes affected daily hotel CPOR / Net RevPAR snapshots.
 */
export async function persistHotelInvoiceAndAccruals(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly locationId: string;
  readonly vendorName: string;
  readonly invoiceNumber: string;
  readonly invoiceDate: string;
  readonly processed: ProcessedHotelInvoiceResult;
}): Promise<{
  readonly accrualRowsCreated: number;
  readonly snapshotsRecomputed: number;
}> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  const normalizedVendor = params.vendorName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  const vendorId = `vnd_${normalizedVendor.slice(0, 32) || "vendor"}`;

  const accruals = buildDailyAccrualsForVerifiedHotelInvoice(
    params.locationId,
    params.processed
  );

  const queries = [
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `INSERT INTO "${schemaName}".vendors (id, name, normalized_name, vendor_type)
       VALUES ($1, $2, $3, 'HOTEL_SUPPLIER')
       ON CONFLICT (normalized_name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [vendorId, params.vendorName, normalizedVendor || "vendor"]
    )
  ];

  const vRes = await params.sql.transaction(queries);
  const resolvedVendorId =
    ((vRes[3] ?? []) as Array<{ id: string }>)[0]?.id ?? vendorId;

  const writeQueries = [
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `INSERT INTO "${schemaName}".invoices (
         id, location_id, vendor_id, invoice_number, invoice_date,
         ingestion_channel, s3_object_key, file_sha256, status,
         expense_classification, service_period_start, service_period_end,
         opex_subtotal_millicents, capex_pip_subtotal_millicents,
         food_subtotal_millicents, supplies_subtotal_millicents,
         surcharges_millicents, discounts_millicents, tax_millicents,
         total_millicents, computed_lines_sum_millicents, math_verified, ocr_confidence_bps
       ) VALUES (
         $1, $2, $3, $4, $5::date,
         'WEB_UPLOAD', $6, $7, $8,
         $9, $10::date, $11::date,
         $12::bigint, $13::bigint,
         $14::bigint, $15::bigint,
         $16::bigint, $17::bigint, $18::bigint,
         $19::bigint, $20::bigint, $21, 9900
       )
       ON CONFLICT (vendor_id, invoice_number, invoice_date, total_millicents) DO NOTHING`,
      [
        params.processed.invoiceId,
        params.locationId,
        resolvedVendorId,
        params.invoiceNumber,
        params.invoiceDate,
        `tenants/${params.session.tenantId}/hotel-invoices/${params.processed.invoiceId}`,
        params.processed.fileSha256,
        params.processed.status,
        params.processed.expenseClassification,
        params.processed.servicePeriodStart,
        params.processed.servicePeriodEnd,
        params.processed.opexSubtotalMillicents.toString(),
        params.processed.capexPipSubtotalMillicents.toString(),
        params.processed.opexBreakfastFnbMillicents.toString(),
        params.processed.opexLinensAmenitiesMillicents.toString(),
        params.processed.surchargesMillicents.toString(),
        params.processed.discountsMillicents.toString(),
        params.processed.taxMillicents.toString(),
        params.processed.totalMillicents.toString(),
        params.processed.linesSumMillicents.toString(),
        params.processed.mathVerified
      ]
    )
  ];

  for (const a of accruals) {
    const accId = `acc_${crypto.randomBytes(8).toString("hex")}`;
    writeQueries.push(
      params.sql.query(
        `INSERT INTO "${schemaName}".daily_cost_accruals (
           id, location_id, business_date, source_type, source_id,
           cpor_bucket, expense_classification, accrued_millicents,
           service_period_start, service_period_end
         ) VALUES (
           $1, $2, $3::date, 'INVOICE', $4, $5, $6, $7::bigint, $8::date, $9::date
         )
         ON CONFLICT (location_id, source_type, source_id, cpor_bucket, business_date)
         DO UPDATE SET accrued_millicents = EXCLUDED.accrued_millicents`,
        [
          accId,
          a.locationId,
          a.businessDate,
          a.sourceId,
          a.cporBucket,
          a.expenseClassification,
          a.accruedMillicents.toString(),
          a.servicePeriodStart,
          a.servicePeriodEnd
        ]
      )
    );
  }

  await params.sql.transaction(writeQueries);

  let snapshotsRecomputed = 0;
  if (accruals.length > 0) {
    snapshotsRecomputed = await recomputeAndPersistHotelSnapshotsForDates({
      sql: params.sql,
      session: params.session,
      locationId: params.locationId,
      startDate: params.processed.servicePeriodStart,
      endDate: params.processed.servicePeriodEnd
    });
  }

  return {
    accrualRowsCreated: accruals.length,
    snapshotsRecomputed
  };
}

/**
 * Persists daily housekeeping labor accruals + minutes-per-room evaluations against PMS checkouts/stayovers
 * and recomputes affected daily hotel CPOR / Net RevPAR snapshots.
 */
export async function persistHousekeepingMetricsAndRecompute(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly locationId: string;
  readonly fileSha256: string;
  readonly payPeriodStart: string;
  readonly payPeriodEnd: string;
  readonly dailyRows: readonly DailyHousekeepingWorkRow[];
  readonly accrualEntries: readonly DailyCostAccrualEntry[];
  readonly targetMinutesPerCheckout?: number;
  readonly targetMinutesPerStayover?: number;
  readonly alertThresholdMinutesPerCheckout?: number;
}): Promise<{
  readonly evaluations: readonly HousekeepingDayEvaluation[];
  readonly snapshotsRecomputed: number;
}> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);

  // Read checkouts & stayovers from stored PMS night audits for the pay period
  const auditTx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT business_date::text AS business_date, checkouts_count, stayovers_count
       FROM "${schemaName}".hotel_daily_night_audits
       WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date`,
      [params.locationId, params.payPeriodStart, params.payPeriodEnd]
    )
  ]);

  const auditMap = new Map<string, { checkouts: number; stayovers: number }>();
  for (const r of (auditTx[3] ?? []) as Array<{
    business_date: string;
    checkouts_count: number;
    stayovers_count: number;
  }>) {
    auditMap.set(r.business_date, {
      checkouts: r.checkouts_count,
      stayovers: r.stayovers_count
    });
  }

  const evaluations: HousekeepingDayEvaluation[] = params.dailyRows.map((row) => {
    const counts = auditMap.get(row.businessDate) ?? { checkouts: 0, stayovers: 0 };
    return evaluateHousekeepingDayMetric({
      locationId: params.locationId,
      businessDate: row.businessDate,
      workedMinutes: row.workedMinutes,
      overtimeMinutes: row.overtimeMinutes,
      burdenedLaborMillicents: row.burdenedLaborMillicents,
      checkoutsCount: counts.checkouts,
      stayoversCount: counts.stayovers,
      ...(params.targetMinutesPerCheckout !== undefined
        ? { targetMinutesPerCheckout: params.targetMinutesPerCheckout }
        : {}),
      ...(params.targetMinutesPerStayover !== undefined
        ? { targetMinutesPerStayover: params.targetMinutesPerStayover }
        : {}),
      ...(params.alertThresholdMinutesPerCheckout !== undefined
        ? { alertThresholdMinutesPerCheckout: params.alertThresholdMinutesPerCheckout }
        : {})
    });
  });

  const writeQueries = [...rlsQueries(params.sql, schemaName, params.session)];

  for (const ev of evaluations) {
    const id = `hkm_${crypto.randomBytes(8).toString("hex")}`;
    writeQueries.push(
      params.sql.query(
        `INSERT INTO "${schemaName}".housekeeping_daily_metrics (
           id, location_id, business_date, payroll_import_sha256,
           worked_minutes, overtime_minutes, burdened_labor_millicents,
           checkouts_count, stayovers_count,
           target_min_per_checkout, target_min_per_stayover, alert_threshold_min_per_checkout,
           expected_total_minutes, variance_minutes,
           actual_min_per_room_tenths, min_per_checkout_eq_tenths, is_over_threshold
         ) VALUES (
           $1, $2, $3::date, $4,
           $5, $6, $7::bigint,
           $8, $9,
           $10, $11, $12,
           $13, $14,
           $15, $16, $17
         )
         ON CONFLICT (location_id, business_date)
         DO UPDATE SET
           payroll_import_sha256 = EXCLUDED.payroll_import_sha256,
           worked_minutes = EXCLUDED.worked_minutes,
           overtime_minutes = EXCLUDED.overtime_minutes,
           burdened_labor_millicents = EXCLUDED.burdened_labor_millicents,
           checkouts_count = EXCLUDED.checkouts_count,
           stayovers_count = EXCLUDED.stayovers_count,
           expected_total_minutes = EXCLUDED.expected_total_minutes,
           variance_minutes = EXCLUDED.variance_minutes,
           actual_min_per_room_tenths = EXCLUDED.actual_min_per_room_tenths,
           min_per_checkout_eq_tenths = EXCLUDED.min_per_checkout_eq_tenths,
           is_over_threshold = EXCLUDED.is_over_threshold,
           updated_at = NOW()`,
        [
          id,
          ev.locationId,
          ev.businessDate,
          params.fileSha256,
          ev.workedMinutes,
          ev.overtimeMinutes,
          ev.burdenedLaborMillicents.toString(),
          ev.checkoutsCount,
          ev.stayoversCount,
          ev.targetMinutesPerCheckout,
          ev.targetMinutesPerStayover,
          ev.alertThresholdMinutesPerCheckout,
          ev.expectedTotalMinutes,
          ev.varianceMinutes,
          ev.actualMinutesPerRoomTenths,
          ev.minutesPerCheckoutEquivalentTenths,
          ev.flagTriggered
        ]
      )
    );
  }

  for (const a of params.accrualEntries) {
    const accId = `acc_${crypto.randomBytes(8).toString("hex")}`;
    writeQueries.push(
      params.sql.query(
        `INSERT INTO "${schemaName}".daily_cost_accruals (
           id, location_id, business_date, source_type, source_id,
           cpor_bucket, expense_classification, accrued_millicents,
           service_period_start, service_period_end
         ) VALUES (
           $1, $2, $3::date, 'PAYROLL', $4, 'HOUSEKEEPING_LABOR', 'OPEX', $5::bigint, $6::date, $7::date
         )
         ON CONFLICT (location_id, source_type, source_id, cpor_bucket, business_date)
         DO UPDATE SET accrued_millicents = EXCLUDED.accrued_millicents`,
        [
          accId,
          a.locationId,
          a.businessDate,
          a.sourceId,
          a.accruedMillicents.toString(),
          a.servicePeriodStart,
          a.servicePeriodEnd
        ]
      )
    );
  }

  await params.sql.transaction(writeQueries);

  const snapshotsRecomputed = await recomputeAndPersistHotelSnapshotsForDates({
    sql: params.sql,
    session: params.session,
    locationId: params.locationId,
    startDate: params.payPeriodStart,
    endDate: params.payPeriodEnd
  });

  return { evaluations, snapshotsRecomputed };
}

/**
 * Loads server-computed OpEx vs. CapEx/PIP invoice totals, accrual bucket summary,
 * and recent housekeeping minutes-per-room metrics for a hotel property.
 */
export async function loadHotelCostSummary(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
  readonly locationId?: string;
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return {
      opexTotalFormatted: "$0.00",
      capexPipTotalFormatted: "$0.00",
      surchargesTotalFormatted: "$0.00",
      verifiedInvoiceCount: 0,
      hitlPendingCount: 0,
      accrualsByBucket: [] as Array<{ bucket: string; totalFormatted: string }>,
      housekeepingDays: [] as Array<{
        businessDate: string;
        workedMinutes: number;
        overtimeMinutes: number;
        checkoutsCount: number;
        stayoversCount: number;
        burdenedLaborFormatted: string;
        minutesPerCheckoutEqFormatted: string;
        alertThresholdMin: number;
        isOverThreshold: boolean;
      }>
    };
  }

  const filterLoc = params.locationId ?? null;
  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT
         COUNT(*) FILTER (WHERE math_verified = TRUE AND status <> 'PENDING_HITL_REVIEW')::int AS verified_cnt,
         COUNT(*) FILTER (WHERE status = 'PENDING_HITL_REVIEW')::int AS hitl_cnt,
         COALESCE(SUM(opex_subtotal_millicents) FILTER (WHERE math_verified = TRUE AND status <> 'PENDING_HITL_REVIEW'), 0)::text AS opex_mc,
         COALESCE(SUM(capex_pip_subtotal_millicents) FILTER (WHERE math_verified = TRUE AND status <> 'PENDING_HITL_REVIEW'), 0)::text AS capex_mc,
         COALESCE(SUM(surcharges_millicents) FILTER (WHERE math_verified = TRUE AND status <> 'PENDING_HITL_REVIEW'), 0)::text AS surcharges_mc
       FROM "${schemaName}".invoices
       WHERE ($1::text IS NULL OR location_id = $1)`,
      [filterLoc]
    ),
    params.sql.query(
      `SELECT cpor_bucket, COALESCE(SUM(accrued_millicents), 0)::text AS total_mc
       FROM "${schemaName}".daily_cost_accruals
       WHERE ($1::text IS NULL OR location_id = $1)
       GROUP BY cpor_bucket
       ORDER BY cpor_bucket ASC`,
      [filterLoc]
    ),
    params.sql.query(
      `SELECT business_date::text AS business_date, worked_minutes, overtime_minutes,
              checkouts_count, stayovers_count, burdened_labor_millicents::text AS labor_mc,
              min_per_checkout_eq_tenths, alert_threshold_min_per_checkout, is_over_threshold
       FROM "${schemaName}".housekeeping_daily_metrics
       WHERE ($1::text IS NULL OR location_id = $1)
       ORDER BY business_date DESC
       LIMIT 31`,
      [filterLoc]
    )
  ]);

  const invSum = ((tx[3] ?? []) as Array<{
    verified_cnt: number;
    hitl_cnt: number;
    opex_mc: string;
    capex_mc: string;
    surcharges_mc: string;
  }>)[0];

  const bucketRows = (tx[4] ?? []) as Array<{ cpor_bucket: string; total_mc: string }>;
  const hkRows = (tx[5] ?? []) as Array<{
    business_date: string;
    worked_minutes: number;
    overtime_minutes: number;
    checkouts_count: number;
    stayovers_count: number;
    labor_mc: string;
    min_per_checkout_eq_tenths: number | null;
    alert_threshold_min_per_checkout: number;
    is_over_threshold: boolean;
  }>;

  return {
    opexTotalFormatted: formatMillicentsToUsdOrNoData(
      invSum ? BigInt(invSum.opex_mc) : 0n
    ),
    capexPipTotalFormatted: formatMillicentsToUsdOrNoData(
      invSum ? BigInt(invSum.capex_mc) : 0n
    ),
    surchargesTotalFormatted: formatMillicentsToUsdOrNoData(
      invSum ? BigInt(invSum.surcharges_mc) : 0n
    ),
    verifiedInvoiceCount: invSum?.verified_cnt ?? 0,
    hitlPendingCount: invSum?.hitl_cnt ?? 0,
    accrualsByBucket: bucketRows.map((b) => ({
      bucket: b.cpor_bucket,
      totalFormatted: formatMillicentsToUsdOrNoData(BigInt(b.total_mc))
    })),
    housekeepingDays: hkRows.map((h) => ({
      businessDate: h.business_date,
      workedMinutes: h.worked_minutes,
      overtimeMinutes: h.overtime_minutes,
      checkoutsCount: h.checkouts_count,
      stayoversCount: h.stayovers_count,
      burdenedLaborFormatted: formatMillicentsToUsdOrNoData(BigInt(h.labor_mc)),
      minutesPerCheckoutEqFormatted: formatTenthsMinutes(h.min_per_checkout_eq_tenths),
      alertThresholdMin: h.alert_threshold_min_per_checkout,
      isOverThreshold: h.is_over_threshold
    }))
  };
}
