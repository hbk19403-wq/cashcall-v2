import React from "react";
import { SetupForm } from "../../components/SetupForm";

/** First-time setup: creates the one owner account. Refuses once any account exists. */
export default function SetupPage() {
  return (
    <div>
      <h1>First-Time Setup</h1>
      <section className="cc-card" style={{ maxWidth: 520 }}>
        <p style={{ color: "#94a3b8", marginTop: 0, fontSize: 14 }}>
          Creates the owner account for this CashCall workspace. This page works once, and only with
          the setup token configured on the server.
        </p>
        <SetupForm />
      </section>
    </div>
  );
}
