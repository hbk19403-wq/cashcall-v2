/**
 * CashCall v2.0 — Public Surface Alignment & Support-Access Session-Isolation Tests
 *
 * Verifies:
 *   1. POST & DELETE /api/security/support-access fail closed without a verified OWNER session,
 *      ignore any client-supplied tenantId/grantedByUserId in the request body, and block
 *      cross-tenant grant revocation.
 *   2. Public secondary pages (/investors, /security, /partners, /sandbox, /privacy) and AppShell
 *      prevent unauthenticated 401 fetches, hide authenticated chrome/controls when signed out,
 *      reflect both Restaurants and Hotels & Motels (20-150 keys), and keep FinTech honest.
 */

import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@neondatabase/serverless", () => ({
  neon: () => async (strings: TemplateStringsArray) => {
    const text = strings.join("?");
    if (text.includes("FROM auth_sessions")) return [{ ok: 1 }];
    return [];
  }
}));

import { NextRequest } from "next/server";
import { SESSION_COOKIE, resolveRedeemedRole, signSession } from "../../apps/web/src/lib/auth-core";
import { POST as supportPost, DELETE as supportDelete } from "../../apps/web/src/app/api/security/support-access/route";

const TEST_SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef";
const REPO_ROOT = path.resolve(__dirname, "../..");

async function cookieFor(role: "OWNER" | "GM" | "CPA_READONLY", tenantId: string, uid: string): Promise<string> {
  const token = await signSession(
    {
      sid: `sid_${uid}_${tenantId}_1234567890`,
      uid,
      email: `${uid}@example.com`,
      role,
      tenantId,
      tenantSlug: tenantId,
      locations: [],
      exp: Math.floor(Date.now() / 1000) + 3600
    },
    TEST_SECRET
  );
  return `${SESSION_COOKIE}=${token}`;
}

describe("Support-Access Session & Tenant Isolation (/api/security/support-access)", () => {
  beforeAll(() => {
    process.env["SESSION_SECRET"] = TEST_SECRET;
    process.env["DATABASE_URL"] = "postgres://unit-test:unit-test@localhost:5432/test";
  });

  it("rejects unauthenticated requests with 401 and non-OWNER roles with 403", async () => {
    const unauth = await supportPost(
      new NextRequest("https://cashcall.io/api/security/support-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "READ_ONLY", reason: "Need help", durationMinutes: 60 })
      })
    );
    expect(unauth.status).toBe(401);

    const gmCookie = await cookieFor("GM", "ten_alpha", "usr_gm_1");
    const gmRes = await supportPost(
      new NextRequest("https://cashcall.io/api/security/support-access", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: gmCookie },
        body: JSON.stringify({ scope: "READ_ONLY", reason: "GM attempt", durationMinutes: 60 })
      })
    );
    expect(gmRes.status).toBe(403);

    const cpaCookie = await cookieFor("CPA_READONLY", "ten_alpha", "usr_cpa_1");
    const cpaRes = await supportPost(
      new NextRequest("https://cashcall.io/api/security/support-access", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cpaCookie },
        body: JSON.stringify({ scope: "READ_ONLY", reason: "CPA attempt", durationMinutes: 60 })
      })
    );
    expect(cpaRes.status).toBe(403);
  });

  it("derives tenantId & grantedByUserId solely from verified session and blocks cross-tenant revoke", async () => {
    const ownerA = await cookieFor("OWNER", "ten_alpha", "usr_owner_a");
    const ownerB = await cookieFor("OWNER", "ten_beta", "usr_owner_b");

    // Attempt to spoof tenantId and grantedByUserId in the request body
    const createRes = await supportPost(
      new NextRequest("https://cashcall.io/api/security/support-access", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: ownerA },
        body: JSON.stringify({
          tenantId: "ten_victim",
          grantedByUserId: "usr_victim",
          scope: "READ_ONLY",
          reason: "Owner troubleshooting",
          durationMinutes: 120
        })
      })
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      grant: { id: string; tenantId: string; grantedByUserId: string };
    };
    expect(created.grant.tenantId).toBe("ten_alpha");
    expect(created.grant.grantedByUserId).toBe("usr_owner_a");

    // Tenant B owner MUST NOT be able to revoke Tenant A's support grant
    const crossRevoke = await supportDelete(
      new NextRequest(
        `https://cashcall.io/api/security/support-access?grantId=${encodeURIComponent(created.grant.id)}`,
        { method: "DELETE", headers: { cookie: ownerB } }
      )
    );
    expect(crossRevoke.status).toBe(404);

    // Tenant A owner CAN revoke their own grant
    const ownRevoke = await supportDelete(
      new NextRequest(
        `https://cashcall.io/api/security/support-access?grantId=${encodeURIComponent(created.grant.id)}`,
        { method: "DELETE", headers: { cookie: ownerA } }
      )
    );
    expect(ownRevoke.status).toBe(200);
    expect((await ownRevoke.json()) as { revoked: boolean }).toMatchObject({ revoked: true });
  });
});

describe("Public Secondary Pages & AppShell v2.0 Alignment", () => {
  const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

  it("removes hardcoded tenant identifiers from SupportAccessControl and gates /security controls", () => {
    const ctrl = read("apps/web/src/components/SupportAccessControl.tsx");
    expect(ctrl).not.toContain("tnt_hbk");
    expect(ctrl).not.toContain("usr_hbk_owner_01");

    const secPage = read("apps/web/src/app/security/page.tsx");
    expect(secPage).toContain("6:00 AM");
    expect(secPage).not.toContain("7:00 AM");
    expect(secPage).toContain("isAuthenticated");
  });

  it("prevents unauthenticated 401 client fetches on /investors and reflects 75-table / 55-RLS v2.0", () => {
    const room = read("apps/web/src/components/InvestorDataRoom.tsx");
    expect(room).toContain("if (!isAuthenticated) return;");
    expect(room).toContain("55/55");
    expect(room).not.toContain("17 <code>FORCE RLS</code>");
    expect(room).not.toContain("23 / 23 Vitest");
    expect(room).not.toContain("35+ locations");
  });

  it("gates authenticated dashboard links and SignOutButton inside AppShell", () => {
    const shell = read("apps/web/src/components/AppShell.tsx");
    expect(shell).toContain("isAuthenticated = false");
    expect(shell).toContain("{isAuthenticated ? (");
  });

  it("drives /partners CPA wholesale pricing from @cashcall/pricing-config for both verticals", () => {
    const partners = read("apps/web/src/app/partners/page.tsx");
    expect(partners).toContain('from "@cashcall/pricing-config"');
    expect(partners).toContain("PLANS.CPA_119_ANNUAL");
    expect(partners).toContain("PLANS.HOTEL_CPA_149_ANNUAL");
    expect(partners).not.toContain("GPO\n            CashBack");
    expect(partners).not.toContain("GPO CashBack");
  });

  it("exposes dual-vertical Restaurant and Hotel static samples on /sandbox", () => {
    const demo = read("apps/web/src/components/SandboxInteractiveDemo.tsx");
    expect(demo).toContain("STATIC SAMPLE SANDBOX");
    expect(demo).toContain("HOTEL_SCENARIOS");
    expect(demo).toContain("RevPAR");
    expect(demo).toContain("CPOR");
  });

  it("preserves CPA_READONLY and LENDER_VIEWER roles on invite redemption and never escalates unknown roles to OWNER", () => {
    expect(resolveRedeemedRole("OWNER")).toBe("OWNER");
    expect(resolveRedeemedRole("CPA_READONLY")).toBe("CPA_READONLY");
    expect(resolveRedeemedRole("LENDER_VIEWER")).toBe("LENDER_VIEWER");
    expect(resolveRedeemedRole("GM")).toBe("GM");
    expect(resolveRedeemedRole("UNKNOWN_EVIL_ROLE")).toBe("VIEWER");
    expect(resolveRedeemedRole(null)).toBe("VIEWER");

    const adminInvites = read("apps/web/src/app/api/admin/invites/route.ts");
    expect(adminInvites).toContain('"CPA_READONLY"');
    expect(adminInvites).toContain('"LENDER_VIEWER"');

    const invitePage = read("apps/web/src/app/invite/[token]/page.tsx");
    expect(invitePage).toContain('from "@cashcall/pricing-config"');
    expect(invitePage).toContain("HOTEL_PLANS");
    expect(invitePage).toContain("totalRooms");

    const redeemRoute = read("apps/web/src/app/api/invites/redeem/route.ts");
    expect(redeemRoute).toContain("resolveRedeemedRole");
    expect(redeemRoute).toContain("if (!inv.tenant_id && isStripeConfigured())");

    const sql0010 = read("packages/control-db/sql/0010_trial_requests_hotel_pms.sql");
    expect(sql0010).toContain("'Cloudbeds'");
    expect(sql0010).toContain("'Oracle OPERA'");
  });
});
