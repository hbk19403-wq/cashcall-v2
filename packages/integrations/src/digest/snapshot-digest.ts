/**
 * CashCall v2.0 — Phase 5 Dual-Vertical Snapshot-Only Digest Formatter,
 * Role-Based Redaction Engine, Deep Links & Idempotent Dispatcher.
 *
 * Engineering Rules enforced:
 *   - Built EXCLUSIVELY from stored `daily_kpi_snapshots` (ZERO arithmetic or KPI
 *     computation inside message-rendering code).
 *   - With missing data (`null` snapshot or `UNSYNCED`), the digest is SKIPPED and
 *     NEVER contains an invented figure, default percentage, or sample value.
 *   - Partial snapshots are explicitly marked `[PARTIAL DATA]` and name every missing input.
 *   - `CLOSED`, `ZERO_ACTIVITY`, and `UNSYNCED` display distinctly.
 *   - Strict role-based redaction prevents payroll/owner-profit leakage to non-owner roles.
 *   - All untrusted text (property names, vendor names, mismatch text) is HTML-escaped.
 *   - Strictly idempotent per `(userId, locationId, businessDate, channel)`.
 */

import {
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import type { DayDataState } from "@cashcall/domain-accounting";
import {
  isWithinLocalSendWindow,
  resolveTargetBusinessDateForDigest
} from "./timezone-scheduler.js";

export type DigestChannel = "EMAIL" | "WHATSAPP" | "SMS";

export type DigestUserRole =
  | "OWNER"
  | "CPA_ADVISOR"
  | "CPA_READONLY"
  | "LENDER_VIEWER"
  | "MULTI_UNIT_DIRECTOR"
  | "GM"
  | "CHEF"
  | "AP_CLERK"
  | "VIEWER";

export interface StoredHotelSnapshotForDigest {
  readonly vertical: "HOTEL";
  readonly locationId: string;
  readonly locationName: string;
  readonly businessDate: string;
  readonly dayState: DayDataState;
  readonly missingInputs: readonly string[];
  readonly availableRooms: number | null;
  readonly occupiedRooms: number | null;
  readonly occupancyBps: number | null;
  readonly adrMillicents: bigint | null;
  readonly revparMillicents: bigint | null;
  readonly cporMillicents: bigint | null;
  readonly netRevparOperatingMillicents: bigint | null;
  readonly netRevparPostOtaMillicents: bigint | null;
}

export interface StoredRestaurantSnapshotForDigest {
  readonly vertical: "RESTAURANT";
  readonly locationId: string;
  readonly locationName: string;
  readonly businessDate: string;
  readonly dayState: DayDataState;
  readonly missingInputs: readonly string[];
  readonly trueNetSalesMillicents: bigint | null;
  readonly foodCostBps: number | null;
  readonly laborCostBps: number | null;
  readonly primeCostBps: number | null;
  readonly burdenedLaborMillicents: bigint | null;
  readonly operatingProfitMillicents: bigint | null;
  readonly operatingMarginBps: number | null;
}

export type StoredSnapshotForDigest =
  | StoredHotelSnapshotForDigest
  | StoredRestaurantSnapshotForDigest;

export interface DigestTopMismatch {
  readonly provider: string;
  readonly classification: string;
  readonly referenceId: string;
  readonly varianceMillicents: bigint;
  readonly summaryText: string;
}

export interface DigestTopSpike {
  readonly category: "UTILITY_SPIKE" | "VENDOR_PRICE_SPIKE" | "LABOR_OT_DRIFT";
  readonly label: string;
  readonly varianceBps: number | null;
  readonly impactMillicents: bigint | null;
  readonly summaryText: string;
}

export interface RenderedDualVerticalDigest {
  readonly shouldSend: boolean;
  readonly skipReason: string | null;
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly locationId: string;
  readonly businessDate: string;
  readonly dayState: DayDataState;
  readonly missingInputs: readonly string[];
  readonly redactedFields: readonly string[];
  readonly deepLinkUrl: string;
  readonly reconciliationDeepLinkUrl: string;
  readonly subject: string;
  readonly plainText: string;
  readonly htmlEmail: string;
}

/**
 * Escapes all untrusted data strings (vendor names, property names, mismatch descriptions)
 * before interpolation into HTML email markup.
 */
export function escapeDigestHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Role-based redaction policy.
 * Ensures operational staff (`CHEF`, `AP_CLERK`, `VIEWER`, `GM`) never see restricted
 * owner earnings, payroll dollar totals, or bank/OTA net figures outside their role.
 */
export function getRedactedFieldsForRole(
  role: DigestUserRole
): readonly string[] {
  switch (role) {
    case "OWNER":
    case "CPA_ADVISOR":
    case "CPA_READONLY":
    case "LENDER_VIEWER":
    case "MULTI_UNIT_DIRECTOR":
      return [];
    case "GM":
      return ["operatingProfit", "operatingMargin", "netRevparPostOta"];
    case "AP_CLERK":
      return [
        "operatingProfit",
        "operatingMargin",
        "burdenedLaborDollars",
        "laborCostPct"
      ];
    case "CHEF":
      return [
        "operatingProfit",
        "operatingMargin",
        "burdenedLaborDollars",
        "netRevparOperating",
        "netRevparPostOta",
        "payoutMismatchDollars"
      ];
    case "VIEWER":
    default:
      return [
        "operatingProfit",
        "operatingMargin",
        "burdenedLaborDollars",
        "netRevparPostOta",
        "payoutMismatchDollars"
      ];
  }
}

export function buildVerifiedDeepLinks(params: {
  readonly baseUrl?: string;
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly locationId: string;
  readonly businessDate: string;
}): { readonly primaryUrl: string; readonly reconciliationUrl: string } {
  const rawBase = (params.baseUrl ?? "https://cashcall.io").trim().replace(/\/+$/, "");
  const safeBase = rawBase.startsWith("https://") ? rawBase : "https://cashcall.io";
  const locQ = encodeURIComponent(params.locationId);
  const dateQ = encodeURIComponent(params.businessDate);

  const primaryUrl =
    params.vertical === "HOTEL"
      ? `${safeBase}/dashboard/hotel?locationId=${locQ}&date=${dateQ}`
      : `${safeBase}/dashboard?locationId=${locQ}&date=${dateQ}`;

  const reconciliationUrl = `${safeBase}/dashboard/reconciliation?vertical=${params.vertical}&locationId=${locQ}`;

  return { primaryUrl, reconciliationUrl };
}

/**
 * Formats a dual-vertical digest strictly from a stored `daily_kpi_snapshots` row
 * plus optional stored mismatch & spike callouts.
 * Performs ZERO KPI math and NEVER invents defaults when data is missing.
 */
export function buildDualVerticalDigestFromSnapshot(params: {
  readonly snapshot: StoredSnapshotForDigest | null;
  readonly fallbackVertical: "HOTEL" | "RESTAURANT";
  readonly fallbackLocationId: string;
  readonly fallbackBusinessDate: string;
  readonly userRole: DigestUserRole;
  readonly skipWhenPartial?: boolean;
  readonly topPayoutMismatch?: DigestTopMismatch | null;
  readonly topSpike?: DigestTopSpike | null;
  readonly baseUrl?: string;
}): RenderedDualVerticalDigest {
  const redactedFields = getRedactedFieldsForRole(params.userRole);
  const isRedacted = (field: string) => redactedFields.includes(field);

  const vertical = params.snapshot?.vertical ?? params.fallbackVertical;
  const locationId = params.snapshot?.locationId ?? params.fallbackLocationId;
  const businessDate = params.snapshot?.businessDate ?? params.fallbackBusinessDate;

  const { primaryUrl, reconciliationUrl } = buildVerifiedDeepLinks({
    ...(params.baseUrl ? { baseUrl: params.baseUrl } : {}),
    vertical,
    locationId,
    businessDate
  });

  // 1. Missing or UNSYNCED snapshot -> SKIP cleanly; NEVER fabricate numbers!
  if (!params.snapshot || params.snapshot.dayState === "UNSYNCED") {
    return {
      shouldSend: false,
      skipReason: "MISSING_OR_UNSYNCED_SNAPSHOT",
      vertical,
      locationId,
      businessDate,
      dayState: "UNSYNCED",
      missingInputs: params.snapshot?.missingInputs ?? ["DAILY_SNAPSHOT"],
      redactedFields,
      deepLinkUrl: primaryUrl,
      reconciliationDeepLinkUrl: reconciliationUrl,
      subject: "",
      plainText: "",
      htmlEmail: ""
    };
  }

  // 2. Optional user preference to skip PARTIAL snapshots
  if (params.snapshot.dayState === "PARTIAL" && params.skipWhenPartial) {
    return {
      shouldSend: false,
      skipReason: "SKIPPED_PARTIAL_BY_PREFERENCE",
      vertical,
      locationId,
      businessDate,
      dayState: "PARTIAL",
      missingInputs: params.snapshot.missingInputs,
      redactedFields,
      deepLinkUrl: primaryUrl,
      reconciliationDeepLinkUrl: reconciliationUrl,
      subject: "",
      plainText: "",
      htmlEmail: ""
    };
  }

  const snap = params.snapshot;
  const stateBanner =
    snap.dayState === "PARTIAL"
      ? `[PARTIAL DATA — Missing: ${snap.missingInputs.join(", ") || "unspecified inputs"}]`
      : snap.dayState === "CLOSED"
        ? "[CLOSED DAY — No operating activity]"
        : snap.dayState === "ZERO_ACTIVITY"
          ? "[ZERO ACTIVITY — $0.00 recorded]"
          : "[VERIFIED SNAPSHOT]";

  const lines: string[] = [];
  const htmlRows: Array<{ label: string; value: string }> = [];

  if (snap.vertical === "HOTEL") {
    const occStr = formatBpsPercentOrNoData(snap.occupancyBps, { decimals: 2 });
    const adrStr = formatMillicentsToUsdOrNoData(snap.adrMillicents);
    const revparStr = formatMillicentsToUsdOrNoData(snap.revparMillicents);
    const cporStr = formatMillicentsToUsdOrNoData(snap.cporMillicents);
    const netRevparOpStr = isRedacted("netRevparOperating")
      ? "[Redacted for role]"
      : formatMillicentsToUsdOrNoData(snap.netRevparOperatingMillicents);
    const netRevparPostOtaStr = isRedacted("netRevparPostOta")
      ? "[Redacted for role]"
      : formatMillicentsToUsdOrNoData(snap.netRevparPostOtaMillicents);

    const roomsNote =
      snap.occupiedRooms !== null && snap.availableRooms !== null
        ? ` (${snap.occupiedRooms}/${snap.availableRooms} rooms)`
        : "";

    lines.push(
      `CashCall 6:00 AM Hotel Brief — ${snap.locationName} (${snap.businessDate}) ${stateBanner}`
    );
    if (snap.dayState === "CLOSED") {
      lines.push("Status: Property marked CLOSED for this night-audit date.");
    } else {
      lines.push(`Occupancy: ${occStr}${roomsNote}`);
      lines.push(`ADR: ${adrStr} · RevPAR: ${revparStr}`);
      lines.push(`CPOR: ${cporStr}`);
      if (!isRedacted("netRevparOperating")) {
        const postOtaPart =
          !isRedacted("netRevparPostOta") && snap.netRevparPostOtaMillicents !== null
            ? ` · Post-OTA Net RevPAR: ${netRevparPostOtaStr}`
            : "";
        lines.push(`Net RevPAR: ${netRevparOpStr}${postOtaPart}`);
      }
    }

    htmlRows.push(
      { label: "Occupancy %", value: `${occStr}${roomsNote}` },
      { label: "ADR", value: adrStr },
      { label: "RevPAR", value: revparStr },
      { label: "CPOR", value: cporStr },
      { label: "Net RevPAR (Operating)", value: netRevparOpStr },
      { label: "Net RevPAR (Post-OTA)", value: netRevparPostOtaStr }
    );
  } else {
    const netSalesStr = formatMillicentsToUsdOrNoData(snap.trueNetSalesMillicents);
    const foodPctStr = formatBpsPercentOrNoData(snap.foodCostBps);
    const laborPctStr = isRedacted("laborCostPct")
      ? "[Redacted for role]"
      : formatBpsPercentOrNoData(snap.laborCostBps);
    const primePctStr = formatBpsPercentOrNoData(snap.primeCostBps);
    const laborUsdStr = isRedacted("burdenedLaborDollars")
      ? "[Redacted for role]"
      : formatMillicentsToUsdOrNoData(snap.burdenedLaborMillicents);
    const profitStr = isRedacted("operatingProfit")
      ? "[Redacted for role]"
      : formatMillicentsToUsdOrNoData(snap.operatingProfitMillicents, { showPlusSign: true });
    const marginStr = isRedacted("operatingMargin")
      ? "[Redacted for role]"
      : formatBpsPercentOrNoData(snap.operatingMarginBps);

    lines.push(
      `CashCall 6:00 AM Restaurant Brief — ${snap.locationName} (${snap.businessDate}) ${stateBanner}`
    );
    if (snap.dayState === "CLOSED") {
      lines.push("Status: Store marked CLOSED for this business date.");
    } else {
      lines.push(`Net Sales: ${netSalesStr}`);
      lines.push(`Prime Cost: ${primePctStr} (Food ${foodPctStr} · Labor ${laborPctStr})`);
      if (!isRedacted("burdenedLaborDollars")) {
        lines.push(`Burdened Labor: ${laborUsdStr}`);
      }
      if (!isRedacted("operatingProfit")) {
        lines.push(`Operating Profit: ${profitStr} (${marginStr} margin)`);
      }
    }

    htmlRows.push(
      { label: "Net Sales", value: netSalesStr },
      { label: "Food Cost % (7d)", value: foodPctStr },
      { label: "Labor Cost %", value: laborPctStr },
      { label: "Prime Cost %", value: primePctStr },
      { label: "Burdened Labor", value: laborUsdStr },
      { label: "Operating Profit", value: `${profitStr} (${marginStr})` }
    );
  }

  // Optional Top Payout Mismatch Callout (respecting role redaction)
  if (params.topPayoutMismatch) {
    const m = params.topPayoutMismatch;
    if (isRedacted("payoutMismatchDollars")) {
      lines.push(`Top Payout Alert: ${m.provider} ${m.classification} (${m.referenceId}) — review in portal`);
      htmlRows.push({
        label: "Top Payout Mismatch",
        value: `${m.provider} · ${m.classification} (${m.referenceId})`
      });
    } else {
      const varStr = formatMillicentsToUsdOrNoData(m.varianceMillicents);
      lines.push(`Top Payout Mismatch: ${m.provider} ${m.classification} (${m.referenceId}) — ${varStr}`);
      htmlRows.push({
        label: "Top Payout Mismatch",
        value: `${m.provider} ${m.classification} (${m.referenceId}): ${varStr}`
      });
    }
  }

  // Optional Top Utility or Vendor Price Spike Callout
  if (params.topSpike) {
    const sp = params.topSpike;
    const pctPart = sp.varianceBps !== null ? ` (+${formatBpsPercentOrNoData(sp.varianceBps)})` : "";
    const usdPart =
      sp.impactMillicents !== null
        ? ` · ${formatMillicentsToUsdOrNoData(sp.impactMillicents)}`
        : "";
    lines.push(`Top Cost/Price Spike: ${sp.label}${pctPart}${usdPart}`);
    htmlRows.push({
      label: "Top Utility / Price Spike",
      value: `${sp.label}${pctPart}${usdPart}`
    });
  }

  if (snap.dayState === "PARTIAL" && snap.missingInputs.length > 0) {
    lines.push(
      `Missing Inputs (no estimates substituted): ${snap.missingInputs.join(", ")}`
    );
  }

  lines.push(`Open Snapshot: ${primaryUrl}`);
  if (params.topPayoutMismatch) {
    lines.push(`Review Payouts: ${reconciliationUrl}`);
  }

  const partialTag = snap.dayState === "PARTIAL" ? " [Partial]" : snap.dayState === "CLOSED" ? " [Closed]" : "";
  const subject =
    snap.vertical === "HOTEL"
      ? `CashCall 6:00 AM Hotel Brief${partialTag}: Occ ${formatBpsPercentOrNoData(snap.occupancyBps)} · RevPAR ${formatMillicentsToUsdOrNoData(snap.revparMillicents)} — ${snap.locationName}`
      : `CashCall 6:00 AM Brief${partialTag}: Prime ${formatBpsPercentOrNoData(snap.primeCostBps)} · Net Sales ${formatMillicentsToUsdOrNoData(snap.trueNetSalesMillicents)} — ${snap.locationName}`;

  const tableRowsHtml = htmlRows
    .map(
      (r) =>
        `<tr><td style="padding:8px 10px;border-bottom:1px solid #1e293b;color:#94a3b8;font-size:12px;">${escapeDigestHtml(r.label)}</td><td style="padding:8px 10px;border-bottom:1px solid #1e293b;color:#f8fafc;font-weight:700;text-align:right;font-size:13px;">${escapeDigestHtml(r.value)}</td></tr>`
    )
    .join("");

  const missingHtml =
    snap.dayState === "PARTIAL" && snap.missingInputs.length > 0
      ? `<div style="background:#451a03;border:1px solid #f59e0b;border-radius:10px;padding:12px;margin:12px 0;color:#fde68a;font-size:12.5px;">Partial snapshot — missing feeds: <strong>${escapeDigestHtml(snap.missingInputs.join(", "))}</strong>. Zero estimates or defaults substituted.</div>`
      : "";

  const htmlEmail = `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:22px;background:#0f172a;color:#f8fafc;border-radius:14px;">
  <div style="font-weight:800;font-size:17px;color:#34d399;">CashCall · 6:00 AM ${snap.vertical === "HOTEL" ? "Hotel & Motel" : "Restaurant"} Brief</div>
  <div style="font-size:11.5px;color:#a7f3d0;margin:4px 0 12px 0;">${escapeDigestHtml(stateBanner)}</div>
  <h1 style="margin:0 0 4px 0;font-size:21px;color:#ffffff;">${escapeDigestHtml(snap.locationName)}</h1>
  <div style="font-size:12.5px;color:#94a3b8;margin-bottom:14px;">Business Date: ${escapeDigestHtml(snap.businessDate)} · Role View: ${escapeDigestHtml(params.userRole)}</div>
  ${missingHtml}
  <table style="width:100%;border-collapse:collapse;background:#111827;border-radius:10px;overflow:hidden;margin-bottom:16px;">
    ${tableRowsHtml}
  </table>
  <div style="margin-top:16px;">
    <a href="${escapeDigestHtml(primaryUrl)}" style="display:inline-block;background:#10b981;color:#022c22;font-weight:800;padding:11px 18px;border-radius:10px;text-decoration:none;margin-right:8px;">Open Live Snapshot →</a>
    ${params.topPayoutMismatch ? `<a href="${escapeDigestHtml(reconciliationUrl)}" style="display:inline-block;background:#1e293b;color:#f8fafc;font-weight:700;padding:11px 16px;border-radius:10px;text-decoration:none;border:1px solid #334155;">Review Mismatches</a>` : ""}
  </div>
</div>`.trim();

  return {
    shouldSend: true,
    skipReason: null,
    vertical,
    locationId,
    businessDate,
    dayState: snap.dayState,
    missingInputs: snap.missingInputs,
    redactedFields,
    deepLinkUrl: primaryUrl,
    reconciliationDeepLinkUrl: reconciliationUrl,
    subject,
    plainText: lines.join("\n"),
    htmlEmail
  };
}

export interface DigestRecipientTarget {
  readonly userId: string;
  readonly userRole: DigestUserRole;
  readonly locationId: string;
  readonly locationName: string;
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly locationTimezone: string;
  readonly businessDayCutoffLocal?: string;
  readonly nightAuditLocalTime?: string;
  readonly dailyBriefLocalTime: string; // HH:MM or HH:MM:SS
  readonly skipWhenPartial: boolean;
  readonly channels: readonly {
    readonly channel: DigestChannel;
    readonly recipientAddress: string;
  }[];
}

export interface DigestDispatchStore {
  loadSnapshot(locationId: string, businessDate: string): Promise<StoredSnapshotForDigest | null>;
  loadTopMismatch(locationId: string, businessDate: string): Promise<DigestTopMismatch | null>;
  loadTopSpike(locationId: string, businessDate: string): Promise<DigestTopSpike | null>;
  /**
   * Atomically claims the idempotency slot `(userId, locationId, businessDate, channel)`.
   * Returns `false` if a row already exists so duplicate sends are impossible.
   */
  claimIdempotencySlot(entry: {
    readonly userId: string;
    readonly userRole: DigestUserRole;
    readonly locationId: string;
    readonly vertical: "HOTEL" | "RESTAURANT";
    readonly businessDate: string;
    readonly channel: DigestChannel;
    readonly dayState: DayDataState;
    readonly recipientAddress: string;
    readonly localSendTime: string;
    readonly locationTimezone: string;
    readonly deepLinkUrl: string;
    readonly redactedFields: readonly string[];
  }): Promise<{ readonly claimed: boolean; readonly dispatchId?: string }>;
  markDispatchOutcome(params: {
    readonly dispatchId: string;
    readonly status: "SENT" | "FAILED";
    readonly providerMessageId?: string | null;
  }): Promise<void>;
}

export interface DigestTransport {
  send(params: {
    readonly channel: DigestChannel;
    readonly recipientAddress: string;
    readonly subject: string;
    readonly plainText: string;
    readonly htmlEmail: string;
  }): Promise<{ readonly sent: boolean; readonly providerMessageId?: string | null; readonly reason?: string }>;
}

export interface DigestDispatchSummary {
  readonly evaluatedTargets: number;
  readonly sentCount: number;
  readonly duplicateSkippedCount: number;
  readonly outsideWindowCount: number;
  readonly missingDataSkippedCount: number;
  readonly failedCount: number;
}

/**
 * Pure, testable, strictly idempotent Dual-Vertical Digest Dispatcher.
 * Evaluates each `(user, location)` in its own IANA timezone, builds the digest
 * strictly from stored snapshots, applies role redaction, claims the per-(user,
 * location, businessDate, channel) idempotency key, and delivers via transport.
 */
export async function dispatchDualVerticalDigests(params: {
  readonly utcInstantMs: number;
  readonly targets: readonly DigestRecipientTarget[];
  readonly store: DigestDispatchStore;
  readonly transport: DigestTransport;
  readonly windowMinutes?: number;
  readonly ignoreSendWindow?: boolean;
  readonly baseUrl?: string;
}): Promise<DigestDispatchSummary> {
  let sentCount = 0;
  let duplicateSkippedCount = 0;
  let outsideWindowCount = 0;
  let missingDataSkippedCount = 0;
  let failedCount = 0;

  for (const target of params.targets) {
    if (!params.ignoreSendWindow) {
      const win = isWithinLocalSendWindow({
        utcInstantMs: params.utcInstantMs,
        timeZone: target.locationTimezone,
        sendTimeLocal: target.dailyBriefLocalTime,
        ...(params.windowMinutes !== undefined ? { windowMinutes: params.windowMinutes } : {})
      });
      if (!win.due) {
        outsideWindowCount++;
        continue;
      }
    }

    const businessDate = resolveTargetBusinessDateForDigest({
      utcInstantMs: params.utcInstantMs,
      timeZone: target.locationTimezone,
      vertical: target.vertical,
      ...(target.businessDayCutoffLocal
        ? { businessDayCutoffLocal: target.businessDayCutoffLocal }
        : {}),
      ...(target.nightAuditLocalTime
        ? { nightAuditLocalTime: target.nightAuditLocalTime }
        : {})
    });

    const snapshot = await params.store.loadSnapshot(target.locationId, businessDate);
    const topPayoutMismatch = snapshot
      ? await params.store.loadTopMismatch(target.locationId, businessDate)
      : null;
    const topSpike = snapshot
      ? await params.store.loadTopSpike(target.locationId, businessDate)
      : null;

    const rendered = buildDualVerticalDigestFromSnapshot({
      snapshot,
      fallbackVertical: target.vertical,
      fallbackLocationId: target.locationId,
      fallbackBusinessDate: businessDate,
      userRole: target.userRole,
      skipWhenPartial: target.skipWhenPartial,
      topPayoutMismatch,
      topSpike,
      ...(params.baseUrl ? { baseUrl: params.baseUrl } : {})
    });

    if (!rendered.shouldSend) {
      missingDataSkippedCount++;
      continue;
    }

    for (const ch of target.channels) {
      const claim = await params.store.claimIdempotencySlot({
        userId: target.userId,
        userRole: target.userRole,
        locationId: target.locationId,
        vertical: target.vertical,
        businessDate,
        channel: ch.channel,
        dayState: rendered.dayState,
        recipientAddress: ch.recipientAddress,
        localSendTime: target.dailyBriefLocalTime,
        locationTimezone: target.locationTimezone,
        deepLinkUrl: rendered.deepLinkUrl,
        redactedFields: rendered.redactedFields
      });

      if (!claim.claimed || !claim.dispatchId) {
        duplicateSkippedCount++;
        continue;
      }

      const result = await params.transport.send({
        channel: ch.channel,
        recipientAddress: ch.recipientAddress,
        subject: rendered.subject,
        plainText: rendered.plainText,
        htmlEmail: rendered.htmlEmail
      });

      await params.store.markDispatchOutcome({
        dispatchId: claim.dispatchId,
        status: result.sent ? "SENT" : "FAILED",
        providerMessageId: result.providerMessageId ?? null
      });

      if (result.sent) sentCount++;
      else failedCount++;
    }
  }

  return {
    evaluatedTargets: params.targets.length,
    sentCount,
    duplicateSkippedCount,
    outsideWindowCount,
    missingDataSkippedCount,
    failedCount
  };
}
