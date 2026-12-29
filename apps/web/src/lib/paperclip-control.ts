/**
 * CashCall.io — Paperclip AI Governance, Cryptographic Webhook Verification & Board Brief Engine
 *
 * Pure, unit-tested server logic enforcing:
 *   1. Fail-closed HMAC-SHA256 webhook verification (x-paperclip-signature + ±5m timestamp replay guard).
 *   2. Integer-cent budget ceilings ($300/mo hard cap pre-$5K MRR, per-agent monthly caps).
 *   3. Emergency STOP kill switch (423 Locked immediately across all agent heartbeats).
 *   4. Wave gating (only ACTIVE agents may run heartbeats; PAUSED agents fail closed with 403).
 *   5. Honest Daily 7:00 AM ET Board Brief computed strictly from real Neon Control Plane counts.
 */

import crypto from "node:crypto";
import { MIN_SECRET_LENGTH, timingSafeEqualBytes } from "./auth-core";
import type { PaperclipAgentStatus } from "./paperclip-seed";

export const PAPERCLIP_WEBHOOK_MAX_SKEW_SECONDS = 300; // 5 minutes replay window
export const PAPERCLIP_DEFAULT_CAP_CENTS = 30_000; // $300.00/mo hard cap until $5,000 MRR
export const PAPERCLIP_WAVE2_UNLOCK_MRR_CENTS = 500_000; // $5,000.00 MRR
export const PAPERCLIP_WAVE3_UNLOCK_MRR_CENTS = 1_000_000; // $10,000.00 MRR
export const PAPERCLIP_KISHORE_TARGET_MRR_CENTS = 416_700; // $50,000 ARR (~$4,167/mo)
export const PAPERCLIP_90DAY_TARGET_MRR_CENTS = 1_500_000; // $15,000.00 MRR (100 locations)

export interface WebhookVerifyInput {
  readonly rawBody: string;
  readonly signatureHeader: string | null;
  readonly timestampHeader: string | null;
  readonly secret: string | undefined;
  readonly nowMs?: number;
}

export type WebhookVerifyResult =
  | { readonly ok: true; readonly timestampSeconds: number }
  | { readonly ok: false; readonly status: 401 | 503; readonly error: string; readonly message: string };

/** Computes the canonical Paperclip HMAC-SHA256 hex digest over `${timestamp}.${rawBody}`. */
export function computePaperclipSignature(rawBody: string, timestampSeconds: number, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`, "utf8")
    .digest("hex");
}

/** Fail-closed verification of incoming Paperclip HTTP adapter webhook requests. */
export function verifyPaperclipWebhookSignature(input: WebhookVerifyInput): WebhookVerifyResult {
  const secret = input.secret?.trim() ?? "";
  if (secret.length < MIN_SECRET_LENGTH) {
    return {
      ok: false,
      status: 503,
      error: "PAPERCLIP_WEBHOOK_NOT_CONFIGURED",
      message: "PAPERCLIP_WEBHOOK_SECRET is not configured on this server"
    };
  }

  const tsRaw = input.timestampHeader?.trim() ?? "";
  if (!/^\d{9,12}$/.test(tsRaw)) {
    return {
      ok: false,
      status: 401,
      error: "INVALID_TIMESTAMP",
      message: "Missing or malformed x-paperclip-timestamp header"
    };
  }

  const timestampSeconds = Number(tsRaw);
  const nowSeconds = Math.floor((input.nowMs ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > PAPERCLIP_WEBHOOK_MAX_SKEW_SECONDS) {
    return {
      ok: false,
      status: 401,
      error: "STALE_TIMESTAMP",
      message: "Webhook timestamp outside allowed 5-minute replay window"
    };
  }

  const sigRaw = (input.signatureHeader?.trim() ?? "").replace(/^sha256=/i, "");
  if (!/^[a-f0-9]{64}$/i.test(sigRaw)) {
    return {
      ok: false,
      status: 401,
      error: "INVALID_SIGNATURE_FORMAT",
      message: "Missing or malformed x-paperclip-signature header"
    };
  }

  const expectedHex = computePaperclipSignature(input.rawBody, timestampSeconds, secret);
  const actualBuf = Buffer.from(sigRaw.toLowerCase(), "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (!timingSafeEqualBytes(actualBuf, expectedBuf)) {
    return {
      ok: false,
      status: 401,
      error: "INVALID_SIGNATURE",
      message: "Paperclip HMAC signature verification failed"
    };
  }

  return { ok: true, timestampSeconds };
}

export interface HeartbeatGuardInput {
  readonly emergencyStop: boolean;
  readonly hardMonthlyCapCents: number;
  readonly totalMonthSpendCents: number;
  readonly agentStatus: PaperclipAgentStatus;
  readonly agentBudgetCents: number;
  readonly agentSpendCents: number;
  readonly requestedCostCents: number;
}

export type HeartbeatGuardResult =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly status: 402 | 403 | 423;
      readonly runStatus: "BLOCKED_STOP" | "BLOCKED_PAUSED" | "BLOCKED_BUDGET";
      readonly error: string;
      readonly message: string;
    };

/** Pure integer-cent governance check executed on every Paperclip agent heartbeat. */
export function evaluatePaperclipHeartbeatGuard(input: HeartbeatGuardInput): HeartbeatGuardResult {
  if (input.emergencyStop) {
    return {
      allowed: false,
      status: 423,
      runStatus: "BLOCKED_STOP",
      error: "EMERGENCY_STOP_ACTIVE",
      message: "Board Emergency STOP is engaged — all Paperclip agent runs are halted"
    };
  }

  if (input.agentStatus !== "ACTIVE") {
    return {
      allowed: false,
      status: 403,
      runStatus: "BLOCKED_PAUSED",
      error: "AGENT_NOT_ACTIVE",
      message: `Agent is ${input.agentStatus} and requires Board hiring/activation approval`
    };
  }

  const cost = Math.max(0, Math.trunc(input.requestedCostCents));
  if (input.agentSpendCents + cost > input.agentBudgetCents) {
    return {
      allowed: false,
      status: 402,
      runStatus: "BLOCKED_BUDGET",
      error: "AGENT_BUDGET_EXCEEDED",
      message: `Run cost (${formatCentsUsd(cost)}) exceeds agent monthly budget cap (${formatCentsUsd(input.agentBudgetCents)})`
    };
  }

  if (input.totalMonthSpendCents + cost > input.hardMonthlyCapCents) {
    return {
      allowed: false,
      status: 402,
      runStatus: "BLOCKED_BUDGET",
      error: "COMPANY_MONTHLY_CAP_EXCEEDED",
      message: `Run cost (${formatCentsUsd(cost)}) exceeds Board monthly company cap (${formatCentsUsd(input.hardMonthlyCapCents)})`
    };
  }

  return { allowed: true };
}

/** Integer cents formatter (`14900` -> `$149.00`). Zero floating-point math. */
export function formatCentsUsd(cents: number): string {
  const safe = Math.trunc(Number.isFinite(cents) ? cents : 0);
  const neg = safe < 0;
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${neg ? "-" : ""}$${dollars.toLocaleString("en-US")}.${String(rem).padStart(2, "0")}`;
}

export interface BoardBriefSourceData {
  readonly generatedAtIso: string;
  readonly payingLocations: number;
  readonly activeMrrCents: number;
  readonly activeTrialLocations: number;
  readonly pendingTrialRequests: number;
  readonly plgAuditLeadsCount: number;
  readonly crmRepliedOrPilotCount: number;
  readonly pastDueLocations: number;
  readonly activeAgentCount: number;
  readonly totalAgentSpendCents: number;
  readonly hardMonthlyCapCents: number;
  readonly emergencyStop: boolean;
  readonly pendingApprovals: ReadonlyArray<{
    readonly id: string;
    readonly category: string;
    readonly title: string;
    readonly estimatedCostCents: number;
  }>;
  readonly productBlockers: readonly string[];
}

export interface DailyBoardBrief {
  readonly generatedAtIso: string;
  readonly headline: string;
  readonly northStar: {
    readonly payingLocations: number;
    readonly target90DayLocations: number;
    readonly activeMrrCents: number;
    readonly activeMrrFormatted: string;
    readonly target90DayMrrFormatted: string;
    readonly gapTo50kArrCents: number;
    readonly gapTo50kArrFormatted: string;
    readonly wave2UnlockReady: boolean;
    readonly wave3UnlockReady: boolean;
  };
  readonly funnel: {
    readonly activeTrialLocations: number;
    readonly pendingTrialRequests: number;
    readonly plgAuditLeadsCount: number;
    readonly crmRepliedOrPilotCount: number;
    readonly pastDueLocations: number;
  };
  readonly burn: {
    readonly activeAgentCount: number;
    readonly totalAgentSpendCents: number;
    readonly totalAgentSpendFormatted: string;
    readonly hardMonthlyCapCents: number;
    readonly hardMonthlyCapFormatted: string;
    readonly remainingCapCents: number;
    readonly remainingCapFormatted: string;
    readonly emergencyStop: boolean;
  };
  readonly productBlockers: readonly string[];
  readonly topBoardDecisions: ReadonlyArray<{
    readonly id: string;
    readonly category: string;
    readonly title: string;
    readonly costImpactFormatted: string;
  }>;
}

/** Pure Daily 7:00 AM ET Board Brief builder from real DB counts (zero invented numbers). */
export function buildDailyBoardBrief(src: BoardBriefSourceData): DailyBoardBrief {
  const remainingCapCents = Math.max(0, src.hardMonthlyCapCents - src.totalAgentSpendCents);
  const gapTo50kArrCents = Math.max(0, PAPERCLIP_KISHORE_TARGET_MRR_CENTS - src.activeMrrCents);
  const wave2UnlockReady = src.activeMrrCents >= PAPERCLIP_WAVE2_UNLOCK_MRR_CENTS;
  const wave3UnlockReady = src.activeMrrCents >= PAPERCLIP_WAVE3_UNLOCK_MRR_CENTS;

  const headline = src.emergencyStop
    ? "EMERGENCY STOP ACTIVE — All Paperclip AI agents halted by Board"
    : `${src.payingLocations}/100 Paying Locations · ${formatCentsUsd(src.activeMrrCents)} MRR · ${src.pendingApprovals.length} Board Decision${src.pendingApprovals.length === 1 ? "" : "s"} Waiting`;

  return {
    generatedAtIso: src.generatedAtIso,
    headline,
    northStar: {
      payingLocations: src.payingLocations,
      target90DayLocations: 100,
      activeMrrCents: src.activeMrrCents,
      activeMrrFormatted: formatCentsUsd(src.activeMrrCents),
      target90DayMrrFormatted: formatCentsUsd(PAPERCLIP_90DAY_TARGET_MRR_CENTS),
      gapTo50kArrCents,
      gapTo50kArrFormatted: formatCentsUsd(gapTo50kArrCents),
      wave2UnlockReady,
      wave3UnlockReady
    },
    funnel: {
      activeTrialLocations: src.activeTrialLocations,
      pendingTrialRequests: src.pendingTrialRequests,
      plgAuditLeadsCount: src.plgAuditLeadsCount,
      crmRepliedOrPilotCount: src.crmRepliedOrPilotCount,
      pastDueLocations: src.pastDueLocations
    },
    burn: {
      activeAgentCount: src.activeAgentCount,
      totalAgentSpendCents: src.totalAgentSpendCents,
      totalAgentSpendFormatted: formatCentsUsd(src.totalAgentSpendCents),
      hardMonthlyCapCents: src.hardMonthlyCapCents,
      hardMonthlyCapFormatted: formatCentsUsd(src.hardMonthlyCapCents),
      remainingCapCents,
      remainingCapFormatted: formatCentsUsd(remainingCapCents),
      emergencyStop: src.emergencyStop
    },
    productBlockers: src.productBlockers,
    topBoardDecisions: src.pendingApprovals.slice(0, 3).map((item) => ({
      id: item.id,
      category: item.category,
      title: item.title,
      costImpactFormatted: item.estimatedCostCents > 0 ? formatCentsUsd(item.estimatedCostCents) : "$0.00"
    }))
  };
}
