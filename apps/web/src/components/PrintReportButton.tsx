"use client";

import React from "react";

/**
 * Pure client-side Print Button with WCAG AA >=7:1 contrast (AUD-035).
 * Strictly zero DB or AWS SDK imports (enforced by ESLint).
 */
export function PrintReportButton({ label = "Print Report" }: { label?: string }) {
  return (
    <button
      type="button"
      className="cc-btn-print"
      onClick={() => {
        if (typeof window !== "undefined") {
          window.print();
        }
      }}
    >
      {label}
    </button>
  );
}
