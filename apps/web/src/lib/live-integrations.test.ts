import { describe, expect, it } from "vitest";
import {
  buildCloverAuthorizeUrl,
  buildQboAuthorizeUrl,
  buildSquareAuthorizeUrl,
  buildXeroAuthorizeUrl,
  decryptIntegrationTokens,
  encryptIntegrationTokens,
  parsePayrollRegisterCsv,
  parseToastDailySalesInput
} from "./live-integrations";

describe("live-integrations (QBO OAuth, Square OAuth, Toast Day-1 Sync & AES-256-GCM Vault)", () => {
  const secret = "test-master-secret-32-chars-minimum-0123456789";

  it("encrypts OAuth tokens with per-tenant AES-256-GCM and blocks cross-tenant or cross-provider decryption", () => {
    const sealed = encryptIntegrationTokens({
      tenantId: "ten_alpha",
      provider: "QBO",
      bundle: {
        accessToken: "eyJ_qbo_access_token",
        refreshToken: "AB11_qbo_refresh_token",
        realmId: "9130350000123456"
      },
      masterSecret: secret
    });

    const ok = decryptIntegrationTokens({
      tenantId: "ten_alpha",
      provider: "QBO",
      ...sealed,
      masterSecret: secret
    });
    expect(ok?.accessToken).toBe("eyJ_qbo_access_token");
    expect(ok?.realmId).toBe("9130350000123456");

    // Cross-tenant decryption MUST fail (HKDF key + AAD mismatch)
    const crossTenant = decryptIntegrationTokens({
      tenantId: "ten_beta",
      provider: "QBO",
      ...sealed,
      masterSecret: secret
    });
    expect(crossTenant).toBeNull();

    // Cross-provider decryption MUST fail (AAD mismatch)
    const crossProvider = decryptIntegrationTokens({
      tenantId: "ten_alpha",
      provider: "SQUARE",
      ...sealed,
      masterSecret: secret
    });
    expect(crossProvider).toBeNull();
  });

  it("builds standards-compliant Intuit QBO and Square OAuth 2.0 authorize URLs", () => {
    const qboUrl = buildQboAuthorizeUrl({
      state: "csrf_state_token_123456",
      origin: "https://cashcall.io",
      clientId: "AB_intuit_client"
    });
    expect(qboUrl).toContain("https://appcenter.intuit.com/connect/oauth2?");
    expect(qboUrl).toContain("client_id=AB_intuit_client");
    expect(qboUrl).toContain("scope=com.intuit.quickbooks.accounting");
    expect(qboUrl).toContain(encodeURIComponent("https://cashcall.io/api/integrations/qbo/callback"));

    const sqUrl = buildSquareAuthorizeUrl({
      state: "sq_state_token_123456",
      origin: "https://cashcall.io",
      appId: "sq0idp-test-app",
      env: "PRODUCTION"
    });
    expect(sqUrl).toContain("https://connect.squareup.com/oauth2/authorize?");
    expect(sqUrl).toContain("client_id=sq0idp-test-app");
    expect(sqUrl).toContain("PAYMENTS_READ");
  });

  it("parses both Toast Daily Sales CSV exports and Toast Daily Summary emails in exact bigint millicents", () => {
    const csv = [
      "Business Date,Gross Sales,Discounts,Net Sales,Sales Tax,Tips,3PD Commissions",
      "2026-12-02,$9100.00,$300.00,$8800.00,$704.00,$1250.50,$410.25"
    ].join("\n");
    const parsedCsv = parseToastDailySalesInput(csv);
    expect(parsedCsv.sourceMode).toBe("TOAST_CSV");
    expect(parsedCsv.businessDate).toBe("2026-12-02");
    expect(parsedCsv.netSalesMillicents).toBe(880_000_000n);
    expect(parsedCsv.tipsMillicents).toBe(125_050_000n);
    expect(parsedCsv.thirdPartyCommMillicents).toBe(41_025_000n);

    const emailText = [
      "Toast Daily Sales Summary",
      "Business Date: 2026-12-01",
      "Gross Sales: $7,500.25",
      "Net Sales: $7,210.50",
      "3PD Commissions: $325.00"
    ].join("\n");
    const parsedEmail = parseToastDailySalesInput(emailText);
    expect(parsedEmail.sourceMode).toBe("TOAST_EMAIL");
    expect(parsedEmail.businessDate).toBe("2026-12-01");
    expect(parsedEmail.netSalesMillicents).toBe(721_050_000n);
    expect(parsedEmail.thirdPartyCommMillicents).toBe(32_500_000n);
  });

  it("builds Clover & Xero OAuth 2.0 URLs and parses ADP/Gusto payroll registers into prorated daily burdened labor", () => {
    const cloverUrl = buildCloverAuthorizeUrl({
      state: "clv_state_123456",
      origin: "https://cashcall.io",
      appId: "CLV_APP_99",
      env: "PRODUCTION"
    });
    expect(cloverUrl).toContain("https://www.clover.com/oauth/v2/authorize?");
    expect(cloverUrl).toContain("client_id=CLV_APP_99");

    const xeroUrl = buildXeroAuthorizeUrl({
      state: "xero_state_123456",
      origin: "https://cashcall.io",
      clientId: "XERO_CLIENT_88"
    });
    expect(xeroUrl).toContain("https://login.xero.com/identity/connect/authorize?");
    expect(xeroUrl).toContain("accounting.transactions");

    const adpCsv = [
      "period_start,period_end,employee_id,reg_pay,ot_pay,salary_pay,er_fica,er_futa_suta,er_benefits",
      "2026-11-16,2026-11-29,GM-01,0.00,0.00,2800.00,214.20,28.00,200.00",
      "2026-11-16,2026-11-29,LINE-02,2000.00,200.00,0.00,168.30,42.00,0.00"
    ].join("\n");
    const payroll = parsePayrollRegisterCsv(adpCsv, "ADP Run");
    expect(payroll.periodDays).toBe(14);
    expect(payroll.employeeCount).toBe(2);
    // Gross = $5,000 -> 500,000,000 mc; Burden = $652.50 -> 65,250,000 mc; Total = $5,652.50
    expect(payroll.totalBurdenedLaborMillicents).toBe(565_250_000n);
    expect(payroll.effectiveBurdenBps).toBe(1305);
    expect(payroll.dailyProratedTotalMc).toBe(565_250_000n / 14n);
  });
});
