import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  formatMillicentsToUsdOrNoData,
  parseDollarsToMillicents
} from "@cashcall/domain-money";
import {
  csvDeliveryPayoutConnector,
  DELIVERY_CHANNELS,
  type DeliveryChannel
} from "@cashcall/integrations";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import { canWriteHotelNightAudit } from "../../../../lib/hotel-night-audit-repo";
import { commitDeliveryPayoutReconciliation } from "../../../../lib/reconciliation-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DeliveryPayoutUploadSchema = z.object({
  locationId: z.string().trim().min(2).max(80),
  channel: z.enum(DELIVERY_CHANNELS).default("DOORDASH"),
  filename: z.string().trim().min(1).max(160).default("delivery-payout.csv"),
  csvBase64: z.string().min(4),
  contractedCommissionBps: z.coerce.number().int().min(0).max(5000).optional(),
  statedTotalGrossUsd: z.string().optional(),
  statedTotalNetUsd: z.string().optional()
});

/**
 * POST /api/reconciliation/delivery
 * Parses a DoorDash / Uber Eats / Grubhub payout CSV, reconciles totals exactly
 * (zero rows written on mismatch), and cross-checks against POS `delivery_channel_daily_sales`
 * and store sales tax rate to catch commission overcharges, withheld refunds, and tax discrepancies.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const parsedBody = DeliveryPayoutUploadSchema.safeParse(await req.json().catch(() => null));
  if (!parsedBody.success) {
    return NextResponse.json({ error: "INVALID_DELIVERY_PAYOUT_PAYLOAD" }, { status: 400 });
  }

  if (!canWriteHotelNightAudit(session, parsedBody.data.locationId)) {
    return NextResponse.json({ error: "FORBIDDEN_LOCATION_SCOPE" }, { status: 403 });
  }

  const content = Buffer.from(parsedBody.data.csvBase64, "base64");
  if (content.length > 5 * 1024 * 1024) {
    return NextResponse.json({ error: "FILE_TOO_LARGE_MAX_5MB" }, { status: 413 });
  }

  let statedGrossMc: bigint | undefined;
  let statedNetMc: bigint | undefined;
  try {
    if (parsedBody.data.statedTotalGrossUsd?.trim()) {
      statedGrossMc = parseDollarsToMillicents(parsedBody.data.statedTotalGrossUsd);
    }
    if (parsedBody.data.statedTotalNetUsd?.trim()) {
      statedNetMc = parseDollarsToMillicents(parsedBody.data.statedTotalNetUsd);
    }
  } catch {
    return NextResponse.json({ error: "INVALID_STATED_TOTAL_AMOUNT" }, { status: 400 });
  }

  const outcome = csvDeliveryPayoutConnector.parseStatement({
    defaultChannel: parsedBody.data.channel,
    format: "CSV",
    content,
    ...(statedGrossMc !== undefined ? { statedTotalGrossMillicents: statedGrossMc } : {}),
    ...(statedNetMc !== undefined ? { statedTotalNetMillicents: statedNetMc } : {})
  });

  if (!outcome.ok) {
    return NextResponse.json(
      {
        ok: false,
        rejectionCode: outcome.rejectionCode,
        rejectionReason: outcome.rejectionReason,
        providerReportedTotalFormatted: formatMillicentsToUsdOrNoData(
          outcome.providerReportedTotalMillicents
        ),
        computedTotalFormatted: formatMillicentsToUsdOrNoData(outcome.computedTotalMillicents),
        payloadShape: outcome.payloadShape
      },
      { status: 422 }
    );
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const contractedMap: Partial<Record<DeliveryChannel, number>> = {};
  if (parsedBody.data.contractedCommissionBps !== undefined) {
    contractedMap[parsedBody.data.channel] = parsedBody.data.contractedCommissionBps;
  }

  const committed = await commitDeliveryPayoutReconciliation({
    sql,
    session,
    locationId: parsedBody.data.locationId,
    filename: parsedBody.data.filename,
    parsed: outcome,
    ...(Object.keys(contractedMap).length > 0
      ? { contractedCommissionBpsByChannel: contractedMap }
      : {})
  });

  return NextResponse.json({
    ok: true,
    ...committed,
    fileSha256: outcome.fileSha256,
    statementPeriodStart: outcome.statementPeriodStart,
    statementPeriodEnd: outcome.statementPeriodEnd,
    computedGrossFormatted: formatMillicentsToUsdOrNoData(outcome.computedGrossMillicents),
    computedNetFormatted: formatMillicentsToUsdOrNoData(outcome.computedNetMillicents)
  });
}
