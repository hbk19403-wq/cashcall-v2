"use client";

import React, { useCallback, useEffect, useState } from "react";
import { HotelCostAndHousekeepingPanel } from "./HotelCostAndHousekeepingPanel";
import { PayoutReconciliationPanel } from "./PayoutReconciliationPanel";

interface HotelLocation {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly timezone: string;
  readonly stateCode: string;
  readonly totalRooms: number;
  readonly nightAuditLocalTime: string;
  readonly franchiseFlag: string | null;
  readonly policy: {
    readonly compRoomsInOccupancy: boolean;
    readonly houseUseReducesAvailable: boolean;
    readonly includeResortFeesInRoomRev: boolean;
  };
}

interface SnapshotRow {
  readonly id?: string;
  readonly locationId?: string;
  readonly businessDate: string;
  readonly dayState: string;
  readonly missingInputs: readonly string[];
  readonly totalPhysicalRooms: number | null;
  readonly outOfOrderRooms: number | null;
  readonly availableRooms: number | null;
  readonly occupiedRooms: number | null;
  readonly effectiveRoomRevenueFormatted?: string;
  readonly roomRevenueFormatted?: string;
  readonly totalRevenueFormatted?: string;
  readonly occupancyFormatted: string;
  readonly adrFormatted: string;
  readonly revparFormatted: string;
  readonly cporFormatted: string;
  readonly netRevparOperatingFormatted?: string;
  readonly netRevparPostOtaFormatted?: string;
}

interface ImportRunRow {
  readonly id: string;
  readonly locationId: string;
  readonly pmsProvider: string;
  readonly sourceFormat: string;
  readonly sourceFilename: string;
  readonly fileSha256: string;
  readonly status: string;
  readonly providerReportedTotalFormatted: string;
  readonly computedTotalFormatted: string;
  readonly reconciliationDiffFormatted: string;
  readonly recordsIngested: number;
  readonly foliosIngested: number;
  readonly createdAt: string;
}

interface SavedMapping {
  readonly locationId: string;
  readonly pmsProvider: string;
  readonly reportKind: string;
  readonly mapping: Record<string, string>;
}

interface PreviewOkResponse {
  readonly ok: true;
  readonly provider: string;
  readonly sourceFormat: string;
  readonly reportKind: string;
  readonly fileSha256: string;
  readonly detectedHeaders: readonly string[];
  readonly appliedMapping: Record<string, string>;
  readonly providerReportedTotalFormatted: string;
  readonly computedTotalFormatted: string;
  readonly reconciliationDiffFormatted: string;
  readonly reconciledExact: boolean;
  readonly recordsCount: number;
  readonly foliosCount: number;
  readonly dailySnapshots: readonly SnapshotRow[];
  readonly foliosPreview: readonly {
    readonly businessDate: string;
    readonly folioNumber: string;
    readonly reservationId: string;
    readonly bookingChannel: string;
    readonly paymentMethod: string;
    readonly roomChargesFormatted: string;
    readonly paymentsCollectedFormatted: string;
    readonly balanceFormatted: string;
  }[];
}

interface PreviewErrResponse {
  readonly ok: false;
  readonly detectedHeaders?: readonly string[];
  readonly rejectionCode: string;
  readonly rejectionReason: string;
  readonly providerReportedTotalFormatted?: string;
  readonly computedTotalFormatted?: string;
  readonly payloadShape?: Record<string, string>;
}

type PmsProviderCode = "CLOUDBEDS" | "OPERA" | "MEWS" | "MAESTRO" | "CUSTOM_CSV";

const MAPPING_FIELD_LABELS: Array<{ key: string; label: string; required?: boolean }> = [
  { key: "businessDate", label: "Business Date", required: true },
  { key: "totalPhysicalRooms", label: "Total Physical Rooms", required: true },
  { key: "outOfOrderRooms", label: "Out-of-Order (OOO) Rooms", required: true },
  { key: "paidOccupiedRooms", label: "Paid Occupied Rooms", required: true },
  { key: "roomRevenue", label: "Room Revenue", required: true },
  { key: "reportedTotalRevenue", label: "Stated Total Revenue", required: true },
  { key: "availableRooms", label: "Available Rooms (Optional Check)" },
  { key: "compRooms", label: "Complimentary Rooms" },
  { key: "houseUseRooms", label: "House Use Rooms" },
  { key: "checkoutsCount", label: "Check-Outs / Departures" },
  { key: "stayoversCount", label: "Stayovers" },
  { key: "resortFees", label: "Resort / Amenity Fees" },
  { key: "occupancyTax", label: "Occupancy Taxes" },
  { key: "nonRoomRevenue", label: "F&B / Other Non-Room Revenue" },
  { key: "reportedOccupancyPct", label: "Stated Occupancy % (Cross-Check)" },
  { key: "reportedAdr", label: "Stated ADR (Cross-Check)" },
  { key: "reportedRevpar", label: "Stated RevPAR (Cross-Check)" }
];

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function HotelNightAuditWorkspace({ tenantSlug }: { readonly tenantSlug: string }) {
  const [loading, setLoading] = useState(true);
  const [locations, setLocations] = useState<readonly HotelLocation[]>([]);
  const [selectedLocId, setSelectedLocId] = useState("");
  const [defaultMappings, setDefaultMappings] = useState<Record<string, Record<string, string>>>({});
  const [savedMappings, setSavedMappings] = useState<readonly SavedMapping[]>([]);
  const [snapshots, setSnapshots] = useState<readonly SnapshotRow[]>([]);
  const [importRuns, setImportRuns] = useState<readonly ImportRunRow[]>([]);

  // New hotel property creation form
  const [showAddProperty, setShowAddProperty] = useState(false);
  const [propName, setPropName] = useState("");
  const [propCode, setPropCode] = useState("");
  const [propState, setPropState] = useState("GA");
  const [propTz, setPropTz] = useState("America/New_York");
  const [propRooms, setPropRooms] = useState("85");
  const [propFlag, setPropFlag] = useState("Independent");
  const [creatingProp, setCreatingProp] = useState(false);

  // Import workflow state
  const [provider, setProvider] = useState<PmsProviderCode>("CLOUDBEDS");
  const [reportKind, setReportKind] = useState<"NIGHT_AUDIT_SUMMARY" | "FOLIO_JOURNAL">(
    "NIGHT_AUDIT_SUMMARY"
  );
  const [fileFormat, setFileFormat] = useState<"CSV" | "PDF">("CSV");
  const [fileName, setFileName] = useState("");
  const [fileBase64, setFileBase64] = useState("");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [showMappingEditor, setShowMappingEditor] = useState(false);
  const [saveMapping, setSaveMapping] = useState(true);
  const [detectedHeaders, setDetectedHeaders] = useState<readonly string[]>([]);

  const [busy, setBusy] = useState(false);
  const [previewOk, setPreviewOk] = useState<PreviewOkResponse | null>(null);
  const [previewErr, setPreviewErr] = useState<PreviewErrResponse | null>(null);
  const [commitBanner, setCommitBanner] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(
    null
  );

  const loadWorkspace = useCallback(async (locFilter?: string) => {
    try {
      const qs = locFilter ? `?locationId=${encodeURIComponent(locFilter)}` : "";
      const res = await fetch(`/api/hotel/night-audit/snapshots${qs}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        hotelLocations: readonly HotelLocation[];
        savedMappings: readonly SavedMapping[];
        snapshots: readonly SnapshotRow[];
        importRuns: readonly ImportRunRow[];
        defaultMappings: Record<string, Record<string, string>>;
      };
      setLocations(data.hotelLocations ?? []);
      setSavedMappings(data.savedMappings ?? []);
      setSnapshots(data.snapshots ?? []);
      setImportRuns(data.importRuns ?? []);
      setDefaultMappings(data.defaultMappings ?? {});
      if (!locFilter && data.hotelLocations?.length > 0) {
        setSelectedLocId((prev) => prev || data.hotelLocations[0]!.id);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Sync mapping fields whenever provider, reportKind, or selected location changes
  useEffect(() => {
    const saved = savedMappings.find(
      (m) =>
        m.locationId === selectedLocId &&
        m.pmsProvider === provider &&
        m.reportKind === reportKind
    );
    if (saved) {
      setMapping({ ...saved.mapping });
      return;
    }
    const defKey = reportKind === "FOLIO_JOURNAL" ? "CLOUDBEDS_FOLIO" : provider;
    setMapping({ ...(defaultMappings[defKey] ?? {}) });
  }, [provider, reportKind, selectedLocId, savedMappings, defaultMappings]);

  async function onCreateHotelProperty(e: React.FormEvent) {
    e.preventDefault();
    setCreatingProp(true);
    setCommitBanner(null);
    try {
      const res = await fetch("/api/hotel/night-audit/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: propName,
          code: propCode,
          stateCode: propState,
          timezone: propTz,
          totalRooms: Number(propRooms),
          franchiseFlag: propFlag || undefined
        })
      });
      const json = (await res.json()) as { ok?: boolean; location?: HotelLocation; error?: string };
      if (!res.ok || !json.location) {
        setCommitBanner({ kind: "err", text: `Could not create property: ${json.error ?? "Invalid fields"}` });
        return;
      }
      setSelectedLocId(json.location.id);
      setShowAddProperty(false);
      setPropName("");
      setPropCode("");
      await loadWorkspace(json.location.id);
      setCommitBanner({
        kind: "ok",
        text: `Added Hotel property ${json.location.name} (${json.location.totalRooms} keys).`
      });
    } finally {
      setCreatingProp(false);
    }
  }

  async function onFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreviewOk(null);
    setPreviewErr(null);
    setCommitBanner(null);
    setFileName(file.name);
    const detectedFmt: "CSV" | "PDF" = file.name.toLowerCase().endsWith(".pdf") ? "PDF" : "CSV";
    setFileFormat(detectedFmt);
    if (detectedFmt === "PDF") {
      setProvider("OPERA");
      setReportKind("NIGHT_AUDIT_SUMMARY");
    }
    const buf = await file.arrayBuffer();
    setFileBase64(arrayBufferToBase64(buf));
  }

  async function runPreview() {
    if (!selectedLocId || !fileBase64) return;
    setBusy(true);
    setPreviewOk(null);
    setPreviewErr(null);
    setCommitBanner(null);
    try {
      const activeLoc = locations.find((l) => l.id === selectedLocId);
      const res = await fetch("/api/hotel/night-audit/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId: selectedLocId,
          provider,
          format: fileFormat,
          reportKind,
          filename: fileName || "night-audit",
          fileBase64,
          mapping,
          ...(activeLoc ? { policy: activeLoc.policy } : {})
        })
      });
      const json = (await res.json()) as PreviewOkResponse | PreviewErrResponse;
      if (json.ok) {
        setPreviewOk(json);
        setDetectedHeaders(json.detectedHeaders);
      } else {
        setPreviewErr(json);
        if (json.detectedHeaders) setDetectedHeaders(json.detectedHeaders);
        if (json.rejectionCode === "MISSING_REQUIRED_COLUMNS") {
          setShowMappingEditor(true);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function runCommit() {
    if (!selectedLocId || !fileBase64 || !previewOk) return;
    setBusy(true);
    setCommitBanner(null);
    try {
      const activeLoc = locations.find((l) => l.id === selectedLocId);
      const res = await fetch("/api/hotel/night-audit/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId: selectedLocId,
          provider,
          format: fileFormat,
          reportKind,
          filename: fileName || "night-audit",
          fileBase64,
          mapping,
          saveMapping,
          ...(activeLoc ? { policy: activeLoc.policy } : {})
        })
      });
      const json = (await res.json()) as {
        status?: string;
        importRunId?: string;
        changedRows?: number;
        recordsIngested?: number;
        foliosIngested?: number;
        message?: string;
        rejectionReason?: string;
        error?: string;
      };
      if (json.status === "COMMITTED") {
        setCommitBanner({
          kind: "ok",
          text: `Committed run ${json.importRunId} (${json.recordsIngested ?? 0} night-audit day(s), ${json.foliosIngested ?? 0} folio(s)).`
        });
        setPreviewOk(null);
        await loadWorkspace(selectedLocId);
      } else if (json.status === "DUPLICATE_NOOP") {
        setCommitBanner({
          kind: "warn",
          text: json.message ?? "Duplicate file detected (SHA-256 match); zero rows modified."
        });
      } else {
        setCommitBanner({
          kind: "err",
          text: json.rejectionReason ?? json.error ?? "Commit rejected."
        });
      }
    } finally {
      setBusy(false);
    }
  }

  const latestSnap = snapshots[0] ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Property Header & Selector */}
      <section className="cc-card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>
              Hotels &amp; Motels Vertical · Isolated Tenant Silo ({tenantSlug})
            </div>
            <h2 style={{ margin: "4px 0 0 0" }}>PMS Night-Audit Ingestion &amp; Daily Snapshot</h2>
          </div>
          <button
            type="button"
            className="cc-btn-print"
            onClick={() => setShowAddProperty((v) => !v)}
          >
            {showAddProperty ? "Close Form" : "+ Add Hotel / Motel Property"}
          </button>
        </div>

        {showAddProperty && (
          <form
            onSubmit={onCreateHotelProperty}
            style={{
              marginTop: 14,
              padding: 14,
              borderRadius: 10,
              background: "#0f172a",
              border: "1px solid #334155",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 10
            }}
          >
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Property Name</div>
              <input
                className="cc-input"
                required
                placeholder="Oakridge Inn & Suites"
                value={propName}
                onChange={(e) => setPropName(e.target.value)}
              />
            </label>
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Property Code</div>
              <input
                className="cc-input"
                required
                placeholder="OAK-01"
                value={propCode}
                onChange={(e) => setPropCode(e.target.value)}
              />
            </label>
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Total Rooms (Keys)</div>
              <input
                className="cc-input"
                type="number"
                min={1}
                max={2000}
                required
                value={propRooms}
                onChange={(e) => setPropRooms(e.target.value)}
              />
            </label>
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>State (2-Letter)</div>
              <input
                className="cc-input"
                maxLength={2}
                required
                value={propState}
                onChange={(e) => setPropState(e.target.value)}
              />
            </label>
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Timezone (IANA)</div>
              <select className="cc-select" value={propTz} onChange={(e) => setPropTz(e.target.value)}>
                <option value="America/New_York">America/New_York (ET)</option>
                <option value="America/Chicago">America/Chicago (CT)</option>
                <option value="America/Denver">America/Denver (MT)</option>
                <option value="America/Los_Angeles">America/Los_Angeles (PT)</option>
              </select>
            </label>
            <label>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Franchise Flag</div>
              <input
                className="cc-input"
                placeholder="Independent / Wyndham / Choice"
                value={propFlag}
                onChange={(e) => setPropFlag(e.target.value)}
              />
            </label>
            <div style={{ display: "flex", alignItems: "end" }}>
              <button type="submit" className="cc-btn-primary" disabled={creatingProp}>
                {creatingProp ? "Saving..." : "Save Hotel Property"}
              </button>
            </div>
          </form>
        )}

        <div style={{ marginTop: 14, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
          <label style={{ flex: "1 1 260px" }}>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Active Hotel Property</div>
            <select
              className="cc-select"
              value={selectedLocId}
              disabled={loading || locations.length === 0}
              onChange={(e) => {
                setSelectedLocId(e.target.value);
                void loadWorkspace(e.target.value);
              }}
            >
              {locations.length === 0 ? (
                <option value="">No hotel properties yet — click "+ Add Hotel / Motel Property"</option>
              ) : (
                locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name} ({loc.totalRooms} keys · {loc.stateCode} · {loc.franchiseFlag ?? "Independent"})
                  </option>
                ))
              )}
            </select>
          </label>
        </div>
      </section>

      {commitBanner && (
        <div
          className="cc-card"
          style={{
            borderColor:
              commitBanner.kind === "ok"
                ? "#10b981"
                : commitBanner.kind === "warn"
                  ? "#f59e0b"
                  : "#ef4444",
            color:
              commitBanner.kind === "ok"
                ? "#a7f3d0"
                : commitBanner.kind === "warn"
                  ? "#fde68a"
                  : "#fecaca"
          }}
        >
          {commitBanner.text}
        </div>
      )}

      {/* Latest Daily Hotel KPI Snapshot Cards (Server-Computed, Zero Browser Math) */}
      <section className="cc-grid">
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            Occupancy % {latestSnap ? `(${latestSnap.businessDate})` : ""}
          </div>
          <div style={{ fontSize: 28, fontWeight: 800, color: "#34d399" }}>
            {latestSnap ? latestSnap.occupancyFormatted : "No data"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            {latestSnap
              ? `${latestSnap.occupiedRooms ?? 0} occupied / ${latestSnap.availableRooms ?? 0} available`
              : "Import a PMS night-audit export to populate"}
          </div>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>ADR (Average Daily Rate)</div>
          <div style={{ fontSize: 28, fontWeight: 800 }}>
            {latestSnap ? latestSnap.adrFormatted : "No data"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Room Revenue ÷ Paid Occupied Rooms</div>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>RevPAR</div>
          <div style={{ fontSize: 28, fontWeight: 800 }}>
            {latestSnap ? latestSnap.revparFormatted : "No data"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Room Revenue ÷ Available Rooms (Excl. OOO)</div>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            CPOR &amp; Net RevPAR{" "}
            <span className="cc-badge cc-badge-warn">
              {latestSnap ? latestSnap.dayState : "UNSYNCED"}
            </span>
          </div>
          <div style={{ fontSize: 28, fontWeight: 800, color: "#cbd5e1" }}>
            {latestSnap ? latestSnap.cporFormatted : "No data"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            {latestSnap && latestSnap.netRevparOperatingFormatted && latestSnap.netRevparOperatingFormatted !== "No data"
              ? `Operating Net RevPAR: ${latestSnap.netRevparOperatingFormatted}`
              : latestSnap && latestSnap.missingInputs.length > 0
                ? `Missing CPOR inputs: ${latestSnap.missingInputs.join(", ")}`
                : "Never estimated when cost feeds are missing"}
          </div>
        </div>
      </section>

      {/* Step 1 & 2: PMS File Upload + Per-PMS Field-Mapping Step */}
      <section className="cc-card">
        <h3 style={{ marginTop: 0 }}>Step 1 &amp; 2: Upload Night-Audit Export &amp; Map PMS Fields</h3>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: 12
          }}
        >
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>PMS System</div>
            <select
              className="cc-select"
              value={provider}
              onChange={(e) => {
                const next = e.target.value as PmsProviderCode;
                setProvider(next);
                if (next === "OPERA") setFileFormat("PDF");
                else setFileFormat("CSV");
              }}
            >
              <option value="CLOUDBEDS">Cloudbeds (CSV)</option>
              <option value="OPERA">Oracle OPERA PMS / Cloud (Manager&apos;s Report PDF / CSV)</option>
              <option value="MEWS">Mews PMS (Mapped CSV)</option>
              <option value="MAESTRO">Maestro PMS (Mapped CSV)</option>
              <option value="CUSTOM_CSV">Custom Legacy Motel PMS (Mapped CSV)</option>
            </select>
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Report Type</div>
            <select
              className="cc-select"
              value={reportKind}
              onChange={(e) =>
                setReportKind(e.target.value as "NIGHT_AUDIT_SUMMARY" | "FOLIO_JOURNAL")
              }
            >
              <option value="NIGHT_AUDIT_SUMMARY">Night-Audit Summary (Rooms &amp; Revenue)</option>
              <option value="FOLIO_JOURNAL">Folio / OTA Virtual Card Journal (CSV)</option>
            </select>
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>File Format</div>
            <select
              className="cc-select"
              value={fileFormat}
              onChange={(e) => setFileFormat(e.target.value as "CSV" | "PDF")}
            >
              <option value="CSV">CSV (.csv)</option>
              <option value="PDF">PDF (.pdf — Oracle OPERA)</option>
            </select>
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>
              Export File (Max 5 MB)
            </div>
            <input
              type="file"
              accept=".csv,.pdf,text/csv,application/pdf"
              onChange={(e) => void onFileSelected(e)}
              style={{ color: "#e2e8f0", fontSize: 13 }}
            />
          </label>
        </div>

        <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="cc-btn-primary"
            disabled={busy || !selectedLocId || !fileBase64}
            onClick={() => void runPreview()}
          >
            {busy ? "Parsing & Reconciling..." : "Preview & Verify Totals"}
          </button>
          <button
            type="button"
            className="cc-btn-print"
            onClick={() => setShowMappingEditor((v) => !v)}
          >
            {showMappingEditor ? "Hide PMS Field Mapping" : "Configure PMS Field Mapping"}
          </button>
          <label style={{ fontSize: 12.5, color: "#cbd5e1" }}>
            <input
              type="checkbox"
              checked={saveMapping}
              onChange={(e) => setSaveMapping(e.target.checked)}
            />{" "}
            Save mapping for future {provider} imports
          </label>
        </div>

        {showMappingEditor && reportKind === "NIGHT_AUDIT_SUMMARY" && (
          <div
            style={{
              marginTop: 14,
              padding: 14,
              borderRadius: 10,
              background: "#0f172a",
              border: "1px solid #334155"
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
              Per-PMS Column / Row Label Mapping ({provider})
            </div>
            {detectedHeaders.length > 0 && (
              <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 10 }}>
                Detected headers in file: <code>{detectedHeaders.join(" | ")}</code>
              </div>
            )}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                gap: 8
              }}
            >
              {MAPPING_FIELD_LABELS.map((f) => (
                <label key={f.key}>
                  <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                    {f.label} {f.required ? "*" : ""}
                  </div>
                  <input
                    className="cc-input"
                    value={mapping[f.key] ?? ""}
                    onChange={(e) =>
                      setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                    }
                  />
                </label>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Step 3: Reconciliation & Review Screen */}
      {previewErr && (
        <section className="cc-card" style={{ borderColor: "#ef4444" }}>
          <h3 style={{ marginTop: 0, color: "#fca5a5" }}>
            Import Rejected — Zero Rows Written ({previewErr.rejectionCode})
          </h3>
          <p style={{ color: "#fecaca", fontSize: 13.5 }}>{previewErr.rejectionReason}</p>
          {previewErr.providerReportedTotalFormatted && (
            <p style={{ color: "#cbd5e1", fontSize: 13 }}>
              PMS Stated Total: <strong>{previewErr.providerReportedTotalFormatted}</strong> · Computed
              Total: <strong>{previewErr.computedTotalFormatted}</strong>
            </p>
          )}
          {previewErr.payloadShape && (
            <details style={{ fontSize: 12, color: "#94a3b8" }}>
              <summary>Detected Schema Shape (field names &amp; types only — zero values logged)</summary>
              <pre style={{ overflowX: "auto" }}>
                {JSON.stringify(previewErr.payloadShape, null, 2)}
              </pre>
            </details>
          )}
        </section>
      )}

      {previewOk && (
        <section className="cc-card" style={{ borderColor: "#10b981" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10
            }}
          >
            <div>
              <span className="cc-badge cc-badge-ok">RECONCILED EXACT ({previewOk.reconciliationDiffFormatted} DIFF)</span>
              <h3 style={{ margin: "8px 0 4px 0" }}>
                Step 3: Review Night Audit Before Committing ({previewOk.provider} · {previewOk.sourceFormat})
              </h3>
              <div style={{ fontSize: 13, color: "#cbd5e1" }}>
                Provider Stated Total: <strong>{previewOk.providerReportedTotalFormatted}</strong> ·
                CashCall Computed Total: <strong>{previewOk.computedTotalFormatted}</strong> · SHA-256:{" "}
                <code>{previewOk.fileSha256.slice(0, 12)}…</code>
              </div>
            </div>
            <button
              type="button"
              className="cc-btn-primary"
              disabled={busy}
              onClick={() => void runCommit()}
            >
              {busy ? "Committing..." : "Approve & Commit to Ledger"}
            </button>
          </div>

          {previewOk.dailySnapshots.length > 0 && (
            <div style={{ overflowX: "auto", marginTop: 14 }}>
              <table className="cc-table">
                <thead>
                  <tr>
                    <th>Business Date</th>
                    <th>Avail / Occ</th>
                    <th>Occupancy %</th>
                    <th>Room Revenue</th>
                    <th>Total Revenue</th>
                    <th>ADR</th>
                    <th>RevPAR</th>
                    <th>CPOR</th>
                  </tr>
                </thead>
                <tbody>
                  {previewOk.dailySnapshots.map((s) => (
                    <tr key={s.businessDate}>
                      <td>{s.businessDate}</td>
                      <td>
                        {s.availableRooms} / {s.occupiedRooms} (OOO {s.outOfOrderRooms})
                      </td>
                      <td>{s.occupancyFormatted}</td>
                      <td>{s.roomRevenueFormatted}</td>
                      <td>{s.totalRevenueFormatted}</td>
                      <td>{s.adrFormatted}</td>
                      <td>{s.revparFormatted}</td>
                      <td>{s.cporFormatted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {previewOk.foliosPreview.length > 0 && (
            <div style={{ overflowX: "auto", marginTop: 14 }}>
              <table className="cc-table">
                <thead>
                  <tr>
                    <th>Folio</th>
                    <th>Reservation</th>
                    <th>Channel</th>
                    <th>Payment Method</th>
                    <th>Room Charges</th>
                    <th>Payments</th>
                    <th>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {previewOk.foliosPreview.map((f) => (
                    <tr key={f.folioNumber}>
                      <td>{f.folioNumber}</td>
                      <td>{f.reservationId}</td>
                      <td>{f.bookingChannel}</td>
                      <td>{f.paymentMethod}</td>
                      <td>{f.roomChargesFormatted}</td>
                      <td>{f.paymentsCollectedFormatted}</td>
                      <td>{f.balanceFormatted}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Phase 3: Hotel Vendor/Utility/CapEx-PIP Accruals & Housekeeping Minutes-per-Room */}
      {selectedLocId && (
        <HotelCostAndHousekeepingPanel
          locationId={selectedLocId}
          onCostsUpdated={() => loadWorkspace(selectedLocId)}
        />
      )}

      {/* Phase 4: Hotel OTA & Virtual Card Reconciliation */}
      {selectedLocId && (
        <PayoutReconciliationPanel
          fixedVertical="HOTEL"
          fixedLocationId={selectedLocId}
          onReconciled={() => loadWorkspace(selectedLocId)}
        />
      )}

      {/* Committed Daily Snapshots History */}
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <h3 style={{ marginTop: 0 }}>Stored Daily Hotel Snapshots</h3>
        {snapshots.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 13 }}>
            No night-audit snapshots committed yet for this property.
          </p>
        ) : (
          <table className="cc-table">
            <thead>
              <tr>
                <th>Business Date</th>
                <th>State</th>
                <th>Avail / Occ</th>
                <th>Occupancy %</th>
                <th>Room Rev</th>
                <th>ADR</th>
                <th>RevPAR</th>
                <th>CPOR</th>
                <th>Net RevPAR</th>
                <th>Post-OTA Net RevPAR</th>
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => (
                <tr key={s.id ?? s.businessDate}>
                  <td>{s.businessDate}</td>
                  <td>{s.dayState}</td>
                  <td>
                    {s.availableRooms ?? "—"} / {s.occupiedRooms ?? "—"}
                  </td>
                  <td>{s.occupancyFormatted}</td>
                  <td>{s.effectiveRoomRevenueFormatted ?? "No data"}</td>
                  <td>{s.adrFormatted}</td>
                  <td>{s.revparFormatted}</td>
                  <td>{s.cporFormatted}</td>
                  <td>{s.netRevparOperatingFormatted ?? "No data"}</td>
                  <td>{s.netRevparPostOtaFormatted ?? "No data"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Import Reconciliation Audit Log */}
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <h3 style={{ marginTop: 0 }}>PMS Import Audit Log (Idempotent on SHA-256)</h3>
        {importRuns.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 13 }}>No PMS import runs recorded yet.</p>
        ) : (
          <table className="cc-table">
            <thead>
              <tr>
                <th>File</th>
                <th>PMS / Format</th>
                <th>Status</th>
                <th>Provider Total</th>
                <th>Computed Total</th>
                <th>Days / Folios</th>
                <th>SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {importRuns.map((r) => (
                <tr key={r.id}>
                  <td>{r.sourceFilename}</td>
                  <td>
                    {r.pmsProvider} ({r.sourceFormat})
                  </td>
                  <td>{r.status}</td>
                  <td>{r.providerReportedTotalFormatted}</td>
                  <td>{r.computedTotalFormatted}</td>
                  <td>
                    {r.recordsIngested}d / {r.foliosIngested}f
                  </td>
                  <td>
                    <code>{r.fileSha256.slice(0, 12)}…</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
