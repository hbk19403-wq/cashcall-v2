"use client";

import React, { useState } from "react";

export function PriceDisputeButton(props: {
  restaurantName: string;
  vendorName: string;
  vendorRepEmail: string;
  ownerEmail: string;
  invoiceNumber: string;
  itemDescription: string;
  currentUnitCostUsd: string;
  baselineUnitCostUsd: string;
  varianceBps: number;
  weeklyImpactUsd: string;
  croppedInvoiceS3Key: string;
}) {
  const [status, setStatus] = useState<string>("");

  async function handleDispute() {
    setStatus("Sending...");
    const res = await fetch("/api/price-guard/dispute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(props)
    });
    if (res.ok) {
      setStatus(`Dispute email sent to ${props.vendorRepEmail}`);
    } else {
      setStatus("Failed to dispatch dispute");
    }
  }

  return (
    <div>
      <button type="button" className="cc-btn-primary" onClick={handleDispute}>
        1-Click Credit Request
      </button>
      {status && <div style={{ fontSize: 12, color: "#34d399", marginTop: 6 }}>{status}</div>}
    </div>
  );
}
