/**
 * CashCall v2.0 — Phase 9 Fintech Hooks-Only API & Quarantine Tests
 *
 * Verifies:
 *   1. Legacy execution endpoints (/api/ap/pay, /api/ap/net-terms, /api/gpo/enroll)
 *      require verified session (401) and return HTTP 501 (Hooks Only — zero live
 *      money movement, zero credit origination, zero third-party data sharing).
 *   2. Read-only roles (CPA_READONLY, LENDER_VIEWER) cannot mutate any Fintech hook.
 *   3. Vendor W-9/1099 hook, invoice payable status gate (W-9 + math), append-only
 *      balanced double-entry ledger (422 unbalanced, 409 locked period, 201 balanced),
 *      and append-only consent ledger (OWNER only, chronological GRANTED -> REVOKED).
 *   4. Upgraded /dashboard/bill-pay, /dashboard/financing & /dashboard/gpo remove
 *      legacy live payment/credit/GPO claims.
 */

import fs from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const consentRows: Array<Record<string, unknown>> = [];
const ledgerRows: Array<Record<string, unknown>> = [];

vi.mock("@neondatabase/serverless", () => ({
  neon: () =>
    Object.assign(
      async (strings: TemplateStringsArray) => {
        const text = strings.join("?");
        if (text.includes("FROM auth_sessions")) return [{ ok: 1 }];
        if (text.includes("information_schema.schemata")) return [{ ok: 1 }];
        return [];
      },
      {
        query: (sqlText: string, params?: unknown[]) => ({ sqlText, params: params ?? [] }),
        transaction: async (queries: Array<{ sqlText: string; params?: unknown[] }>) =>
          queries.map((q) => {
            const s = q.sqlText;
            const p = q.params ?? [];
            if (s.includes("set_config")) return [];

            // Vendors upsert
            if (s.includes("INSERT INTO") && s.includes(".vendors")) {
              return [
                {
                  id: String(p[0]),
                  name: String(p[1]),
                  w9_status: String(p[6]),
                  is_1099_eligible: Boolean(p[11]),
                  tax_id_last4: p[9] ? String(p[9]) : null,
                  payable_enabled: Boolean(p[12])
                }
              ];
            }

            // Invoice lookup for payable transition
            if (s.includes(".invoices i") && s.includes("WHERE i.id = $1")) {
              const id = String(p[0]);
              if (id === "inv_missing_w9") {
                return [
                  {
                    id,
                    status: "VERIFIED",
                    math_verified: true,
                    payable_status: "PENDING_APPROVAL",
                    total_mc: "80000000", // $800
                    payable_approved_by_user_id: "usr_owner",
                    payable_second_approver_user_id: null,
                    w9_status: "MISSING",
                    is_1099_eligible: true
                  }
                ];
              }
              if (id === "inv_ready_ok") {
                return [
                  {
                    id,
                    status: "VERIFIED",
                    math_verified: true,
                    payable_status: "PENDING_APPROVAL",
                    total_mc: "80000000", // $800
                    payable_approved_by_user_id: "usr_owner",
                    payable_second_approver_user_id: null,
                    w9_status: "VERIFIED",
                    is_1099_eligible: true
                  }
                ];
              }
              return [];
            }

            // Locked accounting periods lookup
            if (s.includes(".accounting_periods") && s.includes("status = 'LOCKED'")) {
              return [
                {
                  location_id: "loc_hotel_1",
                  period_start: "2026-10-01",
                  period_end: "2026-10-31",
                  status: "LOCKED"
                }
              ];
            }

            // Insert ledger entry
            if (s.includes("INSERT INTO") && s.includes(".fintech_double_entry_ledger")) {
              ledgerRows.push({
                id: p[0],
                entry_group_id: p[1],
                location_id: p[2],
                business_date: p[3]
              });
              return [];
            }

            // Insert consent ledger entry
            if (s.includes("INSERT INTO") && s.includes(".tenant_consent_ledger")) {
              consentRows.push({
                id: String(p[0]),
                consent_scope: String(p[1]),
                action: String(p[2]),
                actor_user_id: String(p[3]),
                actor_role: String(p[4]),
                policy_version: String(p[5]),
                consent_text_sha256: String(p[6]),
                partner_name: p[8] ? String(p[8]) : null,
                created_at: `2026-12-14T10:0${consentRows.length}:00Z`
              });
              return [];
            }

            // Select consent history
            if (s.includes("FROM") && s.includes(".tenant_consent_ledger")) {
              return [...consentRows].reverse();
            }

            return [];
          })
      }
    )
}));

import { NextRequest } from "next/server";
import { POST as postLegacyApPay } from "../../apps/web/src/app/api/ap/pay/route.js";
import { POST as postLegacyNetTerms } from "../../apps/web/src/app/api/ap/net-terms/route.js";
import { POST as postLegacyGpoEnroll } from "../../apps/web/src/app/api/gpo/enroll/route.js";
import { POST as postVendorHook } from "../../apps/web/src/app/api/fintech/vendors/route.js";
import { PATCH as patchPayableHook } from "../../apps/web/src/app/api/fintech/payables/route.js";
import { POST as postLedgerHook } from "../../apps/web/src/app/api/fintech/ledger/route.js";
import { GET as getConsentHook, POST as postConsentHook } from "../../apps/web/src/app/api/fintech/consent/route.js";
import { SESSION_COOKIE, signSession, type SessionRole } from "../../apps/web/src/lib/auth-core.js";

const TEST_SECRET = "phase9-fintech-hooks-test-secret-0123456789abcdef";

async function signedReq(
  url: string,
  role: SessionRole,
  method: "GET" | "POST" | "PATCH",
  body?: unknown
): Promise<NextRequest> {
  const token = await signSession(
    {
      sid: `sid-p9-${role}-0123456789abcdef0123456789`,
      uid: `usr_${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@example.com`,
      role,
      tenantId: "ten_phase9_test",
      tenantSlug: "phase9-hospitality",
      locations: [],
      exp: Math.floor(Date.now() / 1000) + 600
    },
    TEST_SECRET
  );
  const init: { method: string; headers: Record<string, string>; body?: string } = {
    method,
    headers: { cookie: `${SESSION_COOKIE}=${token}` }
  };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return new NextRequest(url, init);
}

describe("Phase 9 — Fintech Hooks-Only APIs & Legacy Execution Quarantine", () => {
  beforeAll(() => {
    process.env["SESSION_SECRET"] = TEST_SECRET;
    process.env["DATABASE_URL"] = "postgres://phase9-test";
  });

  beforeEach(() => {
    consentRows.length = 0;
    ledgerRows.length = 0;
  });

  it("quarantines /api/ap/pay, /api/ap/net-terms, and /api/gpo/enroll with 401 unauthenticated and 501 hooks-only", async () => {
    // Unauthenticated rejected 401
    expect((await postLegacyApPay(new NextRequest("https://app.cashcall.io/api/ap/pay", { method: "POST" }))).status).toBe(401);
    expect((await postLegacyNetTerms(new NextRequest("https://app.cashcall.io/api/ap/net-terms", { method: "POST" }))).status).toBe(401);
    expect((await postLegacyGpoEnroll(new NextRequest("https://app.cashcall.io/api/gpo/enroll", { method: "POST" }))).status).toBe(401);

    // Authenticated OWNER receives HTTP 501 Hooks-Only disabled response (zero money/credit/data sharing)
    const payRes = await postLegacyApPay(await signedReq("https://app.cashcall.io/api/ap/pay", "OWNER", "POST", {}));
    expect(payRes.status).toBe(501);
    expect(((await payRes.json()) as { error: string }).error).toBe("FINTECH_EXECUTION_DISABLED_HOOKS_ONLY");

    const ntRes = await postLegacyNetTerms(await signedReq("https://app.cashcall.io/api/ap/net-terms", "OWNER", "POST", {}));
    expect(ntRes.status).toBe(501);
    expect(((await ntRes.json()) as { error: string }).error).toBe("FINTECH_CREDIT_DISABLED_HOOKS_ONLY");

    const gpoRes = await postLegacyGpoEnroll(await signedReq("https://app.cashcall.io/api/gpo/enroll", "OWNER", "POST", {}));
    expect(gpoRes.status).toBe(501);
    expect(((await gpoRes.json()) as { error: string }).error).toBe("FINTECH_DATA_SHARING_DISABLED_HOOKS_ONLY");
  });

  it("blocks CPA_READONLY and LENDER_VIEWER from mutating all 4 Fintech hook endpoints", async () => {
    for (const role of ["CPA_READONLY", "LENDER_VIEWER"] as const) {
      expect(
        (await postVendorHook(await signedReq("https://app.cashcall.io/api/fintech/vendors", role, "POST", { name: "HD Supply" }))).status
      ).toBe(403);
      expect(
        (await patchPayableHook(await signedReq("https://app.cashcall.io/api/fintech/payables", role, "PATCH", { invoiceId: "inv_1", targetPayableStatus: "APPROVED_PAYABLE" }))).status
      ).toBe(403);
      expect(
        (await postLedgerHook(await signedReq("https://app.cashcall.io/api/fintech/ledger", role, "POST", {}))).status
      ).toBe(403);
      expect(
        (await postConsentHook(await signedReq("https://app.cashcall.io/api/fintech/consent", role, "POST", {}))).status
      ).toBe(403);
    }
  });

  it("executes Vendor W-9, Payable Status gate, Append-Only Double-Entry Ledger & Append-Only Consent Ledger cleanly", async () => {
    // 1. Vendor W-9/1099 metadata hook
    const vRes = await postVendorHook(
      await signedReq("https://app.cashcall.io/api/fintech/vendors", "OWNER", "POST", {
        name: "HD Supply Hospitality",
        vendorType: "CAPEX_PIP",
        w9Status: "VERIFIED",
        is1099Eligible: true,
        taxIdLast4: "4821",
        payableEnabled: true
      })
    );
    expect(vRes.status).toBe(201);
    const vData = (await vRes.json()) as { vendor: { w9Status: string; taxIdLast4: string } };
    expect(vData.vendor.w9Status).toBe("VERIFIED");
    expect(vData.vendor.taxIdLast4).toBe("4821");

    // 2. Payable status blocks 1099 vendor missing W-9 (422) and succeeds when W-9 verified (200)
    const blockedPayable = await patchPayableHook(
      await signedReq("https://app.cashcall.io/api/fintech/payables", "OWNER", "PATCH", {
        invoiceId: "inv_missing_w9",
        targetPayableStatus: "APPROVED_PAYABLE"
      })
    );
    expect(blockedPayable.status).toBe(422);
    expect(((await blockedPayable.json()) as { error: string }).error).toBe("VENDOR_W9_REQUIRED_FOR_1099");

    const okPayable = await patchPayableHook(
      await signedReq("https://app.cashcall.io/api/fintech/payables", "OWNER", "PATCH", {
        invoiceId: "inv_ready_ok",
        targetPayableStatus: "APPROVED_PAYABLE"
      })
    );
    expect(okPayable.status).toBe(200);
    expect(((await okPayable.json()) as { payableStatus: string }).payableStatus).toBe("APPROVED_PAYABLE");

    // 3. Double-entry ledger blocks unbalanced (422) and locked period (409), accepts balanced open period (201)
    const unbal = await postLedgerHook(
      await signedReq("https://app.cashcall.io/api/fintech/ledger", "OWNER", "POST", {
        locationId: "loc_hotel_1",
        businessDate: "2026-11-10",
        sourceType: "INVOICE_ACCRUAL",
        sourceId: "inv_ready_ok",
        lines: [
          { accountCode: "5100", accountName: "Supplies", debitUsd: "800.00", creditUsd: "0.00" },
          { accountCode: "2000", accountName: "Accounts Payable", debitUsd: "0.00", creditUsd: "799.99" }
        ]
      })
    );
    expect(unbal.status).toBe(422);

    const lockedPeriod = await postLedgerHook(
      await signedReq("https://app.cashcall.io/api/fintech/ledger", "OWNER", "POST", {
        locationId: "loc_hotel_1",
        businessDate: "2026-10-15",
        sourceType: "INVOICE_ACCRUAL",
        sourceId: "inv_ready_ok",
        lines: [
          { accountCode: "5100", accountName: "Supplies", debitUsd: "800.00", creditUsd: "0.00" },
          { accountCode: "2000", accountName: "Accounts Payable", debitUsd: "0.00", creditUsd: "800.00" }
        ]
      })
    );
    expect(lockedPeriod.status).toBe(409);

    const balanced = await postLedgerHook(
      await signedReq("https://app.cashcall.io/api/fintech/ledger", "OWNER", "POST", {
        locationId: "loc_hotel_1",
        businessDate: "2026-11-10",
        sourceType: "INVOICE_ACCRUAL",
        sourceId: "inv_ready_ok",
        lines: [
          { accountCode: "5100", accountName: "Supplies", debitUsd: "800.00", creditUsd: "0.00" },
          { accountCode: "2000", accountName: "Accounts Payable", debitUsd: "0.00", creditUsd: "800.00" }
        ]
      })
    );
    expect(balanced.status).toBe(201);
    expect(ledgerRows.length).toBe(2);

    // 4. Consent ledger blocks AP_CLERK (403), lets OWNER append GRANTED then REVOKED -> active=false
    const clerkConsent = await postConsentHook(
      await signedReq("https://app.cashcall.io/api/fintech/consent", "AP_CLERK", "POST", {
        consentScope: "GPO_REBATE_BENCHMARKING",
        action: "GRANTED",
        policyVersion: "2026-12-v2",
        disclosureText: "Explicit opt-in disclosure text for testing consent ledger."
      })
    );
    expect(clerkConsent.status).toBe(403);

    const grant = await postConsentHook(
      await signedReq("https://app.cashcall.io/api/fintech/consent", "OWNER", "POST", {
        consentScope: "GPO_REBATE_BENCHMARKING",
        action: "GRANTED",
        policyVersion: "2026-12-v2",
        disclosureText: "Explicit opt-in disclosure text for testing consent ledger."
      })
    );
    expect(grant.status).toBe(201);

    const revoke = await postConsentHook(
      await signedReq("https://app.cashcall.io/api/fintech/consent", "OWNER", "POST", {
        consentScope: "GPO_REBATE_BENCHMARKING",
        action: "REVOKED",
        policyVersion: "2026-12-v2",
        disclosureText: "Explicit revocation disclosure text for testing consent ledger."
      })
    );
    expect(revoke.status).toBe(201);

    const listRes = await getConsentHook(
      await signedReq("https://app.cashcall.io/api/fintech/consent", "CPA_READONLY", "GET")
    );
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      effectiveStates: Array<{ scope: string; active: boolean; historyCount: number }>;
    };
    const gpo = listData.effectiveStates.find((s) => s.scope === "GPO_REBATE_BENCHMARKING");
    expect(gpo?.active).toBe(false);
    expect(gpo?.historyCount).toBe(2);
  });

  it("removes legacy live money/credit/GPO claims from /dashboard/bill-pay, /financing, and /gpo", () => {
    for (const rel of [
      "apps/web/src/app/dashboard/bill-pay/page.tsx",
      "apps/web/src/app/dashboard/financing/page.tsx",
      "apps/web/src/app/dashboard/gpo/page.tsx"
    ]) {
      const text = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      expect(text).not.toContain("Kanmon");
      expect(text).not.toContain("Dining Alliance");
      expect(text).not.toContain("165,000+ SKUs");
      expect(text).toContain("requirePageSession");
    }
  });
});
