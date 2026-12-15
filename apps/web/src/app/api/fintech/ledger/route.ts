import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import {
  canMutatePayablesAndVendors,
  canReadFintechHooks,
  listDoubleEntryLedgerInSilo,
  postDoubleEntryGroupInSilo
} from "../../../../lib/fintech-hooks-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LedgerLineSchema = z.object({
  accountCode: z.string().trim().min(2).max(32),
  accountName: z.string().trim().min(2).max(120),
  debitUsd: z.string().default("0.00"),
  creditUsd: z.string().default("0.00"),
  memo: z.string().trim().max(240).optional()
});

const PostLedgerGroupSchema = z.object({
  locationId: z.string().trim().min(2).max(80),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sourceType: z.enum([
    "INVOICE_ACCRUAL",
    "PAYABLE_APPROVAL",
    "EXTERNAL_SETTLEMENT_RECORD",
    "REVERSAL",
    "PERIOD_ADJUSTMENT"
  ]),
  sourceId: z.string().trim().min(2).max(80),
  lines: z.array(LedgerLineSchema).min(2).max(20)
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (!canReadFintechHooks(auth.session)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  const data = await listDoubleEntryLedgerInSilo({ sql: getControlDb(), session: auth.session });
  const res = NextResponse.json(data);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * POST /api/fintech/ledger
 * Appends a strictly balanced double-entry journal group into PostgreSQL
 * `fintech_double_entry_ledger` (enforcing zero-millicent balance and rejecting
 * inserts into LOCKED accounting periods). Rows can never be updated or deleted.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json({ error: "READ_ONLY_ROLE_FORBIDDEN" }, { status: 403 });
  }
  if (!canMutatePayablesAndVendors(auth.session)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const parsed = PostLedgerGroupSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_LEDGER_ENTRY_PAYLOAD" }, { status: 400 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  let parsedLines;
  try {
    parsedLines = parsed.data.lines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      debitMillicents: parseDollarsToMillicents(l.debitUsd),
      creditMillicents: parseDollarsToMillicents(l.creditUsd),
      ...(l.memo ? { memo: l.memo } : {})
    }));
  } catch {
    return NextResponse.json({ error: "INVALID_MONEY_AMOUNT" }, { status: 400 });
  }

  const res = await postDoubleEntryGroupInSilo({
    sql,
    session: auth.session,
    locationId: parsed.data.locationId,
    businessDate: parsed.data.businessDate,
    sourceType: parsed.data.sourceType,
    sourceId: parsed.data.sourceId,
    lines: parsedLines
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.code, message: res.reason }, { status: res.status });
  }

  return NextResponse.json({ ok: true, ...res }, { status: 201 });
}
