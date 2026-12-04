"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";

type AuditMode = "FILE_UPLOAD" | "QUICK_ESTIMATE";

interface VendorBreakdownRow {
  readonly fileName: string;
  readonly vendorName: string;
  readonly invoiceNumber: string | null;
  readonly extractionMode: string;
  readonly invoiceTotalFormatted: string;
  readonly surchargesFormatted: string;
  readonly annualizedSpendFormatted: string;
  readonly annualizedCreepFormatted: string;
  readonly flaggedItems: readonly string[];
  readonly lineItemsDetected: number;
}

interface AuditReport {
  readonly auditId: string;
  readonly sourceMode: string;
  readonly extractionMode: string;
  readonly email: string;
  readonly restaurantName: string;
  readonly locationCount: number;
  readonly filesAnalyzed: number;
  readonly detectedVendors: readonly string[];
  readonly retentionPolicy: string;
  readonly totalSpendAnalyzedFormatted: string;
  readonly avoidableSurchargesAnnualFormatted: string;
  readonly priceCreepAnnualFormatted: string;
  readonly estimatedGpoRebateAnnualFormatted: string;
  readonly totalRecoverableAnnualFormatted: string;
  readonly monthlyRecoverableFormatted: string;
  readonly paybackDays: number;
  readonly vendorBreakdown: readonly VendorBreakdownRow[];
  readonly sampleDisputeDraft: {
    readonly vendorName: string;
    readonly subject: string;
    readonly body: string;
  };
  readonly signupPrefillUrl: string;
}

const SAMPLE_SYSCO_CSV = [
  "vendor,invoice_number,sku,description,pack,qty,unit_price,extended_usd",
  "Sysco Atlanta,INV-904812,104421,CHICKEN BREAST B/S RANDOM 40LB,1/40LB,6,118.50,711.00",
  "Sysco Atlanta,INV-904812,208844,CLEAR FRYING OIL CANOLA 35LB,1/35LB,8,49.80,398.40",
  "Sysco Atlanta,INV-904812,301190,HEAVY WHIPPING CREAM 40% QT,12/1QT,4,68.25,273.00",
  "Sysco Atlanta,INV-904812,440912,LAMB LEG BONELESS HALAL CS,1/35LB,3,264.00,792.00",
  "Sysco Atlanta,INV-904812,510022,ROMA TOMATOES 25LB BOX,1/25LB,5,34.40,172.00",
  "Sysco Atlanta,INV-904812,999001,FUEL SURCHARGE & DROP FEE,1/EA,1,29.50,29.50"
].join("\n");

const SAMPLE_DEPOT_CSV = [
  "vendor,invoice_number,sku,description,pack,qty,unit_price,extended_usd",
  "Restaurant Depot,RD-772104,88120,ROYAL BASMATI RICE 40LB BAG,1/40LB,12,46.90,562.80",
  "Restaurant Depot,RD-772104,88450,UNSALTED BUTTER 36/1LB CASE,36/1LB,3,152.00,456.00",
  "Restaurant Depot,RD-772104,88912,PANEER FRESH BLOCK 20LB CS,1/20LB,4,88.50,354.00",
  "Restaurant Depot,RD-772104,89105,WHOLE GREEN CARDAMOM & SPICES,1/5LB,2,114.00,228.00",
  "Restaurant Depot,RD-772104,89999,DELIVERY & HANDLING CHARGE,1/EA,1,18.00,18.00"
].join("\n");

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PlgAuditCalculator() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<AuditMode>("FILE_UPLOAD");
  const [files, setFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);

  const [email, setEmail] = useState("");
  const [restaurantName, setRestaurantName] = useState("");
  const [locationCount, setLocationCount] = useState(1);
  const [phone, setPhone] = useState("");

  // Quick Estimator fallback fields
  const [vendorName, setVendorName] = useState("Sysco / US Foods / Restaurant Depot");
  const [spend, setSpend] = useState("45000.00");
  const [surcharges, setSurcharges] = useState("240.00");
  const [creep, setCreep] = useState("6400.00");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedDispute, setCopiedDispute] = useState(false);
  const [report, setReport] = useState<AuditReport | null>(null);

  const addFiles = (incoming: Iterable<File> | ArrayLike<File>) => {
    const arr = Array.from(incoming);
    setFiles((prev) => {
      const merged = [...prev];
      for (const f of arr) {
        if (merged.length >= 10) break;
        const already = merged.some((x) => x.name === f.name && x.size === f.size);
        if (!already) merged.push(f);
      }
      return merged;
    });
    setError(null);
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const loadSampleInvoices = () => {
    const syscoFile = new File([SAMPLE_SYSCO_CSV], "sysco-weekly-invoice-sample.csv", {
      type: "text/csv"
    });
    const depotFile = new File([SAMPLE_DEPOT_CSV], "restaurant-depot-invoice-sample.csv", {
      type: "text/csv"
    });
    setFiles([syscoFile, depotFile]);
    if (!restaurantName) setRestaurantName("Demo Kitchen Group");
    if (!email) setEmail("owner@demokitchen.com");
    if (locationCount < 2) setLocationCount(3);
    setMode("FILE_UPLOAD");
    setError(null);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(e.dataTransfer.files);
    }
  };

  const runAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCopiedDispute(false);

    if (!email.trim() || !email.includes("@")) {
      setError("Please enter your work email to unlock your quantified overcharge report.");
      return;
    }

    if (mode === "FILE_UPLOAD" && files.length === 0) {
      setError("Attach at least 1 PDF, CSV, or invoice photo — or click 'Load 2 Sample Invoices' to test instantly.");
      return;
    }

    setLoading(true);
    try {
      let res: Response;
      if (mode === "FILE_UPLOAD") {
        const fd = new FormData();
        fd.append("email", email.trim());
        fd.append("restaurantName", restaurantName.trim() || "Restaurant Prospect");
        fd.append("locationCount", String(Math.max(1, locationCount)));
        if (phone.trim()) fd.append("phone", phone.trim());
        for (const f of files) {
          fd.append("files", f, f.name);
        }
        res = await fetch("/api/plg/overcharge-audit", {
          method: "POST",
          body: fd
        });
      } else {
        res = await fetch("/api/plg/overcharge-audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            restaurantName: restaurantName.trim() || "Restaurant Prospect",
            phone: phone.trim() || undefined,
            locationCount: Math.max(1, locationCount),
            invoices: [
              {
                vendorName: vendorName.trim() || "Primary Broadliner",
                totalSpendUsd: spend,
                surchargesUsd: surcharges,
                estimatedAnnualCreepUsd: creep
              }
            ]
          })
        });
      }

      const data = (await res.json().catch(() => ({}))) as AuditReport & {
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        setError(data.message ?? data.error ?? "Unable to run invoice audit right now. Please try again.");
        return;
      }
      setReport(data);
    } catch {
      setError("Network error while analyzing invoices. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyDispute = () => {
    if (!report) return;
    const text = `Subject: ${report.sampleDisputeDraft.subject}\n\n${report.sampleDisputeDraft.body}`;
    void window.navigator.clipboard?.writeText(text);
    setCopiedDispute(true);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Mode Switcher */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className={mode === "FILE_UPLOAD" ? "cc-btn-primary" : "cc-btn-print"}
            onClick={() => {
              setMode("FILE_UPLOAD");
              setError(null);
            }}
          >
            Upload Real Invoices (PDF / Photo / CSV)
          </button>
          <button
            type="button"
            className={mode === "QUICK_ESTIMATE" ? "cc-btn-primary" : "cc-btn-print"}
            onClick={() => {
              setMode("QUICK_ESTIMATE");
              setError(null);
            }}
          >
            Quick 30-Sec Spend Estimator
          </button>
        </div>
        <button
          type="button"
          className="cc-btn-print"
          style={{ fontSize: 12 }}
          onClick={loadSampleInvoices}
        >
          No invoice handy? Load 2 Sample Invoices (Sysco + Depot)
        </button>
      </div>

      <form onSubmit={(e) => void runAudit(e)} className="cc-card">
        {error && (
          <div
            style={{
              background: "#7f1d1d",
              color: "#fecaca",
              padding: "10px 14px",
              borderRadius: 8,
              marginBottom: 14,
              fontSize: 13
            }}
          >
            {error}
          </div>
        )}

        {/* Contact & Group Metadata */}
        <div className="cc-grid" style={{ marginBottom: 14 }}>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Work Email *</div>
            <input
              type="email"
              required
              className="cc-input"
              placeholder="owner@yourrestaurant.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Restaurant / Group Name</div>
            <input
              className="cc-input"
              placeholder="Peachtree Kitchen Group"
              value={restaurantName}
              onChange={(e) => setRestaurantName(e.target.value)}
            />
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Number of Locations</div>
            <input
              type="number"
              min={1}
              max={500}
              className="cc-input"
              value={locationCount}
              onChange={(e) => setLocationCount(Math.max(1, Number(e.target.value) || 1))}
            />
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>
              Phone / WhatsApp (Optional — for 6:00 AM Brief)
            </div>
            <input
              className="cc-input"
              placeholder="+1 (404) 555-0192"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </label>
        </div>

        {/* Mode 1: Real Drag & Drop File Upload */}
        {mode === "FILE_UPLOAD" ? (
          <div style={{ marginBottom: 16 }}>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              style={{
                border: `2px dashed ${dragActive ? "#10b981" : "#334155"}`,
                background: dragActive ? "rgba(16,185,129,0.08)" : "#0b1220",
                borderRadius: 12,
                padding: "28px 18px",
                textAlign: "center",
                cursor: "pointer",
                transition: "all 0.15s ease"
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.csv,.txt,.png,.jpg,.jpeg,.webp,application/pdf,text/csv,image/png,image/jpeg,image/webp"
                style={{ display: "none" }}
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    addFiles(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
              <div style={{ fontSize: 24, marginBottom: 6 }}>📄</div>
              <div style={{ fontWeight: 700, fontSize: 15, color: "#f8fafc" }}>
                Drag &amp; drop up to 10 vendor invoices here — or click to browse
              </div>
              <div style={{ fontSize: 12.5, color: "#94a3b8", marginTop: 6 }}>
                Supports Sysco, US Foods, PFG, Restaurant Depot &amp; specialty purveyors · PDF, CSV, PNG, JPG (up to 8 MB each)
              </div>
            </div>

            {files.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                {files.map((f, idx) => (
                  <div
                    key={`${f.name}-${idx}`}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      background: "#0f172a",
                      border: "1px solid #334155",
                      borderRadius: 999,
                      padding: "6px 12px",
                      fontSize: 12
                    }}
                  >
                    <span style={{ color: "#34d399", fontWeight: 700 }}>✓</span>
                    <span style={{ color: "#e2e8f0" }}>{f.name}</span>
                    <span style={{ color: "#64748b" }}>({formatBytes(f.size)})</span>
                    <button
                      type="button"
                      onClick={() => removeFile(idx)}
                      style={{
                        background: "transparent",
                        border: "none",
                        color: "#f87171",
                        cursor: "pointer",
                        fontWeight: 700,
                        padding: 0
                      }}
                      aria-label={`Remove ${f.name}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Mode 2: Quick 30-Second Estimator */
          <div className="cc-grid" style={{ marginBottom: 16 }}>
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Primary Broadliner</div>
              <input
                className="cc-input"
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
              />
            </label>
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>90-Day Spend / Store (USD)</div>
              <input
                className="cc-input"
                value={spend}
                onChange={(e) => setSpend(e.target.value)}
              />
            </label>
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>90-Day Fuel/Drop Fees / Store (USD)</div>
              <input
                className="cc-input"
                value={surcharges}
                onChange={(e) => setSurcharges(e.target.value)}
              />
            </label>
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Est. Annualized Price Creep / Store (USD)</div>
              <input
                className="cc-input"
                value={creep}
                onChange={(e) => setCreep(e.target.value)}
              />
            </label>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <button
            type="submit"
            className="cc-btn-primary"
            disabled={loading}
            style={{ padding: "12px 22px", fontSize: 15, fontWeight: 700 }}
          >
            {loading
              ? "Scanning Invoices & Calculating Leak..."
              : mode === "FILE_UPLOAD"
                ? `Run Free Overcharge Audit (${files.length} file${files.length === 1 ? "" : "s"}) →`
                : "Calculate Recoverable Cash →"}
          </button>
          <span style={{ fontSize: 12, color: "#94a3b8" }}>
            🔒 Private ephemeral analysis · Raw files discarded immediately · Never shared with distributors
          </span>
        </div>
      </form>

      {/* Instant Quantified Overcharge Report */}
      {report && (
        <div
          className="cc-card"
          style={{
            borderColor: "#10b981",
            background: "linear-gradient(180deg, rgba(6,78,59,0.28) 0%, #0f172a 48%)"
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
            <div>
              <span className="cc-badge cc-badge-ok">
                AUDIT COMPLETE · {report.filesAnalyzed} INVOICE{report.filesAnalyzed === 1 ? "" : "S"} · {report.locationCount} LOCATION{report.locationCount === 1 ? "" : "S"}
              </span>
              <h2 style={{ margin: "10px 0 4px 0", fontSize: 24 }}>
                {report.restaurantName} — Estimated Annual Cash Recovery
              </h2>
              <div style={{ fontSize: 13, color: "#94a3b8" }}>
                Ref <code>{report.auditId}</code> · Extraction:{" "}
                <code>{report.extractionMode}</code> · Annualized Spend Analyzed:{" "}
                <strong>{report.totalSpendAnalyzedFormatted}</strong>
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 34, fontWeight: 900, color: "#34d399", lineHeight: 1.1 }}>
                {report.totalRecoverableAnnualFormatted}
                <span style={{ fontSize: 14, fontWeight: 600, color: "#a7f3d0" }}>/yr</span>
              </div>
              <div style={{ fontSize: 13, color: "#cbd5e1", marginTop: 4 }}>
                ~<strong>{report.monthlyRecoverableFormatted}/mo</strong> · CashCall pays for itself in{" "}
                <strong>{report.paybackDays} days</strong>
              </div>
            </div>
          </div>

          {/* 3-Pillar Recovery Breakdown */}
          <div className="cc-grid" style={{ marginTop: 18, marginBottom: 18 }}>
            <div style={{ background: "#0b1220", padding: 14, borderRadius: 10, border: "1px solid #1f2937" }}>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Silent Unit-Cost Price Creep</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "#fbbf24", marginTop: 4 }}>
                {report.priceCreepAnnualFormatted}/yr
              </div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                Protein, frying oil, dairy &amp; dry-goods drift vs. baseline
              </div>
            </div>
            <div style={{ background: "#0b1220", padding: 14, borderRadius: 10, border: "1px solid #1f2937" }}>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Avoidable Fuel &amp; Drop Surcharges</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "#38bdf8", marginTop: 4 }}>
                {report.avoidableSurchargesAnnualFormatted}/yr
              </div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                Recurring delivery/energy fees waived via 1-tap dispute
              </div>
            </div>
            <div style={{ background: "#0b1220", padding: 14, borderRadius: 10, border: "1px solid #1f2937" }}>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Day-1 Dining Alliance GPO Rebates</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "#34d399", marginTop: 4 }}>
                {report.estimatedGpoRebateAnnualFormatted}/yr
              </div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                CashBack rebates on eligible broadline SKUs (keep current vendors)
              </div>
            </div>
          </div>

          {/* Per-Invoice Breakdown Table */}
          {report.vendorBreakdown.length > 0 && (
            <div style={{ overflowX: "auto", marginBottom: 18 }}>
              <table className="cc-table">
                <thead>
                  <tr>
                    <th>Vendor / File</th>
                    <th>Invoice Total</th>
                    <th>Surcharges</th>
                    <th>Est. Annual Price Creep</th>
                    <th>Flagged Categories</th>
                  </tr>
                </thead>
                <tbody>
                  {report.vendorBreakdown.map((row, idx) => (
                    <tr key={`${row.fileName}-${idx}`}>
                      <td>
                        <strong>{row.vendorName}</strong>
                        <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                          {row.fileName} {row.invoiceNumber ? `· #${row.invoiceNumber}` : ""}
                        </div>
                      </td>
                      <td>{row.invoiceTotalFormatted}</td>
                      <td>{row.surchargesFormatted}</td>
                      <td style={{ color: "#fbbf24", fontWeight: 700 }}>{row.annualizedCreepFormatted}/yr</td>
                      <td style={{ fontSize: 12, color: "#cbd5e1" }}>{row.flaggedItems.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Ready-to-Send Vendor Credit Dispute Email */}
          <div
            style={{
              background: "#0b1220",
              border: "1px solid #334155",
              borderRadius: 10,
              padding: 14,
              marginBottom: 18
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
              <div>
                <strong style={{ color: "#f8fafc" }}>
                  1-Click Vendor Credit Dispute Draft ({report.sampleDisputeDraft.vendorName})
                </strong>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>
                  Subject: {report.sampleDisputeDraft.subject}
                </div>
              </div>
              <button
                type="button"
                className="cc-btn-print"
                style={{ fontSize: 12, padding: "6px 12px" }}
                onClick={handleCopyDispute}
              >
                {copiedDispute ? "✓ Copied Dispute Email" : "Copy Vendor Dispute Email"}
              </button>
            </div>
            <pre
              style={{
                margin: 0,
                whiteSpace: "pre-wrap",
                fontFamily: "inherit",
                fontSize: 12.5,
                lineHeight: 1.55,
                color: "#cbd5e1"
              }}
            >
              {report.sampleDisputeDraft.body}
            </pre>
          </div>

          {/* Primary Conversion CTA into Prefilled /signup */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 12,
              paddingTop: 12,
              borderTop: "1px solid #1f2937"
            }}
          >
            <div style={{ fontSize: 13, color: "#cbd5e1" }}>
              Want CashCall to monitor every future delivery automatically, post to QuickBooks within{" "}
              <strong>±$0.02</strong>, and text your <strong>6:00 AM daily profit</strong>?
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link
                href={report.signupPrefillUrl}
                className="cc-btn-primary"
                style={{ padding: "12px 20px", fontWeight: 700, textDecoration: "none" }}
              >
                Start 30-Day Free Trial to Recover {report.totalRecoverableAnnualFormatted}/yr →
              </Link>
              <Link
                href="/sandbox"
                className="cc-btn-print"
                style={{ padding: "12px 16px", textDecoration: "none" }}
              >
                Explore 30-Sec Sandbox
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
