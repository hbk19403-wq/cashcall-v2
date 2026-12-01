import React from "react";
import { KeyItemInventoryCounter } from "../../../components/KeyItemInventoryCounter";

/** 15-Minute Weekly Key-Item Mobile Inventory CoGS Count (AUD-037, AUD-052, AUD-056) */
export default function InventoryPage() {
  const keyItems = [
    { item: "Chicken Breast, Boneless Skinless", zone: "Walk-In Cooler", uom: "LB", lastCount: "145.0 lb", unitCost: "$3.42/lb" },
    { item: "Lamb Leg, Boneless", zone: "Walk-In Freezer", uom: "LB", lastCount: "82.5 lb", unitCost: "$6.85/lb" },
    { item: "Paneer Block 40 LB", zone: "Walk-In Cooler", uom: "LB", lastCount: "96.0 lb", unitCost: "$4.15/lb" },
    { item: "Heavy Cream 36%", zone: "Dairy Reach-In", uom: "GAL", lastCount: "18.0 gal", unitCost: "$14.20/gal" }
  ];

  return (
    <div>
      <h1>15-Minute Sunday Key-Item Inventory Count (Mode B CoGS)</h1>
      <KeyItemInventoryCounter />
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <p style={{ color: "#94a3b8", marginTop: 0 }}>
          Count only your top 15–20 high-cost proteins, cheeses, and liquors (~65% of food cost variance) to compute true <code>Beg + Verified Purchases − Credits − End</code> CoGS without 40 hours of recipe homework.
        </p>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Key Canonical Item</th>
              <th>Storage Zone</th>
              <th>Count UOM</th>
              <th>Last Count</th>
              <th>Latest Unit Cost</th>
            </tr>
          </thead>
          <tbody>
            {keyItems.map((k) => (
              <tr key={k.item}>
                <td>{k.item}</td>
                <td>{k.zone}</td>
                <td>{k.uom}</td>
                <td>{k.lastCount}</td>
                <td>{k.unitCost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
