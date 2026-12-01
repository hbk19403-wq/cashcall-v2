import React from "react";
import { PriceDisputeButton } from "../../../components/PriceDisputeButton";

export default function PriceGuardPage() {
  return (
    <div>
      <h1>Price Guard &amp; Avoidable Vendor Surcharges (&gt;3% vs. 90-Day Median)</h1>
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Vendor</th>
              <th>Canonical Item</th>
              <th>Billed vs. 90d Median</th>
              <th>Regional Peer (k ≥ 5)</th>
              <th>Weekly Impact</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Sysco Allentown</td>
              <td>Fresh Tomato 1 Layer 5x6</td>
              <td>$43.95 vs. $32.80 (+34.0%)</td>
              <td>Likely Vendor Creep (SE peers flat)</td>
              <td>+$223.00/wk</td>
              <td>
                <PriceDisputeButton
                  restaurantName="HBK Atlanta"
                  vendorName="Sysco Allentown"
                  vendorRepEmail="rep@sysco.example.com"
                  ownerEmail="owner@hbk.cashcall.io"
                  invoiceNumber="SYS-44219"
                  itemDescription="Fresh Tomato 1 Layer 5x6"
                  currentUnitCostUsd="43.95"
                  baselineUnitCostUsd="32.80"
                  varianceBps={3400}
                  weeklyImpactUsd="223.00"
                  croppedInvoiceS3Key="tenants/tnt_hbk/crops/sys-44219-l1.png"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>Isolated Avoidable Vendor Fees (Excluded from Food CoGS)</h2>
        <p style={{ color: "#cbd5e1", marginBottom: 0 }}>
          SVM Foods LLC — Fuel Surcharge: <strong>$20.00</strong> vs. $13.64 average (+46.7%) — routed cleanly to <code>SURCHARGE_FEE</code> GL bucket.
        </p>
      </section>
    </div>
  );
}
