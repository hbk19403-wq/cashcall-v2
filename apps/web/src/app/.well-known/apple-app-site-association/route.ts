import { NextResponse } from "next/server";

/**
 * iOS Universal Links & WebCredentials association file.
 * Served via App Router Route Handler so Vercel CDN always emits
 * `Content-Type: application/json; charset=utf-8` instead of
 * `application/octet-stream` for an extensionless file in `public/`.
 *
 * Set `APPLE_TEAM_ID` in Vercel Environment Variables (or replace the fallback
 * `TEAMIDPLACEHOLDER`) before App Store submission.
 */
export function GET(): NextResponse {
  const teamId = process.env.APPLE_TEAM_ID?.trim() || "TEAMIDPLACEHOLDER";
  const appId = `${teamId}.io.cashcall.app`;

  const payload = {
    applinks: {
      details: [
        {
          appIDs: [appId],
          components: [
            { "/": "/dashboard*", comment: "Daily P&L & multi-unit snapshot" },
            { "/": "/invoices/*", comment: "OCR line-item review sheet" },
            { "/": "/dispute/*", comment: "1-tap WhatsApp vendor dispute" },
            { "/": "/labor*", comment: "Shift overtime pulse drill-down" },
            { "/": "/sandbox", comment: "1-tap mobile guest sandbox" },
            { "/": "/audit-free", comment: "Free invoice overcharge audit" },
            { "/": "/api/*", exclude: true },
            { "/": "/investors*", exclude: true },
            { "/": "/admin*", exclude: true }
          ]
        }
      ]
    },
    webcredentials: {
      apps: [appId]
    }
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600"
    }
  });
}
