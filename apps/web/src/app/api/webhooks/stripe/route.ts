import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifyStripeWebhookSignature } from "@cashcall/security-vault";
import type { PlanCode } from "@cashcall/pricing-config";
import { getServerRuntime } from "../../../../lib/runtime";

const StripeEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  data: z.object({
    object: z.object({
      metadata: z
        .object({
          slug: z.string().min(3),
          legalName: z.string().min(2),
          regionCode: z.string().default("US-SE"),
          planCode: z.string().default("CORE_149_ANNUAL")
        })
        .optional()
    })
  })
});

/**
 * POST /api/webhooks/stripe (AUD-027, AUD-043)
 * Verifies Stripe-Signature HMAC-SHA256 and triggers the idempotent Tenant Provisioning Saga
 * on checkout.session.completed (<8s isolated Neon project + KMS DEK + subdomain registration).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const rawBody = await req.text();
  const sigHeader = req.headers.get("stripe-signature") ?? "";
  const webhookSecret = process.env["STRIPE_WEBHOOK_SECRET"];
  if (!webhookSecret) {
    // No secret configured: refuse. A built-in default would let anyone forge billing events.
    return NextResponse.json({ error: "WEBHOOK_NOT_CONFIGURED" }, { status: 503 });
  }

  const valid = verifyStripeWebhookSignature({
    rawBody,
    signatureHeader: sigHeader,
    webhookSecret
  });
  if (!valid) {
    return NextResponse.json({ error: "INVALID_STRIPE_SIGNATURE" }, { status: 401 });
  }

  const parsed = StripeEventSchema.safeParse(JSON.parse(rawBody));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_EVENT_PAYLOAD" }, { status: 400 });
  }

  const rt = getServerRuntime();
  if (parsed.data.type === "checkout.session.completed" && parsed.data.data.object.metadata) {
    const m = parsed.data.data.object.metadata;
    const tenant = await rt.provisioner.provisionTenant({
      idempotencyKey: parsed.data.id,
      slug: m.slug,
      legalName: m.legalName,
      regionCode: m.regionCode,
      planCode: m.planCode as PlanCode
    });
    return NextResponse.json({
      received: true,
      provisioned: true,
      tenantId: tenant.tenantId,
      host: tenant.host,
      neonProjectId: tenant.neonProjectId,
      inboundEmailAddress: tenant.inboundEmailAddress
    });
  }

  return NextResponse.json({ received: true, provisioned: false });
}
