import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/ap/pay — QUARANTINED (Phase 9: Fintech Hooks Only)
 *
 * CashCall v2 does NOT disburse funds, initiate ACH/virtual-card transfers, or
 * execute payments in this engagement. Payments wait for a licensed sponsor bank
 * / payment partner. Use `/api/fintech/payables` to manage invoice payable status
 * hooks and `/api/fintech/ledger` for append-only double-entry bookkeeping.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;

  const res = NextResponse.json(
    {
      error: "FINTECH_EXECUTION_DISABLED_HOOKS_ONLY",
      message:
        "Live payment disbursement is disabled pending licensed partner onboarding. Use /api/fintech/payables for payable approval status hooks only."
    },
    { status: 501 }
  );
  res.headers.set("Cache-Control", "no-store");
  return res;
}
