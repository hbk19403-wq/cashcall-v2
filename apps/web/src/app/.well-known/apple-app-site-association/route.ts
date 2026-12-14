import { NextResponse } from "next/server";

const APPLE_TEAM_ID_RE = /^[A-Z0-9]{10}$/;

/**
 * iOS Universal Links & WebCredentials association file.
 * Served via App Router Route Handler so Vercel CDN always emits
 * `Content-Type: application/json; charset=utf-8` instead of
 * `application/octet-stream` for an extensionless file in `public/`.
 *
 * Set `APPLE_TEAM_ID` (10-char Apple Developer Team ID) in Vercel Environment Variables.
 */
export function GET(): NextResponse {
  const rawTeamId = (process.env["APPLE_TEAM_ID"] ?? "").trim().toUpperCase();
  const configured = APPLE_TEAM_ID_RE.test(rawTeamId);
  const appIds = configured ? [`${rawTeamId}.io.cashcall.app`] : [];

  const payload = {
    applinks: {
      details: [
        {
          appIDs: appIds,
          components: [
            { "/": "/dashboard", comment: "Dual-vertical daily command center" },
            { "/": "/dashboard/hotel*", comment: "Hotel night-audit, CPOR & Net RevPAR" },
            { "/": "/dashboard/reconciliation*", comment: "OTA virtual card & 3PD payout reconciliation" },
            { "/": "/dashboard/price-guard*", comment: "Price creep, pack-size shrink & utility spike alerts" },
            { "/": "/dashboard/cpa*", comment: "Read-only CPA & Lender P&L portal" },
            { "/": "/dashboard/tax-docs*", comment: "Sales & occupancy tax filing exports" },
            { "/": "/dashboard/*", comment: "Daily P&L & multi-unit snapshot" },
            { "/": "/invoices/*", comment: "OCR line-item review sheet" },
            { "/": "/dispute/*", comment: "Vendor price dispute drill-down" },
            { "/": "/labor*", comment: "Kitchen labor & housekeeping pulse drill-down" },
            { "/": "/sandbox", comment: "1-tap mobile guest sandbox (sample fixture)" },
            { "/": "/audit-free", comment: "Free invoice overcharge audit" },
            { "/": "/api/*", exclude: true },
            { "/": "/investors*", exclude: true },
            { "/": "/admin*", exclude: true }
          ]
        }
      ]
    },
    webcredentials: {
      apps: appIds
    }
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "X-CashCall-UniversalLinks-Status": configured ? "configured" : "unconfigured"
    }
  });
}
