import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import {
  canMutatePayablesAndVendors,
  canReadFintechHooks,
  listInvoicePayablesInSilo,
  transitionInvoicePayableStatusInSilo
} from "../../../../lib/fintech-hooks-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PayableTransitionSchema = z.object({
  invoiceId: z.string().trim().min(2).max(80),
  targetPayableStatus: z.enum([
    "NOT_PAYABLE",
    "PENDING_APPROVAL",
    "APPROVED_PAYABLE",
    "HOLD_DISPUTED",
    "PAID_EXTERNAL",
    "VOID"
  ]),
  externalPaymentRef: z.string().trim().max(80).optional().nullable()
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (!canReadFintechHooks(auth.session)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  const data = await listInvoicePayablesInSilo({ sql: getControlDb(), session: auth.session });
  const res = NextResponse.json(data);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * PATCH /api/fintech/payables
 * Transitions invoice `payable_status` hook ONLY (enforcing math verification,
 * W-9 1099 check, and dual-control approval). Zero money movement.
 */
export async function PATCH(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json({ error: "READ_ONLY_ROLE_FORBIDDEN" }, { status: 403 });
  }
  if (!canMutatePayablesAndVendors(auth.session)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const parsed = PayableTransitionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PAYABLE_TRANSITION_PAYLOAD" }, { status: 400 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const outcome = await transitionInvoicePayableStatusInSilo({
    sql,
    session: auth.session,
    invoiceId: parsed.data.invoiceId,
    targetPayableStatus: parsed.data.targetPayableStatus,
    ...(parsed.data.externalPaymentRef !== undefined
      ? { externalPaymentRef: parsed.data.externalPaymentRef }
      : {})
  });

  if (!outcome.ok) {
    return NextResponse.json(
      { error: outcome.code, message: outcome.reason },
      { status: outcome.status }
    );
  }

  return NextResponse.json({ ok: true, ...outcome });
}
