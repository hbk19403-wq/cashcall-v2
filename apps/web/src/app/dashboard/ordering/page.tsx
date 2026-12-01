import React from "react";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { buildSmartOrderLine } from "@cashcall/integrations";
import { SmartOrderBuilder } from "../../../components/SmartOrderBuilder";

export default function OrderingPage() {
  const rec = buildSmartOrderLine({
    canonicalSkuId: "sku_tomato_5x6",
    parLevelMicro: 10_000_000n,
    onHandMicro: 3_000_000n,
    currentVendorId: "vnd_sysco",
    quotes: [
      { vendorId: "vnd_sysco", vendorName: "Sysco", unitCostMillicents: parseDollarsToMillicents("43.95") },
      { vendorId: "vnd_pfg", vendorName: "PFG", unitCostMillicents: parseDollarsToMillicents("31.95") },
      { vendorId: "vnd_usfoods", vendorName: "US Foods", unitCostMillicents: parseDollarsToMillicents("36.50") }
    ]
  });

  return (
    <div>
      <h1>Par-Based Smart Order Guides (Cross-Vendor Price Comparison)</h1>
      <SmartOrderBuilder />
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Suggested Order</th>
              <th>Best Live Vendor</th>
              <th>Best Unit Cost</th>
              <th>Estimated Savings</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Fresh Tomato 1 Layer 5x6</td>
              <td>7 Cases (Par 10 − On Hand 3)</td>
              <td>{rec.bestQuote.vendorName}</td>
              <td>{formatMillicentsToUsd(rec.bestQuote.unitCostMillicents)}</td>
              <td style={{ color: "#34d399", fontWeight: 700 }}>
                Save {formatMillicentsToUsd(rec.estimatedSavingsMillicents)}
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}
