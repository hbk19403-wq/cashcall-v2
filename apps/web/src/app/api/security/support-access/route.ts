import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { issueSupportAccessGrant } from "@cashcall/security-vault";
import { getServerRuntime } from "../../../../lib/runtime";

const GrantSchema = z.object({
  tenantId: z.string().min(1),
  grantedByUserId: z.string().min(1),
  scope: z.enum(["READ_ONLY", "HITL_INVOICE_ASSIST"]).default("READ_ONLY"),
  reason: z.string().min(4),
  durationMinutes: z.number().int().min(1).max(120).default(120)
});

/**
 * POST /api/security/support-access (AUD-002, AUD-010)
 * Customer-consented, time-boxed (<= 2 hours) support access grant logged immutably.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const rt = getServerRuntime();
  const parsed = GrantSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_SUPPORT_GRANT_REQUEST", message: "Duration must be 1–120 minutes with a reason" },
      { status: 400 }
    );
  }

  const grant = issueSupportAccessGrant(parsed.data);
  rt.supportGrants.set(grant.id, grant);
  rt.auditLog.push({
    eventType: "SUPPORT_GRANT_ISSUED",
    severity: "INFO",
    tenantId: grant.tenantId,
    actorUserId: grant.grantedByUserId,
    metadata: { grantId: grant.id, scope: grant.scope, expiresAtMs: grant.expiresAtMs },
    timestampMs: Date.now()
  });

  return NextResponse.json({ grant }, { status: 201 });
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const rt = getServerRuntime();
  const grantId = req.nextUrl.searchParams.get("grantId") ?? "";
  const grant = rt.supportGrants.get(grantId);
  if (!grant) {
    return NextResponse.json({ error: "GRANT_NOT_FOUND" }, { status: 404 });
  }
  grant.revokedAtMs = Date.now();
  return NextResponse.json({ revoked: true, grantId });
}
