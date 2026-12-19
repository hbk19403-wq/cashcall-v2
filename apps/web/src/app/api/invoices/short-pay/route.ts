import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { transitionShortPayClaim, type ShortPayStatus } from "@cashcall/ocr-pipeline";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { getServerRuntime } from "../../../../lib/runtime";
import { requireSession } from "../../../../lib/server-auth";

const CreateClaimSchema = z.object({
  invoiceId: z.string().min(1),
  claimedAmountUsd: z.string()
});

const TransitionSchema = z.object({
  claimId: z.string().min(1),
  nextStatus: z.enum(["CREDIT_REQUESTED", "CREDIT_MEMO_MATCHED", "CLOSED", "WRITTEN_OFF"]),
  creditMemoInvoiceId: z.string().optional()
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json(
      { error: "READ_ONLY_ROLE_FORBIDDEN", message: "Read-only roles cannot file short-pay claims." },
      { status: 403 }
    );
  }
  const parsed = CreateClaimSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_SHORT_PAY_CLAIM" }, { status: 400 });
  }
  const rt = getServerRuntime();
  const id = `spc_${crypto.randomBytes(6).toString("hex")}`;
  const claim = {
    id,
    tenantId: auth.session.tenantId,
    invoiceId: parsed.data.invoiceId,
    claimedAmountMillicents: parseDollarsToMillicents(parsed.data.claimedAmountUsd),
    status: "SHORT_REPORTED" as ShortPayStatus,
    creditAmountMillicents: 0n,
    nudgeCount: 0
  };
  rt.shortPayClaims.set(id, claim);
  return NextResponse.json(
    {
      claimId: claim.id,
      status: claim.status,
      claimedAmountFormatted: formatMillicentsToUsd(claim.claimedAmountMillicents)
    },
    { status: 201 }
  );
}

export async function PATCH(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json(
      { error: "READ_ONLY_ROLE_FORBIDDEN", message: "Read-only roles cannot transition short-pay claims." },
      { status: 403 }
    );
  }
  const parsed = TransitionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_TRANSITION_PAYLOAD" }, { status: 400 });
  }
  const rt = getServerRuntime();
  const claim = rt.shortPayClaims.get(parsed.data.claimId);
  if (!claim || claim.tenantId !== auth.session.tenantId) {
    return NextResponse.json({ error: "CLAIM_NOT_FOUND" }, { status: 404 });
  }
  try {
    transitionShortPayClaim(claim, parsed.data.nextStatus, {
      ...(parsed.data.creditMemoInvoiceId !== undefined
        ? { creditMemoInvoiceId: parsed.data.creditMemoInvoiceId }
        : {})
    });
    return NextResponse.json({
      claimId: claim.id,
      status: claim.status,
      nextNudgeScheduled: claim.nextNudgeAtMs !== undefined
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "INVALID_TRANSITION" },
      { status: 409 }
    );
  }
}
