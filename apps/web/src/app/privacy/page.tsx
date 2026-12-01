import React from "react";

/** Public Privacy Policy (HTTP 200 unauthenticated — required for QBO/Gusto/Square/Clover/Toast OAuth: AUD-008) */
export default function PrivacyPage() {
  return (
    <div>
      <h1>CashCall Privacy Policy</h1>
      <section className="cc-card">
        <p style={{ color: "#cbd5e1" }}>
          CashCall isolates each subscribing restaurant group&apos;s POS, payroll, accounting, and
          invoice records inside a dedicated database silo and private SSE-KMS S3 vault. Regional
          commodity benchmarks are aggregated strictly under k-anonymity (minimum k ≥ 5 distinct
          organizations per region). Offboarding triggers a 30-day data export window followed by
          cryptographic deletion of your tenant Data Encryption Key (DEK).
        </p>
      </section>
    </div>
  );
}
