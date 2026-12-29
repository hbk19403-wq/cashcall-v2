/**
 * GET /api/cron/paperclip-heartbeat
 *
 * Automated 7:00 AM ET Cloud Paperclip AI CEO Heartbeat (Vercel Pro Cron).
 * Protected fail-closed by `Authorization: Bearer <CRON_SECRET>` (constant-time)
 * OR an authenticated Super-Admin session (`requireSuperAdminApi`).
 */

import { NextResponse, type NextRequest } from "next/server";
import { getControlDb, secretsEqual } from "../../../../lib/server-auth";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import { runCloudPaperclipHeartbeat } from "../../../../lib/paperclip-cloud-engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const cronSecret = process.env["CRON_SECRET"] ?? "";
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const authorizedByCron = Boolean(cronSecret.length >= 16 && bearer && secretsEqual(bearer, cronSecret));

  let actorUserId: string | null = null;
  if (!authorizedByCron) {
    const guard = await requireSuperAdminApi(req);
    if (guard.denied) return guard.denied;
    actorUserId = guard.admin.session.uid;
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json(
      { error: "CONTROL_DB_UNAVAILABLE", message: "Control plane database is not configured" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const sendEmailParam = req.nextUrl.searchParams.get("sendEmail");
    const sendBoardEmail = sendEmailParam !== "false";
    const result = await runCloudPaperclipHeartbeat({
      sql,
      trigger: authorizedByCron ? "cron" : "manual",
      actorUserId,
      sendBoardEmail
    });
    return NextResponse.json(result, {
      status: result.ok ? 200 : 423,
      headers: { "Cache-Control": "no-store" }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Paperclip cloud heartbeat failed";
    return NextResponse.json(
      { error: "PAPERCLIP_HEARTBEAT_FAILED", message },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
