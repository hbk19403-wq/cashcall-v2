import React from "react";
import { LoginForm } from "../../components/LoginForm";

export default function LoginPage() {
  return (
    <div>
      <h1>Sign In</h1>
      <section className="cc-card" style={{ maxWidth: 480 }}>
        <p style={{ color: "#94a3b8", marginTop: 0, fontSize: 14 }}>
          Owner accounts need the 6-digit code from an authenticator app as well as a password.
        </p>
        <LoginForm />
      </section>
    </div>
  );
}
