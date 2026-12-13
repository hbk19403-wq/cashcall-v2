import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  csvDeliveryPayoutConnector,
  csvOtaPayoutConnector,
  recomputeHotelDailySnapshotsWithCosts,
  reconcileDeliveryPayoutAgainstPos,
  reconcileOtaPayoutAgainstFolios,
  type HotelFolioForReconciliation,
  type NormalizedHotelNightAuditRecord,
  type PosDeliveryChannelDay
} from "@cashcall/integrations";

const FIXTURES_DIR = path.resolve(__dirname, "../fixtures/reconciliation");

const SAMPLE_HOTEL_FOLIOS: readonly HotelFolioForReconciliation[] = [
  {
    id: "hfol_1",
    businessDate: "2026-10-15",
    folioNumber: "FOL-10411",
    reservationId: "RES-98101",
    externalOtaConfirmation: "EXP-77419022",
    bookingChannel: "Expedia",
    guestName: "Elena Morales",
    folioStatus: "CHECKED_OUT",
    paymentMethod: "OTA_VIRTUAL_CARD",
    roomChargesMillicents: parseDollarsToMillicents("164.00"),
    taxChargesMillicents: 0n,
    feeChargesMillicents: 0n,
    otherChargesMillicents: 0n,
    paymentsCollectedMillicents: parseDollarsToMillicents("164.00"),
    balanceMillicents: 0n
  },
  {
    id: "hfol_2",
    businessDate: "2026-10-15",
    folioNumber: "FOL-10412",
    reservationId: "RES-98102",
    externalOtaConfirmation: "BKG-44910218",
    bookingChannel: "Booking.com",
    guestName: "Marcus Chen",
    folioStatus: "CHECKED_OUT",
    paymentMethod: "OTA_VIRTUAL_CARD",
    roomChargesMillicents: parseDollarsToMillicents("136.00"),
    taxChargesMillicents: 0n,
    feeChargesMillicents: 0n,
    otherChargesMillicents: 0n,
    paymentsCollectedMillicents: 0n, // UNCHARGED VCC!
    balanceMillicents: parseDollarsToMillicents("136.00")
  },
  {
    id: "hfol_3",
    businessDate: "2026-10-15",
    folioNumber: "FOL-10415",
    reservationId: "RES-98105",
    externalOtaConfirmation: "EXP-77419099",
    bookingChannel: "Expedia",
    guestName: "Priya Nair",
    folioStatus: "CHECKED_OUT",
    paymentMethod: "OTA_VIRTUAL_CARD",
    roomChargesMillicents: parseDollarsToMillicents("314.00"),
    taxChargesMillicents: 0n,
    feeChargesMillicents: 0n,
    otherChargesMillicents: 0n,
    paymentsCollectedMillicents: parseDollarsToMillicents("314.00"), // VCC charged, but commission crept to 21.5%!
    balanceMillicents: 0n
  },
  {
    id: "hfol_4",
    businessDate: "2026-10-16",
    folioNumber: "FOL-10416",
    reservationId: "RES-98106",
    externalOtaConfirmation: "BKG-44910305",
    bookingChannel: "Booking.com",
    guestName: "David Brooks",
    folioStatus: "NO_SHOW",
    paymentMethod: "OTA_VIRTUAL_CARD",
    roomChargesMillicents: parseDollarsToMillicents("140.00"), // 1-night no-show fee billed by hotel
    taxChargesMillicents: 0n,
    feeChargesMillicents: 0n,
    otherChargesMillicents: 0n,
    paymentsCollectedMillicents: 0n,
    balanceMillicents: parseDollarsToMillicents("140.00")
  },
  {
    id: "hfol_5",
    businessDate: "2026-10-16",
    folioNumber: "FOL-10417",
    reservationId: "RES-98107",
    externalOtaConfirmation: "BKG-44910888", // Absent from OTA statement -> UNMATCHED_FOLIO!
    bookingChannel: "Booking.com",
    guestName: "Jordan Vance",
    folioStatus: "CHECKED_OUT",
    paymentMethod: "OTA_VIRTUAL_CARD",
    roomChargesMillicents: parseDollarsToMillicents("180.00"),
    taxChargesMillicents: parseDollarsToMillicents("21.60"),
    feeChargesMillicents: 0n,
    otherChargesMillicents: 0n,
    paymentsCollectedMillicents: 0n,
    balanceMillicents: parseDollarsToMillicents("201.60")
  },
  {
    id: "hfol_direct",
    businessDate: "2026-10-15",
    folioNumber: "FOL-10413",
    reservationId: "RES-98103",
    externalOtaConfirmation: null,
    bookingChannel: "Direct Web", // Direct booking — should NOT be flagged as unmatched OTA folio
    guestName: "Sarah Jenkins",
    folioStatus: "CHECKED_OUT",
    paymentMethod: "CARD",
    roomChargesMillicents: parseDollarsToMillicents("118.00"),
    taxChargesMillicents: parseDollarsToMillicents("14.16"),
    feeChargesMillicents: 0n,
    otherChargesMillicents: 0n,
    paymentsCollectedMillicents: parseDollarsToMillicents("132.16"),
    balanceMillicents: 0n
  }
];

describe("Phase 4: Hotel OTA & Virtual Card Reconciliation + Restaurant 3PD Delivery & Tax Reconciliation", () => {
  it("classifies uncharged VCC, commission creep, no-show dispute, clean match, and BOTH unmatched directions with exact millicents & evidence", () => {
    const rawCsv = fs.readFileSync(
      path.join(FIXTURES_DIR, "ota-payout-statement-2026-10.csv")
    );
    const parsed = csvOtaPayoutConnector.parseStatement({
      defaultProvider: "EXPEDIA",
      format: "CSV",
      content: rawCsv
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.lines).toHaveLength(5);
    expect(parsed.computedGrossMillicents).toBe(parseDollarsToMillicents("910.00"));
    expect(parsed.computedCommissionMillicents).toBe(parseDollarsToMillicents("173.00"));
    expect(parsed.computedNetMillicents).toBe(parseDollarsToMillicents("737.00"));
    expect(parsed.reconciliationDiffMillicents).toBe(0n);

    const recon = reconcileOtaPayoutAgainstFolios({
      statementPeriodStart: parsed.statementPeriodStart,
      statementPeriodEnd: parsed.statementPeriodEnd,
      lines: parsed.lines,
      folios: SAMPLE_HOTEL_FOLIOS,
      contractedCommissionBpsByProvider: {
        EXPEDIA: 1800, // 18.00%
        BOOKING_COM: 1500 // 15.00%
      }
    });

    // 1. Clean Match (EXP-77419022)
    const clean = recon.items.find(
      (i) => i.referenceId === "EXP-77419022" && i.classification === "CLEAN_MATCH"
    );
    expect(clean).toBeDefined();
    expect(clean?.varianceMillicents).toBe(0n);
    expect(clean?.severity).toBe("INFO");
    expect(clean?.evidence.folioNumber).toBe("FOL-10411");

    // 2. Uncharged Virtual Card (BKG-44910218 — $136.00 authorized, $0.00 collected on folio)
    const uncharged = recon.items.find(
      (i) => i.referenceId === "BKG-44910218" && i.classification === "UNCHARGED_VCC"
    );
    expect(uncharged).toBeDefined();
    expect(uncharged?.severity).toBe("CRITICAL");
    expect(uncharged?.expectedMillicents).toBe(parseDollarsToMillicents("136.00"));
    expect(uncharged?.actualMillicents).toBe(0n);
    expect(uncharged?.varianceMillicents).toBe(parseDollarsToMillicents("136.00"));
    expect(uncharged?.evidence.vccLast4).toBe("9104");
    expect(uncharged?.evidence.folioNumber).toBe("FOL-10412");

    // 3. Commission Creep (EXP-77419099 — 21.50% vs 18.00% on $400 = +$14.00 overcharge)
    const creep = recon.items.find(
      (i) => i.referenceId === "EXP-77419099" && i.classification === "COMMISSION_CREEP"
    );
    expect(creep).toBeDefined();
    expect(creep?.severity).toBe("CRITICAL");
    expect(creep?.contractedRateBps).toBe(1800);
    expect(creep?.actualRateBps).toBe(2150);
    expect(creep?.expectedMillicents).toBe(parseDollarsToMillicents("72.00"));
    expect(creep?.actualMillicents).toBe(parseDollarsToMillicents("86.00"));
    expect(creep?.varianceMillicents).toBe(parseDollarsToMillicents("14.00"));

    // 4. No-Show Dispute (BKG-44910305 — $140 room charge less 15% = $119.00 expected vs $0 paid)
    const noshow = recon.items.find(
      (i) => i.referenceId === "BKG-44910305" && i.classification === "NOSHOW_DISPUTE"
    );
    expect(noshow).toBeDefined();
    expect(noshow?.severity).toBe("CRITICAL");
    expect(noshow?.expectedMillicents).toBe(parseDollarsToMillicents("119.00"));
    expect(noshow?.actualMillicents).toBe(0n);
    expect(noshow?.varianceMillicents).toBe(parseDollarsToMillicents("119.00"));
    expect(noshow?.evidence.pmsFolioStatus).toBe("NO_SHOW");

    // 5. Unmatched Payout Line (EXP-77419999 — NEVER silently dropped!)
    const unmatchedPayout = recon.items.find(
      (i) => i.referenceId === "EXP-77419999" && i.classification === "UNMATCHED_PAYOUT_LINE"
    );
    expect(unmatchedPayout).toBeDefined();
    expect(unmatchedPayout?.varianceMillicents).toBe(parseDollarsToMillicents("123.00"));

    // 6. Unmatched PMS Folio (BKG-44910888 / FOL-10417 — NEVER silently dropped!)
    const unmatchedFolio = recon.items.find(
      (i) => i.referenceId === "BKG-44910888" && i.classification === "UNMATCHED_FOLIO"
    );
    expect(unmatchedFolio).toBeDefined();
    expect(unmatchedFolio?.varianceMillicents).toBe(parseDollarsToMillicents("201.60"));
    expect(unmatchedFolio?.evidence.folioNumber).toBe("FOL-10417");

    // Direct Web folio must NOT appear as unmatched OTA folio
    expect(recon.items.some((i) => i.evidence.folioNumber === "FOL-10413")).toBe(false);

    // Summary counts & Post-OTA commission accrual map
    expect(recon.cleanMatchesCount).toBe(1);
    expect(recon.unmatchedPayoutCount).toBe(1);
    expect(recon.unmatchedFolioCount).toBe(1);
    expect(recon.mismatchesOnly).toHaveLength(5);
    expect(recon.otaCommissionsByDate.get("2026-10-15")).toBe(
      parseDollarsToMillicents("146.00") // $36 + $24 + $86
    );
    expect(recon.otaCommissionsByDate.get("2026-10-16")).toBe(
      parseDollarsToMillicents("27.00")
    );

    // Verify Post-OTA Net RevPAR integration with Phase 3 CPOR engine
    const sampleAudit: NormalizedHotelNightAuditRecord = {
      businessDate: "2026-10-15",
      totalPhysicalRooms: 100,
      outOfOrderRooms: 0,
      outOfServiceRooms: 0,
      availableRooms: 100,
      paidOccupiedRooms: 80,
      compRooms: 0,
      houseUseRooms: 0,
      checkoutsCount: 25,
      stayoversCount: 55,
      arrivalsCount: 25,
      noShowsCount: 0,
      roomRevenueMillicents: parseDollarsToMillicents("10000.00"), // RevPAR = $100.00
      resortFeesMillicents: 0n,
      occupancyTaxMillicents: parseDollarsToMillicents("1200.00"),
      nonRoomRevenueMillicents: 0n,
      computedTotalRevenueMillicents: parseDollarsToMillicents("11200.00"),
      providerReportedTotalMillicents: parseDollarsToMillicents("11200.00"),
      providerReportedAdrMillicents: null,
      providerReportedRevparMillicents: null,
      providerReportedOccupancyBps: null
    };
    const recomputed = recomputeHotelDailySnapshotsWithCosts({
      locationId: "loc_htl_oak",
      nightAudits: [sampleAudit],
      dailyAccruals: [
        {
          locationId: "loc_htl_oak",
          businessDate: "2026-10-15",
          sourceType: "PAYROLL",
          sourceId: "pr_1",
          cporBucket: "HOUSEKEEPING_LABOR",
          expenseClassification: "OPEX",
          accruedMillicents: parseDollarsToMillicents("1200.00"),
          servicePeriodStart: "2026-10-15",
          servicePeriodEnd: "2026-10-15"
        },
        {
          locationId: "loc_htl_oak",
          businessDate: "2026-10-15",
          sourceType: "INVOICE",
          sourceId: "inv_l",
          cporBucket: "LINENS_AMENITIES",
          expenseClassification: "OPEX",
          accruedMillicents: parseDollarsToMillicents("400.00"),
          servicePeriodStart: "2026-10-15",
          servicePeriodEnd: "2026-10-15"
        },
        {
          locationId: "loc_htl_oak",
          businessDate: "2026-10-15",
          sourceType: "INVOICE",
          sourceId: "inv_b",
          cporBucket: "BREAKFAST_FNB",
          expenseClassification: "OPEX",
          accruedMillicents: parseDollarsToMillicents("250.00"),
          servicePeriodStart: "2026-10-15",
          servicePeriodEnd: "2026-10-15"
        },
        {
          locationId: "loc_htl_oak",
          businessDate: "2026-10-15",
          sourceType: "INVOICE",
          sourceId: "inv_u",
          cporBucket: "ROOM_UTILITIES",
          expenseClassification: "OPEX",
          accruedMillicents: parseDollarsToMillicents("150.00"),
          servicePeriodStart: "2026-10-15",
          servicePeriodEnd: "2026-10-15"
        }
      ],
      otaCommissionsByDate: recon.otaCommissionsByDate
    });
    const snap = recomputed.dailySnapshots[0]!;
    // Operating Net RevPAR = ($10,000 - $2,000) / 100 = $80.00
    expect(snap.netRevparOperatingMillicents).toBe(parseDollarsToMillicents("80.00"));
    // Post-OTA Net RevPAR = ($10,000 - $2,000 - $146) / 100 = $78.54
    expect(snap.netRevparPostOtaMillicents).toBe(parseDollarsToMillicents("78.54"));
  });

  it("reconciles DoorDash payouts against POS channel sales catching commission overcharges, withheld refunds, marketplace tax discrepancies, and unmatched days", () => {
    const rawCsv = fs.readFileSync(
      path.join(FIXTURES_DIR, "doordash-payout-2026-10.csv")
    );
    const parsed = csvDeliveryPayoutConnector.parseStatement({
      defaultChannel: "DOORDASH",
      format: "CSV",
      content: rawCsv
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.computedGrossMillicents).toBe(parseDollarsToMillicents("5500.00"));
    expect(parsed.computedNetMillicents).toBe(parseDollarsToMillicents("3990.50"));
    expect(parsed.reconciliationDiffMillicents).toBe(0n);

    const posChannelDays: PosDeliveryChannelDay[] = [
      {
        businessDate: "2026-10-14",
        channel: "DOORDASH",
        posGrossSalesMillicents: parseDollarsToMillicents("1000.00"),
        posSalesTaxMillicents: null,
        posCommissionExpectedMillicents: null
      },
      {
        businessDate: "2026-10-15",
        channel: "DOORDASH",
        posGrossSalesMillicents: parseDollarsToMillicents("2000.00"),
        posSalesTaxMillicents: null,
        posCommissionExpectedMillicents: null
      },
      {
        businessDate: "2026-10-16",
        channel: "DOORDASH",
        posGrossSalesMillicents: parseDollarsToMillicents("1000.00"),
        posSalesTaxMillicents: null,
        posCommissionExpectedMillicents: null
      },
      {
        businessDate: "2026-10-17",
        channel: "DOORDASH",
        posGrossSalesMillicents: parseDollarsToMillicents("1120.00"), // $120 higher than DD statement!
        posSalesTaxMillicents: null,
        posCommissionExpectedMillicents: null
      },
      {
        businessDate: "2026-10-18", // Missing from DoorDash payout CSV -> UNMATCHED_POS_CHANNEL_DAY!
        channel: "DOORDASH",
        posGrossSalesMillicents: parseDollarsToMillicents("840.00"),
        posSalesTaxMillicents: null,
        posCommissionExpectedMillicents: null
      }
    ];

    const recon = reconcileDeliveryPayoutAgainstPos({
      statementPeriodStart: parsed.statementPeriodStart,
      statementPeriodEnd: parsed.statementPeriodEnd,
      lines: parsed.lines,
      posChannelDays,
      locationSalesTaxBps: 890, // 8.90% Atlanta GA sales tax
      contractedCommissionBpsByChannel: { DOORDASH: 2500 } // 25.00%
    });

    // 1. Oct 14: Clean Match
    expect(
      recon.items.find(
        (i) => i.businessDate === "2026-10-14" && i.classification === "CLEAN_MATCH"
      )
    ).toBeDefined();

    // 2. Oct 15: Commission overcharge ($570 charged vs $500 contracted = +$70.00)
    const commCreep = recon.items.find(
      (i) => i.businessDate === "2026-10-15" && i.classification === "COMMISSION_CREEP"
    );
    expect(commCreep).toBeDefined();
    expect(commCreep?.contractedRateBps).toBe(2500);
    expect(commCreep?.actualRateBps).toBe(2850);
    expect(commCreep?.varianceMillicents).toBe(parseDollarsToMillicents("70.00"));

    // 3. Oct 16: Withheld customer refund ($64.50)
    const refund = recon.items.find(
      (i) => i.businessDate === "2026-10-16" && i.classification === "WITHHELD_REFUND"
    );
    expect(refund).toBeDefined();
    expect(refund?.varianceMillicents).toBe(parseDollarsToMillicents("64.50"));

    // 4. Oct 17: Both Gross Sales Mismatch ($120.00) AND Marketplace Sales-Tax Discrepancy ($29.00)
    const grossDiff = recon.items.find(
      (i) => i.businessDate === "2026-10-17" && i.classification === "GROSS_SALES_MISMATCH"
    );
    expect(grossDiff).toBeDefined();
    expect(grossDiff?.varianceMillicents).toBe(parseDollarsToMillicents("120.00"));

    const taxDiff = recon.items.find(
      (i) => i.businessDate === "2026-10-17" && i.classification === "TAX_DISCREPANCY"
    );
    expect(taxDiff).toBeDefined();
    expect(taxDiff?.expectedMillicents).toBe(parseDollarsToMillicents("89.00"));
    expect(taxDiff?.actualMillicents).toBe(parseDollarsToMillicents("60.00"));
    expect(taxDiff?.varianceMillicents).toBe(parseDollarsToMillicents("29.00"));

    // 5. Oct 18: Unmatched POS channel day ($840.00 — NEVER silently dropped!)
    const unmatchedPos = recon.items.find(
      (i) => i.businessDate === "2026-10-18" && i.classification === "UNMATCHED_POS_CHANNEL_DAY"
    );
    expect(unmatchedPos).toBeDefined();
    expect(unmatchedPos?.varianceMillicents).toBe(parseDollarsToMillicents("840.00"));

    // 6. Oct 19: Unmatched payout day ($500.00 — NEVER silently dropped!)
    const unmatchedPayout = recon.items.find(
      (i) => i.businessDate === "2026-10-19" && i.classification === "UNMATCHED_PAYOUT_LINE"
    );
    expect(unmatchedPayout).toBeDefined();
    expect(unmatchedPayout?.varianceMillicents).toBe(parseDollarsToMillicents("500.00"));

    expect(recon.cleanMatchesCount).toBe(1);
    expect(recon.unmatchedPosCount).toBe(1);
    expect(recon.unmatchedPayoutCount).toBe(1);
  });

  it("rejects tampered statement totals and unrecognized shapes while logging ONLY field names & types (never raw values)", () => {
    const rawCsv = fs
      .readFileSync(path.join(FIXTURES_DIR, "ota-payout-statement-2026-10.csv"), "utf8")
      // Tamper the TOTAL footer net payout from $737.00 to $700.00
      .replace("$737.00", "$700.00");

    const tampered = csvOtaPayoutConnector.parseStatement({
      defaultProvider: "EXPEDIA",
      format: "CSV",
      content: rawCsv
    });
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) {
      expect(tampered.rejectionCode).toBe("TOTAL_RECONCILIATION_MISMATCH");
      expect(tampered.providerReportedTotalMillicents).toBe(parseDollarsToMillicents("700.00"));
      expect(tampered.computedTotalMillicents).toBe(parseDollarsToMillicents("737.00"));
    }

    // Unrecognized CSV schema containing PII/values: verify payloadShape NEVER leaks raw values!
    const badSchemaCsv = "SecretGuest,CardNumber,Amount\nJohn SecretDoe,4111-SECRET-9999,$999.99\n";
    const badSchema = csvOtaPayoutConnector.parseStatement({
      defaultProvider: "BOOKING_COM",
      format: "CSV",
      content: badSchemaCsv
    });
    expect(badSchema.ok).toBe(false);
    if (!badSchema.ok) {
      expect(badSchema.rejectionCode).toBe("MISSING_REQUIRED_COLUMNS");
      const shapeJson = JSON.stringify(badSchema.payloadShape);
      expect(shapeJson).toContain("SecretGuest");
      expect(shapeJson).not.toContain("SecretDoe");
      expect(shapeJson).not.toContain("4111-SECRET");
      expect(shapeJson).not.toContain("999.99");
    }
  });
});
