import React from "react";

/** Public Data Processing Addendum (HTTP 200 unauthenticated — AUD-008) */
export default function DpaPage() {
  return (
    <div>
      <h1>CashCall Data Processing Addendum (DPA)</h1>
      <section className="cc-card">
        <p style={{ color: "#cbd5e1" }}>
          Covers subprocessor transparency (Neon, AWS KMS/S3, Vercel, Inngest, Twilio, Stripe),
          per-tenant database isolation, consent-gated 2-hour support access logging, and 30-day
          crypto-shredding deletion guarantees.
        </p>
      </section>
    </div>
  );
}
