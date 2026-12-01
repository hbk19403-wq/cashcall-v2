import React from "react";
import { BillingCheckoutPreview } from "../../../components/BillingCheckoutPreview";

export default function BillingSettingsPage() {
  return (
    <div>
      <h1>Billing, Subscription &amp; OCR Usage</h1>
      <BillingCheckoutPreview />
      <section className="cc-card">
        <p style={{ color: "#cbd5e1", marginTop: 0 }}>
          Manage your Core ($149/mo), Pro ($219/mo), or CPA Wholesale ($119/mo) subscription,
          licensed rooftop count, monthly OCR allowance (500 invoices/location/month), and Stripe
          Customer Portal invoices.
        </p>
      </section>
    </div>
  );
}
