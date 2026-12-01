import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  hashPassword,
  sha256Hex,
  validateInviteTokenFormat
} from "@cashcall/security-vault";
import { getServerRuntime } from "../../../../lib/runtime";

const InviteSignupSchema = z.object({
  inviteToken: z.string().min(1),
  fullName: z.string().min(2),
  password: z.string().min(1)
});

/**
 * POST /api/auth/signup-invite (AUD-003, AUD-004, AUD-005)
 * Strictly blocks open uninvited signup (HTTP 403), rejects short non-UUID tokens,
 * rejects weak passwords (admin@123), and enforces single-use consumption (HTTP 410 on replay).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const rt = getServerRuntime();
  const parsed = InviteSignupSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVITE_REQUIRED", message: "Public signup is disabled; valid invite token required" },
      { status: 403 }
    );
  }

  if (!validateInviteTokenFormat(parsed.data.inviteToken)) {
    return NextResponse.json(
      { error: "INVALID_INVITE_TOKEN_FORMAT", message: "Invite token must be a 256-bit cryptographic token" },
      { status: 403 }
    );
  }

  const digest = sha256Hex(parsed.data.inviteToken);
  const invite = rt.invitesBySha256.get(digest);
  if (!invite) {
    return NextResponse.json({ error: "INVITE_NOT_FOUND" }, { status: 403 });
  }
  if (invite.consumedAt !== undefined) {
    return NextResponse.json({ error: "INVITE_ALREADY_CONSUMED" }, { status: 410 });
  }

  let passwordHash: string;
  try {
    passwordHash = hashPassword(parsed.data.password);
  } catch (err) {
    return NextResponse.json(
      { error: "WEAK_PASSWORD_REJECTED", message: err instanceof Error ? err.message : "Weak password" },
      { status: 400 }
    );
  }

  invite.consumedAt = Date.now();
  const userId = `usr_${crypto.randomBytes(8).toString("hex")}`;
  rt.usersByEmail.set(invite.email.toLowerCase(), {
    id: userId,
    email: invite.email.toLowerCase(),
    fullName: parsed.data.fullName,
    passwordHash,
    role: invite.intendedRole,
    tenantId: `tnt_${invite.tenantSlug}`,
    tenantSlug: invite.tenantSlug,
    mfaRequired: invite.intendedRole === "OWNER",
    totpDemoCode: "482910"
  });

  return NextResponse.json(
    { created: true, userId, email: invite.email, tenantSlug: invite.tenantSlug, mfaSetupRequired: true },
    { status: 201 }
  );
}
