import React from "react";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { calculateGpoQuarterlyRebate } from "@cashcall/integrations";
import { GpoEnrollmentPanel } from "../../../components/GpoEnrollmentPanel";

export default function GpoPage() {
  const rebate = calculateGpoQuarterlyRebate({
    eligibleSpendMillicents: parseDollarsToMillicents("90000.00")
  });
  return (
    <div>
      <h1>Day-1 GPO CashBack Rebates (Dining Alliance / Buyers Edge Partner API)</h1>
      <GpoEnrollmentPanel />
      <div className="cc-grid">
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Eligible Quarterly Spend</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>$90,000.00</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Accrued Operator CashBack (2.0%)</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: "#34d399" }}>
            {formatMillicentsToUsd(rebate.operatorRebateMillicents)}
          </div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Catalog Coverage</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>165,000+ SKUs</div>
        </div>
      </div>
    </div>
  );
}
