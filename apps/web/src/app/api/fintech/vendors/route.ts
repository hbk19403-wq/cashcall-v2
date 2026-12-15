import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import {
  canMutatePayablesAndVendors,
  canReadFintechHooks,
  listVendorsInSilo,
  upsertVendorHookInSilo
} from "../../../../lib/fintech-hooks-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UpsertVendorSchema = z.object({
  name: z.string().trim().min(2).max(120),
  vendorType: z
    .enum(["BROADLINE", "PRODUCE", "LINEN", "UTILITY", "MAINTENANCE", "CAPEX_PIP", "OTHER"])
    .default("BROADLINE"),
  apRemitEmail: z.string().email().optional().nullable(),
  paymentTermsDays: z.coerce.number().int().min(0).max(120).default(7),
  w9Status: z.enum(["MISSING", "PENDING_REVIEW", "VERIFIED", "EXPIRED"]).default("MISSING"),
  is1099Eligible: z.boolean().default(false),
  taxIdLast4: z
    .string()
    .regex(/^\d{4}$/)
    .optional()
    .nullable(),
  taxClassification: z
    .enum(["INDIVIDUAL", "SOLE_PROP", "LLC", "C_CORP", "S_CORP", "PARTNERSHIP", "EXEMPT"])
    .optional()
    .nullable(),
  payableEnabled: z.boolean().default(false)
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (!canReadFintechHooks(auth.session)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  const data = await listVendorsInSilo({ sql: getControlDb(), session: auth.session });
  const res = NextResponse.json(data);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json({ error: "READ_ONLY_ROLE_FORBIDDEN" }, { status: 403 });
  }
  if (!canMutatePayablesAndVendors(auth.session)) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const parsed = UpsertVendorSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_VENDOR_HOOK_PAYLOAD" }, { status: 400 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const vendor = await upsertVendorHookInSilo({
    sql,
    session: auth.session,
    name: parsed.data.name,
    vendorType: parsed.data.vendorType,
    paymentTermsDays: parsed.data.paymentTermsDays,
    w9Status: parsed.data.w9Status,
    is1099Eligible: parsed.data.is1099Eligible,
    payableEnabled: parsed.data.payableEnabled,
    ...(parsed.data.apRemitEmail !== undefined ? { apRemitEmail: parsed.data.apRemitEmail } : {}),
    ...(parsed.data.taxIdLast4 !== undefined ? { taxIdLast4: parsed.data.taxIdLast4 } : {}),
    ...(parsed.data.taxClassification !== undefined
      ? { taxClassification: parsed.data.taxClassification }
      : {})
  });

  return NextResponse.json({ ok: true, vendor }, { status: 201 });
}
