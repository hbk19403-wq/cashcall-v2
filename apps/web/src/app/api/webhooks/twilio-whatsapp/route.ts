import { NextResponse, type NextRequest } from "next/server";
import { getServerRuntime } from "../../../../lib/runtime";

/**
 * POST /api/webhooks/twilio-whatsapp (AUD-031, AUD-076)
 * Verifies X-Twilio-Signature, deduplicates MessageSid replays, and executes stateful Reply 1 / Reply 2 actions.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const rt = getServerRuntime();
  const authToken = process.env["TWILIO_AUTH_TOKEN"];
  if (!authToken) {
    // No token configured: refuse. A built-in default would let anyone forge inbound messages.
    return NextResponse.json({ error: "WEBHOOK_NOT_CONFIGURED" }, { status: 503 });
  }
  const signatureHeader = req.headers.get("x-twilio-signature") ?? "";
  // The signed URL is this server's own address, never one supplied by the caller.
  const webhookUrl = `${req.nextUrl.origin}${req.nextUrl.pathname}`;

  const form = await req.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ error: "INVALID_FORM_BODY" }, { status: 400 });
  }

  const body = {
    MessageSid: String(form.get("MessageSid") ?? ""),
    From: String(form.get("From") ?? ""),
    Body: String(form.get("Body") ?? "")
  };

  const result = rt.whatsapp.handleInboundWebhook({
    authToken,
    webhookUrl,
    signatureHeader,
    body
  });

  if (result.statusCode === 401) {
    return NextResponse.json({ error: "INVALID_TWILIO_SIGNATURE" }, { status: 401 });
  }

  const safeText = (result.replyText ?? "Processed.").replace(/[<>&]/g, "");
  const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${safeText}</Message></Response>`;
  return new NextResponse(twiml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "X-CashCall-Duplicate": result.duplicate ? "true" : "false"
    }
  });
}
