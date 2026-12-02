import { NextResponse, type NextRequest } from "next/server";
import { clientIp, getControlDb, requireSession, writeAuditEvent } from "../../../../lib/server-auth";
import {
  StripeApiError,
  createStripeBillingPortalSession,
  isStripeConfigured
} from "../../../../lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/billing/portal
 * Opens Stripe's hosted PCI-DSS Customer Billing Portal so the operator can swap credit cards,
 * download PDF invoices, update billing email, or cancel anytime.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  if (
    session.role !== "OWNER" &&
    session.role !== "MULTI_UNIT_DIRECTOR" &&
    session.role !== "CPA_ADVISOR" &&
    !session.isSuperAdmin
  ) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  if (!isStripeConfigured()) {
    return NextResponse.json({ error: "STRIPE_NOT_CONFIGURED" }, { status: 503 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DB_UNAVAILABLE" }, { status: 503 });
  }

  try {
    const rows = (await sql`
      SELECT stripe_customer_id FROM subscriptions WHERE tenant_id = ${session.tenantId} LIMIT 1
    `) as Array<{ stripe_customer_id: string | null }>;
    const customerId = rows[0]?.stripe_customer_id;
    if (!customerId) {
      return NextResponse.json(
        {
          error: "NO_STRIPE_CUSTOMER",
          message: "Add a payment card via Start 30-Day Free Trial first to open the Stripe Billing Portal."
        },
        { status: 400 }
      );
    }

    const appUrl = (process.env["NEXT_PUBLIC_APP_URL"] || req.nextUrl.origin).replace(/\/$/, "");
    const portal = await createStripeBillingPortalSession({
      customerId,
      returnUrl: `${appUrl}/settings/billing`
    });

    await writeAuditEvent(sql, {
      eventType: "STRIPE_BILLING_PORTAL_OPENED",
      severity: "INFO",
      tenantId: session.tenantId,
      actorUserId: session.uid,
      ip: clientIp(req.headers),
      metadata: { stripeCustomerId: customerId }
    });

    const res = NextResponse.json({ portalUrl: portal.url });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err: unknown) {
    if (err instanceof StripeApiError) {
      return NextResponse.json(
        { error: "STRIPE_PORTAL_FAILED", message: err.message },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 }
      );
    }
    return NextResponse.json({ error: "PORTAL_FAILED" }, { status: 503 });
  }
}
