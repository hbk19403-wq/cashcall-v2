/**
 * CashCall v2.0 — <15-Minute Dual-Vertical Onboarding Activation & Hotel PMS Discovery Tests
 */

import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const trialMock = {
  planCode: "HOTEL_CORE_179_ANNUAL",
  pendingPlanCode: "HOTEL_CORE_179_ANNUAL",
  providers: [] as string[],
  totalInvoices: 0,
  whatsappPhone: ""
};

vi.mock("@neondatabase/serverless", () => ({
  neon: () => async (strings: TemplateStringsArray) => {
    const q = strings.join("?");
    if (q.includes("FROM auth_sessions")) return [{ ok: 1 }];
    if (q.includes("FROM tenants t")) {
      return [
        {
          tenant_id: "ten_hotel_01",
          display_name: "Pinecrest Inn & Suites",
          slug: "pinecrest-inn",
          tenant_status: "TRIAL",
          plan_code: trialMock.planCode,
          pending_plan_code: trialMock.pendingPlanCode,
          licensed_locations: 1,
          stripe_subscription_id: null,
          stripe_status: "trialing",
          card_brand: null,
          card_last4: null,
          cancel_at_period_end: false,
          trial_starts_at: "2026-12-20T00:00:00.000Z",
          trial_ends_at: "2027-01-19T00:00:00.000Z",
          trial_locked_at: null
        }
      ];
    }
    if (q.includes("FROM tenant_integration_connections")) {
      return trialMock.providers.map((provider) => ({ provider }));
    }
    if (q.includes("FROM tenant_monthly_usage")) {
      return [{ total_invoices: trialMock.totalInvoices }];
    }
    return [];
  }
}));

vi.mock("../../apps/web/src/lib/digest-repo", () => ({
  loadUserNotificationPreferences: async () => ({
    locationId: null,
    whatsappEnabled: trialMock.whatsappPhone.length > 0,
    whatsappPhoneE164: trialMock.whatsappPhone,
    smsFallbackEnabled: false,
    smsPhoneE164: "",
    emailEnabled: false,
    dailyBriefLocalTime: "06:00",
    skipWhenPartial: false,
    timezoneOverride: "America/New_York",
    alertOnPriceSpike: true,
    alertOnOvertime: true
  })
}));

import { NextRequest } from "next/server";
import { SESSION_COOKIE, signSession } from "../../apps/web/src/lib/auth-core";
import { GET as getTrialStatus } from "../../apps/web/src/app/api/trial/status/route";

const REPO_ROOT = path.resolve(__dirname, "../..");
const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";

async function signedCookie(): Promise<string> {
  const token = await signSession(
    {
      sid: "sid_hotel_owner_0123456789abcdef",
      uid: "usr_hotel_owner",
      email: "owner@pinecrestinn.example",
      role: "OWNER",
      tenantId: "ten_hotel_01",
      tenantSlug: "pinecrest-inn",
      locations: [],
      exp: Math.floor(Date.now() / 1000) + 3600
    },
    TEST_SECRET
  );
  return `${SESSION_COOKIE}=${token}`;
}

describe("Dual-Vertical <15-Minute Onboarding Activation", () => {
  beforeEach(() => {
    process.env["DATABASE_URL"] = "postgres://unit-test:unit-test@localhost:5432/control";
    process.env["SESSION_SECRET"] = TEST_SECRET;
    trialMock.planCode = "HOTEL_CORE_179_ANNUAL";
    trialMock.pendingPlanCode = "HOTEL_CORE_179_ANNUAL";
    trialMock.providers = [];
    trialMock.totalInvoices = 0;
    trialMock.whatsappPhone = "";
  });

  it("enforces fail-closed auth and computes real 0/3 -> 3/3 Hotel onboarding progress from live DB signals", async () => {
    const unauth = await getTrialStatus(new NextRequest("https://cashcall.io/api/trial/status"));
    expect(unauth.status).toBe(401);

    const cookie = await signedCookie();

    // 0/3 initial state
    const r0 = await getTrialStatus(
      new NextRequest("https://cashcall.io/api/trial/status", { headers: { cookie } })
    );
    expect(r0.status).toBe(200);
    const j0 = (await r0.json()) as {
      vertical: string;
      onboarding: {
        salesOrAuditConnected: boolean;
        firstInvoiceUploaded: boolean;
        digestEnabled: boolean;
        completedSteps: number;
        totalSteps: number;
      };
    };
    expect(j0.vertical).toBe("HOTEL");
    expect(j0.onboarding.salesOrAuditConnected).toBe(false);
    expect(j0.onboarding.firstInvoiceUploaded).toBe(false);
    expect(j0.onboarding.digestEnabled).toBe(false);
    expect(j0.onboarding.completedSteps).toBe(0);
    expect(j0.onboarding.totalSteps).toBe(3);

    // 3/3 live completion (PMS connected + 1 invoice OCR + WhatsApp E.164 enabled)
    trialMock.providers = ["PMS_NIGHT_AUDIT"];
    trialMock.totalInvoices = 1;
    trialMock.whatsappPhone = "+17175550199";

    const r3 = await getTrialStatus(
      new NextRequest("https://cashcall.io/api/trial/status", { headers: { cookie } })
    );
    expect(r3.status).toBe(200);
    const j3 = (await r3.json()) as typeof j0;
    expect(j3.onboarding.salesOrAuditConnected).toBe(true);
    expect(j3.onboarding.firstInvoiceUploaded).toBe(true);
    expect(j3.onboarding.digestEnabled).toBe(true);
    expect(j3.onboarding.completedSteps).toBe(3);
  });

  it("renders dual-vertical 3-step onboarding checklist on /dashboard and Hotel PMS quick-link on /settings/integrations", () => {
    const bannerSrc = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/components/TrialBannerAndOnboarding.tsx"),
      "utf8"
    );
    expect(bannerSrc).toContain("Upload Night Audit");
    expect(bannerSrc).toContain("/dashboard/invoices?firstScan=1");
    expect(bannerSrc).toContain("/settings/notifications");
    expect(bannerSrc).toContain("FIRST 50 FOUNDING LOCATIONS");

    const intPageSrc = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/settings/integrations/page.tsx"),
      "utf8"
    );
    expect(intPageSrc).toContain("Opera, Cloudbeds, Choice, Wyndham");
    expect(intPageSrc).toContain('href="/dashboard/hotel"');
    expect(intPageSrc).toContain('href="/dashboard/reconciliation"');
  });
});
