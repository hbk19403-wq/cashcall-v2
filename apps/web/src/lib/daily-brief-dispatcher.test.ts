import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import { computeDailyProfitDigestSummary } from "@cashcall/integrations";
import { renderDailyProfitEmailHtml } from "./daily-brief-dispatcher";

describe("daily-brief-dispatcher (6:00 AM Daily Profit Brief Email)", () => {
  it("renders exact owner daily earnings ($/day), gross margin %, prime cost % and escapes HTML", () => {
    const summary = computeDailyProfitDigestSummary({
      restaurantName: "HBK <Atlanta> & Grill",
      businessDate: "2026-12-03",
      netSalesMillicents: parseDollarsToMillicents("8000.00"),
      cogsMillicents: parseDollarsToMillicents("2112.00"),
      burdenedLaborMillicents: parseDollarsToMillicents("2240.00"),
      dailyOperatingOverheadMillicents: parseDollarsToMillicents("1197.60")
    });

    const html = renderDailyProfitEmailHtml({ summary, isLiveData: true });
    expect(html).toContain("HBK &lt;Atlanta&gt; &amp; Grill");
    expect(html).not.toContain("<Atlanta>");
    expect(html).toContain(summary.formatted.ownerMadePerDay);
    expect(html).toContain(summary.formatted.grossMarginPct);
    expect(html).toContain(summary.formatted.primeCostPct);
    expect(html).toContain("https://cashcall.io/dashboard");
    expect(html).toContain("LIVE STORE LEDGER");
  });
});
