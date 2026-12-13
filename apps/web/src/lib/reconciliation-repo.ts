/**
 * CashCall v2.0 — Phase 4 Neon PostgreSQL Tenant-Silo Repository for
 * Hotel OTA / VCC & Restaurant 3PD Delivery Payout Reconciliation.
 *
 * Every query executes inside an explicit transaction setting `app.role`,
 * `app.tenant_schema`, and `app.allowed_locations` (51/51 FORCE RLS).
 * Statements are strictly idempotent on `(location_id, file_sha256)`.
 */

import crypto from "node:crypto";
import {
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import {
  reconcileDeliveryPayoutAgainstPos,
  reconcileOtaPayoutAgainstFolios,
  type DeliveryChannel,
  type DeliveryStatementParseSuccess,
  type HotelFolioForReconciliation,
  type OtaProvider,
  type OtaStatementParseSuccess,
  type PayoutMismatchItem,
  type PosDeliveryChannelDay
} from "@cashcall/integrations";
import type { SessionClaims } from "./auth-core";
import type { Sql } from "./server-auth";
import { resolveTenantSchemaName, tenantSchemaExists } from "./tenant-silo";
import { recomputeAndPersistHotelSnapshotsForDates } from "./hotel-costs-repo";

function rlsQueries(sql: Sql, schemaName: string, session: SessionClaims) {
  return [
    sql.query(`SELECT set_config('app.role', $1, true)`, [session.role]),
    sql.query(`SELECT set_config('app.tenant_schema', $1, true)`, [schemaName]),
    sql.query(`SELECT set_config('app.allowed_locations', $1, true)`, [
      session.locations.join(",")
    ])
  ];
}

export function formatMismatchForResponse(item: PayoutMismatchItem) {
  return {
    vertical: item.vertical,
    provider: item.provider,
    businessDate: item.businessDate,
    referenceId: item.referenceId,
    classification: item.classification,
    severity: item.severity,
    expectedFormatted: formatMillicentsToUsdOrNoData(item.expectedMillicents),
    actualFormatted: formatMillicentsToUsdOrNoData(item.actualMillicents),
    varianceFormatted: formatMillicentsToUsdOrNoData(item.varianceMillicents),
    contractedRateFormatted: formatBpsPercentOrNoData(item.contractedRateBps, { decimals: 2 }),
    actualRateFormatted: formatBpsPercentOrNoData(item.actualRateBps, { decimals: 2 }),
    summaryText: item.summaryText,
    evidence: item.evidence
  };
}

/**
 * Commits a validated OTA / Card Processor payout statement idempotently, reconciles
 * all lines against stored `hotel_folios`, persists mismatches & clean matches,
 * and recomputes Post-OTA Net RevPAR on `daily_kpi_snapshots`.
 */
export async function commitOtaPayoutReconciliation(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly locationId: string;
  readonly filename: string;
  readonly parsed: OtaStatementParseSuccess;
  readonly contractedCommissionBpsByProvider?: Partial<Record<OtaProvider, number>>;
}): Promise<{
  readonly status: "COMMITTED" | "DUPLICATE_NOOP";
  readonly statementId: string;
  readonly changedRows: number;
  readonly linesIngested: number;
  readonly mismatchesFound: number;
  readonly cleanMatchesCount: number;
  readonly unmatchedPayoutCount: number;
  readonly unmatchedFolioCount: number;
  readonly totalLeakageFormatted: string;
  readonly snapshotsRecomputed: number;
  readonly items: readonly ReturnType<typeof formatMismatchForResponse>[];
}> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);

  // 1. Strict SHA-256 idempotency check + load candidate PMS folios in date window
  const preTx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, lines_ingested, mismatches_found
       FROM "${schemaName}".ota_payout_statements
       WHERE location_id = $1 AND file_sha256 = $2
       LIMIT 1`,
      [params.locationId, params.parsed.fileSha256]
    ),
    params.sql.query(
      `SELECT id, business_date::text AS business_date, folio_number, reservation_id,
              external_ota_confirmation, booking_channel, guest_name, folio_status,
              payment_method, room_charges_millicents::text AS room_mc,
              tax_charges_millicents::text AS tax_mc,
              fee_charges_millicents::text AS fee_mc,
              other_charges_millicents::text AS other_mc,
              payments_collected_millicents::text AS paid_mc,
              balance_millicents::text AS bal_mc
       FROM "${schemaName}".hotel_folios
       WHERE location_id = $1
         AND business_date BETWEEN ($2::date - INTERVAL '7 days') AND ($3::date + INTERVAL '7 days')`,
      [
        params.locationId,
        params.parsed.statementPeriodStart,
        params.parsed.statementPeriodEnd
      ]
    )
  ]);

  const existing = (preTx[3] ?? []) as Array<{
    id: string;
    lines_ingested: number;
    mismatches_found: number;
  }>;
  if (existing.length > 0) {
    return {
      status: "DUPLICATE_NOOP",
      statementId: existing[0]!.id,
      changedRows: 0,
      linesIngested: existing[0]!.lines_ingested,
      mismatchesFound: existing[0]!.mismatches_found,
      cleanMatchesCount: 0,
      unmatchedPayoutCount: 0,
      unmatchedFolioCount: 0,
      totalLeakageFormatted: "$0.00",
      snapshotsRecomputed: 0,
      items: []
    };
  }

  const folioRows = (preTx[4] ?? []) as Array<{
    id: string;
    business_date: string;
    folio_number: string;
    reservation_id: string;
    external_ota_confirmation: string | null;
    booking_channel: string;
    guest_name: string | null;
    folio_status: HotelFolioForReconciliation["folioStatus"];
    payment_method: HotelFolioForReconciliation["paymentMethod"];
    room_mc: string;
    tax_mc: string;
    fee_mc: string;
    other_mc: string;
    paid_mc: string;
    bal_mc: string;
  }>;

  const folios: HotelFolioForReconciliation[] = folioRows.map((f) => ({
    id: f.id,
    businessDate: f.business_date,
    folioNumber: f.folio_number,
    reservationId: f.reservation_id,
    externalOtaConfirmation: f.external_ota_confirmation,
    bookingChannel: f.booking_channel,
    guestName: f.guest_name,
    folioStatus: f.folio_status,
    paymentMethod: f.payment_method,
    roomChargesMillicents: BigInt(f.room_mc),
    taxChargesMillicents: BigInt(f.tax_mc),
    feeChargesMillicents: BigInt(f.fee_mc),
    otherChargesMillicents: BigInt(f.other_mc),
    paymentsCollectedMillicents: BigInt(f.paid_mc),
    balanceMillicents: BigInt(f.bal_mc)
  }));

  const recon = reconcileOtaPayoutAgainstFolios({
    statementPeriodStart: params.parsed.statementPeriodStart,
    statementPeriodEnd: params.parsed.statementPeriodEnd,
    lines: params.parsed.lines,
    folios,
    ...(params.contractedCommissionBpsByProvider
      ? { contractedCommissionBpsByProvider: params.contractedCommissionBpsByProvider }
      : {})
  });

  const statementId = `otast_${crypto.randomBytes(8).toString("hex")}`;
  const defaultContracted =
    params.contractedCommissionBpsByProvider?.[params.parsed.provider] ?? 1800;

  const writeQueries = [
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `INSERT INTO "${schemaName}".ota_payout_statements (
         id, location_id, provider, source_format, source_filename, file_sha256,
         statement_period_start, statement_period_end, contracted_commission_bps,
         status, provider_reported_gross_millicents, provider_reported_commission_millicents,
         provider_reported_net_millicents, computed_gross_millicents,
         computed_commission_millicents, computed_net_millicents,
         reconciliation_diff_millicents, lines_ingested, mismatches_found,
         payload_shape_json, imported_by_user_id
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7::date, $8::date, $9,
         'COMMITTED', $10::bigint, $11::bigint,
         $12::bigint, $13::bigint,
         $14::bigint, $15::bigint,
         $16::bigint, $17, $18,
         $19::jsonb, $20
       )`,
      [
        statementId,
        params.locationId,
        params.parsed.provider,
        params.parsed.sourceFormat,
        params.filename,
        params.parsed.fileSha256,
        params.parsed.statementPeriodStart,
        params.parsed.statementPeriodEnd,
        defaultContracted,
        params.parsed.providerReportedGrossMillicents.toString(),
        params.parsed.providerReportedCommissionMillicents.toString(),
        params.parsed.providerReportedNetMillicents.toString(),
        params.parsed.computedGrossMillicents.toString(),
        params.parsed.computedCommissionMillicents.toString(),
        params.parsed.computedNetMillicents.toString(),
        params.parsed.reconciliationDiffMillicents.toString(),
        params.parsed.lines.length,
        recon.mismatchesOnly.length,
        JSON.stringify(params.parsed.payloadShape),
        params.session.uid
      ]
    )
  ];

  let changedRows = 1;

  for (const line of params.parsed.lines) {
    const lineId = `otaln_${crypto.randomBytes(8).toString("hex")}`;
    const matchedFolioId =
      recon.matchedFolioIdByConfirmation.get(line.externalConfirmationId) ?? null;
    writeQueries.push(
      params.sql.query(
        `INSERT INTO "${schemaName}".ota_payout_lines (
           id, statement_id, location_id, provider, business_date,
           external_confirmation_id, reservation_id, guest_name, booking_status,
           payment_rail, vcc_last4, gross_booking_millicents, commission_millicents,
           commission_rate_bps, tax_remitted_by_ota_millicents, adjustments_millicents,
           net_payout_millicents, vcc_charged_millicents, matched_folio_id
         ) VALUES (
           $1, $2, $3, $4, $5::date,
           $6, $7, $8, $9,
           $10, $11, $12::bigint, $13::bigint,
           $14, $15::bigint, $16::bigint,
           $17::bigint, $18::bigint, $19
         )
         ON CONFLICT (location_id, statement_id, external_confirmation_id, business_date) DO NOTHING`,
        [
          lineId,
          statementId,
          params.locationId,
          line.provider,
          line.businessDate,
          line.externalConfirmationId,
          line.reservationId,
          line.guestName,
          line.bookingStatus,
          line.paymentRail,
          line.vccLast4,
          line.grossBookingMillicents.toString(),
          line.commissionMillicents.toString(),
          line.commissionRateBps,
          line.taxRemittedByOtaMillicents.toString(),
          line.adjustmentsMillicents.toString(),
          line.netPayoutMillicents.toString(),
          line.vccChargedMillicents.toString(),
          matchedFolioId
        ]
      )
    );
    changedRows++;
  }

  for (const item of recon.items) {
    const mId = `pmm_${crypto.randomBytes(8).toString("hex")}`;
    writeQueries.push(
      params.sql.query(
        `INSERT INTO "${schemaName}".payout_reconciliation_mismatches (
           id, location_id, vertical, statement_source_type, statement_id,
           provider, business_date, reference_id, classification, severity,
           expected_millicents, actual_millicents, variance_millicents,
           contracted_rate_bps, actual_rate_bps, summary_text, evidence_json, status
         ) VALUES (
           $1, $2, 'HOTEL', 'OTA_STATEMENT', $3,
           $4, $5::date, $6, $7, $8,
           $9::bigint, $10::bigint, $11::bigint,
           $12, $13, $14, $15::jsonb, $16
         )
         ON CONFLICT (location_id, statement_id, reference_id, classification) DO NOTHING`,
        [
          mId,
          params.locationId,
          statementId,
          item.provider,
          item.businessDate,
          item.referenceId,
          item.classification,
          item.severity,
          item.expectedMillicents.toString(),
          item.actualMillicents.toString(),
          item.varianceMillicents.toString(),
          item.contractedRateBps,
          item.actualRateBps,
          item.summaryText,
          JSON.stringify(item.evidence),
          item.classification === "CLEAN_MATCH" ? "MATCHED" : "OPEN"
        ]
      )
    );
    changedRows++;
  }

  await params.sql.transaction(writeQueries);

  // Recompute Post-OTA Net RevPAR snapshots for the reconciled statement date range
  const snapshotsRecomputed = await recomputeAndPersistHotelSnapshotsForDates({
    sql: params.sql,
    session: params.session,
    locationId: params.locationId,
    startDate: params.parsed.statementPeriodStart,
    endDate: params.parsed.statementPeriodEnd
  });

  return {
    status: "COMMITTED",
    statementId,
    changedRows,
    linesIngested: params.parsed.lines.length,
    mismatchesFound: recon.mismatchesOnly.length,
    cleanMatchesCount: recon.cleanMatchesCount,
    unmatchedPayoutCount: recon.unmatchedPayoutCount,
    unmatchedFolioCount: recon.unmatchedFolioCount,
    totalLeakageFormatted: formatMillicentsToUsdOrNoData(recon.totalLeakageMillicents),
    snapshotsRecomputed,
    items: recon.items.map(formatMismatchForResponse)
  };
}

/**
 * Commits a validated Restaurant 3PD Delivery payout statement (DoorDash / Uber Eats / Grubhub)
 * idempotently, reconciles against POS `delivery_channel_daily_sales` & store `sales_tax_bps`,
 * and persists all mismatches and clean matches.
 */
export async function commitDeliveryPayoutReconciliation(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly locationId: string;
  readonly filename: string;
  readonly parsed: DeliveryStatementParseSuccess;
  readonly contractedCommissionBpsByChannel?: Partial<Record<DeliveryChannel, number>>;
}): Promise<{
  readonly status: "COMMITTED" | "DUPLICATE_NOOP";
  readonly statementId: string;
  readonly changedRows: number;
  readonly daysIngested: number;
  readonly mismatchesFound: number;
  readonly cleanMatchesCount: number;
  readonly unmatchedPayoutCount: number;
  readonly unmatchedPosCount: number;
  readonly totalLeakageFormatted: string;
  readonly items: readonly ReturnType<typeof formatMismatchForResponse>[];
}> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);

  const preTx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, days_ingested, mismatches_found
       FROM "${schemaName}".delivery_payout_statements
       WHERE location_id = $1 AND file_sha256 = $2
       LIMIT 1`,
      [params.locationId, params.parsed.fileSha256]
    ),
    params.sql.query(
      `SELECT sales_tax_bps FROM "${schemaName}".locations WHERE id = $1 LIMIT 1`,
      [params.locationId]
    ),
    params.sql.query(
      `SELECT business_date::text AS business_date, channel,
              gross_millicents::text AS gross_mc,
              commission_millicents::text AS comm_mc
       FROM "${schemaName}".delivery_channel_daily_sales
       WHERE location_id = $1 AND business_date BETWEEN $2::date AND $3::date`,
      [
        params.locationId,
        params.parsed.statementPeriodStart,
        params.parsed.statementPeriodEnd
      ]
    )
  ]);

  const existing = (preTx[3] ?? []) as Array<{
    id: string;
    days_ingested: number;
    mismatches_found: number;
  }>;
  if (existing.length > 0) {
    return {
      status: "DUPLICATE_NOOP",
      statementId: existing[0]!.id,
      changedRows: 0,
      daysIngested: existing[0]!.days_ingested,
      mismatchesFound: existing[0]!.mismatches_found,
      cleanMatchesCount: 0,
      unmatchedPayoutCount: 0,
      unmatchedPosCount: 0,
      totalLeakageFormatted: "$0.00",
      items: []
    };
  }

  const locRows = (preTx[4] ?? []) as Array<{ sales_tax_bps: number }>;
  const locationSalesTaxBps = locRows[0]?.sales_tax_bps ?? 0;

  const posRows = (preTx[5] ?? []) as Array<{
    business_date: string;
    channel: string;
    gross_mc: string;
    comm_mc: string;
  }>;

  const posChannelDays: PosDeliveryChannelDay[] = posRows
    .filter(
      (r) =>
        r.channel === "DOORDASH" || r.channel === "UBER_EATS" || r.channel === "GRUBHUB"
    )
    .map((r) => ({
      businessDate: r.business_date,
      channel: r.channel as DeliveryChannel,
      posGrossSalesMillicents: BigInt(r.gross_mc),
      posSalesTaxMillicents: null,
      posCommissionExpectedMillicents: BigInt(r.comm_mc)
    }));

  const recon = reconcileDeliveryPayoutAgainstPos({
    statementPeriodStart: params.parsed.statementPeriodStart,
    statementPeriodEnd: params.parsed.statementPeriodEnd,
    lines: params.parsed.lines,
    posChannelDays,
    locationSalesTaxBps,
    ...(params.contractedCommissionBpsByChannel
      ? { contractedCommissionBpsByChannel: params.contractedCommissionBpsByChannel }
      : {})
  });

  const statementId = `delst_${crypto.randomBytes(8).toString("hex")}`;
  const defaultContracted =
    params.contractedCommissionBpsByChannel?.[params.parsed.channel] ?? 2500;

  const writeQueries = [
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `INSERT INTO "${schemaName}".delivery_payout_statements (
         id, location_id, channel, source_format, source_filename, file_sha256,
         statement_period_start, statement_period_end, contracted_commission_bps,
         status, provider_reported_gross_millicents, provider_reported_commission_millicents,
         provider_reported_tax_millicents, provider_reported_refunds_millicents,
         provider_reported_net_millicents, computed_gross_millicents,
         computed_net_millicents, reconciliation_diff_millicents,
         days_ingested, mismatches_found, payload_shape_json, imported_by_user_id
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7::date, $8::date, $9,
         'COMMITTED', $10::bigint, $11::bigint,
         $12::bigint, $13::bigint,
         $14::bigint, $15::bigint,
         $16::bigint, $17::bigint,
         $18, $19, $20::jsonb, $21
       )`,
      [
        statementId,
        params.locationId,
        params.parsed.channel,
        params.parsed.sourceFormat,
        params.filename,
        params.parsed.fileSha256,
        params.parsed.statementPeriodStart,
        params.parsed.statementPeriodEnd,
        defaultContracted,
        params.parsed.providerReportedGrossMillicents.toString(),
        params.parsed.providerReportedCommissionMillicents.toString(),
        params.parsed.providerReportedTaxMillicents.toString(),
        params.parsed.providerReportedRefundsMillicents.toString(),
        params.parsed.providerReportedNetMillicents.toString(),
        params.parsed.computedGrossMillicents.toString(),
        params.parsed.computedNetMillicents.toString(),
        params.parsed.reconciliationDiffMillicents.toString(),
        params.parsed.lines.length,
        recon.mismatchesOnly.length,
        JSON.stringify(params.parsed.payloadShape),
        params.session.uid
      ]
    )
  ];

  let changedRows = 1;
  for (const item of recon.items) {
    const mId = `pmm_${crypto.randomBytes(8).toString("hex")}`;
    writeQueries.push(
      params.sql.query(
        `INSERT INTO "${schemaName}".payout_reconciliation_mismatches (
           id, location_id, vertical, statement_source_type, statement_id,
           provider, business_date, reference_id, classification, severity,
           expected_millicents, actual_millicents, variance_millicents,
           contracted_rate_bps, actual_rate_bps, summary_text, evidence_json, status
         ) VALUES (
           $1, $2, 'RESTAURANT', 'DELIVERY_STATEMENT', $3,
           $4, $5::date, $6, $7, $8,
           $9::bigint, $10::bigint, $11::bigint,
           $12, $13, $14, $15::jsonb, $16
         )
         ON CONFLICT (location_id, statement_id, reference_id, classification) DO NOTHING`,
        [
          mId,
          params.locationId,
          statementId,
          item.provider,
          item.businessDate,
          item.referenceId,
          item.classification,
          item.severity,
          item.expectedMillicents.toString(),
          item.actualMillicents.toString(),
          item.varianceMillicents.toString(),
          item.contractedRateBps,
          item.actualRateBps,
          item.summaryText,
          JSON.stringify(item.evidence),
          item.classification === "CLEAN_MATCH" ? "MATCHED" : "OPEN"
        ]
      )
    );
    changedRows++;
  }

  await params.sql.transaction(writeQueries);

  return {
    status: "COMMITTED",
    statementId,
    changedRows,
    daysIngested: params.parsed.lines.length,
    mismatchesFound: recon.mismatchesOnly.length,
    cleanMatchesCount: recon.cleanMatchesCount,
    unmatchedPayoutCount: recon.unmatchedPayoutCount,
    unmatchedPosCount: recon.unmatchedPosCount,
    totalLeakageFormatted: formatMillicentsToUsdOrNoData(recon.totalLeakageMillicents),
    items: recon.items.map(formatMismatchForResponse)
  };
}

/**
 * Loads server-computed payout reconciliation mismatches, leakage totals, and statement history
 * for either HOTEL or RESTAURANT (or both) inside the caller's tenant silo.
 */
export async function loadReconciliationWorkspaceState(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
  readonly locationId?: string;
  readonly vertical?: "HOTEL" | "RESTAURANT";
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return {
      locations: [] as Array<{ id: string; code: string; name: string; vertical: string }>,
      openMismatchCount: 0,
      cleanMatchCount: 0,
      totalOpenLeakageFormatted: "$0.00",
      mismatches: [] as Array<{
        id: string;
        locationId: string;
        vertical: string;
        provider: string;
        businessDate: string;
        referenceId: string;
        classification: string;
        severity: string;
        expectedFormatted: string;
        actualFormatted: string;
        varianceFormatted: string;
        contractedRateFormatted: string;
        actualRateFormatted: string;
        summaryText: string;
        evidence: Record<string, unknown>;
        status: string;
      }>,
      recentStatements: [] as Array<{
        id: string;
        vertical: "HOTEL" | "RESTAURANT";
        provider: string;
        sourceFilename: string;
        periodLabel: string;
        netFormatted: string;
        mismatchesFound: number;
        fileSha256: string;
        createdAt: string;
      }>
    };
  }

  const filterLoc = params.locationId ?? null;
  const filterVert = params.vertical ?? null;

  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, code, name, vertical
       FROM "${schemaName}".locations
       WHERE is_active = TRUE AND ($1::text IS NULL OR vertical = $1)
       ORDER BY vertical ASC, name ASC`,
      [filterVert]
    ),
    params.sql.query(
      `SELECT id, location_id, vertical, provider, business_date::text AS business_date,
              reference_id, classification, severity,
              expected_millicents::text AS exp_mc,
              actual_millicents::text AS act_mc,
              variance_millicents::text AS var_mc,
              contracted_rate_bps, actual_rate_bps, summary_text, evidence_json, status
       FROM "${schemaName}".payout_reconciliation_mismatches
       WHERE ($1::text IS NULL OR location_id = $1)
         AND ($2::text IS NULL OR vertical = $2)
       ORDER BY
         CASE WHEN status = 'OPEN' THEN 0 ELSE 1 END,
         CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'WARN' THEN 1 ELSE 2 END,
         business_date DESC
       LIMIT 100`,
      [filterLoc, filterVert]
    ),
    params.sql.query(
      `SELECT id, provider, source_filename,
              statement_period_start::text AS sp_start, statement_period_end::text AS sp_end,
              computed_net_millicents::text AS net_mc, mismatches_found, file_sha256,
              created_at::text AS created_at
       FROM "${schemaName}".ota_payout_statements
       WHERE ($1::text IS NULL OR location_id = $1)
       ORDER BY created_at DESC
       LIMIT 15`,
      [filterLoc]
    ),
    params.sql.query(
      `SELECT id, channel AS provider, source_filename,
              statement_period_start::text AS sp_start, statement_period_end::text AS sp_end,
              computed_net_millicents::text AS net_mc, mismatches_found, file_sha256,
              created_at::text AS created_at
       FROM "${schemaName}".delivery_payout_statements
       WHERE ($1::text IS NULL OR location_id = $1)
       ORDER BY created_at DESC
       LIMIT 15`,
      [filterLoc]
    )
  ]);

  const locRows = (tx[3] ?? []) as Array<{
    id: string;
    code: string;
    name: string;
    vertical: string;
  }>;

  const mismatchRows = (tx[4] ?? []) as Array<{
    id: string;
    location_id: string;
    vertical: string;
    provider: string;
    business_date: string;
    reference_id: string;
    classification: string;
    severity: string;
    exp_mc: string;
    act_mc: string;
    var_mc: string;
    contracted_rate_bps: number | null;
    actual_rate_bps: number | null;
    summary_text: string;
    evidence_json: Record<string, unknown>;
    status: string;
  }>;

  const otaStmts = (tx[5] ?? []) as Array<{
    id: string;
    provider: string;
    source_filename: string;
    sp_start: string | null;
    sp_end: string | null;
    net_mc: string | null;
    mismatches_found: number;
    file_sha256: string;
    created_at: string;
  }>;

  const delStmts = (tx[6] ?? []) as Array<{
    id: string;
    provider: string;
    source_filename: string;
    sp_start: string | null;
    sp_end: string | null;
    net_mc: string | null;
    mismatches_found: number;
    file_sha256: string;
    created_at: string;
  }>;

  let totalOpenLeakageMc = 0n;
  let openMismatchCount = 0;
  let cleanMatchCount = 0;

  const mismatches = mismatchRows.map((m) => {
    const varMc = BigInt(m.var_mc);
    if (m.classification === "CLEAN_MATCH") {
      cleanMatchCount++;
    } else if (m.status === "OPEN" || m.status === "DISPUTED") {
      openMismatchCount++;
      totalOpenLeakageMc += varMc < 0n ? -varMc : varMc;
    }
    return {
      id: m.id,
      locationId: m.location_id,
      vertical: m.vertical,
      provider: m.provider,
      businessDate: m.business_date,
      referenceId: m.reference_id,
      classification: m.classification,
      severity: m.severity,
      expectedFormatted: formatMillicentsToUsdOrNoData(BigInt(m.exp_mc)),
      actualFormatted: formatMillicentsToUsdOrNoData(BigInt(m.act_mc)),
      varianceFormatted: formatMillicentsToUsdOrNoData(varMc),
      contractedRateFormatted: formatBpsPercentOrNoData(m.contracted_rate_bps, { decimals: 2 }),
      actualRateFormatted: formatBpsPercentOrNoData(m.actual_rate_bps, { decimals: 2 }),
      summaryText: m.summary_text,
      evidence: m.evidence_json ?? {},
      status: m.status
    };
  });

  const recentStatements = [
    ...(filterVert !== "RESTAURANT"
      ? otaStmts.map((s) => ({
          id: s.id,
          vertical: "HOTEL" as const,
          provider: s.provider,
          sourceFilename: s.source_filename,
          periodLabel: s.sp_start && s.sp_end ? `${s.sp_start} → ${s.sp_end}` : "—",
          netFormatted: formatMillicentsToUsdOrNoData(s.net_mc ? BigInt(s.net_mc) : null),
          mismatchesFound: s.mismatches_found,
          fileSha256: s.file_sha256,
          createdAt: s.created_at
        }))
      : []),
    ...(filterVert !== "HOTEL"
      ? delStmts.map((s) => ({
          id: s.id,
          vertical: "RESTAURANT" as const,
          provider: s.provider,
          sourceFilename: s.source_filename,
          periodLabel: s.sp_start && s.sp_end ? `${s.sp_start} → ${s.sp_end}` : "—",
          netFormatted: formatMillicentsToUsdOrNoData(s.net_mc ? BigInt(s.net_mc) : null),
          mismatchesFound: s.mismatches_found,
          fileSha256: s.file_sha256,
          createdAt: s.created_at
        }))
      : [])
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    locations: locRows,
    openMismatchCount,
    cleanMatchCount,
    totalOpenLeakageFormatted: formatMillicentsToUsdOrNoData(totalOpenLeakageMc),
    mismatches,
    recentStatements
  };
}
