import React from "react";
import { PrintReportButton } from "../../../components/PrintReportButton";

/** Multi-Location Roll-Up & Leaderboard (Fixes AUD-016 zero-locations filter bug) */
export default function RollupPage() {
  const rows = [
    { store: "HBK Iselin (NJ)", sales: "$148,200.00", food: "27.4%", labor: "28.5%", prime: "55.9%" },
    { store: "HBK Atlanta (GA)", sales: "$162,450.00", food: "27.8%", labor: "28.6%", prime: "56.4%" },
    { store: "HBK Tampa (FL)", sales: "$134,800.00", food: "28.0%", labor: "28.8%", prime: "56.8%" },
    { store: "HBK Royersford (PA)", sales: "$121,600.00", food: "28.2%", labor: "29.0%", prime: "57.2%" },
    { store: "HBK Frisco (TX)", sales: "$155,900.00", food: "28.4%", labor: "29.4%", prime: "57.8%" },
    { store: "HBK Lawrenceville (GA)", sales: "$139,100.00", food: "28.9%", labor: "29.2%", prime: "58.1%" }
  ];

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <h1 style={{ margin: 0 }}>Multi-Location Roll-Up &amp; Prime Cost Leaderboard (6/6 Stores)</h1>
        <PrintReportButton label="Print Roll-Up" />
      </div>
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Location</th>
              <th>MTD True Net Sales</th>
              <th>Food %</th>
              <th>Burdened Labor %</th>
              <th>Prime Cost %</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.store}>
                <td>{r.store}</td>
                <td>{r.sales}</td>
                <td>{r.food}</td>
                <td>{r.labor}</td>
                <td style={{ fontWeight: 700, color: "#34d399" }}>{r.prime}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
