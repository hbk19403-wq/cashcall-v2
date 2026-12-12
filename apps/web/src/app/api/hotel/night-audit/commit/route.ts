import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import {
  PMS_PROVIDERS,
  PMS_REPORT_KINDS,
  ingestPmsNightAuditImport
} from "@cashcall/integrations";
import {
  clientIp,
  getControlDb,
  requireSession,
  writeAuditEvent
} from "../../../../../lib/server-auth";
import {
  canWriteHotelNightAudit,
  createNeonPmsNightAuditRepository
} from "../../../../../lib/hotel-night-audit-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_FILE_BYTES = 5 * 1024 * 1024;

const CommitSchema = z.object({
  locationId: z.string().trim().min(2).max(80),
  provider: z.enum(PMS_PROVIDERS),
  format: z.enum(["CSV", "PDF"]),
  reportKind: z.enum(PMS_REPORT_KINDS).default("NIGHT_AUDIT_SUMMARY"),
  filename: z.string().trim().min(1).max(160),
  fileBase64: z.string().min(4),
  mapping: z.record(z.string(), z.string()).optional(),
  saveMapping: z.boolean().default(true),
  policy: z
    .object({
      compRoomsInOccupancy: z.boolean().optional(),
      houseUseReducesAvailable: z.boolean().optional(),
      includeResortFeesInRoomRev: z.boolean().optional()
    })
    .optional()
});

/**
 * POST /api/hotel/night-audit/commit
 * Persists a reconciled PMS night-audit or folio import atomically into the caller's
 * isolated tenant schema (45/45 FORCE RLS), strictly idempotent on (location_id, file_sha256).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const rawBody = await req.json().catch(() => null);
  const parsed = CommitSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_COMMIT_PAYLOAD" }, { status: 400 });
  }

  if (!canWriteHotelNightAudit(session, parsed.data.locationId)) {
    return NextResponse.json({ error: "FORBIDDEN_LOCATION_SCOPE" }, { status: 403 });
  }

  const content = Buffer.from(parsed.data.fileBase64, "base64");
  if (content.length > MAX_FILE_BYTES) {
    return NextResponse.json({ error: "FILE_TOO_LARGE_MAX_5MB" }, { status: 413 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const cleanPolicy = parsed.data.policy
    ? {
        ...(parsed.data.policy.compRoomsInOccupancy !== undefined
          ? { compRoomsInOccupancy: parsed.data.policy.compRoomsInOccupancy }
          : {}),
        ...(parsed.data.policy.houseUseReducesAvailable !== undefined
          ? { houseUseReducesAvailable: parsed.data.policy.houseUseReducesAvailable }
          : {}),
        ...(parsed.data.policy.includeResortFeesInRoomRev !== undefined
          ? { includeResortFeesInRoomRev: parsed.data.policy.includeResortFeesInRoomRev }
          : {})
      }
    : undefined;

  const repo = createNeonPmsNightAuditRepository({ sql, session });
  const result = await ingestPmsNightAuditImport(
    {
      locationId: parsed.data.locationId,
      provider: parsed.data.provider,
      filename: parsed.data.filename,
      content,
      format: parsed.data.format,
      reportKind: parsed.data.reportKind,
      ...(parsed.data.mapping ? { mapping: parsed.data.mapping } : {}),
      saveMapping: parsed.data.saveMapping,
      ...(cleanPolicy ? { policy: cleanPolicy } : {}),
      importedByUserId: session.uid
    },
    repo
  );

  if (result.status === "REJECTED") {
    return NextResponse.json(
      {
        status: "REJECTED",
        fileSha256: result.fileSha256,
        changedRows: 0,
        rejectionCode: result.rejectionCode,
        rejectionReason: result.rejectionReason,
        providerReportedTotalFormatted: formatMillicentsToUsdOrNoData(
          result.providerReportedTotalMillicents
        ),
        computedTotalFormatted: formatMillicentsToUsdOrNoData(
          result.computedTotalMillicents
        ),
        payloadShape: result.payloadShape
      },
      { status: 422 }
    );
  }

  if (result.status === "DUPLICATE_NOOP") {
    return NextResponse.json({
      status: "DUPLICATE_NOOP",
      importRunId: result.importRunId,
      fileSha256: result.fileSha256,
      changedRows: 0,
      message: result.message
    });
  }

  await writeAuditEvent(sql, {
    eventType: "HOTEL_NIGHT_AUDIT_COMMITTED",
    severity: "INFO",
    tenantId: session.tenantId,
    actorUserId: session.uid,
    ip: clientIp(req.headers),
    metadata: {
      importRunId: result.importRunId,
      locationId: parsed.data.locationId,
      provider: parsed.data.provider,
      format: parsed.data.format,
      recordsIngested: result.recordsIngested,
      foliosIngested: result.foliosIngested,
      fileSha256: result.fileSha256
    }
  });

  return NextResponse.json({
    status: "COMMITTED",
    importRunId: result.importRunId,
    fileSha256: result.fileSha256,
    changedRows: result.changedRows,
    recordsIngested: result.recordsIngested,
    foliosIngested: result.foliosIngested,
    providerReportedTotalFormatted: formatMillicentsToUsdOrNoData(
      result.providerReportedTotalMillicents
    ),
    computedTotalFormatted: formatMillicentsToUsdOrNoData(result.computedTotalMillicents),
    dailySnapshots: result.dailySnapshots.map(({ record, kpis }) => ({
      businessDate: record.businessDate,
      dayState: kpis.dayState,
      missingInputs: kpis.missingInputs,
      occupancyFormatted: formatBpsPercentOrNoData(kpis.occupancyBps, { decimals: 2 }),
      adrFormatted: formatMillicentsToUsdOrNoData(kpis.adrMillicents),
      revparFormatted: formatMillicentsToUsdOrNoData(kpis.revparMillicents),
      cporFormatted: formatMillicentsToUsdOrNoData(kpis.cporMillicents)
    }))
  });
}
