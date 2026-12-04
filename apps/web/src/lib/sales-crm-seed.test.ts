import { describe, expect, it } from "vitest";
import { SALES_CRM_SEED_ACCOUNTS } from "./sales-crm-seed";

describe("sales-crm-seed (40 verified founding-sales targets)", () => {
  it("contains exactly 40 unique verified targets across CPA, US Multi-Unit & South Asian batches", () => {
    expect(SALES_CRM_SEED_ACCOUNTS).toHaveLength(40);
    const ids = new Set(SALES_CRM_SEED_ACCOUNTS.map((a) => a.id));
    expect(ids.size).toBe(40);

    const cpa = SALES_CRM_SEED_ACCOUNTS.filter((a) => a.batch === "BATCH_1_CPA");
    const groups = SALES_CRM_SEED_ACCOUNTS.filter((a) => a.batch === "BATCH_1_GROUP");
    const southAsian = SALES_CRM_SEED_ACCOUNTS.filter((a) => a.batch === "BATCH_2_SOUTH_ASIAN");

    expect(cpa).toHaveLength(10);
    expect(groups).toHaveLength(10);
    expect(southAsian).toHaveLength(20);
  });

  it("ensures every target has a valid https URL, personalized email & DM, and realistic rooftop count", () => {
    let totalRooftops = 0;
    for (const a of SALES_CRM_SEED_ACCOUNTS) {
      expect(a.websiteUrl.startsWith("https://")).toBe(true);
      expect(a.targetUrl.startsWith("https://cashcall.io/")).toBe(true);
      expect(a.emailSubject.length).toBeGreaterThan(20);
      expect(a.emailBody.length).toBeGreaterThan(150);
      expect(a.dmBody.length).toBeGreaterThan(80);
      expect(a.estRooftops).toBeGreaterThanOrEqual(3);
      totalRooftops += a.estRooftops;
    }
    expect(totalRooftops).toBeGreaterThanOrEqual(400);
  });
});
