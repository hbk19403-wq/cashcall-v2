import { test } from "vitest";
import assert from "node:assert/strict";
import * as A from "../../apps/web/src/lib/auth-core.js";

const SECRET = "s".repeat(40);
const claims = (o: Partial<A.SessionClaims> = {}): A.SessionClaims => ({ sid: "a".repeat(32), uid: "usr_1", email: "o@x.io", role: "OWNER", tenantId: "ten_hbk_canary", tenantSlug: "hbk-group", locations: [], exp: Math.floor(Date.now() / 1000) + 3600, ...o });

test("session: round trip", async () => {
  const t = await A.signSession(claims(), SECRET);
  assert.deepEqual(await A.verifySession(t, SECRET), claims({ exp: (await A.verifySession(t, SECRET))!.exp }));
});
test("session: wrong secret, missing secret, short secret all fail", async () => {
  const t = await A.signSession(claims(), SECRET);
  assert.equal(await A.verifySession(t, "x".repeat(40)), null);
  assert.equal(await A.verifySession(t, undefined), null);
  assert.equal(await A.verifySession(t, ""), null);
  assert.equal(await A.verifySession(t, "short"), null);
  await assert.rejects(A.signSession(claims(), "short"));
});
test("session: expired fails; exactly-at-expiry fails", async () => {
  const exp = 1_800_000_000;
  const t = await A.signSession(claims({ exp }), SECRET);
  assert.ok(await A.verifySession(t, SECRET, exp * 1000 - 1));
  assert.equal(await A.verifySession(t, SECRET, exp * 1000), null);
  assert.equal(await A.verifySession(t, SECRET, exp * 1000 + 1), null);
});
test("session: any tampering fails (payload swap, role escalation, sig bit flip, truncation, alg none)", async () => {
  const gm = await A.signSession(claims({ role: "GM", locations: ["loc_a"] }), SECRET);
  const owner = await A.signSession(claims({ role: "OWNER" }), SECRET);
  const [v, gmBody, gmSig] = gm.split("."); const [, ownerBody] = owner.split(".");
  assert.equal(await A.verifySession(`${v}.${ownerBody}.${gmSig}`, SECRET), null);
  const forged = btoa(JSON.stringify(claims({ role: "OWNER" }))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assert.equal(await A.verifySession(`v1.${forged}.${gmSig}`, SECRET), null);
  assert.equal(await A.verifySession(`v1.${forged}.`, SECRET), null);
  assert.equal(await A.verifySession(`v1.${forged}`, SECRET), null);
  assert.equal(await A.verifySession(`none.${forged}.${gmSig}`, SECRET), null);
  const flipped = gmSig!.slice(0, -2) + (gmSig!.at(-2) === "A" ? "B" : "A") + gmSig!.at(-1);
  assert.equal(await A.verifySession(`${v}.${gmBody}.${flipped}`, SECRET), null);
  assert.equal(await A.verifySession(gm.slice(0, -1), SECRET), null);
  assert.equal(await A.verifySession(gm + "A", SECRET), null);
  for (const junk of ["", "a.b.c", "v1..", "v1.!!!.???", "x".repeat(5000), null, undefined]) assert.equal(await A.verifySession(junk as any, SECRET), null);
});
test("session: correctly signed but malformed claims are refused", async () => {
  for (const bad of [{ role: "SUPER_ADMIN" }, { role: 1 }, { sid: "short" }, { uid: "" }, { tenantId: "" }, { locations: "all" }, { locations: [1] }, { exp: "never" }, { exp: Infinity }, { exp: NaN }]) {
    const t = await A.signSession({ ...claims(), ...(bad as any) }, SECRET);
    assert.equal(await A.verifySession(t, SECRET), null, JSON.stringify(bad));
  }
});
test("totp: RFC 6238 test vectors (SHA-1)", async () => {
  const secret = A.base32Encode(new TextEncoder().encode("12345678901234567890"));
  const vec: [number, string][] = [[59, "287082"], [1111111109, "081804"], [1111111111, "050471"], [1234567890, "005924"], [2000000000, "279037"], [20000000000, "353130"]];
  for (const [t, code] of vec) assert.equal(await A.totpAt(secret, t * 1000), code, String(t));
});
test("totp: accepts current and adjacent step, rejects others and malformed", async () => {
  const s = A.generateTotpSecret(); const now = 1_700_000_015_000;
  const cur = (await A.totpAt(s, now))!, prev = (await A.totpAt(s, now - 30_000))!, next = (await A.totpAt(s, now + 30_000))!, far = (await A.totpAt(s, now + 90_000))!;
  assert.ok(await A.verifyTotp(cur, s, now)); assert.ok(await A.verifyTotp(prev, s, now)); assert.ok(await A.verifyTotp(next, s, now));
  if (![cur, prev, next].includes(far)) assert.equal(await A.verifyTotp(far, s, now), false);
  for (const bad of ["", "12345", "1234567", "abcdef", " 12345", undefined, null, "482910x"]) assert.equal(await A.verifyTotp(bad as any, s, now), false);
  assert.equal(await A.verifyTotp(cur, A.generateTotpSecret(), now) && await A.verifyTotp(prev, A.generateTotpSecret(), now) && await A.verifyTotp(next, A.generateTotpSecret(), now), false);
  assert.equal(await A.verifyTotp(cur, "not base32 !!", now), false);
});
test("base32 round trip and secret shape", () => {
  for (let n = 1; n < 40; n++) { const b = crypto.getRandomValues(new Uint8Array(n)); assert.deepEqual(A.base32Decode(A.base32Encode(b)), b); }
  assert.match(A.generateTotpSecret(), /^[A-Z2-7]{32}$/);
  assert.notEqual(A.generateTotpSecret(), A.generateTotpSecret());
});
test("access: every dashboard, settings and data API path is protected", () => {
  for (const p of ["/dashboard", "/dashboard/rollup", "/dashboard/bill-pay", "/dashboard/tax-docs", "/settings/integrations", "/settings/notifications", "/settings/billing", "/billing", "/anything-new", "/dashboard/", "/login/extra", "/sandbox/x"]) assert.equal(A.classifyPath(p), "protected-page", p);
  for (const p of ["/api/dashboard/summary", "/api/ap/pay", "/api/ap/net-terms", "/api/security/support-access", "/api/settings/notifications", "/api/invoices/ingest", "/api/invoices/short-pay", "/api/accounting/lock-period", "/api/accounting/sync-qbo", "/api/cpa/bulk-approve", "/api/gpo/enroll", "/api/integrations/test-sync", "/api/inventory/count", "/api/ordering/draft", "/api/price-guard/dispute", "/api/billing/checkout-preview", "/api", "/api/", "/api/new-route", "/api/auth/login/x", "/api/webhooks", "/api/webhooks/other"]) assert.equal(A.classifyPath(p), "protected-api", p);
});
test("access: public and webhook lists", () => {
  for (const p of ["/", "/login", "/login/", "/pricing", "/security", "/privacy", "/terms", "/dpa", "/investors", "/audit-free", "/sandbox", "/signup", "/setup", "/manifest.json", "/favicon.ico", "/api/auth/login", "/api/auth/logout", "/api/auth/setup", "/api/health", "/api/sandbox", "/api/plg/overcharge-audit"]) assert.equal(A.classifyPath(p), "public", p);
  for (const p of ["/api/webhooks/stripe", "/api/webhooks/twilio-whatsapp", "/api/webhooks/inbound-email"]) assert.equal(A.classifyPath(p), "webhook", p);
});
test("access: path tricks never classify as public", () => {
  for (const p of ["/login/../dashboard", "//dashboard", "/login//", "/%2e%2e/dashboard", "/login%2f..%2fdashboard", "/api/auth/login/../../dashboard/summary", "/api//auth/login", "/API/auth/login", "/Login", "/api/health%00", "/api/auth/login%2f..%2f..%2fap%2fpay", "\\dashboard", "/login\\..\\dashboard", "/manifest.json/../dashboard", "/x.png/../dashboard", "/icons/../dashboard", "/api/webhooks/stripe/../../ap/pay", "/%61pi/ap/pay"]) assert.notEqual(A.classifyPath(p), "public", p), assert.notEqual(A.classifyPath(p), "webhook", p);
  assert.equal(A.classifyPath("/%61pi/ap/pay"), "protected-api");
});
test("next path: only same-site protected pages", () => {
  assert.equal(A.safeNextPath("/dashboard/rollup?x=1"), "/dashboard/rollup?x=1");
  for (const bad of [null, undefined, "", "https://evil.io", "//evil.io", "/\\evil.io", "javascript:alert(1)", "/login", "/", "/api/ap/pay", "/a://b", "dashboard"]) assert.equal(A.safeNextPath(bad as any), "/dashboard", String(bad));
});
test("cookies", () => {
  assert.equal(A.readCookie("a=1; __Host-cc_sid=tok.en; b=2", A.SESSION_COOKIE), "tok.en");
  assert.equal(A.readCookie("__Host-cc_sid=first; __Host-cc_sid=second", A.SESSION_COOKIE), "first");
  assert.equal(A.readCookie("x__Host-cc_sid=evil", A.SESSION_COOKIE), null);
  assert.equal(A.readCookie(null, A.SESSION_COOKIE), null);
  const c = A.buildSessionCookie("T");
  for (const attr of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", "Max-Age=28800"]) assert.ok(c.includes(attr), attr);
  assert.ok(!/Domain=/i.test(c)); assert.ok(A.buildClearSessionCookie().includes("Max-Age=0"));
});
test("bearer token extraction for native mobile clients", () => {
  assert.equal(A.readBearerToken("Bearer v1.abc.def"), "v1.abc.def");
  assert.equal(A.readBearerToken("bearer   v1.abc.def  "), "v1.abc.def");
  for (const bad of [null, undefined, "", "Bearer", "Bearer ", "Basic abc123", "Bearer a b", "Token v1.abc.def", `Bearer ${"x".repeat(5000)}`]) {
    assert.equal(A.readBearerToken(bad as any), null, String(bad));
  }
});
