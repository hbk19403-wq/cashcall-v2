import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { parseBroadlinerEdiCsv } from "@cashcall/ocr-pipeline";
import { secretsEqual } from "../../../../lib/server-auth";
import { getServerRuntime } from "../../../../lib/runtime";

const InboundEmailSchema = z.object({
  toAddress: z.string().email(),
  dkimPass: z.boolean(),
  vendorId: z.string().min(1),
  locationId: z.string().min(1),
  ediCsvBody: z.string().min(10)
});

/**
 * POST /api/webhooks/inbound-email (AUD-061, AUD-062, AUD-064)
 * Enforces DKIM verification on ap+<token>@ingest.cashcall.io and executes deterministic dedup + math gate.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  // Only our mail provider may call this. It must present the shared secret; the "dkimPass"
  // field in the body is information from that provider, not proof of who is calling.
  const expected = process.env["INBOUND_EMAIL_WEBHOOK_SECRET"];
  if (!expected || expected.length < 24) {
    return NextResponse.json({ error: "WEBHOOK_NOT_CONFIGURED" }, { status: 503 });
  }
  if (!secretsEqual(req.headers.get("x-webhook-secret") ?? "", expected)) {
    return NextResponse.json({ error: "INVALID_WEBHOOK_SECRET" }, { status: 401 });
  }

  const parsed = InboundEmailSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INBOUND_PAYLOAD" }, { status: 400 });
  }
  if (!parsed.data.dkimPass) {
    return NextResponse.json({ error: "DKIM_VERIFICATION_FAILED" }, { status: 403 });
  }
  const match = /^ap\+([a-z0-9]+)@ingest\.cashcall\.io$/i.exec(parsed.data.toAddress);
  if (!match) {
    return NextResponse.json({ error: "INVALID_TENANT_INGEST_ADDRESS" }, { status: 400 });
  }

  const rt = getServerRuntime();
  const payload = parseBroadlinerEdiCsv(parsed.data.ediCsvBody, {
    tenantId: `tnt_${match[1]}`,
    locationId: parsed.data.locationId,
    vendorId: parsed.data.vendorId
  });
  const outcome = rt.ocrPipeline.processInvoice(payload);
  return NextResponse.json({
    accepted: outcome.accepted,
    duplicateReason: outcome.duplicateReason ?? null,
    invoiceId: outcome.invoiceId ?? null,
    status: outcome.status ?? null,
    mathVerified: outcome.mathVerified ?? false,
    surchargesMillicents: outcome.surchargesMillicents.toString(),
    foodSubtotalMillicents: outcome.foodSubtotalMillicents.toString()
  });
}
