"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { buildOutlookComposeUrl } from "../lib/email-brand-templates";
import { OutlookTemplateStudio } from "./OutlookTemplateStudio";

type CrmStage =
  | "NOT_STARTED"
  | "TOUCH_1_SENT"
  | "TOUCH_2_SENT"
  | "TOUCH_3_SENT"
  | "REPLIED"
  | "PILOT_TRIAL"
  | "WON_PAYING"
  | "CLOSED_LOST";

interface CrmAccount {
  readonly id: string;
  readonly batch: string;
  readonly segment: string;
  readonly company_name: string;
  readonly website_url: string;
  readonly geography: string;
  readonly state_code: string;
  readonly decision_maker: string;
  readonly concepts_summary: string;
  readonly est_rooftops: number;
  readonly target_url: string;
  readonly email_subject: string;
  readonly email_body: string;
  readonly dm_body: string;
  readonly public_email: string | null;
  readonly contact_page_url: string | null;
  readonly stage: CrmStage;
  readonly last_touched_at: string | null;
  readonly next_followup_at: string | null;
  readonly notes: string | null;
}

interface CrmSummary {
  readonly totalAccounts: number;
  readonly totalAddressableRooftops: number;
  readonly contactedAccounts: number;
  readonly followupsDue: number;
  readonly repliedOrPilot: number;
  readonly wonRooftops: number;
}

const STAGE_OPTIONS: ReadonlyArray<{ value: CrmStage; label: string }> = [
  { value: "NOT_STARTED", label: "Not Started" },
  { value: "TOUCH_1_SENT", label: "Touch 1 Sent (Day 1)" },
  { value: "TOUCH_2_SENT", label: "Touch 2 Sent (Day 3)" },
  { value: "TOUCH_3_SENT", label: "Touch 3 Sent (Day 7)" },
  { value: "REPLIED", label: "Replied / Warm" },
  { value: "PILOT_TRIAL", label: "Active Pilot / Trial" },
  { value: "WON_PAYING", label: "Won (Paying)" },
  { value: "CLOSED_LOST", label: "Closed / Deferred" }
];

function nextTouchStage(stage: CrmStage): { next: CrmStage; label: string } | null {
  if (stage === "NOT_STARTED") return { next: "TOUCH_1_SENT", label: "Mark Touch 1 Sent" };
  if (stage === "TOUCH_1_SENT") return { next: "TOUCH_2_SENT", label: "Mark Touch 2 Sent" };
  if (stage === "TOUCH_2_SENT") return { next: "TOUCH_3_SENT", label: "Mark Touch 3 Sent" };
  if (stage === "TOUCH_3_SENT") return { next: "REPLIED", label: "Mark Replied" };
  if (stage === "REPLIED") return { next: "PILOT_TRIAL", label: "Move to Pilot" };
  if (stage === "PILOT_TRIAL") return { next: "WON_PAYING", label: "Mark Won" };
  return null;
}

function stageBadgeClass(stage: CrmStage): string {
  if (stage === "WON_PAYING" || stage === "PILOT_TRIAL") return "cc-badge cc-badge-ok";
  if (stage === "REPLIED" || stage === "TOUCH_1_SENT" || stage === "TOUCH_2_SENT" || stage === "TOUCH_3_SENT") {
    return "cc-badge cc-badge-warn";
  }
  if (stage === "CLOSED_LOST") return "cc-badge cc-badge-err";
  return "cc-badge";
}

function exportCrmCsv(accounts: readonly CrmAccount[]): void {
  const headers = [
    "ID",
    "Batch",
    "Segment",
    "Company",
    "Website",
    "Geography",
    "State",
    "Decision Maker",
    "Est Rooftops",
    "Stage",
    "Last Touched",
    "Next Followup",
    "Notes",
    "Email Subject"
  ];
  const esc = (v: string | number | null | undefined) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [
    headers.map(esc).join(","),
    ...accounts.map((a) =>
      [
        a.id,
        a.batch,
        a.segment,
        a.company_name,
        a.website_url,
        a.geography,
        a.state_code,
        a.decision_maker,
        a.est_rooftops,
        a.stage,
        a.last_touched_at,
        a.next_followup_at,
        a.notes,
        a.email_subject
      ]
        .map(esc)
        .join(",")
    )
  ].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "cashcall-founding-sales-crm-40.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export function AdminSalesCrmPanel({ onNotice }: { onNotice: (msg: string) => void }) {
  const [accounts, setAccounts] = useState<CrmAccount[]>([]);
  const [summary, setSummary] = useState<CrmSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [batchFilter, setBatchFilter] = useState("ALL");
  const [stateFilter, setStateFilter] = useState("ALL");
  const [stageFilter, setStageFilter] = useState("ALL");
  const [dueOnly, setDueOnly] = useState(false);
  const [directEmailOnly, setDirectEmailOnly] = useState(false);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});

  // Custom prospect quick-add
  const [showAddForm, setShowAddForm] = useState(false);
  const [newCompany, setNewCompany] = useState("");
  const [newWebsite, setNewWebsite] = useState("https://");
  const [newGeo, setNewGeo] = useState("");
  const [newState, setNewState] = useState("GA");
  const [newDecisionMaker, setNewDecisionMaker] = useState("");
  const [newRooftops, setNewRooftops] = useState(4);
  const [newBatch, setNewBatch] = useState<"BATCH_1_CPA" | "BATCH_1_GROUP" | "BATCH_2_SOUTH_ASIAN">(
    "BATCH_2_SOUTH_ASIAN"
  );

  const loadCrm = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/sales-crm", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { summary: CrmSummary; accounts: CrmAccount[] };
        setSummary(data.summary);
        setAccounts(data.accounts);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCrm();
  }, [loadCrm]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    return accounts.filter((a) => {
      if (batchFilter !== "ALL" && a.batch !== batchFilter) return false;
      if (stateFilter !== "ALL" && a.state_code !== stateFilter) return false;
      if (stageFilter !== "ALL" && a.stage !== stageFilter) return false;
      if (directEmailOnly && !a.public_email) return false;
      if (dueOnly) {
        const due =
          Boolean(a.next_followup_at) &&
          new Date(a.next_followup_at!).getTime() <= nowMs &&
          a.stage !== "WON_PAYING" &&
          a.stage !== "CLOSED_LOST";
        if (!due) return false;
      }
      if (!q) return true;
      return (
        a.company_name.toLowerCase().includes(q) ||
        a.decision_maker.toLowerCase().includes(q) ||
        a.concepts_summary.toLowerCase().includes(q) ||
        a.geography.toLowerCase().includes(q)
      );
    });
  }, [accounts, batchFilter, stateFilter, stageFilter, dueOnly, directEmailOnly, search]);

  const updateAccount = async (id: string, companyName: string, patch: { stage?: CrmStage; notes?: string }) => {
    const res = await fetch("/api/admin/sales-crm", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch })
    });
    if (res.ok) {
      onNotice(
        patch.stage
          ? `Updated ${companyName} → ${patch.stage.replace(/_/g, " ")} (follow-up scheduled automatically).`
          : `Saved notes for ${companyName}.`
      );
      await loadCrm();
    } else {
      onNotice(`Failed to update ${companyName} (${res.status}).`);
    }
  };

  const handleAddProspect = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/sales-crm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        batch: newBatch,
        segment: newBatch === "BATCH_1_CPA" ? "Hospitality CPA / Bookkeeping" : "Multi-Unit Restaurant Group",
        companyName: newCompany,
        websiteUrl: newWebsite,
        geography: newGeo,
        stateCode: newState,
        decisionMaker: newDecisionMaker,
        estRooftops: newRooftops
      })
    });
    if (res.ok) {
      onNotice(`Added ${newCompany} to CashCall Founding-Sales CRM.`);
      setNewCompany("");
      setNewWebsite("https://");
      setNewGeo("");
      setNewDecisionMaker("");
      setShowAddForm(false);
      await loadCrm();
    } else {
      onNotice(`Could not add prospect (${res.status}) — verify URL starts with https://.`);
    }
  };

  const copyText = (text: string, label: string) => {
    void window.navigator.clipboard?.writeText(text);
    onNotice(`Copied ${label} to clipboard — ready to paste & send!`);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Executive CRM KPI Bar */}
      {summary && (
        <div className="cc-grid" style={{ marginBottom: 0 }}>
          <div className="cc-card" style={{ marginBottom: 0 }}>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Target Pipeline</div>
            <div style={{ fontSize: 26, fontWeight: 900, color: "#f8fafc", marginTop: 4 }}>
              {summary.totalAccounts} Accounts
            </div>
            <div style={{ fontSize: 12, color: "#34d399" }}>
              ~{summary.totalAddressableRooftops} addressable rooftops
            </div>
          </div>
          <div className="cc-card" style={{ marginBottom: 0 }}>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Outreach Touched</div>
            <div style={{ fontSize: 26, fontWeight: 900, color: "#38bdf8", marginTop: 4 }}>
              {summary.contactedAccounts} / {summary.totalAccounts}
            </div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>
              Goal: 10 touches/day → 50 rooftops
            </div>
          </div>
          <div className="cc-card" style={{ marginBottom: 0 }}>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Follow-Ups Due</div>
            <div style={{ fontSize: 26, fontWeight: 900, color: summary.followupsDue > 0 ? "#fbbf24" : "#34d399", marginTop: 4 }}>
              {summary.followupsDue}
            </div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>
              70% of replies land on Touch 2–3
            </div>
          </div>
          <div className="cc-card" style={{ marginBottom: 0 }}>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Replied / Active Pilots</div>
            <div style={{ fontSize: 26, fontWeight: 900, color: "#34d399", marginTop: 4 }}>
              {summary.repliedOrPilot}
            </div>
            <div style={{ fontSize: 12, color: "#a7f3d0" }}>
              Won rooftops: {summary.wonRooftops}
            </div>
          </div>
        </div>
      )}

      {/* Branded Microsoft 365 Outlook Signature & Template Studio */}
      <OutlookTemplateStudio onNotice={onNotice} />

      {/* Filter & Action Toolbar */}
      <div className="cc-card" style={{ marginBottom: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <div>
            <h3 style={{ margin: 0 }}>Founding-Sales Outreach Cockpit (Batch #1 + Batch #2)</h3>
            <p style={{ margin: "4px 0 0 0", fontSize: 12.5, color: "#94a3b8" }}>
              1-click Copy Email or LinkedIn/WhatsApp DM → send → click <strong>Mark Touch 1 Sent</strong> to auto-schedule Day 3 &amp; Day 7 bumps.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="cc-btn-primary" onClick={() => setShowAddForm((v) => !v)}>
              {showAddForm ? "Close Form" : "+ Add Prospect"}
            </button>
            <button type="button" className="cc-btn-print" onClick={() => exportCrmCsv(filtered)}>
              Export CSV ({filtered.length})
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={(e) => void handleAddProspect(e)}
            style={{
              background: "#0b1220",
              border: "1px solid #334155",
              borderRadius: 10,
              padding: 14,
              marginBottom: 14
            }}
          >
            <div className="cc-grid" style={{ marginBottom: 10 }}>
              <input
                className="cc-input"
                required
                placeholder="Company / Group Name *"
                value={newCompany}
                onChange={(e) => setNewCompany(e.target.value)}
              />
              <input
                className="cc-input"
                required
                placeholder="Website (https://...) *"
                value={newWebsite}
                onChange={(e) => setNewWebsite(e.target.value)}
              />
              <input
                className="cc-input"
                required
                placeholder="Decision Maker Name *"
                value={newDecisionMaker}
                onChange={(e) => setNewDecisionMaker(e.target.value)}
              />
              <input
                className="cc-input"
                required
                placeholder="City / Metro *"
                value={newGeo}
                onChange={(e) => setNewGeo(e.target.value)}
              />
              <input
                className="cc-input"
                placeholder="State (GA/TX/NJ/PA/FL)"
                value={newState}
                onChange={(e) => setNewState(e.target.value)}
              />
              <input
                type="number"
                min={1}
                max={500}
                className="cc-input"
                placeholder="Est. Rooftops"
                value={newRooftops}
                onChange={(e) => setNewRooftops(Number(e.target.value) || 1)}
              />
              <select
                className="cc-select"
                value={newBatch}
                onChange={(e) =>
                  setNewBatch(e.target.value as "BATCH_1_CPA" | "BATCH_1_GROUP" | "BATCH_2_SOUTH_ASIAN")
                }
              >
                <option value="BATCH_2_SOUTH_ASIAN">Indian / South Asian Multi-Unit</option>
                <option value="BATCH_1_CPA">Hospitality CPA Firm</option>
                <option value="BATCH_1_GROUP">US Multi-Unit Restaurant Group</option>
              </select>
              <button type="submit" className="cc-btn-primary">
                Save Prospect to CRM
              </button>
            </div>
          </form>
        )}

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            className="cc-input"
            style={{ width: 220 }}
            placeholder="Search company, founder, concept..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="cc-select" style={{ width: 210 }} value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)}>
            <option value="ALL">All Segments (40)</option>
            <option value="BATCH_1_CPA">Batch 1: CPA Firms (10)</option>
            <option value="BATCH_1_GROUP">Batch 1: US Multi-Unit (10)</option>
            <option value="BATCH_2_SOUTH_ASIAN">Batch 2: Indian/South Asian (20)</option>
          </select>
          <select className="cc-select" style={{ width: 120 }} value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="ALL">All States</option>
            <option value="GA">GA</option>
            <option value="TX">TX</option>
            <option value="NJ">NJ</option>
            <option value="PA">PA</option>
            <option value="FL">FL</option>
            <option value="DC">DC</option>
            <option value="NY">NY</option>
            <option value="CA">CA</option>
            <option value="IL">IL</option>
            <option value="TN">TN</option>
            <option value="US">National</option>
          </select>
          <select className="cc-select" style={{ width: 170 }} value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
            <option value="ALL">All Stages</option>
            {STAGE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#cbd5e1", cursor: "pointer" }}>
            <input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} />
            Follow-ups due only
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#34d399", cursor: "pointer" }}>
            <input type="checkbox" checked={directEmailOnly} onChange={(e) => setDirectEmailOnly(e.target.checked)} />
            1-Click Outlook Ready (11)
          </label>
        </div>
      </div>

      {/* CRM Table */}
      <div className="cc-card" style={{ overflowX: "auto" }}>
        {loading ? (
          <p style={{ color: "#94a3b8", fontSize: 13 }}>Loading 40 verified targets from Neon Control Plane...</p>
        ) : filtered.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 13 }}>No accounts match the active filter.</p>
        ) : (
          <table className="cc-table">
            <thead>
              <tr>
                <th>Company &amp; Decision Maker</th>
                <th>Market / Rooftops</th>
                <th>Stage &amp; Next Follow-Up</th>
                <th>1-Click Outreach &amp; Pipeline Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((a) => {
                const nextAction = nextTouchStage(a.stage);
                const isExpanded = expandedId === a.id;
                const isDue =
                  Boolean(a.next_followup_at) &&
                  new Date(a.next_followup_at!).getTime() <= Date.now() &&
                  a.stage !== "WON_PAYING" &&
                  a.stage !== "CLOSED_LOST";
                return (
                  <React.Fragment key={a.id}>
                    <tr>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong>{a.company_name}</strong>
                          <a
                            href={a.contact_page_url ?? a.website_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ fontSize: 11.5, color: "#38bdf8", textDecoration: "none" }}
                          >
                            ↗ Contact
                          </a>
                          {a.public_email && (
                            <code style={{ fontSize: 11, color: "#34d399" }}>{a.public_email}</code>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 2 }}>{a.decision_maker}</div>
                        <div style={{ fontSize: 11.5, color: "#94a3b8" }}>{a.concepts_summary}</div>
                      </td>
                      <td>
                        <strong>{a.est_rooftops} rooftops</strong>
                        <div style={{ fontSize: 12, color: "#94a3b8" }}>{a.geography}</div>
                        <div style={{ fontSize: 11, color: "#64748b" }}>{a.segment}</div>
                      </td>
                      <td>
                        <span className={stageBadgeClass(a.stage)}>{a.stage.replace(/_/g, " ")}</span>
                        {a.next_followup_at && (
                          <div style={{ fontSize: 11.5, marginTop: 4, color: isDue ? "#fbbf24" : "#94a3b8" }}>
                            {isDue ? "⏰ Due now: " : "Next: "}
                            {new Date(a.next_followup_at).toLocaleDateString()}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          {a.public_email && (
                            <>
                              <a
                                href={buildOutlookComposeUrl({
                                  to: a.public_email,
                                  subject: a.email_subject,
                                  body: a.email_body
                                })}
                                target="_blank"
                                rel="noreferrer"
                                className="cc-btn-primary"
                                style={{ fontSize: 11, padding: "4px 8px", textDecoration: "none" }}
                              >
                                Outlook (founder@) ↗
                              </a>
                              <a
                                href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(a.public_email)}&su=${encodeURIComponent(a.email_subject)}&body=${encodeURIComponent(a.email_body)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="cc-btn-print"
                                style={{ fontSize: 11, padding: "4px 8px", textDecoration: "none" }}
                              >
                                Gmail ↗
                              </a>
                            </>
                          )}
                          <button
                            type="button"
                            className={a.public_email ? "cc-btn-print" : "cc-btn-primary"}
                            style={{ fontSize: 11, padding: "4px 8px" }}
                            onClick={() =>
                              copyText(`Subject: ${a.email_subject}\n\n${a.email_body}`, `Email for ${a.company_name}`)
                            }
                          >
                            Copy Email
                          </button>
                          <button
                            type="button"
                            className="cc-btn-print"
                            style={{ fontSize: 11, padding: "4px 8px" }}
                            onClick={() => copyText(a.dm_body, `LinkedIn/WhatsApp DM for ${a.company_name}`)}
                          >
                            Copy DM
                          </button>
                          {nextAction && (
                            <button
                              type="button"
                              className="cc-btn-print"
                              style={{ fontSize: 11, padding: "4px 8px", borderColor: "#10b981", color: "#34d399" }}
                              onClick={() => void updateAccount(a.id, a.company_name, { stage: nextAction.next })}
                            >
                              {nextAction.label}
                            </button>
                          )}
                          <button
                            type="button"
                            className="cc-btn-print"
                            style={{ fontSize: 11, padding: "4px 8px" }}
                            onClick={() => setExpandedId(isExpanded ? null : a.id)}
                          >
                            {isExpanded ? "Hide" : "Preview / Notes"}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={4} style={{ background: "#0b1220", padding: 14 }}>
                          <div className="cc-grid" style={{ marginBottom: 12 }}>
                            <div>
                              <div style={{ fontSize: 11.5, color: "#34d399", fontWeight: 700, marginBottom: 4 }}>
                                PERSONALIZED EMAIL (Target: {a.target_url})
                              </div>
                              <div style={{ fontSize: 12, color: "#f8fafc", marginBottom: 6 }}>
                                <strong>Subject:</strong> {a.email_subject}
                              </div>
                              <pre
                                style={{
                                  margin: 0,
                                  whiteSpace: "pre-wrap",
                                  fontFamily: "inherit",
                                  fontSize: 12,
                                  color: "#cbd5e1",
                                  background: "#0f172a",
                                  padding: 10,
                                  borderRadius: 8,
                                  border: "1px solid #1f2937"
                                }}
                              >
                                {a.email_body}
                              </pre>
                            </div>
                            <div>
                              <div style={{ fontSize: 11.5, color: "#38bdf8", fontWeight: 700, marginBottom: 4 }}>
                                LINKEDIN / WHATSAPP DM
                              </div>
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "#cbd5e1",
                                  background: "#0f172a",
                                  padding: 10,
                                  borderRadius: 8,
                                  border: "1px solid #1f2937",
                                  marginBottom: 12,
                                  lineHeight: 1.5
                                }}
                              >
                                {a.dm_body}
                              </div>
                              <div style={{ fontSize: 11.5, color: "#94a3b8", marginBottom: 4 }}>
                                Stage &amp; Call Notes
                              </div>
                              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                                <select
                                  className="cc-select"
                                  value={a.stage}
                                  onChange={(e) =>
                                    void updateAccount(a.id, a.company_name, { stage: e.target.value as CrmStage })
                                  }
                                >
                                  {STAGE_OPTIONS.map((o) => (
                                    <option key={o.value} value={o.value}>{o.label}</option>
                                  ))}
                                </select>
                              </div>
                              <textarea
                                className="cc-input"
                                rows={3}
                                placeholder="Log reply details, WhatsApp number, referral intro, or pilot date..."
                                value={notesDraft[a.id] ?? a.notes ?? ""}
                                onChange={(e) => setNotesDraft((prev) => ({ ...prev, [a.id]: e.target.value }))}
                              />
                              <button
                                type="button"
                                className="cc-btn-primary"
                                style={{ marginTop: 8, fontSize: 12, padding: "6px 12px" }}
                                onClick={() =>
                                  void updateAccount(a.id, a.company_name, {
                                    notes: notesDraft[a.id] ?? a.notes ?? ""
                                  })
                                }
                              >
                                Save Notes
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
