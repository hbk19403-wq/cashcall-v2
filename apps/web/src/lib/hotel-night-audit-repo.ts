/**
 * CashCall v2.0 — Phase 2 Neon PostgreSQL Tenant-Silo Repository for Hotel Night-Audit Ingestion
 *
 * All reads and writes execute inside explicit transactions pinned to:
 *   - `SET LOCAL app.role`
 *   - `SET LOCAL app.tenant_schema`
 *   - `SET LOCAL app.allowed_locations`
 * inside the verified session's isolated tenant schema (45/45 FORCE RLS).
 */

import crypto from "node:crypto";
import {
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import type { HotelDailyKpiResult, HotelRoomAccountingPolicy } from "@cashcall/domain-accounting";
import type {
  NormalizedHotelFolioRecord,
  NormalizedHotelNightAuditRecord,
  PmsFolioFieldMapping,
  PmsNightAuditFieldMapping,
  PmsNightAuditRepository,
  PmsProvider,
  PmsReportKind,
  StoredPmsImportRun
} from "@cashcall/integrations";
import type { SessionClaims } from "./auth-core";
import type { Sql } from "./server-auth";
import { resolveTenantSchemaName, tenantSchemaExists } from "./tenant-silo";

export interface HotelLocationSummary {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly timezone: string;
  readonly stateCode: string;
  readonly totalRooms: number;
  readonly nightAuditLocalTime: string;
  readonly franchiseFlag: string | null;
  readonly policy: HotelRoomAccountingPolicy;
}

export interface HotelDailySnapshotView {
  readonly id: string;
  readonly locationId: string;
  readonly businessDate: string;
  readonly dayState: string;
  readonly missingInputs: readonly string[];
  readonly totalPhysicalRooms: number | null;
  readonly outOfOrderRooms: number | null;
  readonly availableRooms: number | null;
  readonly occupiedRooms: number | null;
  readonly effectiveRoomRevenueFormatted: string;
  readonly occupancyFormatted: string;
  readonly occupancyBps: number | null;
  readonly adrFormatted: string;
  readonly revparFormatted: string;
  readonly cporFormatted: string;
  readonly netRevparOperatingFormatted: string;
  readonly netRevparPostOtaFormatted: string;
  readonly computedAt: string;
}

export interface PmsImportRunView {
  readonly id: string;
  readonly locationId: string;
  readonly pmsProvider: string;
  readonly sourceFormat: string;
  readonly sourceFilename: string;
  readonly fileSha256: string;
  readonly status: string;
  readonly providerReportedTotalFormatted: string;
  readonly computedTotalFormatted: string;
  readonly reconciliationDiffFormatted: string;
  readonly recordsIngested: number;
  readonly foliosIngested: number;
  readonly createdAt: string;
}

export interface SavedPmsMappingView {
  readonly locationId: string;
  readonly pmsProvider: PmsProvider;
  readonly reportKind: PmsReportKind;
  readonly mapping: Record<string, string>;
}

function rlsContextQueries(sql: Sql, schemaName: string, session: SessionClaims) {
  const allowed = session.locations.join(",");
  return [
    sql.query(`SELECT set_config('app.role', $1, true)`, [session.role]),
    sql.query(`SELECT set_config('app.tenant_schema', $1, true)`, [schemaName]),
    sql.query(`SELECT set_config('app.allowed_locations', $1, true)`, [allowed])
  ];
}

export function canWriteHotelNightAudit(session: SessionClaims, locationId: string): boolean {
  if (session.isSuperAdmin) return true;
  if (
    session.role === "OWNER" ||
    session.role === "MULTI_UNIT_DIRECTOR" ||
    session.role === "CPA_ADVISOR"
  ) {
    return true;
  }
  if (session.role === "GM") {
    return session.locations.includes(locationId);
  }
  return false;
}

/**
 * Creates a real PostgreSQL tenant-silo implementation of `PmsNightAuditRepository`.
 */
export function createNeonPmsNightAuditRepository(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
}): PmsNightAuditRepository {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);

  return {
    async findCommittedImportBySha256(
      locationId: string,
      fileSha256: string
    ): Promise<StoredPmsImportRun | null> {
      const res = await params.sql.transaction([
        ...rlsContextQueries(params.sql, schemaName, params.session),
        params.sql.query(
          `SELECT id, location_id, pms_provider, source_format, source_filename, file_sha256,
                  status, provider_reported_total_millicents::text AS reported_mc,
                  computed_total_millicents::text AS computed_mc,
                  reconciliation_diff_millicents::text AS diff_mc,
                  records_ingested, folios_ingested, rejection_code, rejection_reason,
                  payload_shape_json, imported_by_user_id
           FROM "${schemaName}".pms_import_runs
           WHERE location_id = $1 AND file_sha256 = $2 AND status = 'COMMITTED'
           LIMIT 1`,
          [locationId, fileSha256]
        )
      ]);
      const rows = (res[3] ?? []) as Array<{
        id: string;
        location_id: string;
        pms_provider: PmsProvider;
        source_format: "CSV" | "PDF" | "API";
        source_filename: string;
        file_sha256: string;
        status: "COMMITTED" | "REJECTED" | "DUPLICATE_NOOP";
        reported_mc: string | null;
        computed_mc: string | null;
        diff_mc: string | null;
        records_ingested: number;
        folios_ingested: number;
        rejection_code: string | null;
        rejection_reason: string | null;
        payload_shape_json: Record<string, string>;
        imported_by_user_id: string;
      }>;
      const r = rows[0];
      if (!r) return null;
      return {
        id: r.id,
        locationId: r.location_id,
        pmsProvider: r.pms_provider,
        sourceFormat: r.source_format,
        sourceFilename: r.source_filename,
        fileSha256: r.file_sha256,
        status: r.status,
        providerReportedTotalMillicents: r.reported_mc !== null ? BigInt(r.reported_mc) : null,
        computedTotalMillicents: r.computed_mc !== null ? BigInt(r.computed_mc) : null,
        reconciliationDiffMillicents: r.diff_mc !== null ? BigInt(r.diff_mc) : null,
        recordsIngested: r.records_ingested,
        foliosIngested: r.folios_ingested,
        rejectionCode: r.rejection_code,
        rejectionReason: r.rejection_reason,
        payloadShape: r.payload_shape_json ?? {},
        importedByUserId: r.imported_by_user_id
      };
    },

    async saveFieldMapping(input: {
      readonly locationId: string;
      readonly pmsProvider: PmsProvider;
      readonly reportKind: PmsReportKind;
      readonly mapping: PmsNightAuditFieldMapping | PmsFolioFieldMapping;
      readonly userId: string;
    }): Promise<void> {
      const id = `pmsmap_${crypto.randomBytes(8).toString("hex")}`;
      await params.sql.transaction([
        ...rlsContextQueries(params.sql, schemaName, params.session),
        params.sql.query(
          `INSERT INTO "${schemaName}".pms_field_mappings (
             id, location_id, pms_provider, report_kind, mapping_json, updated_by_user_id
           ) VALUES ($1, $2, $3, $4, $5::jsonb, $6)
           ON CONFLICT (location_id, pms_provider, report_kind)
           DO UPDATE SET
             mapping_json = EXCLUDED.mapping_json,
             updated_by_user_id = EXCLUDED.updated_by_user_id,
             updated_at = NOW()`,
          [
            id,
            input.locationId,
            input.pmsProvider,
            input.reportKind,
            JSON.stringify(input.mapping),
            input.userId
          ]
        )
      ]);
    },

    async commitNightAuditBatch(input: {
      readonly run: StoredPmsImportRun;
      readonly nightAudits: readonly NormalizedHotelNightAuditRecord[];
      readonly folios: readonly NormalizedHotelFolioRecord[];
      readonly snapshots: readonly HotelDailyKpiResult[];
    }): Promise<{ readonly changedRows: number }> {
      const dates = input.nightAudits.map((n) => n.businessDate).sort();
      const startDate = dates[0] ?? input.folios[0]?.businessDate ?? null;
      const endDate = dates[dates.length - 1] ?? input.folios[input.folios.length - 1]?.businessDate ?? null;

      const queries = [
        ...rlsContextQueries(params.sql, schemaName, params.session),
        params.sql.query(
          `INSERT INTO "${schemaName}".pms_import_runs (
             id, location_id, pms_provider, source_format, source_filename, file_sha256,
             business_date_start, business_date_end, status,
             provider_reported_total_millicents, computed_total_millicents, reconciliation_diff_millicents,
             records_ingested, folios_ingested, payload_shape_json, imported_by_user_id
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, 'COMMITTED',
             $9::bigint, $10::bigint, $11::bigint, $12, $13, $14::jsonb, $15
           )`,
          [
            input.run.id,
            input.run.locationId,
            input.run.pmsProvider,
            input.run.sourceFormat,
            input.run.sourceFilename,
            input.run.fileSha256,
            startDate,
            endDate,
            input.run.providerReportedTotalMillicents?.toString() ?? "0",
            input.run.computedTotalMillicents?.toString() ?? "0",
            input.run.reconciliationDiffMillicents?.toString() ?? "0",
            input.nightAudits.length,
            input.folios.length,
            JSON.stringify(input.run.payloadShape),
            input.run.importedByUserId
          ]
        )
      ];

      let changedRows = 1;

      for (const na of input.nightAudits) {
        const naId = `hna_${crypto.randomBytes(8).toString("hex")}`;
        queries.push(
          params.sql.query(
            `INSERT INTO "${schemaName}".hotel_daily_night_audits (
               id, location_id, import_run_id, pms_provider, business_date,
               total_physical_rooms, out_of_order_rooms, out_of_service_rooms,
               available_rooms, paid_occupied_rooms, comp_rooms, house_use_rooms,
               checkouts_count, stayovers_count, arrivals_count, no_shows_count,
               room_revenue_millicents, resort_fees_millicents, occupancy_tax_millicents,
               non_room_revenue_millicents, total_revenue_millicents,
               provider_reported_total_millicents, provider_reported_adr_millicents,
               provider_reported_revpar_millicents, provider_reported_occupancy_bps
             ) VALUES (
               $1, $2, $3, $4, $5::date,
               $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
               $17::bigint, $18::bigint, $19::bigint, $20::bigint, $21::bigint,
               $22::bigint, $23::bigint, $24::bigint, $25
             )
             ON CONFLICT (location_id, business_date)
             DO UPDATE SET
               import_run_id = EXCLUDED.import_run_id,
               pms_provider = EXCLUDED.pms_provider,
               total_physical_rooms = EXCLUDED.total_physical_rooms,
               out_of_order_rooms = EXCLUDED.out_of_order_rooms,
               out_of_service_rooms = EXCLUDED.out_of_service_rooms,
               available_rooms = EXCLUDED.available_rooms,
               paid_occupied_rooms = EXCLUDED.paid_occupied_rooms,
               comp_rooms = EXCLUDED.comp_rooms,
               house_use_rooms = EXCLUDED.house_use_rooms,
               checkouts_count = EXCLUDED.checkouts_count,
               stayovers_count = EXCLUDED.stayovers_count,
               arrivals_count = EXCLUDED.arrivals_count,
               no_shows_count = EXCLUDED.no_shows_count,
               room_revenue_millicents = EXCLUDED.room_revenue_millicents,
               resort_fees_millicents = EXCLUDED.resort_fees_millicents,
               occupancy_tax_millicents = EXCLUDED.occupancy_tax_millicents,
               non_room_revenue_millicents = EXCLUDED.non_room_revenue_millicents,
               total_revenue_millicents = EXCLUDED.total_revenue_millicents,
               provider_reported_total_millicents = EXCLUDED.provider_reported_total_millicents,
               provider_reported_adr_millicents = EXCLUDED.provider_reported_adr_millicents,
               provider_reported_revpar_millicents = EXCLUDED.provider_reported_revpar_millicents,
               provider_reported_occupancy_bps = EXCLUDED.provider_reported_occupancy_bps,
               updated_at = NOW()`,
            [
              naId,
              input.run.locationId,
              input.run.id,
              input.run.pmsProvider,
              na.businessDate,
              na.totalPhysicalRooms,
              na.outOfOrderRooms,
              na.outOfServiceRooms,
              na.availableRooms,
              na.paidOccupiedRooms,
              na.compRooms,
              na.houseUseRooms,
              na.checkoutsCount,
              na.stayoversCount,
              na.arrivalsCount,
              na.noShowsCount,
              na.roomRevenueMillicents.toString(),
              na.resortFeesMillicents.toString(),
              na.occupancyTaxMillicents.toString(),
              na.nonRoomRevenueMillicents.toString(),
              na.computedTotalRevenueMillicents.toString(),
              na.providerReportedTotalMillicents.toString(),
              na.providerReportedAdrMillicents?.toString() ?? null,
              na.providerReportedRevparMillicents?.toString() ?? null,
              na.providerReportedOccupancyBps
            ]
          )
        );
        changedRows++;
      }

      for (const f of input.folios) {
        const fId = `hfol_${crypto.randomBytes(8).toString("hex")}`;
        queries.push(
          params.sql.query(
            `INSERT INTO "${schemaName}".hotel_folios (
               id, location_id, import_run_id, pms_provider, business_date,
               folio_number, reservation_id, external_ota_confirmation, booking_channel,
               guest_name, check_in_date, check_out_date, folio_status, payment_method,
               room_charges_millicents, tax_charges_millicents, fee_charges_millicents,
               other_charges_millicents, payments_collected_millicents, balance_millicents
             ) VALUES (
               $1, $2, $3, $4, $5::date,
               $6, $7, $8, $9, $10, $11::date, $12::date, $13, $14,
               $15::bigint, $16::bigint, $17::bigint, $18::bigint, $19::bigint, $20::bigint
             )
             ON CONFLICT (location_id, pms_provider, folio_number)
             DO UPDATE SET
               import_run_id = EXCLUDED.import_run_id,
               business_date = EXCLUDED.business_date,
               folio_status = EXCLUDED.folio_status,
               payment_method = EXCLUDED.payment_method,
               room_charges_millicents = EXCLUDED.room_charges_millicents,
               tax_charges_millicents = EXCLUDED.tax_charges_millicents,
               fee_charges_millicents = EXCLUDED.fee_charges_millicents,
               other_charges_millicents = EXCLUDED.other_charges_millicents,
               payments_collected_millicents = EXCLUDED.payments_collected_millicents,
               balance_millicents = EXCLUDED.balance_millicents,
               updated_at = NOW()`,
            [
              fId,
              input.run.locationId,
              input.run.id,
              input.run.pmsProvider,
              f.businessDate,
              f.folioNumber,
              f.reservationId,
              f.externalOtaConfirmation,
              f.bookingChannel,
              f.guestName,
              f.checkInDate,
              f.checkOutDate,
              f.folioStatus,
              f.paymentMethod,
              f.roomChargesMillicents.toString(),
              f.taxChargesMillicents.toString(),
              f.feeChargesMillicents.toString(),
              f.otherChargesMillicents.toString(),
              f.paymentsCollectedMillicents.toString(),
              f.balanceMillicents.toString()
            ]
          )
        );
        changedRows++;
      }

      for (const snap of input.snapshots) {
        const snapId = `kpi_${crypto.randomBytes(8).toString("hex")}`;
        queries.push(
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
               total_physical_rooms = EXCLUDED.total_physical_rooms,
               out_of_order_rooms = EXCLUDED.out_of_order_rooms,
               available_rooms = EXCLUDED.available_rooms,
               occupied_rooms = EXCLUDED.occupied_rooms,
               effective_room_revenue_millicents = EXCLUDED.effective_room_revenue_millicents,
               occupancy_bps = EXCLUDED.occupancy_bps,
               adr_millicents = EXCLUDED.adr_millicents,
               revpar_millicents = EXCLUDED.revpar_millicents,
               policy_snapshot_json = EXCLUDED.policy_snapshot_json,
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
        changedRows++;
      }

      await params.sql.transaction(queries);
      return { changedRows };
    }
  };
}

/**
 * Loads hotel properties, saved PMS mappings, recent import runs, and server-computed
 * daily hotel KPI snapshots strictly within the authenticated tenant's isolated silo.
 */
export async function loadHotelWorkspaceState(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
  readonly locationId?: string;
}): Promise<{
  readonly schemaName: string;
  readonly hotelLocations: readonly HotelLocationSummary[];
  readonly savedMappings: readonly SavedPmsMappingView[];
  readonly snapshots: readonly HotelDailySnapshotView[];
  readonly importRuns: readonly PmsImportRunView[];
}> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return {
      schemaName,
      hotelLocations: [],
      savedMappings: [],
      snapshots: [],
      importRuns: []
    };
  }

  const filterLoc = params.locationId ?? null;
  const tx = await params.sql.transaction([
    ...rlsContextQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, code, name, timezone, state_code, COALESCE(total_rooms, 0)::int AS total_rooms,
              night_audit_local_time::text AS night_audit_local_time, franchise_flag,
              comp_rooms_in_occupancy, house_use_reduces_available, include_resort_fees_in_room_rev
       FROM "${schemaName}".locations
       WHERE vertical = 'HOTEL' AND is_active = TRUE
       ORDER BY name ASC`
    ),
    params.sql.query(
      `SELECT location_id, pms_provider, report_kind, mapping_json
       FROM "${schemaName}".pms_field_mappings
       WHERE ($1::text IS NULL OR location_id = $1)
       ORDER BY updated_at DESC`,
      [filterLoc]
    ),
    params.sql.query(
      `SELECT id, location_id, business_date::text AS business_date, day_state,
              missing_inputs, total_physical_rooms, out_of_order_rooms, available_rooms,
              occupied_rooms, effective_room_revenue_millicents::text AS room_rev_mc,
              occupancy_bps, adr_millicents::text AS adr_mc, revpar_millicents::text AS revpar_mc,
              cpor_millicents::text AS cpor_mc,
              net_revpar_operating_millicents::text AS net_revpar_op_mc,
              net_revpar_post_ota_millicents::text AS net_revpar_ota_mc,
              computed_at::text AS computed_at
       FROM "${schemaName}".daily_kpi_snapshots
       WHERE vertical = 'HOTEL' AND ($1::text IS NULL OR location_id = $1)
       ORDER BY business_date DESC
       LIMIT 60`,
      [filterLoc]
    ),
    params.sql.query(
      `SELECT id, location_id, pms_provider, source_format, source_filename, file_sha256,
              status, provider_reported_total_millicents::text AS reported_mc,
              computed_total_millicents::text AS computed_mc,
              reconciliation_diff_millicents::text AS diff_mc,
              records_ingested, folios_ingested, created_at::text AS created_at
       FROM "${schemaName}".pms_import_runs
       WHERE ($1::text IS NULL OR location_id = $1)
       ORDER BY created_at DESC
       LIMIT 30`,
      [filterLoc]
    )
  ]);

  const locRows = (tx[3] ?? []) as Array<{
    id: string;
    code: string;
    name: string;
    timezone: string;
    state_code: string;
    total_rooms: number;
    night_audit_local_time: string;
    franchise_flag: string | null;
    comp_rooms_in_occupancy: boolean;
    house_use_reduces_available: boolean;
    include_resort_fees_in_room_rev: boolean;
  }>;

  const mapRows = (tx[4] ?? []) as Array<{
    location_id: string;
    pms_provider: PmsProvider;
    report_kind: PmsReportKind;
    mapping_json: Record<string, string>;
  }>;

  const snapRows = (tx[5] ?? []) as Array<{
    id: string;
    location_id: string;
    business_date: string;
    day_state: string;
    missing_inputs: string[] | null;
    total_physical_rooms: number | null;
    out_of_order_rooms: number | null;
    available_rooms: number | null;
    occupied_rooms: number | null;
    room_rev_mc: string | null;
    occupancy_bps: number | null;
    adr_mc: string | null;
    revpar_mc: string | null;
    cpor_mc: string | null;
    net_revpar_op_mc: string | null;
    net_revpar_ota_mc: string | null;
    computed_at: string;
  }>;

  const runRows = (tx[6] ?? []) as Array<{
    id: string;
    location_id: string;
    pms_provider: string;
    source_format: string;
    source_filename: string;
    file_sha256: string;
    status: string;
    reported_mc: string | null;
    computed_mc: string | null;
    diff_mc: string | null;
    records_ingested: number;
    folios_ingested: number;
    created_at: string;
  }>;

  return {
    schemaName,
    hotelLocations: locRows.map((l) => ({
      id: l.id,
      code: l.code,
      name: l.name,
      timezone: l.timezone,
      stateCode: l.state_code,
      totalRooms: l.total_rooms,
      nightAuditLocalTime: l.night_audit_local_time,
      franchiseFlag: l.franchise_flag,
      policy: {
        compRoomsInOccupancy: l.comp_rooms_in_occupancy,
        houseUseReducesAvailable: l.house_use_reduces_available,
        includeResortFeesInRoomRev: l.include_resort_fees_in_room_rev
      }
    })),
    savedMappings: mapRows.map((m) => ({
      locationId: m.location_id,
      pmsProvider: m.pms_provider,
      reportKind: m.report_kind,
      mapping: m.mapping_json ?? {}
    })),
    snapshots: snapRows.map((s) => ({
      id: s.id,
      locationId: s.location_id,
      businessDate: s.business_date,
      dayState: s.day_state,
      missingInputs: s.missing_inputs ?? [],
      totalPhysicalRooms: s.total_physical_rooms,
      outOfOrderRooms: s.out_of_order_rooms,
      availableRooms: s.available_rooms,
      occupiedRooms: s.occupied_rooms,
      effectiveRoomRevenueFormatted: formatMillicentsToUsdOrNoData(
        s.room_rev_mc !== null ? BigInt(s.room_rev_mc) : null
      ),
      occupancyFormatted: formatBpsPercentOrNoData(s.occupancy_bps, { decimals: 2 }),
      occupancyBps: s.occupancy_bps,
      adrFormatted: formatMillicentsToUsdOrNoData(s.adr_mc !== null ? BigInt(s.adr_mc) : null),
      revparFormatted: formatMillicentsToUsdOrNoData(
        s.revpar_mc !== null ? BigInt(s.revpar_mc) : null
      ),
      cporFormatted: formatMillicentsToUsdOrNoData(
        s.cpor_mc !== null ? BigInt(s.cpor_mc) : null
      ),
      netRevparOperatingFormatted: formatMillicentsToUsdOrNoData(
        s.net_revpar_op_mc !== null ? BigInt(s.net_revpar_op_mc) : null
      ),
      netRevparPostOtaFormatted: formatMillicentsToUsdOrNoData(
        s.net_revpar_ota_mc !== null ? BigInt(s.net_revpar_ota_mc) : null
      ),
      computedAt: s.computed_at
    })),
    importRuns: runRows.map((r) => ({
      id: r.id,
      locationId: r.location_id,
      pmsProvider: r.pms_provider,
      sourceFormat: r.source_format,
      sourceFilename: r.source_filename,
      fileSha256: r.file_sha256,
      status: r.status,
      providerReportedTotalFormatted: formatMillicentsToUsdOrNoData(
        r.reported_mc !== null ? BigInt(r.reported_mc) : null
      ),
      computedTotalFormatted: formatMillicentsToUsdOrNoData(
        r.computed_mc !== null ? BigInt(r.computed_mc) : null
      ),
      reconciliationDiffFormatted: formatMillicentsToUsdOrNoData(
        r.diff_mc !== null ? BigInt(r.diff_mc) : null
      ),
      recordsIngested: r.records_ingested,
      foliosIngested: r.folios_ingested,
      createdAt: r.created_at
    }))
  };
}

/**
 * Registers a new Hotel / Motel location (`vertical = 'HOTEL'`) inside the caller's tenant silo.
 */
export async function createHotelLocationInSilo(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly name: string;
  readonly code: string;
  readonly stateCode: string;
  readonly timezone: string;
  readonly totalRooms: number;
  readonly franchiseFlag: string | null;
  readonly salesTaxBps: number;
  readonly compRoomsInOccupancy: boolean;
  readonly houseUseReducesAvailable: boolean;
  readonly includeResortFeesInRoomRev: boolean;
}): Promise<HotelLocationSummary> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  const id = `loc_htl_${crypto.randomBytes(6).toString("hex")}`;

  await params.sql.transaction([
    ...rlsContextQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `INSERT INTO "${schemaName}".locations (
         id, code, name, timezone, state_code, sales_tax_bps,
         vertical, total_rooms, night_audit_local_time, franchise_flag,
         comp_rooms_in_occupancy, house_use_reduces_available, include_resort_fees_in_room_rev
       ) VALUES ($1, $2, $3, $4, $5, $6, 'HOTEL', $7, '03:00:00', $8, $9, $10, $11)`,
      [
        id,
        params.code.toUpperCase(),
        params.name,
        params.timezone,
        params.stateCode.toUpperCase(),
        params.salesTaxBps,
        params.totalRooms,
        params.franchiseFlag,
        params.compRoomsInOccupancy,
        params.houseUseReducesAvailable,
        params.includeResortFeesInRoomRev
      ]
    )
  ]);

  return {
    id,
    code: params.code.toUpperCase(),
    name: params.name,
    timezone: params.timezone,
    stateCode: params.stateCode.toUpperCase(),
    totalRooms: params.totalRooms,
    nightAuditLocalTime: "03:00:00",
    franchiseFlag: params.franchiseFlag,
    policy: {
      compRoomsInOccupancy: params.compRoomsInOccupancy,
      houseUseReducesAvailable: params.houseUseReducesAvailable,
      includeResortFeesInRoomRev: params.includeResortFeesInRoomRev
    }
  };
}
