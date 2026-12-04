import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import {
  clientIp,
  getControlDb,
  getSessionSecret,
  getVerifiedSession,
  writeAuditEvent
} from "../../../../lib/server-auth";
import { SRS_SAD_DOC_ID, verifyInvestorDocToken } from "../../../../lib/investor-doc-token";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PDF_FILENAME = "CashCall_SRS_SAD_v1.0_PROD.pdf";

async function resolvePdfPath(): Promise<string | null> {
  const candidates = [
    path.join(process.cwd(), "private-docs", PDF_FILENAME),
    path.join(process.cwd(), "apps", "web", "private-docs", PDF_FILENAME)
  ];
  for (const p of candidates) {
    try {
      await fs.access(p);
      return p;
    } catch {
      /* try next */
    }
  }
  return null;
}

async function authorizeDownload(req: NextRequest): Promise<
  | { authorized: true; mode: "session"; actorEmail: string; actorUserId: string; firm: string }
  | { authorized: true; mode: "token"; actorEmail: string; actorUserId: null; firm: string }
  | { authorized: false }
> {
  // Path A: Signed-in Control Plane session gets instant access
  const session = await getVerifiedSession(req.headers.get("cookie"));
  if (session) {
    return {
      authorized: true,
      mode: "session",
      actorEmail: session.email,
      actorUserId: session.uid,
      firm: session.tenantSlug
    };
  }

  // Path B: Short-lived HMAC-SHA256 signed download token issued by POST /api/investors/srs-access
  const token = req.nextUrl.searchParams.get("token");
  const claims = verifyInvestorDocToken(token, SRS_SAD_DOC_ID, getSessionSecret());
  if (claims) {
    return {
      authorized: true,
      mode: "token",
      actorEmail: claims.email,
      actorUserId: null,
      firm: claims.firm
    };
  }

  return { authorized: false };
}

function unauthorizedResponse(): NextResponse {
  return NextResponse.json(
    {
      error: "ACCESS_GATE_REQUIRED",
      message: "Complete the confidentiality acknowledgment on /investors or sign in to download CC-ARCH-SRS-001."
    },
    {
      status: 401,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "X-Robots-Tag": "noindex, nofollow, noarchive"
      }
    }
  );
}

/**
 * HEAD /api/investors/srs-pdf
 * Lets the /investors client check whether the caller already holds a valid session for 1-click download.
 */
export async function HEAD(req: NextRequest): Promise<NextResponse> {
  const auth = await authorizeDownload(req);
  if (!auth.authorized) {
    return new NextResponse(null, {
      status: 401,
      headers: { "Cache-Control": "private, no-store, max-age=0" }
    });
  }
  const pdfPath = await resolvePdfPath();
  if (!pdfPath) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const stat = await fs.stat(pdfPath);
  return new NextResponse(null, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(stat.size),
      "Cache-Control": "private, no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Document-Id": "CC-ARCH-SRS-001"
    }
  });
}

/**
 * GET /api/investors/srs-pdf
 * Serves the gated 32-page CashCall SRS / SAD v1.0-PROD executive architecture PDF.
 * Fails closed (HTTP 401) unless caller presents either a valid signed-in session or
 * an unexpired HMAC-SHA256 token from POST /api/investors/srs-access.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await authorizeDownload(req);
  if (!auth.authorized) {
    return unauthorizedResponse();
  }

  const pdfPath = await resolvePdfPath();
  if (!pdfPath) {
    return NextResponse.json(
      { error: "DOCUMENT_NOT_FOUND", message: "Specification PDF is not bundled in this build." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const bytes = await fs.readFile(pdfPath);
  const inline = req.nextUrl.searchParams.get("view") === "1";

  const sql = getControlDb();
  if (sql) {
    await writeAuditEvent(sql, {
      eventType: "INVESTOR_SRS_PDF_DOWNLOADED",
      severity: "INFO",
      actorUserId: auth.actorUserId,
      ip: clientIp(req.headers),
      metadata: {
        docId: SRS_SAD_DOC_ID,
        mode: auth.mode,
        email: auth.actorEmail,
        firm: auth.firm,
        disposition: inline ? "inline" : "attachment"
      }
    });
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${PDF_FILENAME}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Document-Id": "CC-ARCH-SRS-001"
    }
  });
}
