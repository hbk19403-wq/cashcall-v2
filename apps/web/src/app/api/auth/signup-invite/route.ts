import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/signup-invite
 * Closed. Invitations used to be held in server memory, so an invited account disappeared on the
 * next restart and could never sign in. Until invitations are stored in the control-plane
 * database (invite_tokens), no account can be created here. The first owner account is created
 * once through /setup.
 */
export async function POST(): Promise<NextResponse> {
  return NextResponse.json(
    { error: "INVITES_NOT_AVAILABLE", message: "Account activation by invite is not available yet. Ask the account owner for access." },
    { status: 403, headers: { "Cache-Control": "no-store" } }
  );
}
