import React from "react";
import { WhatsAppSettingsForm } from "../../../components/WhatsAppSettingsForm";

export default function NotificationsSettingsPage() {
  return (
    <div>
      <h1>WhatsApp, SMS &amp; Email Brief Settings</h1>
      <WhatsAppSettingsForm />
      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>Interactive Quick-Reply Actions (Twilio)</h2>
        <p style={{ color: "#cbd5e1", marginBottom: 0 }}>
          Reply <code>1</code> to send a 1-click Vendor Credit Request email with a high-res invoice
          crop (owner CC&apos;d), or Reply <code>2</code> for yesterday&apos;s shift-by-shift overtime breakdown.
        </p>
      </section>
    </div>
  );
}
