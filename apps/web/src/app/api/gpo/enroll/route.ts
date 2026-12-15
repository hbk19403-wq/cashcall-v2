import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/gpo/enroll — QUARANTINED (Phase 9: Fintech Hooks Only)
 *
 * CashCall v2 does NOT share tenant invoice/spend data with third-party GPOs
 * or pay rebates in this engagement. Record revocable consent hooks via
 * `/api/fintech/consent`.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;

  const res = NextResponse.json(
    {
      error: "FINTECH_DATA_SHARING_DISABLED_HOOKS_ONLY",
      message:
        "Third-party GPO enrollment and spend-data sharing are disabled pending licensed partner contracts. Use /api/fintech/consent for revocable opt-in records only."
    },
    { status: 501 }
  );
  res.headers.set("Cache-Control", "no-store");
  return res;
}
