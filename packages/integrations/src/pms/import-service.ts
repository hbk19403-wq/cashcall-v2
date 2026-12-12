/**
 * CashCall v2.0 — Phase 2 PMS Night-Audit Connector Registry, Stateless Preview,
 * and Idempotent Transactional Ingestion Orchestrator.
 *
 * Acceptance invariants guaranteed here:
 *   1. Preview computes server-side Occupancy, ADR, RevPAR via `@cashcall/domain-accounting`
 *      without writing any database rows.
 *   2. Malformed, partial, or unreconciled files fail closed with a clear rejection reason
 *      and write ZERO rows to `hotel_daily_night_audits`, `hotel_folios`, or `daily_kpi_snapshots`.
 *   3. Re-importing the exact same file (matching `file_sha256` for `location_id`) returns
 *      `DUPLICATE_NOOP` with `changedRows: 0` and modifies NOTHING.
 */

import crypto from "node:crypto";
import {
  computeHotelDailyKpis,
  type HotelDailyKpiResult,
  type HotelRoomAccountingPolicy
} from "@cashcall/domain-accounting";
import {
  CloudbedsCsvPmsConnector,
  CustomCsvPmsConnector,
  MaestroCsvPmsConnector,
  MewsCsvPmsConnector
} from "./cloudbeds-csv-connector.js";
import { OperaPdfPmsConnector } from "./opera-pdf-connector.js";
import {
  computeContentSha256,
  sanitizePmsText,
  type HotelNightAuditPreviewItem,
  type NormalizedHotelFolioRecord,
  type NormalizedHotelNightAuditRecord,
  type PmsFolioFieldMapping,
  type PmsNightAuditConnector,
  type PmsNightAuditFieldMapping,
  type PmsParseFailure,
  type PmsParseSuccess,
  type PmsProvider,
  type PmsReportKind,
  type PmsSourceFormat
} from "./types.js";

const CONNECTORS: Record<PmsProvider, PmsNightAuditConnector> = {
  CLOUDBEDS: CloudbedsCsvPmsConnector,
  OPERA: OperaPdfPmsConnector,
  MEWS: MewsCsvPmsConnector,
  MAESTRO: MaestroCsvPmsConnector,
  CUSTOM_CSV: CustomCsvPmsConnector
};

export function getPmsConnector(provider: PmsProvider): PmsNightAuditConnector {
  return CONNECTORS[provider];
}

export function listPmsConnectors(): readonly PmsNightAuditConnector[] {
  return Object.values(CONNECTORS);
}

export type PmsPreviewResponse =
  | {
      readonly ok: true;
      readonly parse: PmsParseSuccess;
      readonly dailySnapshots: readonly HotelNightAuditPreviewItem[];
    }
  | {
      readonly ok: false;
      readonly parse: PmsParseFailure;
      readonly dailySnapshots: readonly [];
    };

/**
 * Stateless preview & review step: parses the uploaded PMS file, runs strict Zod &
 * reconciliation gates, and computes server-side Occupancy / ADR / RevPAR snapshots
 * without touching the database.
 */
export function previewPmsNightAuditImport(params: {
  readonly locationId: string;
  readonly provider: PmsProvider;
  readonly filename: string;
  readonly content: Buffer | string;
  readonly format: PmsSourceFormat;
  readonly reportKind?: PmsReportKind;
  readonly mapping?: Partial<PmsNightAuditFieldMapping> | Partial<PmsFolioFieldMapping>;
  readonly policy?: Partial<HotelRoomAccountingPolicy>;
}): PmsPreviewResponse {
  const connector = getPmsConnector(params.provider);
  const parse = connector.parseNightAudit({
    filename: sanitizePmsText(params.filename, 140) || "night-audit",
    content: params.content,
    format: params.format,
    ...(params.reportKind ? { reportKind: params.reportKind } : {}),
    ...(params.mapping ? { mapping: params.mapping } : {}),
    ...(params.policy ? { policy: params.policy } : {})
  });

  if (!parse.ok) {
    return { ok: false, parse, dailySnapshots: [] };
  }

  // Phase 2 has PMS night-audit revenue/rooms only; CPOR costs arrive in Phase 3 -> pass null (never 0!)
  const dailySnapshots: HotelNightAuditPreviewItem[] = parse.nightAudits.map((record) => ({
    record,
    kpis: computeHotelDailyKpis({
      locationId: params.locationId,
      businessDate: record.businessDate,
      totalPhysicalRooms: record.totalPhysicalRooms,
      outOfOrderRooms: record.outOfOrderRooms,
      paidOccupiedRooms: record.paidOccupiedRooms,
      compRooms: record.compRooms,
      houseUseRooms: record.houseUseRooms,
      roomRevenueMillicents: record.roomRevenueMillicents,
      resortFeesMillicents: record.resortFeesMillicents,
      occupancyTaxMillicents: record.occupancyTaxMillicents,
      nonRoomRevenueMillicents: record.nonRoomRevenueMillicents,
      accruedHousekeepingLaborMillicents: null,
      accruedLinensAmenitiesMillicents: null,
      accruedBreakfastFnbMillicents: null,
      accruedRoomUtilitiesMillicents: null,
      ...(params.policy ? { policy: params.policy } : {})
    })
  }));

  return { ok: true, parse, dailySnapshots };
}

export interface StoredPmsImportRun {
  readonly id: string;
  readonly locationId: string;
  readonly pmsProvider: PmsProvider;
  readonly sourceFormat: PmsSourceFormat;
  readonly sourceFilename: string;
  readonly fileSha256: string;
  readonly status: "COMMITTED" | "REJECTED" | "DUPLICATE_NOOP";
  readonly providerReportedTotalMillicents: bigint | null;
  readonly computedTotalMillicents: bigint | null;
  readonly reconciliationDiffMillicents: bigint | null;
  readonly recordsIngested: number;
  readonly foliosIngested: number;
  readonly rejectionCode: string | null;
  readonly rejectionReason: string | null;
  readonly payloadShape: Record<string, string>;
  readonly importedByUserId: string;
}

export interface PmsNightAuditRepository {
  findCommittedImportBySha256(
    locationId: string,
    fileSha256: string
  ): Promise<StoredPmsImportRun | null>;
  saveFieldMapping(params: {
    readonly locationId: string;
    readonly pmsProvider: PmsProvider;
    readonly reportKind: PmsReportKind;
    readonly mapping: PmsNightAuditFieldMapping | PmsFolioFieldMapping;
    readonly userId: string;
  }): Promise<void>;
  commitNightAuditBatch(params: {
    readonly run: StoredPmsImportRun;
    readonly nightAudits: readonly NormalizedHotelNightAuditRecord[];
    readonly folios: readonly NormalizedHotelFolioRecord[];
    readonly snapshots: readonly HotelDailyKpiResult[];
  }): Promise<{ readonly changedRows: number }>;
}

export type PmsCommitResult =
  | {
      readonly status: "COMMITTED";
      readonly importRunId: string;
      readonly fileSha256: string;
      readonly changedRows: number;
      readonly recordsIngested: number;
      readonly foliosIngested: number;
      readonly providerReportedTotalMillicents: bigint;
      readonly computedTotalMillicents: bigint;
      readonly dailySnapshots: readonly HotelNightAuditPreviewItem[];
    }
  | {
      readonly status: "DUPLICATE_NOOP";
      readonly importRunId: string;
      readonly fileSha256: string;
      readonly changedRows: 0;
      readonly message: string;
    }
  | {
      readonly status: "REJECTED";
      readonly fileSha256: string;
      readonly changedRows: 0;
      readonly rejectionCode: string;
      readonly rejectionReason: string;
      readonly providerReportedTotalMillicents: bigint | null;
      readonly computedTotalMillicents: bigint | null;
      readonly payloadShape: Record<string, string>;
    };

/**
 * Idempotent, reconciliation-gated PMS Night-Audit commit orchestrator.
 * Rejections write ZERO rows to any night-audit, folio, or KPI snapshot table.
 * Duplicate file imports (same locationId + fileSha256) return DUPLICATE_NOOP and change nothing.
 */
export async function ingestPmsNightAuditImport(
  params: {
    readonly locationId: string;
    readonly provider: PmsProvider;
    readonly filename: string;
    readonly content: Buffer | string;
    readonly format: PmsSourceFormat;
    readonly reportKind?: PmsReportKind;
    readonly mapping?: Partial<PmsNightAuditFieldMapping> | Partial<PmsFolioFieldMapping>;
    readonly saveMapping?: boolean;
    readonly policy?: Partial<HotelRoomAccountingPolicy>;
    readonly importedByUserId: string;
  },
  repo: PmsNightAuditRepository
): Promise<PmsCommitResult> {
  const fileSha256 = computeContentSha256(params.content);

  // 1. Strict idempotency check BEFORE writing anything
  const existing = await repo.findCommittedImportBySha256(params.locationId, fileSha256);
  if (existing) {
    return {
      status: "DUPLICATE_NOOP",
      importRunId: existing.id,
      fileSha256,
      changedRows: 0,
      message: `File already imported in run ${existing.id}; no rows were modified.`
    };
  }

  // 2. Parse, validate schema, and reconcile totals
  const preview = previewPmsNightAuditImport(params);
  if (!preview.ok) {
    return {
      status: "REJECTED",
      fileSha256,
      changedRows: 0,
      rejectionCode: preview.parse.rejectionCode,
      rejectionReason: preview.parse.rejectionReason,
      providerReportedTotalMillicents: preview.parse.providerReportedTotalMillicents,
      computedTotalMillicents: preview.parse.computedTotalMillicents,
      payloadShape: preview.parse.payloadShape
    };
  }

  // 3. Optionally persist confirmed per-PMS field mapping
  if (params.saveMapping) {
    await repo.saveFieldMapping({
      locationId: params.locationId,
      pmsProvider: params.provider,
      reportKind: preview.parse.reportKind,
      mapping: preview.parse.appliedMapping,
      userId: params.importedByUserId
    });
  }

  // 4. Commit atomically (natural-key upserts + stored provider & computed totals)
  const runId = `pmsrun_${crypto.randomBytes(8).toString("hex")}`;
  const run: StoredPmsImportRun = {
    id: runId,
    locationId: params.locationId,
    pmsProvider: params.provider,
    sourceFormat: params.format,
    sourceFilename: sanitizePmsText(params.filename, 140) || "night-audit",
    fileSha256,
    status: "COMMITTED",
    providerReportedTotalMillicents: preview.parse.providerReportedTotalMillicents,
    computedTotalMillicents: preview.parse.computedTotalMillicents,
    reconciliationDiffMillicents: preview.parse.reconciliationDiffMillicents,
    recordsIngested: preview.parse.nightAudits.length,
    foliosIngested: preview.parse.folios.length,
    rejectionCode: null,
    rejectionReason: null,
    payloadShape: preview.parse.payloadShape,
    importedByUserId: params.importedByUserId
  };

  const { changedRows } = await repo.commitNightAuditBatch({
    run,
    nightAudits: preview.parse.nightAudits,
    folios: preview.parse.folios,
    snapshots: preview.dailySnapshots.map((s) => s.kpis)
  });

  return {
    status: "COMMITTED",
    importRunId: runId,
    fileSha256,
    changedRows,
    recordsIngested: preview.parse.nightAudits.length,
    foliosIngested: preview.parse.folios.length,
    providerReportedTotalMillicents: preview.parse.providerReportedTotalMillicents,
    computedTotalMillicents: preview.parse.computedTotalMillicents,
    dailySnapshots: preview.dailySnapshots
  };
}

/**
 * Deterministic in-memory repository for unit & acceptance tests (strictly tests only;
 * production routes use Neon PostgreSQL via apps/web/src/lib/hotel-night-audit-repo.ts).
 */
export class InMemoryPmsNightAuditRepository implements PmsNightAuditRepository {
  readonly importRuns = new Map<string, StoredPmsImportRun>();
  readonly fieldMappings = new Map<string, PmsNightAuditFieldMapping | PmsFolioFieldMapping>();
  readonly nightAudits = new Map<string, NormalizedHotelNightAuditRecord>();
  readonly folios = new Map<string, NormalizedHotelFolioRecord>();
  readonly snapshots = new Map<string, HotelDailyKpiResult>();
  commitCount = 0;

  async findCommittedImportBySha256(
    locationId: string,
    fileSha256: string
  ): Promise<StoredPmsImportRun | null> {
    const key = `${locationId}::${fileSha256}`;
    const existing = this.importRuns.get(key);
    return existing && existing.status === "COMMITTED" ? existing : null;
  }

  async saveFieldMapping(params: {
    readonly locationId: string;
    readonly pmsProvider: PmsProvider;
    readonly reportKind: PmsReportKind;
    readonly mapping: PmsNightAuditFieldMapping | PmsFolioFieldMapping;
    readonly userId: string;
  }): Promise<void> {
    const key = `${params.locationId}::${params.pmsProvider}::${params.reportKind}`;
    this.fieldMappings.set(key, params.mapping);
  }

  async commitNightAuditBatch(params: {
    readonly run: StoredPmsImportRun;
    readonly nightAudits: readonly NormalizedHotelNightAuditRecord[];
    readonly folios: readonly NormalizedHotelFolioRecord[];
    readonly snapshots: readonly HotelDailyKpiResult[];
  }): Promise<{ readonly changedRows: number }> {
    this.commitCount++;
    const runKey = `${params.run.locationId}::${params.run.fileSha256}`;
    this.importRuns.set(runKey, params.run);

    let changed = 1; // import run row
    for (const na of params.nightAudits) {
      this.nightAudits.set(`${params.run.locationId}::${na.businessDate}`, na);
      changed++;
    }
    for (const f of params.folios) {
      this.folios.set(`${params.run.locationId}::${params.run.pmsProvider}::${f.folioNumber}`, f);
      changed++;
    }
    for (const snap of params.snapshots) {
      this.snapshots.set(`${snap.locationId}::${snap.businessDate}`, snap);
      changed++;
    }
    return { changedRows: changed };
  }
}
