import React from "react";
import Link from "next/link";
import { InviteSignupForm } from "../../components/InviteSignupForm";

/**
 * Invite-Only Signup Gate (Fixes AUD-004 & AUD-005):
 * Public open account creation is disabled. Requires a 256-bit CSPRNG single-use invite token
 * or active Stripe Checkout subscription.
 */
export default function SignupPage() {
  return (
    <div>
      <h1>Invite-Only Account Activation</h1>
      <section className="cc-card" style={{ maxWidth: 640 }}>
        <p style={{ color: "#cbd5e1", marginTop: 0 }}>
          Open public signup is disabled to preserve strict per-subscriber silo provisioning. To
          activate an account, enter your single-use 256-bit invite token below or subscribe via{" "}
          <Link href="/pricing">Pricing</Link>.
        </p>
        <InviteSignupForm />
      </section>
    </div>
  );
}
