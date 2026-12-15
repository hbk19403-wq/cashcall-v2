import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { clientIp, getControlDb, requireSession } from "../../../../lib/server-auth";
import {
  appendConsentEntryInSilo,
  canMutateConsentLedger,
  canReadFintechHooks,
  listConsentLedgerInSilo
} from "../../../../lib/fintech-hooks-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const AppendConsentSchema = z.object({
  consentScope: z.enum([
    "AP_PAYMENTS_ROADMAP",
    "GPO_REBATE_BENCHMARKING",
    "WORKING_CAPITAL_UNDERWRITING",
    "PIP_FINANCING_UNDERWRITING",
    "CPA_LENDER_DATA_EXPORT"
  ]),
  action: z.enum(["GRANTED", "REVOKED"]),
  policyVersion: z.string().trim().min(2).max(40),
  disclosureText: z.string().trim().min(10).max(4000),
  partnerName: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable()
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (!canReadFintechHooks(auth.session)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  const data = await listConsentLedgerInSilo({ sql: getControlDb(), session: auth.session });
  const res = NextResponse.json(data);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * POST /api/fintech/consent
 * Appends an immutable GRANTED or REVOKED entry into `tenant_consent_ledger`.
 * Strictly records opt-in/revocation consent hooks — NEVER transmits tenant data
 * to any third party.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json({ error: "READ_ONLY_ROLE_FORBIDDEN" }, { status: 403 });
  }
  if (!canMutateConsentLedger(auth.session)) {
    return NextResponse.json(
      { error: "OWNER_CONSENT_AUTHORIZATION_REQUIRED" },
      { status: 403 }
    );
  }

  const parsed = AppendConsentSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_CONSENT_LEDGER_PAYLOAD" }, { status: 400 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const entry = await appendConsentEntryInSilo({
    sql,
    session: auth.session,
    consentScope: parsed.data.consentScope,
    action: parsed.data.action,
    policyVersion: parsed.data.policyVersion,
    disclosureText: parsed.data.disclosureText,
    ipAddress: clientIp(req.headers),
    ...(parsed.data.partnerName !== undefined ? { partnerName: parsed.data.partnerName } : {}),
    ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {})
  });

  return NextResponse.json({ ok: true, entry }, { status: 201 });
}
