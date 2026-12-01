/**
 * CashCall v2 — Production Stripe Webhook Signature Verifier (HMAC-SHA256) (AUD-027)
 * Verifies Stripe-Signature (`t=...,v1=...`) with timingSafeEqual and replay window check.
 */

import crypto from "node:crypto";

export function signStripeWebhookPayload(
  rawBody: string,
  webhookSecret: string,
  timestampSec = Math.floor(Date.now() / 1000)
): string {
  const sig = crypto
    .createHmac("sha256", webhookSecret)
    .update(`${timestampSec}.${rawBody}`, "utf8")
    .digest("hex");
  return `t=${timestampSec},v1=${sig}`;
}

export function verifyStripeWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string;
  webhookSecret: string;
  toleranceSeconds?: number;
  nowSec?: number;
}): boolean {
  const tolerance = params.toleranceSeconds ?? 300;
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const parts = new Map<string, string>();
  for (const segment of params.signatureHeader.split(",")) {
    const eq = segment.indexOf("=");
    if (eq > 0) {
      parts.set(segment.slice(0, eq).trim(), segment.slice(eq + 1).trim());
    }
  }
  const tRaw = parts.get("t");
  const v1 = parts.get("v1");
  if (!tRaw || !v1) return false;
  const ts = Number(tRaw);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > tolerance) return false;

  const expected = crypto
    .createHmac("sha256", params.webhookSecret)
    .update(`${ts}.${params.rawBody}`, "utf8")
    .digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(v1, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}
