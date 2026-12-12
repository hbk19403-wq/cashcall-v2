import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  InMemoryPmsNightAuditRepository,
  buildMinimalNightAuditPdf,
  extractTextLinesFromPdf,
  getPmsConnector,
  ingestPmsNightAuditImport,
  previewPmsNightAuditImport
} from "@cashcall/integrations";

const FIXTURES_DIR = path.resolve(__dirname, "../fixtures/pms");

describe("Phase 2: Hotel Night-Audit Ingestion (Cloudbeds CSV, Oracle OPERA PDF & Custom Mapping)", () => {
  it("parses and reconciles a 3-day Cloudbeds Daily Financial CSV to exact stated totals and computes Occupancy/ADR/RevPAR", async () => {
    const csvBuf = fs.readFileSync(
      path.join(FIXTURES_DIR, "cloudbeds-daily-production-2026-10.csv")
    );
    const repo = new InMemoryPmsNightAuditRepository();

    const commit = await ingestPmsNightAuditImport(
      {
        locationId: "loc_hotel_cb1",
        provider: "CLOUDBEDS",
        filename: "cloudbeds-daily-production-2026-10.csv",
        content: csvBuf,
        format: "CSV",
        importedByUserId: "usr_owner_1"
      },
      repo
    );

    expect(commit.status).toBe("COMMITTED");
    if (commit.status !== "COMMITTED") return;

    // 3 days exact total: $9,190.00 + $12,610.70 + $13,776.20 = $35,576.90
    expect(commit.recordsIngested).toBe(3);
    expect(commit.providerReportedTotalMillicents).toBe(parseDollarsToMillicents("35576.90"));
    expect(commit.computedTotalMillicents).toBe(parseDollarsToMillicents("35576.90"));
    expect(commit.dailySnapshots.length).toBe(3);

    // Day 1 (2026-10-15): 80 avail, 60 occ -> 75.00% Occ, $125.00 ADR, $93.75 RevPAR
    const day1 = commit.dailySnapshots[0]!;
    expect(day1.record.businessDate).toBe("2026-10-15");
    expect(day1.kpis.occupancyBps).toBe(7500);
    expect(day1.kpis.adrMillicents).toBe(parseDollarsToMillicents("125.00"));
    expect(day1.kpis.revparMillicents).toBe(parseDollarsToMillicents("93.75"));

    // CPOR inputs arrive in Phase 3 -> MUST be PARTIAL with null CPOR/Net RevPAR, NEVER invented!
    expect(day1.kpis.dayState).toBe("PARTIAL");
    expect(day1.kpis.cporMillicents).toBeNull();
    expect(day1.kpis.netRevparOperatingMillicents).toBeNull();
    expect(day1.kpis.missingInputs).toEqual([
      "housekeeping_labor",
      "linens_and_amenities",
      "breakfast_and_fnb",
      "room_utilities"
    ]);

    // Verify stored in repository
    expect(repo.nightAudits.size).toBe(3);
    expect(repo.snapshots.size).toBe(3);
    expect(repo.commitCount).toBe(1);
  });

  it("parses and reconciles a real FlateDecode binary Oracle OPERA Manager's Report PDF to exact stated totals", async () => {
    const pdfBuf = fs.readFileSync(
      path.join(FIXTURES_DIR, "opera-managers-report-2026-10-15.pdf")
    );
    // Confirm fixture is a real binary PDF with FlateDecode compression
    expect(pdfBuf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdfBuf.toString("latin1")).toContain("/FlateDecode");

    const extracted = extractTextLinesFromPdf(pdfBuf);
    expect(extracted.ok).toBe(true);

    const repo = new InMemoryPmsNightAuditRepository();
    const commit = await ingestPmsNightAuditImport(
      {
        locationId: "loc_hotel_opera1",
        provider: "OPERA",
        filename: "opera-managers-report-2026-10-15.pdf",
        content: pdfBuf,
        format: "PDF",
        importedByUserId: "usr_owner_1"
      },
      repo
    );

    expect(commit.status).toBe("COMMITTED");
    if (commit.status !== "COMMITTED") return;

    // 110 physical - 4 OOO = 106 available (OOS=2 does NOT shrink available); 84 occupied
    // Room Rev $11,340 + Resort $424 + Tax $1,474.20 + Other $680.50 = $13,918.70
    expect(commit.recordsIngested).toBe(1);
    expect(commit.providerReportedTotalMillicents).toBe(parseDollarsToMillicents("13918.70"));
    expect(commit.computedTotalMillicents).toBe(parseDollarsToMillicents("13918.70"));

    const snap = commit.dailySnapshots[0]!;
    expect(snap.record.businessDate).toBe("2026-10-15");
    expect(snap.record.availableRooms).toBe(106);
    expect(snap.record.outOfServiceRooms).toBe(2);
    expect(snap.record.checkoutsCount).toBe(31);
    expect(snap.record.stayoversCount).toBe(53);
    expect(snap.kpis.occupancyBps).toBe(7925); // 79.25%
    expect(snap.kpis.adrMillicents).toBe(parseDollarsToMillicents("135.00"));
    expect(snap.kpis.revparMillicents).toBe(10_698_113n); // $106.98113 -> $106.98
  });

  it("supports custom per-PMS field mapping for legacy motel CSVs and persists the mapping", async () => {
    const customCsv = fs.readFileSync(
      path.join(FIXTURES_DIR, "maestro-custom-motel-2026-10-15.csv")
    );
    const connector = getPmsConnector("MAESTRO");
    const detectedHeaders = connector.inspectHeaders(customCsv, "CSV");
    expect(detectedHeaders).toContain("AuditDt");
    expect(detectedHeaders).toContain("LodgingRev");
    expect(detectedHeaders).toContain("GrandTotal");

    const customMapping = {
      businessDate: "AuditDt",
      totalPhysicalRooms: "Keys",
      outOfOrderRooms: "MaintBlocked",
      paidOccupiedRooms: "RoomsSold",
      compRooms: "Comps",
      checkoutsCount: "CheckOuts",
      stayoversCount: "StayOvers",
      roomRevenue: "LodgingRev",
      resortFees: "AmenityFee",
      occupancyTax: "StateOccTax",
      nonRoomRevenue: "MiscSales",
      reportedTotalRevenue: "GrandTotal"
    };

    const repo = new InMemoryPmsNightAuditRepository();
    const commit = await ingestPmsNightAuditImport(
      {
        locationId: "loc_motel_maestro1",
        provider: "MAESTRO",
        filename: "maestro-custom-motel-2026-10-15.csv",
        content: customCsv,
        format: "CSV",
        mapping: customMapping,
        saveMapping: true,
        importedByUserId: "usr_owner_1"
      },
      repo
    );

    expect(commit.status).toBe("COMMITTED");
    if (commit.status !== "COMMITTED") return;
    expect(commit.computedTotalMillicents).toBe(parseDollarsToMillicents("3975.40"));
    // 48 total - 2 OOO = 46 available; 36 occupied -> 7826 bps (78.26%), $95.00 ADR
    expect(commit.dailySnapshots[0]!.kpis.occupancyBps).toBe(7826);
    expect(commit.dailySnapshots[0]!.kpis.adrMillicents).toBe(parseDollarsToMillicents("95.00"));
    expect(repo.fieldMappings.size).toBe(1);
  });

  it("parses Cloudbeds Folio Journal CSV including OTA Virtual Credit Cards for Phase 4 reconciliation", async () => {
    const folioCsv = fs.readFileSync(
      path.join(FIXTURES_DIR, "cloudbeds-folio-journal-2026-10-15.csv")
    );
    const repo = new InMemoryPmsNightAuditRepository();

    const commit = await ingestPmsNightAuditImport(
      {
        locationId: "loc_hotel_cb1",
        provider: "CLOUDBEDS",
        filename: "cloudbeds-folio-journal-2026-10-15.csv",
        content: folioCsv,
        format: "CSV",
        reportKind: "FOLIO_JOURNAL",
        importedByUserId: "usr_owner_1"
      },
      repo
    );

    expect(commit.status).toBe("COMMITTED");
    if (commit.status !== "COMMITTED") return;
    expect(commit.foliosIngested).toBe(4);
    expect(repo.folios.size).toBe(4);

    const expediaFolio = repo.folios.get("loc_hotel_cb1::CLOUDBEDS::FOL-10411");
    expect(expediaFolio?.paymentMethod).toBe("OTA_VIRTUAL_CARD");
    expect(expediaFolio?.externalOtaConfirmation).toBe("EXP-77419022");
    expect(expediaFolio?.balanceMillicents).toBe(0n);

    const bookingFolio = repo.folios.get("loc_hotel_cb1::CLOUDBEDS::FOL-10412");
    expect(bookingFolio?.paymentMethod).toBe("OTA_VIRTUAL_CARD");
    // Uncharged VCC balance ($173.70) preserved accurately for Phase 4 reconciliation!
    expect(bookingFolio?.balanceMillicents).toBe(parseDollarsToMillicents("173.70"));
  });

  it("is strictly idempotent: re-importing the same CSV or PDF file changes NOTHING", async () => {
    const csvBuf = fs.readFileSync(
      path.join(FIXTURES_DIR, "cloudbeds-daily-production-2026-10.csv")
    );
    const pdfBuf = fs.readFileSync(
      path.join(FIXTURES_DIR, "opera-managers-report-2026-10-15.pdf")
    );
    const repo = new InMemoryPmsNightAuditRepository();

    // First import of Cloudbeds CSV
    const firstCsv = await ingestPmsNightAuditImport(
      {
        locationId: "loc_hotel_idem",
        provider: "CLOUDBEDS",
        filename: "cb.csv",
        content: csvBuf,
        format: "CSV",
        importedByUserId: "usr_owner_1"
      },
      repo
    );
    expect(firstCsv.status).toBe("COMMITTED");
    const commitsAfterFirst = repo.commitCount;
    const auditsSnapshot = new Map(repo.nightAudits);

    // Re-import EXACT same Cloudbeds CSV -> DUPLICATE_NOOP, 0 changedRows, 0 extra commits
    const secondCsv = await ingestPmsNightAuditImport(
      {
        locationId: "loc_hotel_idem",
        provider: "CLOUDBEDS",
        filename: "cb-reupload-copy.csv",
        content: csvBuf,
        format: "CSV",
        importedByUserId: "usr_owner_1"
      },
      repo
    );
    expect(secondCsv.status).toBe("DUPLICATE_NOOP");
    expect(secondCsv.changedRows).toBe(0);
    expect(repo.commitCount).toBe(commitsAfterFirst);
    expect(repo.nightAudits).toEqual(auditsSnapshot);

    // Same idempotency check for Oracle OPERA binary PDF
    const firstPdf = await ingestPmsNightAuditImport(
      {
        locationId: "loc_hotel_opera_idem",
        provider: "OPERA",
        filename: "opera.pdf",
        content: pdfBuf,
        format: "PDF",
        importedByUserId: "usr_owner_1"
      },
      repo
    );
    expect(firstPdf.status).toBe("COMMITTED");
    const commitsAfterPdf = repo.commitCount;

    const secondPdf = await ingestPmsNightAuditImport(
      {
        locationId: "loc_hotel_opera_idem",
        provider: "OPERA",
        filename: "opera.pdf",
        content: pdfBuf,
        format: "PDF",
        importedByUserId: "usr_owner_1"
      },
      repo
    );
    expect(secondPdf.status).toBe("DUPLICATE_NOOP");
    expect(secondPdf.changedRows).toBe(0);
    expect(repo.commitCount).toBe(commitsAfterPdf);
  });

  it("rejects malformed, partial, unreconciled, and impossible files with clear reasons and writes NOTHING", async () => {
    const repo = new InMemoryPmsNightAuditRepository();

    // 1. Corrupted non-PDF binary rejected
    const badPdf = await ingestPmsNightAuditImport(
      {
        locationId: "loc_reject_test",
        provider: "OPERA",
        filename: "not-a-pdf.pdf",
        content: Buffer.from("THIS IS NOT A REAL PDF FILE"),
        format: "PDF",
        importedByUserId: "usr_1"
      },
      repo
    );
    expect(badPdf.status).toBe("REJECTED");
    if (badPdf.status === "REJECTED") {
      expect(badPdf.rejectionCode).toBe("MALFORMED_FILE");
      expect(badPdf.rejectionReason).toContain("%PDF-");
    }

    // 2. Partial OPERA PDF (missing Room Revenue & Total Revenue) rejected
    const partialPdfBuf = buildMinimalNightAuditPdf([
      "ORACLE OPERA CLOUD PMS - MANAGER'S REPORT",
      "Business Date: 15-OCT-26",
      "Total Rooms in Hotel 100",
      "Rooms Out of Order 2",
      "Rooms Occupied 70"
    ]);
    const partialPdfRes = await ingestPmsNightAuditImport(
      {
        locationId: "loc_reject_test",
        provider: "OPERA",
        filename: "partial-opera.pdf",
        content: partialPdfBuf,
        format: "PDF",
        importedByUserId: "usr_1"
      },
      repo
    );
    expect(partialPdfRes.status).toBe("REJECTED");
    if (partialPdfRes.status === "REJECTED") {
      expect(partialPdfRes.rejectionCode).toBe("MISSING_REQUIRED_COLUMNS");
      expect(partialPdfRes.rejectionReason).toContain("roomRevenue");
    }

    // 3. Unreconciled Cloudbeds CSV ($1.00 discrepancy between components & Total Revenue) rejected
    const badTotalCsv = [
      "Business Date,Total Rooms,Out of Order,Rooms Occupied,Room Revenue,Resort Fees,Occupancy Taxes,Other Revenue,Total Revenue",
      "2026-10-15,85,5,60,$7500.00,$480.00,$900.00,$310.00,$9191.00"
    ].join("\n");
    const badTotalRes = await ingestPmsNightAuditImport(
      {
        locationId: "loc_reject_test",
        provider: "CLOUDBEDS",
        filename: "bad-total.csv",
        content: badTotalCsv,
        format: "CSV",
        importedByUserId: "usr_1"
      },
      repo
    );
    expect(badTotalRes.status).toBe("REJECTED");
    if (badTotalRes.status === "REJECTED") {
      expect(badTotalRes.rejectionCode).toBe("TOTAL_RECONCILIATION_MISMATCH");
      expect(badTotalRes.providerReportedTotalMillicents).toBe(parseDollarsToMillicents("9191.00"));
      expect(badTotalRes.computedTotalMillicents).toBe(parseDollarsToMillicents("9190.00"));
    }

    // 4. Impossible room counts (OOO > Total Physical) rejected
    const impossibleCsv = [
      "Business Date,Total Rooms,Out of Order,Rooms Occupied,Room Revenue,Total Revenue",
      "2026-10-15,50,55,10,$1000.00,$1000.00"
    ].join("\n");
    const impossibleRes = await ingestPmsNightAuditImport(
      {
        locationId: "loc_reject_test",
        provider: "CLOUDBEDS",
        filename: "impossible-rooms.csv",
        content: impossibleCsv,
        format: "CSV",
        importedByUserId: "usr_1"
      },
      repo
    );
    expect(impossibleRes.status).toBe("REJECTED");
    if (impossibleRes.status === "REJECTED") {
      expect(impossibleRes.rejectionCode).toBe("IMPOSSIBLE_ROOM_COUNTS");
    }

    // 5. Malformed CSV (unclosed quote) rejected
    const brokenCsv = 'Business Date,Total Rooms\n"2026-10-15,85';
    const brokenRes = await ingestPmsNightAuditImport(
      {
        locationId: "loc_reject_test",
        provider: "CLOUDBEDS",
        filename: "broken.csv",
        content: brokenCsv,
        format: "CSV",
        importedByUserId: "usr_1"
      },
      repo
    );
    expect(brokenRes.status).toBe("REJECTED");
    if (brokenRes.status === "REJECTED") {
      expect(brokenRes.rejectionCode).toBe("MALFORMED_FILE");
    }

    // 6. Shape-only error logging: sensitive guest/value strings MUST NEVER appear in payloadShape!
    const unrecognizedCsv = [
      "WeirdColA,SecretGuestName,SecretDollarAmt",
      "abc,Jane SuperSecret Guest,$998877.66"
    ].join("\n");
    const previewErr = previewPmsNightAuditImport({
      locationId: "loc_reject_test",
      provider: "CLOUDBEDS",
      filename: "weird.csv",
      content: unrecognizedCsv,
      format: "CSV"
    });
    expect(previewErr.ok).toBe(false);
    if (!previewErr.ok) {
      const shapeJson = JSON.stringify(previewErr.parse.payloadShape);
      expect(shapeJson).toContain("WeirdColA");
      expect(shapeJson).toContain("string");
      expect(shapeJson).not.toContain("Jane SuperSecret Guest");
      expect(shapeJson).not.toContain("998877");
    }

    // CRITICAL INVARIANT: ZERO rows written to ANY table across all 6 rejected imports!
    expect(repo.commitCount).toBe(0);
    expect(repo.importRuns.size).toBe(0);
    expect(repo.nightAudits.size).toBe(0);
    expect(repo.folios.size).toBe(0);
    expect(repo.snapshots.size).toBe(0);
  });
});
