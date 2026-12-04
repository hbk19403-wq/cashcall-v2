/**
 * Short-lived, domain-separated HMAC-SHA256 tokens for gated Investor Data Room documents.
 * Uses HKDF-SHA256 derived from SESSION_SECRET so document tokens can never verify as session tokens.
 */
import crypto from "node:crypto";
import { isSecretUsable } from "./auth-core";

export const INVESTOR_DOC_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const SRS_SAD_DOC_ID = "srs-sad-v1.0-prod";

export interface InvestorDocClaims {
  readonly docId: string;
  readonly email: string;
  readonly firm: string;
  readonly exp: number; // epoch seconds
}

function deriveDocSigningKey(sessionSecret: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(sessionSecret, "utf8"),
      Buffer.from("cashcall-v2-investor-docs", "utf8"),
      Buffer.from("gated-pdf-download-v1", "utf8"),
      32
    )
  );
}

function toBase64Url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input) || input.length % 4 === 1) return null;
  const padded = input + "=".repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export function signInvestorDocToken(claims: InvestorDocClaims, sessionSecret: string): string {
  if (!isSecretUsable(sessionSecret)) {
    throw new Error("SESSION_SECRET_NOT_CONFIGURED");
  }
  const body = toBase64Url(Buffer.from(JSON.stringify(claims), "utf8"));
  const sig = crypto
    .createHmac("sha256", deriveDocSigningKey(sessionSecret))
    .update(`docv1.${body}`, "utf8")
    .digest();
  return `docv1.${body}.${toBase64Url(sig)}`;
}

export function verifyInvestorDocToken(
  token: string | null | undefined,
  expectedDocId: string,
  sessionSecret: string | null | undefined,
  nowEpochSeconds: number = Math.floor(Date.now() / 1000)
): InvestorDocClaims | null {
  if (!token || !isSecretUsable(sessionSecret)) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "docv1") return null;
  const body = parts[1];
  const sigPart = parts[2];
  if (!body || !sigPart) return null;

  const providedSig = fromBase64Url(sigPart);
  if (!providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", deriveDocSigningKey(sessionSecret))
    .update(`docv1.${body}`, "utf8")
    .digest();

  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return null;
  }

  const payloadBuf = fromBase64Url(body);
  if (!payloadBuf) return null;

  try {
    const parsed = JSON.parse(payloadBuf.toString("utf8")) as Partial<InvestorDocClaims>;
    if (
      typeof parsed.docId !== "string" ||
      parsed.docId !== expectedDocId ||
      typeof parsed.email !== "string" ||
      !parsed.email.includes("@") ||
      typeof parsed.firm !== "string" ||
      parsed.firm.length < 1 ||
      typeof parsed.exp !== "number" ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= nowEpochSeconds
    ) {
      return null;
    }
    return {
      docId: parsed.docId,
      email: parsed.email,
      firm: parsed.firm,
      exp: parsed.exp
    };
  } catch {
    return null;
  }
}
