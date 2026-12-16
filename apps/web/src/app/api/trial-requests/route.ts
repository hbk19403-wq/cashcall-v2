import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, getControlDb, newId, writeAuditEvent } from "../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CANONICAL_POS_PMS = [
  "Toast",
  "Clover",
  "Square",
  "Maghil",
  "Cloudbeds",
  "Oracle OPERA",
  "Mews",
  "Maestro",
  "Mixed",
  "Other"
] as const;

function normalizePosOrPms(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const v = raw.trim();
  if ((CANONICAL_POS_PMS as readonly string[]).includes(v)) return v;
  if (/^toast/i.test(v)) return "Toast";
  if (/^clover/i.test(v)) return "Clover";
  if (/^square/i.test(v)) return "Square";
  if (/^maghil/i.test(v)) return "Maghil";
  if (/^cloudbeds/i.test(v)) return "Cloudbeds";
  if (/opera/i.test(v)) return "Oracle OPERA";
  if (/^mews/i.test(v)) return "Mews";
  if (/^maestro/i.test(v)) return "Maestro";
  if (/^mixed/i.test(v)) return "Mixed";
  if (/^other/i.test(v)) return "Other";
  return v;
}

const TrialRequestSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  workEmail: z.string().trim().email().max(254),
  phone: z.string().trim().max(32).optional().default(""),
  restaurantName: z.string().trim().min(2).max(140),
  locationCount: z.coerce.number().int().min(1).max(500),
  currentPos: z.preprocess(normalizePosOrPms, z.enum(CANONICAL_POS_PMS)),
  currentPayroll: z.enum(["ADP", "Gusto", "QuickBooks Payroll", "Paychex", "Other"])
});

const MAX_REQUESTS_PER_IP_HOUR = 5;

/**
 * POST /api/trial-requests
 * Public invite-only access request endpoint. Rate-limited per IP, idempotent on active
 * duplicate emails, and writes directly to the Super-Admin approval queue.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const parsed = TrialRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_REQUEST", message: "Please complete all required restaurant and contact fields." },
      { status: 400 }
    );
  }

  const ip = clientIp(req.headers);
  const d = parsed.data;
  const email = d.workEmail.toLowerCase();
  const normalizedPhone = d.phone.replace(/[^\d+]/g, "").slice(0, 20) || null;

  try {
    // 1. Per-IP hourly rate limit
    if (ip) {
      const rateRows = (await sql`
        SELECT count(*)::int AS cnt
        FROM trial_access_requests
        WHERE ip_address = ${ip}::inet
          AND created_at > NOW() - INTERVAL '1 hour'
      `) as Array<{ cnt: number }>;
      if ((rateRows[0]?.cnt ?? 0) >= MAX_REQUESTS_PER_IP_HOUR) {
        return NextResponse.json(
          { error: "RATE_LIMITED", message: "Too many access requests from this network. Please try again later." },
          { status: 429 }
        );
      }
    }

    // 2. Duplicate-request handling (clean idempotent UX)
    const existing = (await sql`
      SELECT id, status, restaurant_name, created_at
      FROM trial_access_requests
      WHERE lower(work_email) = ${email}
        AND status IN ('PENDING', 'APPROVED')
      ORDER BY created_at DESC
      LIMIT 1
    `) as Array<{ id: string; status: string; restaurant_name: string; created_at: string }>;

    if (existing[0]) {
      return NextResponse.json(
        {
          ok: true,
          duplicate: true,
          requestId: existing[0].id,
          status: existing[0].status,
          message:
            existing[0].status === "APPROVED"
              ? "Your 30-day trial invite was already approved—check your inbox for your CashCall invite link."
              : "We already have your 30-day trial request in review. Our onboarding team will send your invite link shortly."
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    // 3. Persist pending request
    const id = newId("req");
    await sql`
      INSERT INTO trial_access_requests (
        id, full_name, work_email, phone_e164, restaurant_name,
        location_count, current_pos, current_payroll, status, ip_address
      ) VALUES (
        ${id}, ${d.fullName}, ${email}, ${normalizedPhone}, ${d.restaurantName},
        ${d.locationCount}, ${d.currentPos}, ${d.currentPayroll}, 'PENDING', ${ip}::inet
      )
    `;

    await writeAuditEvent(sql, {
      eventType: "TRIAL_ACCESS_REQUESTED",
      severity: "INFO",
      ip,
      metadata: {
        requestId: id,
        email,
        restaurantName: d.restaurantName,
        locationCount: d.locationCount,
        currentPos: d.currentPos,
        currentPayroll: d.currentPayroll
      }
    });

    return NextResponse.json(
      {
        ok: true,
        duplicate: false,
        requestId: id,
        status: "PENDING",
        message:
          "Request received! An onboarding engineer will approve your 30-day full-access trial and send your single-use invite link shortly."
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { error: "REQUEST_SAVE_FAILED", message: "Could not submit your trial request right now. Please try again." },
      { status: 503 }
    );
  }
}
