import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ap/net-terms — QUARANTINED (Phase 9: Fintech Hooks Only)
 *
 * CashCall v2 does NOT extend credit, originate Net-30/45 financing, or transmit
 * tenant cash-flow data to third-party lenders in this engagement. Financing waits
 * for a licensed partner. Record explicit opt-in consent hooks via `/api/fintech/consent`.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;

  const res = NextResponse.json(
    {
      error: "FINTECH_CREDIT_DISABLED_HOOKS_ONLY",
      message:
        "Credit extension and Net-Terms/PIP financing are disabled pending licensed partner authorization. Use /api/fintech/consent to record revocable consent hooks only."
    },
    { status: 501 }
  );
  res.headers.set("Cache-Control", "no-store");
  return res;
}
