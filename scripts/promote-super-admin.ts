#!/usr/bin/env npx tsx
/**
 * CashCall v2 — Safe Super-Admin Provisioning & Revocation CLI
 * Zero hardcoded passwords. Requires CONTROL_PLANE_DATABASE_URL (or DATABASE_URL)
 * and ADMIN_EMAIL_ALLOWLIST to be set in the environment.
 *
 * Usage:
 *   npx tsx scripts/promote-super-admin.ts --email you@cashcall.io --grant
 *   npx tsx scripts/promote-super-admin.ts --email you@cashcall.io --revoke
 */
import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const emailIdx = args.indexOf("--email");
  const email = emailIdx >= 0 ? (args[emailIdx + 1] ?? "").trim().toLowerCase() : "";
  const grant = args.includes("--grant");
  const revoke = args.includes("--revoke");

  if (!email || !email.includes("@") || grant === revoke) {
    console.error("Usage: npx tsx scripts/promote-super-admin.ts --email <email> (--grant | --revoke)");
    process.exit(1);
  }

  const dbUrl =
    process.env["CONTROL_PLANE_DATABASE_URL"] ||
    process.env["DATABASE_URL"] ||
    process.env["POSTGRES_URL"];
  if (!dbUrl) {
    console.error("Missing DATABASE_URL or CONTROL_PLANE_DATABASE_URL");
    process.exit(1);
  }

  const allowlist = (process.env["ADMIN_EMAIL_ALLOWLIST"] ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (grant && !allowlist.includes(email)) {
    console.error(`Refused: ${email} is not listed in ADMIN_EMAIL_ALLOWLIST.`);
    process.exit(1);
  }

  const sql = neon(dbUrl);
  const updated = (await sql`
    UPDATE users
    SET is_super_admin = ${grant}, mfa_required = CASE WHEN ${grant} THEN TRUE ELSE mfa_required END
    WHERE lower(email) = ${email}
    RETURNING id, email, is_super_admin, mfa_required, status
  `) as Array<{ id: string; email: string; is_super_admin: boolean; mfa_required: boolean; status: string }>;

  const row = updated[0];
  if (!row) {
    console.error(`No user found with email ${email}. Complete /setup first so the owner sets their own password & TOTP MFA.`);
    process.exit(1);
  }

  await sql`
    INSERT INTO control_audit_events (id, actor_user_id, event_type, severity, metadata_json)
    VALUES (
      ${`evt_${crypto.randomBytes(12).toString("hex")}`},
      ${row.id},
      ${grant ? "SUPER_ADMIN_GRANTED_CLI" : "SUPER_ADMIN_REVOKED_CLI"},
      'CRITICAL',
      ${JSON.stringify({ email: row.email, isSuperAdmin: row.is_super_admin })}::jsonb
    )
  `;

  console.log(JSON.stringify({ ok: true, user: row }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
