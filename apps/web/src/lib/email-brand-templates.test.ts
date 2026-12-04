import { describe, expect, it } from "vitest";
import {
  buildOutlookComposeUrl,
  buildOutlookSignatureHtml,
  buildOutlookSignaturePlainText,
  getCashCallEmailTemplates
} from "./email-brand-templates";

describe("email-brand-templates (CashCall Outlook Signature & Branded Templates)", () => {
  it("renders table-based Outlook-safe HTML signatures for founder, support & info mailboxes", () => {
    const founderHtml = buildOutlookSignatureHtml("founder");
    expect(founderHtml).toContain("<table");
    expect(founderHtml).toContain("https://cashcall.io/cashcall-logo.png");
    expect(founderHtml).toContain("founder@cashcall.io");
    expect(founderHtml).toContain("Syam Ameya");
    expect(founderHtml).toContain("https://cashcall.io/sandbox");
    expect(founderHtml).toContain("https://cashcall.io/audit-free");
    expect(founderHtml).toContain("https://cashcall.io/partners");

    const supportHtml = buildOutlookSignatureHtml("support");
    expect(supportHtml).toContain("support@cashcall.io");

    const infoHtml = buildOutlookSignatureHtml("info");
    expect(infoHtml).toContain("info@cashcall.io");

    const plain = buildOutlookSignaturePlainText("founder");
    expect(plain).toContain("Syam Ameya");
    expect(plain).toContain("founder@cashcall.io");
  });

  it("provides 4 professional branded email templates and valid Outlook Web deeplinks", () => {
    const templates = getCashCallEmailTemplates();
    expect(templates).toHaveLength(4);
    for (const t of templates) {
      expect(t.subject.length).toBeGreaterThan(15);
      expect(t.plainBody.length).toBeGreaterThan(150);
      expect(t.htmlBody).toContain("cashcall-logo.png");
    }

    const url = buildOutlookComposeUrl({
      to: "info@windhambrannon.com",
      subject: "CashCall Pilot",
      body: "Hello team"
    });
    expect(url.startsWith("https://outlook.office.com/mail/deeplink/compose?")).toBe(true);
    expect(url).toContain("to=info%40windhambrannon.com");
    expect(url).toContain("subject=CashCall%20Pilot");
  });
});
