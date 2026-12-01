import React from "react";
import { LoginForm } from "../../components/LoginForm";

export default function LoginPage() {
  return (
    <div>
      <h1>Sign In to Your Isolated CashCall Tenant</h1>
      <section className="cc-card" style={{ maxWidth: 480 }}>
        <p style={{ color: "#94a3b8", marginTop: 0, fontSize: 14 }}>
          Sessions use host-pinned <code>__Host-</code> HttpOnly cookies with mandatory TOTP/Passkey
          MFA for Owner and Super-Admin accounts.
        </p>
        <LoginForm />
      </section>
    </div>
  );
}
