import { NextResponse } from "next/server";

const SHA256_COLON_RE = /^([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}$/;

/**
 * Android Digital Asset Links (`/.well-known/assetlinks.json`) for verified App Links
 * on Android API 26–35 (`io.cashcall.app`).
 *
 * Reads comma-separated SHA-256 signing certificate fingerprints from
 * `ANDROID_SHA256_CERT_FINGERPRINTS` (Google Play App Signing + Upload key).
 * Never emits placeholder all-zero fingerprints in production responses: if unset,
 * returns an empty `sha256_cert_fingerprints` array with diagnostic header
 * `X-CashCall-AppLinks-Status: unconfigured`.
 */
export function GET(): NextResponse {
  const raw = process.env["ANDROID_SHA256_CERT_FINGERPRINTS"] ?? "";
  const fingerprints = raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter((fp) => SHA256_COLON_RE.test(fp) && !/^00(:00){31}$/.test(fp));

  const payload = [
    {
      relation: [
        "delegate_permission/common.handle_all_urls",
        "delegate_permission/common.get_login_creds"
      ],
      target: {
        namespace: "android_app",
        package_name: "io.cashcall.app",
        sha256_cert_fingerprints: fingerprints
      }
    }
  ];

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "X-CashCall-AppLinks-Status": fingerprints.length > 0 ? "configured" : "unconfigured"
    }
  });
}
