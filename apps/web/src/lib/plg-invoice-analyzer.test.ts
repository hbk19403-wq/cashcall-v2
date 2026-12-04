import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  analyzeUploadedAuditFiles,
  detectVendorName,
  extractTextFromPdfBuffer
} from "./plg-invoice-analyzer";

describe("plg-invoice-analyzer", () => {
  it("detects known broadliners and ethnic purveyors from invoice text & filename", () => {
    expect(detectVendorName("SYSCO ATLANTA LLC INVOICE #99102", "doc1.pdf")).toBe("Sysco");
    expect(detectVendorName("Restaurant Depot / Jetro Cash & Carry", "scan.pdf")).toBe("Restaurant Depot");
    expect(detectVendorName("House of Spices / Laxmi Foods Wholesale", "bill.pdf")).toBe(
      "Specialty Indian / Ethnic Purveyor"
    );
  });

  it("extracts text from both plain PDF operators and FlateDecode compressed streams", () => {
    const streamContent = "BT /F1 12 Tf (US FOODS INC INVOICE TOTAL $3,480.50 FUEL SURCHARGE $28.00 CHICKEN BREAST) Tj ET";
    const compressed = zlib.deflateSync(Buffer.from(streamContent, "latin1"));
    const fakePdf = Buffer.concat([
      Buffer.from("%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n", "latin1"),
      compressed,
      Buffer.from("\nendstream\nendobj\n%%EOF", "latin1")
    ]);

    const extracted = extractTextFromPdfBuffer(fakePdf);
    expect(extracted).toContain("US FOODS INC");
    expect(extracted).toContain("3,480.50");
    expect(extracted).toContain("FUEL SURCHARGE");
  });

  it("analyzes real CSV invoices, avoids double-annualizing same vendor, and scales by locations", async () => {
    const syscoWeek1 = [
      "vendor,invoice_number,description,qty,unit_price,extended_usd",
      "Sysco Atlanta,INV-1001,CHICKEN BREAST 40LB,6,110.00,660.00",
      "Sysco Atlanta,INV-1001,CANOLA FRYING OIL 35LB,8,48.00,384.00",
      "Sysco Atlanta,INV-1001,FUEL SURCHARGE,1,25.00,25.00"
    ].join("\n");

    const syscoWeek2 = [
      "vendor,invoice_number,description,qty,unit_price,extended_usd",
      "Sysco Atlanta,INV-1002,CHICKEN BREAST 40LB,6,118.00,708.00",
      "Sysco Atlanta,INV-1002,CANOLA FRYING OIL 35LB,8,50.00,400.00",
      "Sysco Atlanta,INV-1002,FUEL SURCHARGE,1,27.00,27.00"
    ].join("\n");

    const depotWeek1 = [
      "vendor,invoice_number,description,qty,unit_price,extended_usd",
      "Restaurant Depot,RD-2001,ROYAL BASMATI RICE 40LB,10,45.00,450.00",
      "Restaurant Depot,RD-2001,UNSALTED BUTTER 36LB,3,150.00,450.00",
      "Restaurant Depot,RD-2001,DELIVERY CHARGE,1,15.00,15.00"
    ].join("\n");

    const singleLoc = await analyzeUploadedAuditFiles({
      files: [
        { fileName: "sysco-w1.csv", mimeType: "text/csv", bytes: Buffer.from(syscoWeek1, "utf8") },
        { fileName: "sysco-w2.csv", mimeType: "text/csv", bytes: Buffer.from(syscoWeek2, "utf8") },
        { fileName: "depot-w1.csv", mimeType: "text/csv", bytes: Buffer.from(depotWeek1, "utf8") }
      ],
      locationCount: 1,
      restaurantName: "Peachtree Spice Kitchen"
    });

    const threeLoc = await analyzeUploadedAuditFiles({
      files: [
        { fileName: "sysco-w1.csv", mimeType: "text/csv", bytes: Buffer.from(syscoWeek1, "utf8") },
        { fileName: "sysco-w2.csv", mimeType: "text/csv", bytes: Buffer.from(syscoWeek2, "utf8") },
        { fileName: "depot-w1.csv", mimeType: "text/csv", bytes: Buffer.from(depotWeek1, "utf8") }
      ],
      locationCount: 3,
      restaurantName: "Peachtree Spice Kitchen"
    });

    expect(singleLoc.extractionMode).toBe("DETERMINISTIC_TEXT_PARSE");
    expect(singleLoc.filesAnalyzed).toBe(3);
    expect(singleLoc.detectedVendors).toEqual(["Sysco", "Restaurant Depot"]);
    expect(singleLoc.totalRecoverableAnnualMillicents).toBeGreaterThan(0n);
    // 2 Sysco invoices averaged (~$1,102/wk) + 1 Depot ($915/wk) = ~$2,017/wk * 52 = ~$104,884/yr (not $162K)
    expect(singleLoc.totalSpendAnalyzedMillicents).toBeLessThan(12_000_000_000n);
    expect(threeLoc.totalRecoverableAnnualMillicents).toBe(singleLoc.totalRecoverableAnnualMillicents * 3n);
    expect(singleLoc.sampleDisputeDraft.subject).toContain("Peachtree Spice Kitchen");
  });

  it("falls back cleanly to benchmark estimate for opaque image uploads without ANTHROPIC_API_KEY", async () => {
    const prevKey = process.env["ANTHROPIC_API_KEY"];
    delete process.env["ANTHROPIC_API_KEY"];
    try {
      const res = await analyzeUploadedAuditFiles({
        files: [
          {
            fileName: "us-foods-photo.jpg",
            mimeType: "image/jpeg",
            bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
          }
        ],
        locationCount: 2,
        restaurantName: "Demo Bistro"
      });
      expect(res.extractionMode).toBe("BENCHMARK_ESTIMATE");
      expect(res.detectedVendors).toEqual(["US Foods"]);
      expect(res.totalRecoverableAnnualMillicents).toBeGreaterThan(0n);
      expect(res.paybackDays).toBeGreaterThanOrEqual(2);
    } finally {
      if (prevKey !== undefined) process.env["ANTHROPIC_API_KEY"] = prevKey;
    }
  });
});
