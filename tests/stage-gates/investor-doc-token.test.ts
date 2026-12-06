import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  SRS_SAD_DOC_ID,
  signInvestorDocToken,
  verifyInvestorDocToken
} from "../../apps/web/src/lib/investor-doc-token";
import { classifyPath } from "../../apps/web/src/lib/auth-core";

const TEST_SECRET = "a_very_strong_test_session_secret_at_least_64_bytes_long_1234567890";

describe("Gated Investor SRS/SAD PDF token & routing policy", () => {
  it("signs and verifies a valid 15-minute document download token", () => {
    const now = 1_800_000_000;
    const token = signInvestorDocToken(
      { docId: SRS_SAD_DOC_ID, email: "partner@sequoia.example", firm: "Example VC", exp: now + 900 },
      TEST_SECRET
    );
    expect(token.startsWith("docv1.")).toBe(true);

    const claims = verifyInvestorDocToken(token, SRS_SAD_DOC_ID, TEST_SECRET, now + 10);
    expect(claims).toEqual({
      docId: SRS_SAD_DOC_ID,
      email: "partner@sequoia.example",
      firm: "Example VC",
      exp: now + 900
    });
  });

  it("rejects expired, tampered, wrong-docId, wrong-secret, and malformed tokens", () => {
    const now = 1_800_000_000;
    const token = signInvestorDocToken(
      { docId: SRS_SAD_DOC_ID, email: "vp@fund.example", firm: "Fund LP", exp: now + 60 },
      TEST_SECRET
    );

    // Expired
    expect(verifyInvestorDocToken(token, SRS_SAD_DOC_ID, TEST_SECRET, now + 60)).toBeNull();
    expect(verifyInvestorDocToken(token, SRS_SAD_DOC_ID, TEST_SECRET, now + 120)).toBeNull();

    // Wrong docId
    expect(verifyInvestorDocToken(token, "other-doc", TEST_SECRET, now + 5)).toBeNull();

    // Wrong secret
    expect(verifyInvestorDocToken(token, SRS_SAD_DOC_ID, TEST_SECRET + "x", now + 5)).toBeNull();

    // Tampered payload
    const parts = token.split(".");
    const tamperedBody = Buffer.from(
      JSON.stringify({ docId: SRS_SAD_DOC_ID, email: "evil@fund.example", firm: "Evil", exp: now + 99999 })
    ).toString("base64url");
    expect(verifyInvestorDocToken(`${parts[0]}.${tamperedBody}.${parts[2]}`, SRS_SAD_DOC_ID, TEST_SECRET, now + 5)).toBeNull();

    // Malformed / missing
    expect(verifyInvestorDocToken(null, SRS_SAD_DOC_ID, TEST_SECRET, now)).toBeNull();
    expect(verifyInvestorDocToken("v1.abc.def", SRS_SAD_DOC_ID, TEST_SECRET, now)).toBeNull();
    expect(verifyInvestorDocToken("short", SRS_SAD_DOC_ID, TEST_SECRET, now)).toBeNull();
  });

  it("routes investor gate endpoints & blank Mutual NDA as public while keeping confidential PDFs protected", () => {
    expect(classifyPath("/api/investors/srs-access")).toBe("public");
    expect(classifyPath("/api/investors/srs-pdf")).toBe("public");
    expect(classifyPath("/investors/nda")).toBe("public");
    expect(classifyPath("/CashCall_Mutual_NDA.pdf")).toBe("public");
    expect(classifyPath("/.well-known/apple-app-site-association")).toBe("public");
    expect(classifyPath("/.well-known/assetlinks.json")).toBe("public");
    expect(classifyPath("/.well-known/other.json")).toBe("protected-page");
    expect(classifyPath("/CashCall_SRS_SAD_v1.0_PROD.pdf")).toBe("protected-page");
    expect(classifyPath("/private-docs/CashCall_SRS_SAD_v1.0_PROD.pdf")).toBe("protected-page");
  });

  it("ensures MutualNdaDocument contains zero third-party counterparty identifiers", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "apps/web/src/components/MutualNdaDocument.tsx"),
      "utf8"
    );
    const lower = src.toLowerCase();
    for (const forbidden of ["seven tablets", "seventablets", "kishore", "khandavalli", "16803 dallas", "addison, tx", "529 chandler", "villanova"]) {
      expect(lower).not.toContain(forbidden);
    }
    expect(src).not.toMatch(/\b7T\b/);
    expect(src).toContain("REVOLVE INFORMATICS LLC");
    expect(src).toContain("Counterparty Legal Entity Name");
  });
});
