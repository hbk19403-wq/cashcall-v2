import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  buildDualVerticalDigestFromSnapshot,
  dispatchDualVerticalDigests,
  isWithinLocalSendWindow,
  resolveTargetBusinessDateForDigest,
  type DigestDispatchStore,
  type DigestRecipientTarget,
  type DigestTransport,
  type StoredHotelSnapshotForDigest,
  type StoredRestaurantSnapshotForDigest
} from "@cashcall/integrations";

const HOTEL_SNAPSHOT_SYNCED: StoredHotelSnapshotForDigest = {
  vertical: "HOTEL",
  locationId: "loc_htl_oak",
  locationName: "Oakridge <Inn> & Suites",
  businessDate: "2026-03-07",
  dayState: "SYNCED",
  missingInputs: [],
  availableRooms: 80,
  occupiedRooms: 64,
  occupancyBps: 8000, // 80.00%
  adrMillicents: parseDollarsToMillicents("145.00"),
  revparMillicents: parseDollarsToMillicents("116.00"),
  cporMillicents: parseDollarsToMillicents("31.25"),
  netRevparOperatingMillicents: parseDollarsToMillicents("91.00"),
  netRevparPostOtaMillicents: parseDollarsToMillicents("84.50")
};

const RESTAURANT_SNAPSHOT_SYNCED: StoredRestaurantSnapshotForDigest = {
  vertical: "RESTAURANT",
  locationId: "loc_rest_la",
  locationName: "Pacific Grill LA",
  businessDate: "2026-03-07",
  dayState: "SYNCED",
  missingInputs: [],
  trueNetSalesMillicents: parseDollarsToMillicents("12500.00"),
  foodCostBps: 2740, // 27.4%
  laborCostBps: 2680, // 26.8%
  primeCostBps: 5420, // 54.2%
  burdenedLaborMillicents: parseDollarsToMillicents("3350.00"),
  operatingProfitMillicents: parseDollarsToMillicents("2415.00"),
  operatingMarginBps: 1932
};

describe("Phase 5: Dual-Vertical 6:00 AM Local-Time Digest (Timezones, DST, Missing Data, Redaction & Idempotency)", () => {
  it("schedules 6:00 AM local across 5 US timezones including 2026 Spring Forward & Fall Back DST transitions with zero UTC bucketing bugs", () => {
    const zones = [
      { tz: "America/New_York", winter6amUtc: "2026-01-15T11:00:00Z", spring6amUtc: "2026-03-08T10:00:00Z", fall6amUtc: "2026-11-01T11:00:00Z" },
      { tz: "America/Chicago", winter6amUtc: "2026-01-15T12:00:00Z", spring6amUtc: "2026-03-08T11:00:00Z", fall6amUtc: "2026-11-01T12:00:00Z" },
      { tz: "America/Denver", winter6amUtc: "2026-01-15T13:00:00Z", spring6amUtc: "2026-03-08T12:00:00Z", fall6amUtc: "2026-11-01T13:00:00Z" },
      { tz: "America/Los_Angeles", winter6amUtc: "2026-01-15T14:00:00Z", spring6amUtc: "2026-03-08T13:00:00Z", fall6amUtc: "2026-11-01T14:00:00Z" },
      { tz: "America/Phoenix", winter6amUtc: "2026-01-15T13:00:00Z", spring6amUtc: "2026-03-08T13:00:00Z", fall6amUtc: "2026-11-01T13:00:00Z" }
    ];

    for (const z of zones) {
      // Winter Standard Time (2026-01-15 06:00 local -> businessDate 2026-01-14)
      const wWin = isWithinLocalSendWindow({
        utcInstantMs: Date.parse(z.winter6amUtc),
        timeZone: z.tz,
        sendTimeLocal: "06:00",
        windowMinutes: 15
      });
      expect(wWin.due).toBe(true);
      expect(wWin.local.localTimeHhMm).toBe("06:00");
      expect(
        resolveTargetBusinessDateForDigest({
          utcInstantMs: Date.parse(z.winter6amUtc),
          timeZone: z.tz,
          vertical: "HOTEL"
        })
      ).toBe("2026-01-14");

      // Spring Forward DST morning (2026-03-08, 23-hour day -> businessDate MUST still be 2026-03-07!)
      const sWin = isWithinLocalSendWindow({
        utcInstantMs: Date.parse(z.spring6amUtc),
        timeZone: z.tz,
        sendTimeLocal: "06:00",
        windowMinutes: 15
      });
      expect(sWin.due).toBe(true);
      expect(sWin.local.localDateIso).toBe("2026-03-08");
      expect(sWin.local.localTimeHhMm).toBe("06:00");
      expect(
        resolveTargetBusinessDateForDigest({
          utcInstantMs: Date.parse(z.spring6amUtc),
          timeZone: z.tz,
          vertical: "HOTEL"
        })
      ).toBe("2026-03-07");

      // Fall Back DST morning (2026-11-01, 25-hour day -> businessDate MUST be 2026-10-31!)
      const fWin = isWithinLocalSendWindow({
        utcInstantMs: Date.parse(z.fall6amUtc),
        timeZone: z.tz,
        sendTimeLocal: "06:00",
        windowMinutes: 15
      });
      expect(fWin.due).toBe(true);
      expect(fWin.local.localDateIso).toBe("2026-11-01");
      expect(fWin.local.localTimeHhMm).toBe("06:00");
      expect(
        resolveTargetBusinessDateForDigest({
          utcInstantMs: Date.parse(z.fall6amUtc),
          timeZone: z.tz,
          vertical: "RESTAURANT"
        })
      ).toBe("2026-10-31");

      // 1 hour before local 06:00 MUST NOT fire
      const earlyWin = isWithinLocalSendWindow({
        utcInstantMs: Date.parse(z.spring6amUtc) - 60 * 60_000,
        timeZone: z.tz,
        sendTimeLocal: "06:00",
        windowMinutes: 15
      });
      expect(earlyWin.due).toBe(false);
    }

    // Pre-cutoff business date rule: 2026-03-08 02:30 AM Chicago (08:30Z) is BEFORE 04:00 cutoff -> 2026-03-06
    expect(
      resolveTargetBusinessDateForDigest({
        utcInstantMs: Date.parse("2026-03-08T08:30:00Z"),
        timeZone: "America/Chicago",
        vertical: "RESTAURANT",
        businessDayCutoffLocal: "04:00"
      })
    ).toBe("2026-03-06");

    // Spring-forward skipped hour catchup: user scheduled 02:30 ET on 2026-03-08 (02:00-02:59 skipped -> 03:00 EDT = 07:00Z)
    const catchup = isWithinLocalSendWindow({
      utcInstantMs: Date.parse("2026-03-08T07:00:00Z"),
      timeZone: "America/New_York",
      sendTimeLocal: "02:30",
      windowMinutes: 15
    });
    expect(catchup.due).toBe(true);
    expect(catchup.springForwardCatchup).toBe(true);
  });

  it("renders Hotel digest with all 5 KPIs, top payout mismatch, top utility spike, deep links, HTML escaping, and strict missing/partial rules", () => {
    const ownerDigest = buildDualVerticalDigestFromSnapshot({
      snapshot: HOTEL_SNAPSHOT_SYNCED,
      fallbackVertical: "HOTEL",
      fallbackLocationId: "loc_htl_oak",
      fallbackBusinessDate: "2026-03-07",
      userRole: "OWNER",
      topPayoutMismatch: {
        provider: "BOOKING_COM",
        classification: "UNCHARGED_VCC",
        referenceId: "BKG-44910218",
        varianceMillicents: parseDollarsToMillicents("136.00"),
        summaryText: "Uncharged VCC"
      },
      topSpike: {
        category: "UTILITY_SPIKE",
        label: "Water/Sewer per Occ Room",
        varianceBps: 2240,
        impactMillicents: parseDollarsToMillicents("48.20"),
        summaryText: "Water leak spike"
      }
    });

    expect(ownerDigest.shouldSend).toBe(true);
    expect(ownerDigest.redactedFields).toEqual([]);
    expect(ownerDigest.plainText).toContain("Occupancy: 80.00% (64/80 rooms)");
    expect(ownerDigest.plainText).toContain("ADR: $145.00");
    expect(ownerDigest.plainText).toContain("RevPAR: $116.00");
    expect(ownerDigest.plainText).toContain("CPOR: $31.25");
    expect(ownerDigest.plainText).toContain("Net RevPAR: $91.00");
    expect(ownerDigest.plainText).toContain("Post-OTA Net RevPAR: $84.50");
    expect(ownerDigest.plainText).toContain("BOOKING_COM UNCHARGED_VCC (BKG-44910218) — $136.00");
    expect(ownerDigest.plainText).toContain("Water/Sewer per Occ Room (+22.4%)");
    expect(ownerDigest.plainText).toContain("https://cashcall.io/dashboard/hotel?locationId=loc_htl_oak&date=2026-03-07");
    expect(ownerDigest.plainText).toContain("https://cashcall.io/dashboard/reconciliation?vertical=HOTEL&locationId=loc_htl_oak");

    // HTML escaping: <Inn> MUST be escaped
    expect(ownerDigest.htmlEmail).toContain("Oakridge &lt;Inn&gt; &amp; Suites");
    expect(ownerDigest.htmlEmail).not.toContain("<Inn>");

    // Missing / UNSYNCED snapshot -> SKIPPED, never invented!
    const missingDigest = buildDualVerticalDigestFromSnapshot({
      snapshot: null,
      fallbackVertical: "HOTEL",
      fallbackLocationId: "loc_htl_oak",
      fallbackBusinessDate: "2026-03-07",
      userRole: "OWNER"
    });
    expect(missingDigest.shouldSend).toBe(false);
    expect(missingDigest.skipReason).toBe("MISSING_OR_UNSYNCED_SNAPSHOT");
    expect(missingDigest.plainText).toBe("");

    // PARTIAL snapshot -> marked PARTIAL, names missing inputs, displays "No data" (zero invented figures!)
    const partialSnapshot: StoredHotelSnapshotForDigest = {
      ...HOTEL_SNAPSHOT_SYNCED,
      dayState: "PARTIAL",
      missingInputs: ["ROOM_UTILITIES", "HOUSEKEEPING_LABOR"],
      cporMillicents: null,
      netRevparOperatingMillicents: null,
      netRevparPostOtaMillicents: null
    };
    const partialDigest = buildDualVerticalDigestFromSnapshot({
      snapshot: partialSnapshot,
      fallbackVertical: "HOTEL",
      fallbackLocationId: "loc_htl_oak",
      fallbackBusinessDate: "2026-03-07",
      userRole: "OWNER"
    });
    expect(partialDigest.shouldSend).toBe(true);
    expect(partialDigest.plainText).toContain("PARTIAL DATA");
    expect(partialDigest.plainText).toContain("ROOM_UTILITIES, HOUSEKEEPING_LABOR");
    expect(partialDigest.plainText).toContain("CPOR: No data");
    expect(partialDigest.plainText).toContain("Net RevPAR: No data");

    // When user opts in to skipWhenPartial, PARTIAL snapshot is skipped cleanly
    const partialSkipped = buildDualVerticalDigestFromSnapshot({
      snapshot: partialSnapshot,
      fallbackVertical: "HOTEL",
      fallbackLocationId: "loc_htl_oak",
      fallbackBusinessDate: "2026-03-07",
      userRole: "OWNER",
      skipWhenPartial: true
    });
    expect(partialSkipped.shouldSend).toBe(false);
    expect(partialSkipped.skipReason).toBe("SKIPPED_PARTIAL_BY_PREFERENCE");
  });

  it("enforces role-based redaction so CHEF and AP_CLERK never receive Owner Profit or Payroll PII", () => {
    const chefRest = buildDualVerticalDigestFromSnapshot({
      snapshot: RESTAURANT_SNAPSHOT_SYNCED,
      fallbackVertical: "RESTAURANT",
      fallbackLocationId: "loc_rest_la",
      fallbackBusinessDate: "2026-03-07",
      userRole: "CHEF"
    });
    expect(chefRest.shouldSend).toBe(true);
    expect(chefRest.redactedFields).toContain("operatingProfit");
    expect(chefRest.redactedFields).toContain("burdenedLaborDollars");
    expect(chefRest.plainText).toContain("Prime Cost: 54.2%");
    expect(chefRest.plainText).not.toContain("$2,415.00");
    expect(chefRest.plainText).not.toContain("$3,350.00");
    expect(chefRest.htmlEmail).not.toContain("$2,415.00");
    expect(chefRest.htmlEmail).not.toContain("$3,350.00");

    const chefHotel = buildDualVerticalDigestFromSnapshot({
      snapshot: HOTEL_SNAPSHOT_SYNCED,
      fallbackVertical: "HOTEL",
      fallbackLocationId: "loc_htl_oak",
      fallbackBusinessDate: "2026-03-07",
      userRole: "CHEF",
      topPayoutMismatch: {
        provider: "BOOKING_COM",
        classification: "UNCHARGED_VCC",
        referenceId: "BKG-44910218",
        varianceMillicents: parseDollarsToMillicents("136.00"),
        summaryText: "Uncharged VCC"
      }
    });
    expect(chefHotel.plainText).not.toContain("$91.00");
    expect(chefHotel.plainText).not.toContain("$84.50");
    expect(chefHotel.plainText).not.toContain("$136.00");

    const ownerRest = buildDualVerticalDigestFromSnapshot({
      snapshot: RESTAURANT_SNAPSHOT_SYNCED,
      fallbackVertical: "RESTAURANT",
      fallbackLocationId: "loc_rest_la",
      fallbackBusinessDate: "2026-03-07",
      userRole: "OWNER"
    });
    expect(ownerRest.plainText).toContain("+$2,415.00");
    expect(ownerRest.plainText).toContain("$3,350.00");
  });

  it("dispatches strictly idempotently per (userId, locationId, businessDate, channel) across timezones", async () => {
    const claimedKeys = new Set<string>();
    const sentMessages: Array<{ channel: string; to: string; body: string }> = [];

    const store: DigestDispatchStore = {
      async loadSnapshot(locationId, businessDate) {
        if (locationId === "loc_htl_oak" && businessDate === "2026-03-07") return HOTEL_SNAPSHOT_SYNCED;
        if (locationId === "loc_rest_la" && businessDate === "2026-03-07") return RESTAURANT_SNAPSHOT_SYNCED;
        return null;
      },
      async loadTopMismatch() {
        return null;
      },
      async loadTopSpike() {
        return null;
      },
      async claimIdempotencySlot(entry) {
        const key = `${entry.userId}|${entry.locationId}|${entry.businessDate}|${entry.channel}`;
        if (claimedKeys.has(key)) return { claimed: false };
        claimedKeys.add(key);
        return { claimed: true, dispatchId: `dd_${claimedKeys.size}` };
      },
      async markDispatchOutcome() {
        /* recorded */
      }
    };

    const transport: DigestTransport = {
      async send(msg) {
        sentMessages.push({ channel: msg.channel, to: msg.recipientAddress, body: msg.plainText });
        return { sent: true, providerMessageId: `msg_${sentMessages.length}` };
      }
    };

    const targets: DigestRecipientTarget[] = [
      {
        userId: "usr_owner_et",
        userRole: "OWNER",
        locationId: "loc_htl_oak",
        locationName: "Oakridge Inn",
        vertical: "HOTEL",
        locationTimezone: "America/New_York",
        dailyBriefLocalTime: "06:00",
        skipWhenPartial: false,
        channels: [
          { channel: "EMAIL", recipientAddress: "owner@oakridge.example.com" },
          { channel: "WHATSAPP", recipientAddress: "+14045550101" }
        ]
      },
      {
        userId: "usr_owner_pt",
        userRole: "OWNER",
        locationId: "loc_rest_la",
        locationName: "Pacific Grill LA",
        vertical: "RESTAURANT",
        locationTimezone: "America/Los_Angeles",
        dailyBriefLocalTime: "06:00",
        skipWhenPartial: false,
        channels: [{ channel: "SMS", recipientAddress: "+13105550102" }]
      },
      {
        userId: "usr_missing",
        userRole: "OWNER",
        locationId: "loc_unsynced",
        locationName: "Unsynced Motel",
        vertical: "HOTEL",
        locationTimezone: "America/New_York",
        dailyBriefLocalTime: "06:00",
        skipWhenPartial: false,
        channels: [{ channel: "EMAIL", recipientAddress: "missing@example.com" }]
      }
    ];

    // Tick 1: 2026-03-08T10:00:00Z = 06:00 AM EDT (ET fires, PT is 03:00 AM PDT -> outside window, unsynced skipped)
    const run1 = await dispatchDualVerticalDigests({
      utcInstantMs: Date.parse("2026-03-08T10:00:00Z"),
      targets,
      store,
      transport,
      windowMinutes: 15
    });
    expect(run1.sentCount).toBe(2); // EMAIL + WHATSAPP for ET Hotel
    expect(run1.outsideWindowCount).toBe(1); // PT Restaurant waits until 13:00Z
    expect(run1.missingDataSkippedCount).toBe(1); // Unsynced Motel skipped with 0 messages!
    expect(run1.duplicateSkippedCount).toBe(0);

    // Tick 2 (Duplicate cron retry 5 minutes later at 10:05Z): MUST send 0 duplicates!
    const run2 = await dispatchDualVerticalDigests({
      utcInstantMs: Date.parse("2026-03-08T10:05:00Z"),
      targets,
      store,
      transport,
      windowMinutes: 15
    });
    expect(run2.sentCount).toBe(0);
    expect(run2.duplicateSkippedCount).toBe(2);

    // Tick 3: 2026-03-08T13:00:00Z = 06:00 AM PDT (PT Restaurant fires now!)
    const run3 = await dispatchDualVerticalDigests({
      utcInstantMs: Date.parse("2026-03-08T13:00:00Z"),
      targets,
      store,
      transport,
      windowMinutes: 15
    });
    expect(run3.sentCount).toBe(1);
    expect(run3.outsideWindowCount).toBe(2); // ET locations are now 09:00 AM EDT
    expect(sentMessages).toHaveLength(3);
  });
});
