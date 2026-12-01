import React from "react";
import { PrintReportButton } from "../../../components/PrintReportButton";
import { QboSyncAndPeriodLockPanel } from "../../../components/QboSyncAndPeriodLockPanel";

export default function AccountingPage() {
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <h1 style={{ margin: 0 }}>Two-Way QuickBooks / Xero Sync &amp; CPA Period Locking</h1>
        <PrintReportButton label="Print Trial Balance" />
      </div>
      <QboSyncAndPeriodLockPanel />
    </div>
  );
}
