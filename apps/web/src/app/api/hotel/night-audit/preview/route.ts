import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import {
  PMS_PROVIDERS,
  PMS_REPORT_KINDS,
  getPmsConnector,
  previewPmsNightAuditImport,
  type PmsProvider,
  type PmsReportKind,
  type PmsSourceFormat
} from "@cashcall/integrations";
import { requireSession } from "../../../../../lib/server-auth";
import { canWriteHotelNightAudit } from "../../../../../lib/hotel-night-audit-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

const PreviewJsonSchema = z.object({
  locationId: z.string().trim().min(2).max(80),
  provider: z.enum(PMS_PROVIDERS),
  format: z.enum(["CSV", "PDF"]),
  reportKind: z.enum(PMS_REPORT_KINDS).default("NIGHT_AUDIT_SUMMARY"),
  filename: z.string().trim().min(1).max(160),
  fileBase64: z.string().min(4),
  mapping: z.record(z.string(), z.string()).optional(),
  policy: z
    .object({
      compRoomsInOccupancy: z.boolean().optional(),
      houseUseReducesAvailable: z.boolean().optional(),
      includeResortFeesInRoomRev: z.boolean().optional()
    })
    .optional()
});

async function parseUploadPayload(req: NextRequest): Promise<
  | {
      readonly ok: true;
      readonly locationId: string;
      readonly provider: PmsProvider;
      readonly format: PmsSourceFormat;
      readonly reportKind: PmsReportKind;
      readonly filename: string;
      readonly content: Buffer;
      readonly mapping?: Record<string, string>;
      readonly policy?: {
        readonly compRoomsInOccupancy?: boolean | undefined;
        readonly houseUseReducesAvailable?: boolean | undefined;
        readonly includeResortFeesInRoomRev?: boolean | undefined;
      };
    }
  | { readonly ok: false; readonly status: number; readonly error: string }
> {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return { ok: false, status: 400, error: "MISSING_FILE_UPLOAD" };
    }
    if (file.size > MAX_FILE_BYTES) {
      return { ok: false, status: 413, error: "FILE_TOO_LARGE_MAX_5MB" };
    }
    const buf = Buffer.from(await file.arrayBuffer());
    const locationId = String(form.get("locationId") ?? "").trim();
    const providerRaw = String(form.get("provider") ?? "").trim();
    const formatRaw =
      String(form.get("format") ?? "").trim().toUpperCase() ||
      (file.name.toLowerCase().endsWith(".pdf") ? "PDF" : "CSV");
    const reportKindRaw = String(form.get("reportKind") ?? "NIGHT_AUDIT_SUMMARY").trim();
    const mappingRaw = form.get("mappingJson");
    const policyRaw = form.get("policyJson");

    const parsedMeta = PreviewJsonSchema.omit({ fileBase64: true }).safeParse({
      locationId,
      provider: providerRaw,
      format: formatRaw,
      reportKind: reportKindRaw,
      filename: file.name || "night-audit",
      mapping: mappingRaw ? JSON.parse(String(mappingRaw)) : undefined,
      policy: policyRaw ? JSON.parse(String(policyRaw)) : undefined
    });
    if (!parsedMeta.success) {
      return { ok: false, status: 400, error: "INVALID_UPLOAD_METADATA" };
    }
    return {
      ok: true,
      locationId: parsedMeta.data.locationId,
      provider: parsedMeta.data.provider,
      format: parsedMeta.data.format,
      reportKind: parsedMeta.data.reportKind,
      filename: parsedMeta.data.filename,
      content: buf,
      ...(parsedMeta.data.mapping ? { mapping: parsedMeta.data.mapping } : {}),
      ...(parsedMeta.data.policy ? { policy: parsedMeta.data.policy } : {})
    };
  }

  const rawJson = await req.json().catch(() => null);
  const parsed = PreviewJsonSchema.safeParse(rawJson);
  if (!parsed.success) {
    return { ok: false, status: 400, error: "INVALID_PREVIEW_PAYLOAD" };
  }
  const buf = Buffer.from(parsed.data.fileBase64, "base64");
  if (buf.length > MAX_FILE_BYTES) {
    return { ok: false, status: 413, error: "FILE_TOO_LARGE_MAX_5MB" };
  }
  return {
    ok: true,
    locationId: parsed.data.locationId,
    provider: parsed.data.provider,
    format: parsed.data.format,
    reportKind: parsed.data.reportKind,
    filename: parsed.data.filename,
    content: buf,
    ...(parsed.data.mapping ? { mapping: parsed.data.mapping } : {}),
    ...(parsed.data.policy ? { policy: parsed.data.policy } : {})
  };
}

/**
 * POST /api/hotel/night-audit/preview
 * Parses uploaded PMS CSV/PDF with optional field mapping, runs strict reconciliation,
 * and returns detected headers + server-computed Occupancy / ADR / RevPAR preview.
 * Writes ZERO database rows.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const upload = await parseUploadPayload(req).catch(() => ({
    ok: false as const,
    status: 400,
    error: "MALFORMED_REQUEST_BODY"
  }));
  if (!upload.ok) {
    return NextResponse.json({ error: upload.error }, { status: upload.status });
  }

  if (!canWriteHotelNightAudit(session, upload.locationId)) {
    return NextResponse.json({ error: "FORBIDDEN_LOCATION_SCOPE" }, { status: 403 });
  }

  const cleanPolicy = upload.policy
    ? {
        ...(upload.policy.compRoomsInOccupancy !== undefined
          ? { compRoomsInOccupancy: upload.policy.compRoomsInOccupancy }
          : {}),
        ...(upload.policy.houseUseReducesAvailable !== undefined
          ? { houseUseReducesAvailable: upload.policy.houseUseReducesAvailable }
          : {}),
        ...(upload.policy.includeResortFeesInRoomRev !== undefined
          ? { includeResortFeesInRoomRev: upload.policy.includeResortFeesInRoomRev }
          : {})
      }
    : undefined;

  const connector = getPmsConnector(upload.provider);
  const detectedHeaders = connector.inspectHeaders(upload.content, upload.format);
  const preview = previewPmsNightAuditImport({
    locationId: upload.locationId,
    provider: upload.provider,
    filename: upload.filename,
    content: upload.content,
    format: upload.format,
    reportKind: upload.reportKind,
    ...(upload.mapping ? { mapping: upload.mapping } : {}),
    ...(cleanPolicy ? { policy: cleanPolicy } : {})
  });

  if (!preview.ok) {
    return NextResponse.json(
      {
        ok: false,
        provider: preview.parse.provider,
        sourceFormat: preview.parse.sourceFormat,
        fileSha256: preview.parse.fileSha256,
        detectedHeaders:
          preview.parse.detectedHeaders.length > 0
            ? preview.parse.detectedHeaders
            : detectedHeaders,
        defaultMapping: connector.defaultSummaryMapping,
        rejectionCode: preview.parse.rejectionCode,
        rejectionReason: preview.parse.rejectionReason,
        providerReportedTotalFormatted: formatMillicentsToUsdOrNoData(
          preview.parse.providerReportedTotalMillicents
        ),
        computedTotalFormatted: formatMillicentsToUsdOrNoData(
          preview.parse.computedTotalMillicents
        ),
        payloadShape: preview.parse.payloadShape
      },
      { status: 422 }
    );
  }

  return NextResponse.json({
    ok: true,
    provider: preview.parse.provider,
    sourceFormat: preview.parse.sourceFormat,
    reportKind: preview.parse.reportKind,
    fileSha256: preview.parse.fileSha256,
    detectedHeaders: preview.parse.detectedHeaders,
    appliedMapping: preview.parse.appliedMapping,
    providerReportedTotalFormatted: formatMillicentsToUsdOrNoData(
      preview.parse.providerReportedTotalMillicents
    ),
    computedTotalFormatted: formatMillicentsToUsdOrNoData(
      preview.parse.computedTotalMillicents
    ),
    reconciliationDiffFormatted: formatMillicentsToUsdOrNoData(
      preview.parse.reconciliationDiffMillicents
    ),
    reconciledExact: preview.parse.reconciliationDiffMillicents === 0n,
    recordsCount: preview.parse.nightAudits.length,
    foliosCount: preview.parse.folios.length,
    dailySnapshots: preview.dailySnapshots.map(({ record, kpis }) => ({
      businessDate: record.businessDate,
      dayState: kpis.dayState,
      missingInputs: kpis.missingInputs,
      totalPhysicalRooms: record.totalPhysicalRooms,
      outOfOrderRooms: record.outOfOrderRooms,
      availableRooms: kpis.availableRooms,
      occupiedRooms: kpis.occupiedRooms,
      checkoutsCount: record.checkoutsCount,
      stayoversCount: record.stayoversCount,
      roomRevenueFormatted: formatMillicentsToUsdOrNoData(kpis.effectiveRoomRevenueMillicents),
      resortFeesFormatted: formatMillicentsToUsdOrNoData(record.resortFeesMillicents),
      occupancyTaxFormatted: formatMillicentsToUsdOrNoData(record.occupancyTaxMillicents),
      nonRoomRevenueFormatted: formatMillicentsToUsdOrNoData(record.nonRoomRevenueMillicents),
      totalRevenueFormatted: formatMillicentsToUsdOrNoData(record.computedTotalRevenueMillicents),
      occupancyFormatted: formatBpsPercentOrNoData(kpis.occupancyBps, { decimals: 2 }),
      adrFormatted: formatMillicentsToUsdOrNoData(kpis.adrMillicents),
      revparFormatted: formatMillicentsToUsdOrNoData(kpis.revparMillicents),
      cporFormatted: formatMillicentsToUsdOrNoData(kpis.cporMillicents),
      netRevparOperatingFormatted: formatMillicentsToUsdOrNoData(kpis.netRevparOperatingMillicents)
    })),
    foliosPreview: preview.parse.folios.slice(0, 50).map((f) => ({
      businessDate: f.businessDate,
      folioNumber: f.folioNumber,
      reservationId: f.reservationId,
      externalOtaConfirmation: f.externalOtaConfirmation,
      bookingChannel: f.bookingChannel,
      folioStatus: f.folioStatus,
      paymentMethod: f.paymentMethod,
      roomChargesFormatted: formatMillicentsToUsdOrNoData(f.roomChargesMillicents),
      paymentsCollectedFormatted: formatMillicentsToUsdOrNoData(f.paymentsCollectedMillicents),
      balanceFormatted: formatMillicentsToUsdOrNoData(f.balanceMillicents)
    }))
  });
}
