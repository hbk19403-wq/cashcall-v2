import React from "react";

/**
 * Public Privacy Policy & Account Deletion Disclosure (HTTP 200 unauthenticated).
 * Satisfies OAuth provider verification (AUD-008: QBO/Gusto/Square/Clover/Toast)
 * and Google Play / Apple App Store Privacy & Account Deletion requirements.
 */
export default function PrivacyPage() {
  return (
    <div style={{ display: "grid", gap: "16px", maxWidth: "860px" }}>
      <div>
        <span className="cc-pill">REVOLVE INFORMATICS LLC · D/B/A CASHCALL</span>
        <h1 style={{ marginTop: "8px" }}>CashCall Privacy Policy</h1>
        <p style={{ color: "#94a3b8", fontSize: "14px" }}>
          Applies to the CashCall web portal (<strong>cashcall.io</strong>) and the{" "}
          <strong>CashCall</strong> mobile app (Android package <code>io.cashcall.app</code> and iOS bundle{" "}
          <code>io.cashcall.app</code>). Contact:{" "}
          <a href="mailto:support@cashcall.io" style={{ color: "#34d399" }}>
            support@cashcall.io
          </a>
          .
        </p>
      </div>

      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>1. Data Isolation &amp; Security Architecture</h2>
        <p style={{ color: "#cbd5e1", lineHeight: 1.65 }}>
          CashCall isolates each subscribing hospitality organization&apos;s (restaurant or
          hotel/motel) POS, PMS night-audit, payroll, accounting, and invoice records inside a
          dedicated database silo with 100% <code>FORCE ROW LEVEL SECURITY</code> and a private
          AWS KMS encrypted vault. All network communication uses HTTPS/TLS encryption in transit,
          and mobile session credentials are stored strictly inside hardware-backed Android Keystore
          / iOS Keychain storage. CashCall does not share tenant data with third parties; any future
          opt-in regional benchmark or GPO program is governed by an append-only consent ledger.
        </p>
      </section>

      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>2. Information Collected &amp; Mobile Permissions</h2>
        <ul style={{ color: "#cbd5e1", lineHeight: 1.7, paddingLeft: "20px", margin: 0 }}>
          <li>
            <strong>Account &amp; Organization Info:</strong> Work email address, role, and
            multi-unit store membership required to authenticate and scope tenant access.
          </li>
          <li>
            <strong>Camera &amp; Photos (Optional, User-Initiated):</strong> Used solely when you
            capture broadliner invoices or Z-reports at receiving doors or select invoice images
            from your photo gallery. Captures are hashed (SHA-256) and stored locally in an
            encrypted SQLite/SQLCipher offline queue until synced to your organization&apos;s silo.
          </li>
          <li>
            <strong>Biometrics (On-Device Only):</strong> Fingerprint or Face Unlock prompts are
            handled exclusively by the Android / iOS operating system to protect your mobile
            session, unlock locally cached encrypted documents, and authorize future FinTech
            workflows. CashCall never accesses, transmits, or stores biometric templates.
          </li>
          <li>
            <strong>Financial &amp; Operational Records:</strong> POS sales summaries, hotel PMS
            night-audit exports, OTA/3PD payout statements, labor shift metrics, vendor &amp;
            utility invoices, and accounting records explicitly connected or submitted by your
            organization.
          </li>
          <li>
            <strong>Zero Data Selling &amp; Zero Ad SDKs:</strong> CashCall does not sell personal
            or restaurant financial data, does not display third-party ads, and does not embed
            third-party advertising trackers.
          </li>
        </ul>
      </section>

      <section id="account-deletion" className="cc-card">
        <h2 style={{ marginTop: 0 }}>3. Account &amp; Data Deletion Requests</h2>
        <p style={{ color: "#cbd5e1", lineHeight: 1.65 }}>
          Authorized users or organization owners may request deletion of their CashCall user
          account or entire restaurant group tenant at any time without needing to log into the
          mobile app:
        </p>
        <ol style={{ color: "#cbd5e1", lineHeight: 1.7, paddingLeft: "20px" }}>
          <li>
            Email{" "}
            <a href="mailto:support@cashcall.io" style={{ color: "#34d399" }}>
              support@cashcall.io
            </a>{" "}
            from your registered work email with subject{" "}
            <code>Account Deletion Request — CashCall</code> (include your organization name).
          </li>
          <li>
            We verify account ownership within 2 business days and immediately revoke active web
            and mobile sessions.
          </li>
          <li>
            Offboarding triggers a 30-day data export window (or immediate purge upon written owner
            confirmation), followed by cryptographic deletion of your tenant Data Encryption Key
            (DEK) and removal of user credentials, uploaded invoice images, and POS/accounting
            tokens. Minimal audit records required by tax, accounting, or anti-fraud law (such as
            billing invoices and payment settlement logs) are retained only for the legally mandated
            period.
          </li>
        </ol>
      </section>
    </div>
  );
}
