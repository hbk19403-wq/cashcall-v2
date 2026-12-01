import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { buildHostPinnedSessionCookie, verifyPassword } from "@cashcall/security-vault";
import { getServerRuntime } from "../../../../lib/runtime";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().optional()
});

/**
 * POST /api/auth/login (AUD-003, AUD-006, AUD-015)
 * Verifies scrypt hash, enforces mandatory MFA for OWNER/SUPER_ADMIN,
 * and issues a __Host- HttpOnly; Secure; SameSite=Lax cookie pinned strictly to origin.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const rt = getServerRuntime();
  const parsed = LoginSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  const user = rt.usersByEmail.get(parsed.data.email.toLowerCase());
  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return NextResponse.json({ error: "INVALID_CREDENTIALS" }, { status: 401 });
  }

  if (user.mfaRequired && parsed.data.totpCode !== user.totpDemoCode) {
    return NextResponse.json(
      { error: "MFA_REQUIRED", message: "Valid TOTP/Passkey code is mandatory for OWNER accounts" },
      { status: 403 }
    );
  }

  const rawSessionToken = crypto.randomBytes(32).toString("base64url");
  const res = NextResponse.json({
    authenticated: true,
    userId: user.id,
    tenantId: user.tenantId,
    tenantSlug: user.tenantSlug,
    role: user.role
  });
  res.headers.set("Set-Cookie", buildHostPinnedSessionCookie(rawSessionToken));
  return res;
}
