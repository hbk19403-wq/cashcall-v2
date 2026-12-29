"use client";

import React, { useCallback, useEffect, useState } from "react";

interface PaperclipControls {
  readonly emergency_stop: boolean;
  readonly hard_monthly_cap_cents: number;
  readonly wave2_unlock_mrr_cents: number;
  readonly wave3_unlock_mrr_cents: number;
  readonly updated_by_email: string | null;
  readonly updated_at: string;
}

interface PaperclipAgentRow {
  readonly slug: string;
  readonly display_name: string;
  readonly reports_to: string;
  readonly wave: number;
  readonly status: "ACTIVE" | "PAUSED_PENDING_APPROVAL" | "PAUSED_BY_BOARD";
  readonly monthly_budget_cents: number;
  readonly month_spend_cents: number;
  readonly heartbeat_cron: string;
  readonly primary_metric: string;
  readonly charter_summary: string;
  readonly last_heartbeat_at: string | null;
  readonly last_run_summary: string | null;
}

interface PaperclipTaskRow {
  readonly id: string;
  readonly sprint_window: string;
  readonly title: string;
  readonly owner_slug: string;
  readonly deadline_label: string;
  readonly definition_of_done: string;
  readonly metric_moved: string;
  readonly status: "PENDING" | "IN_PROGRESS" | "QUEUED_FOR_APPROVAL" | "DONE" | "KILLED";
  readonly deliverable_md: string;
}

interface PaperclipApprovalRow {
  readonly id: string;
  readonly category: string;
  readonly requested_by_slug: string;
  readonly title: string;
  readonly summary: string;
  readonly draft_content: string;
  readonly estimated_cost_cents: number;
  readonly metric_moved: string;
  readonly compliance_check: string;
  readonly status: "PENDING" | "APPROVED" | "REJECTED";
  readonly decided_by_email: string | null;
  readonly decided_at: string | null;
  readonly decision_note: string | null;
  readonly created_at: string;
}

interface PaperclipRunRow {
  readonly id: string;
  readonly agent_slug: string;
  readonly action_type: string;
  readonly cost_cents: number;
  readonly status: string;
  readonly summary: string;
  readonly created_at: string;
}

interface DailyBoardBrief {
  readonly generatedAtIso: string;
  readonly headline: string;
  readonly northStar: {
    readonly payingLocations: number;
    readonly target90DayLocations: number;
    readonly activeMrrCents: number;
    readonly activeMrrFormatted: string;
    readonly target90DayMrrFormatted: string;
    readonly gapTo50kArrCents: number;
    readonly gapTo50kArrFormatted: string;
    readonly wave2UnlockReady: boolean;
    readonly wave3UnlockReady: boolean;
  };
  readonly funnel: {
    readonly activeTrialLocations: number;
    readonly pendingTrialRequests: number;
    readonly plgAuditLeadsCount: number;
    readonly crmRepliedOrPilotCount: number;
    readonly pastDueLocations: number;
  };
  readonly burn: {
    readonly activeAgentCount: number;
    readonly totalAgentSpendCents: number;
    readonly totalAgentSpendFormatted: string;
    readonly hardMonthlyCapCents: number;
    readonly hardMonthlyCapFormatted: string;
    readonly remainingCapCents: number;
    readonly remainingCapFormatted: string;
    readonly emergencyStop: boolean;
  };
  readonly productBlockers: readonly string[];
  readonly topBoardDecisions: ReadonlyArray<{
    readonly id: string;
    readonly category: string;
    readonly title: string;
    readonly costImpactFormatted: string;
  }>;
}

interface PaperclipStateResponse {
  readonly controls: PaperclipControls;
  readonly activeAllocatedBudgetCents: number;
  readonly bridgeConfigured: boolean;
  readonly bridgeWebhookUrl: string;
  readonly cloudEngine?: {
    readonly cronPath: string;
    readonly cronScheduleLabel: string;
    readonly anthropicConfigured: boolean;
    readonly resendConfigured: boolean;
    readonly cronSecretConfigured: boolean;
    readonly boardEmailTarget: string;
  };
  readonly boardBrief: DailyBoardBrief;
  readonly agents: readonly PaperclipAgentRow[];
  readonly tasks: readonly PaperclipTaskRow[];
  readonly approvals: readonly PaperclipApprovalRow[];
  readonly recentRuns: readonly PaperclipRunRow[];
}

function fmtCents(cents: number): string {
  const safe = Math.trunc(Number.isFinite(cents) ? cents : 0);
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${safe < 0 ? "-" : ""}$${dollars.toLocaleString("en-US")}.${String(rem).padStart(2, "0")}`;
}

function statusBadge(status: string): string {
  if (status === "ACTIVE" || status === "APPROVED" || status === "DONE" || status === "COMPLETED") {
    return "cc-badge cc-badge-ok";
  }
  if (status === "REJECTED" || status === "KILLED" || status.startsWith("BLOCKED")) {
    return "cc-badge cc-badge-err";
  }
  return "cc-badge cc-badge-warn";
}

export function AdminPaperclipBoardPanel({ onNotice }: { onNotice: (msg: string) => void }) {
  const [data, setData] = useState<PaperclipStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [expandedApproval, setExpandedApproval] = useState<string | null>("apr_pricing_trial_align");
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [emailTargets, setEmailTargets] = useState<Record<string, { to: string; subject: string }>>({});
  const [lastHeartbeatMemo, setLastHeartbeatMemo] = useState<string | null>(null);
  const [subView, setSubView] = useState<"approvals" | "org" | "sprint" | "bridge">("approvals");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/admin/paperclip", { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        const msg = err.message ?? `Paperclip load failed (HTTP ${res.status})`;
        setLoadError(msg);
        onNotice(msg);
        return;
      }
      setData((await res.json()) as PaperclipStateResponse);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Network error loading Paperclip AI Board";
      setLoadError(msg);
      onNotice(msg);
    } finally {
      setLoading(false);
    }
  }, [onNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  const mutate = useCallback(
    async (key: string, payload: Record<string, unknown>, successMsg: string) => {
      setBusyKey(key);
      try {
        const res = await fetch("/api/admin/paperclip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const json = (await res.json().catch(() => ({}))) as { message?: string };
        if (!res.ok) {
          onNotice(json.message ?? `Action failed (HTTP ${res.status})`);
          return;
        }
        onNotice(successMsg);
        await load();
      } finally {
        setBusyKey(null);
      }
    },
    [load, onNotice]
  );

  if (loading && !data) {
    return <div className="cc-card">Loading Paperclip AI Board Command Center...</div>;
  }

  if (!data) {
    return (
      <div className="cc-card">
        <p style={{ marginTop: 0 }}>Could not load Paperclip AI Board state.</p>
        {loadError && (
          <p style={{ color: "#fca5a5", fontSize: 12.5, fontFamily: "monospace" }}>{loadError}</p>
        )}
        <button type="button" className="cc-btn-primary" onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  }

  const { controls, boardBrief, agents, tasks, approvals, recentRuns } = data;
  const pendingApprovals = approvals.filter((a) => a.status === "PENDING");
  const spendPct =
    controls.hard_monthly_cap_cents > 0
      ? Math.min(100, Math.round((boardBrief.burn.totalAgentSpendCents * 100) / controls.hard_monthly_cap_cents))
      : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Emergency STOP + Governance Header */}
      <section
        className="cc-card"
        style={{
          borderColor: controls.emergency_stop ? "#ef4444" : "#10b981",
          background: controls.emergency_stop ? "#2c0b0e" : "#0b1324"
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <span className={controls.emergency_stop ? "cc-badge cc-badge-err" : "cc-badge cc-badge-ok"}>
              {controls.emergency_stop ? "EMERGENCY STOP ENGAGED" : "PAPERCLIP AI GOVERNANCE · BOARD CONTROLLED"}
            </span>
            <h2 style={{ margin: "8px 0 4px" }}>CashCall.io — AI CEO &amp; Paperclip Board Command</h2>
            <p style={{ margin: 0, fontSize: 13, color: "#cbd5e1" }}>
              {boardBrief.headline} · Zero external emails, WhatsApp outreach, spend, pricing changes, hiring, or
              releases can execute without your explicit click below.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="cc-btn-primary"
              disabled={busyKey !== null || controls.emergency_stop}
              onClick={async () => {
                setBusyKey("heartbeat");
                try {
                  const res = await fetch("/api/admin/paperclip", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "run_heartbeat_now", sendBoardEmail: true })
                  });
                  const json = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    ceoMemo?: string;
                    totalCostCents?: number;
                    runs?: unknown[];
                    boardEmail?: { sent?: boolean; to?: string; reason?: string };
                    message?: string;
                  };
                  if (!res.ok) {
                    onNotice(json.message ?? `Heartbeat blocked (HTTP ${res.status})`);
                    return;
                  }
                  if (json.ceoMemo) setLastHeartbeatMemo(json.ceoMemo);
                  const emailStatus = json.boardEmail?.sent
                    ? `Board Brief emailed to ${json.boardEmail.to}`
                    : `Email skipped (${json.boardEmail?.reason ?? "not sent"})`;
                  onNotice(
                    `Wave 1 Heartbeat complete (${json.runs?.length ?? 0} agents · ${fmtCents(json.totalCostCents ?? 0)} burn · ${emailStatus}).`
                  );
                  await load();
                } finally {
                  setBusyKey(null);
                }
              }}
            >
              {busyKey === "heartbeat" ? "Running Wave 1 Agents..." : "Run Wave 1 Heartbeat Now"}
            </button>
            <button
              type="button"
              className="cc-btn-print"
              disabled={busyKey !== null}
              onClick={() => void load()}
            >
              Refresh Brief
            </button>
            <button
              type="button"
              disabled={busyKey === "stop"}
              onClick={() =>
                void mutate(
                  "stop",
                  { action: "toggle_emergency_stop", emergencyStop: !controls.emergency_stop },
                  !controls.emergency_stop
                    ? "EMERGENCY STOP engaged — all Paperclip webhook heartbeats immediately blocked (423)."
                    : "Emergency STOP released — active Wave 1 agents may resume within budget caps."
                )
              }
              style={{
                background: controls.emergency_stop ? "#10b981" : "#dc2626",
                color: "#ffffff",
                border: "none",
                borderRadius: 8,
                padding: "9px 14px",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer"
              }}
            >
              {controls.emergency_stop ? "Release Emergency STOP" : "ENGAGE EMERGENCY STOP"}
            </button>
          </div>
        </div>
      </section>

      {/* Daily 7:00 AM ET Board Brief KPIs */}
      <div className="cc-grid">
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>NORTH STAR · PAYING LOCATIONS</div>
          <div style={{ fontSize: 28, fontWeight: 800, marginTop: 4 }}>
            {boardBrief.northStar.payingLocations}{" "}
            <span style={{ fontSize: 14, color: "#94a3b8", fontWeight: 500 }}>/ 100 (90d Goal)</span>
          </div>
          <div style={{ fontSize: 12, color: "#34d399", marginTop: 6 }}>
            Live MRR: <strong>{boardBrief.northStar.activeMrrFormatted}</strong> · Gap to $50K ARR:{" "}
            {boardBrief.northStar.gapTo50kArrFormatted}/mo
          </div>
        </div>

        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>LIVE PIPELINE &amp; RISK</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 4 }}>
            {boardBrief.funnel.activeTrialLocations} Trials · {boardBrief.funnel.pendingTrialRequests} Requests
          </div>
          <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 6 }}>
            Audit Leads: {boardBrief.funnel.plgAuditLeadsCount} · Warm CRM: {boardBrief.funnel.crmRepliedOrPilotCount} ·
            Past-Due Risk: <strong style={{ color: boardBrief.funnel.pastDueLocations > 0 ? "#f87171" : "#34d399" }}>{boardBrief.funnel.pastDueLocations}</strong>
          </div>
        </div>

        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>AGENT BURN VS. BOARD CAP</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 4 }}>
            {boardBrief.burn.totalAgentSpendFormatted}{" "}
            <span style={{ fontSize: 14, color: "#94a3b8", fontWeight: 500 }}>
              / {boardBrief.burn.hardMonthlyCapFormatted}
            </span>
          </div>
          <div style={{ height: 6, background: "#1e293b", borderRadius: 4, marginTop: 8, overflow: "hidden" }}>
            <div
              style={{
                width: `${spendPct}%`,
                height: "100%",
                background: spendPct >= 85 ? "#ef4444" : "#10b981"
              }}
            />
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 6 }}>
            {boardBrief.burn.activeAgentCount}/10 Active · Allocated: {fmtCents(data.activeAllocatedBudgetCents)}/mo ·
            Wave 2 unlocks at {fmtCents(controls.wave2_unlock_mrr_cents)} MRR
          </div>
        </div>

        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>RULE 5 APPROVAL QUEUE &amp; CLOUD CRON</div>
          <div style={{ fontSize: 28, fontWeight: 800, marginTop: 4, color: pendingApprovals.length > 0 ? "#fbbf24" : "#34d399" }}>
            {pendingApprovals.length} Pending
          </div>
          <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 6 }}>
            7 AM ET Cloud Engine:{" "}
            <strong style={{ color: data.cloudEngine?.anthropicConfigured && data.cloudEngine?.cronSecretConfigured ? "#34d399" : "#fbbf24" }}>
              {data.cloudEngine?.anthropicConfigured && data.cloudEngine?.cronSecretConfigured ? "24/7 Armed" : "Check Env"}
            </strong>{" "}
            · Email:{" "}
            <strong style={{ color: data.cloudEngine?.resendConfigured ? "#34d399" : "#fbbf24" }}>
              {data.cloudEngine?.boardEmailTarget ?? "founder@cashcall.io"}
            </strong>
          </div>
        </div>
      </div>

      {lastHeartbeatMemo && (
        <section className="cc-card" style={{ borderColor: "#10b981", background: "#06281e" }}>
          <div style={{ fontSize: 12, color: "#34d399", fontWeight: 700, marginBottom: 6 }}>
            LATEST AI CEO EXECUTIVE MEMO (LIVE WAVE 1 HEARTBEAT)
          </div>
          <div style={{ fontSize: 13.5, color: "#ecfdf5", whiteSpace: "pre-wrap", lineHeight: 1.6 }}>
            {lastHeartbeatMemo}
          </div>
        </section>
      )}

      {/* Product Blockers + Top 3 Decisions Snapshot */}
      <div className="cc-grid">
        <section className="cc-card">
          <h3 style={{ marginTop: 0 }}>Top 3 Decisions Waiting on the Board</h3>
          {boardBrief.topBoardDecisions.length === 0 ? (
            <p style={{ color: "#94a3b8", margin: 0, fontSize: 13 }}>All approval queue items have been decided.</p>
          ) : (
            <ol style={{ margin: 0, paddingLeft: 18, color: "#e2e8f0", fontSize: 13, lineHeight: 1.65 }}>
              {boardBrief.topBoardDecisions.map((d) => (
                <li key={d.id} style={{ marginBottom: 6 }}>
                  <span className="cc-badge cc-badge-warn" style={{ marginRight: 6 }}>
                    {d.category}
                  </span>
                  <strong>{d.title}</strong>{" "}
                  <span style={{ color: "#94a3b8" }}>({d.costImpactFormatted})</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="cc-card">
          <h3 style={{ marginTop: 0 }}>CTO Active Onboarding Blockers (&lt;30 Min Goal)</h3>
          <ul style={{ margin: 0, paddingLeft: 18, color: "#cbd5e1", fontSize: 13, lineHeight: 1.65 }}>
            {boardBrief.productBlockers.map((b, i) => (
              <li key={i} style={{ marginBottom: 6 }}>
                {b}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Sub-navigation */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(
          [
            ["approvals", `Approval Queue (${pendingApprovals.length} Pending)`],
            ["org", `10-Agent Org Chart (${boardBrief.burn.activeAgentCount} Active)`],
            ["sprint", `First 7-Day Sprint (${tasks.length} Tasks)`],
            ["bridge", `Paperclip CLI & Webhook Runs (${recentRuns.length})`]
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubView(id)}
            className={subView === id ? "cc-btn-primary" : "cc-btn-print"}
            style={{ fontSize: 12.5 }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* VIEW 1: BOARD APPROVAL QUEUE */}
      {subView === "approvals" && (
        <section className="cc-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h3 style={{ margin: 0 }}>Rule 5 Board Approval Queue (Emails, WhatsApp, Spend, Pricing &amp; Releases)</h3>
          {approvals.map((item) => {
            const expanded = expandedApproval === item.id;
            return (
              <div
                key={item.id}
                style={{
                  border: "1px solid #334155",
                  borderRadius: 10,
                  padding: 14,
                  background: "#0f172a"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
                  <div style={{ flex: "1 1 320px" }}>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
                      <span className={statusBadge(item.status)}>{item.status}</span>
                      <span className="cc-badge">{item.category}</span>
                      <span style={{ fontSize: 12, color: "#94a3b8" }}>
                        By <code>{item.requested_by_slug}</code> · Est. Cost: <strong>{fmtCents(item.estimated_cost_cents)}</strong> ·
                        Moves: {item.metric_moved}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14.5 }}>{item.title}</div>
                    <p style={{ margin: "6px 0 0", fontSize: 13, color: "#cbd5e1" }}>{item.summary}</p>
                  </div>
                  <button
                    type="button"
                    className="cc-btn-print"
                    style={{ fontSize: 12 }}
                    onClick={() => setExpandedApproval(expanded ? null : item.id)}
                  >
                    {expanded ? "Hide Draft" : "Inspect Draft"}
                  </button>
                </div>

                {expanded && (
                  <div style={{ marginTop: 12, borderTop: "1px solid #1e293b", paddingTop: 12 }}>
                    <div style={{ fontSize: 12, color: "#34d399", marginBottom: 8 }}>
                      <strong>QA / Compliance Check:</strong> {item.compliance_check}
                    </div>
                    <pre
                      style={{
                        margin: 0,
                        padding: 12,
                        borderRadius: 8,
                        background: "#020617",
                        color: "#e2e8f0",
                        fontSize: 12.5,
                        whiteSpace: "pre-wrap",
                        lineHeight: 1.55,
                        border: "1px solid #1e293b"
                      }}
                    >
                      {item.draft_content}
                    </pre>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
                      <button
                        type="button"
                        className="cc-btn-print"
                        style={{ fontSize: 12 }}
                        onClick={() => {
                          void window.navigator?.clipboard?.writeText(item.draft_content);
                          onNotice(`Copied draft "${item.title}" to clipboard.`);
                        }}
                      >
                        Copy Ready-to-Use Draft
                      </button>

                      {item.status === "PENDING" ? (
                        <>
                          <input
                            type="text"
                            placeholder="Optional Board note..."
                            value={decisionNotes[item.id] ?? ""}
                            onChange={(e) =>
                              setDecisionNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            style={{
                              flex: "1 1 200px",
                              background: "#020617",
                              color: "#f8fafc",
                              border: "1px solid #334155",
                              borderRadius: 6,
                              padding: "7px 10px",
                              fontSize: 12.5
                            }}
                          />
                          <button
                            type="button"
                            className="cc-btn-primary"
                            style={{ fontSize: 12.5 }}
                            disabled={busyKey === `apr:${item.id}`}
                            onClick={() =>
                              void mutate(
                                `apr:${item.id}`,
                                {
                                  action: "decide_approval",
                                  id: item.id,
                                  decision: "APPROVED",
                                  decisionNote: decisionNotes[item.id] ?? ""
                                },
                                `APPROVED: ${item.title}`
                              )
                            }
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === `apr:${item.id}`}
                            onClick={() =>
                              void mutate(
                                `apr:${item.id}`,
                                {
                                  action: "decide_approval",
                                  id: item.id,
                                  decision: "REJECTED",
                                  decisionNote: decisionNotes[item.id] ?? ""
                                },
                                `REJECTED: ${item.title}`
                              )
                            }
                            style={{
                              background: "#7f1d1d",
                              color: "#fee2e2",
                              border: "1px solid #dc2626",
                              borderRadius: 8,
                              padding: "8px 12px",
                              fontSize: 12.5,
                              fontWeight: 600,
                              cursor: "pointer"
                            }}
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", width: "100%" }}>
                          <span style={{ fontSize: 12, color: "#94a3b8" }}>
                            Decided by {item.decided_by_email ?? "Board"}
                            {item.decision_note ? ` — "${item.decision_note}"` : ""}
                          </span>
                          {item.status === "APPROVED" && item.category === "EXTERNAL_EMAIL" && (
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", width: "100%", marginTop: 6 }}>
                              <input
                                type="email"
                                placeholder="Recipient email (e.g. owner@restaurant.com)"
                                value={emailTargets[item.id]?.to ?? ""}
                                onChange={(e) =>
                                  setEmailTargets((prev) => ({
                                    ...prev,
                                    [item.id]: { to: e.target.value, subject: prev[item.id]?.subject ?? item.title }
                                  }))
                                }
                                style={{
                                  flex: "1 1 200px",
                                  background: "#020617",
                                  color: "#f8fafc",
                                  border: "1px solid #334155",
                                  borderRadius: 6,
                                  padding: "7px 10px",
                                  fontSize: 12
                                }}
                              />
                              <input
                                type="text"
                                placeholder="Email subject"
                                value={emailTargets[item.id]?.subject ?? item.title}
                                onChange={(e) =>
                                  setEmailTargets((prev) => ({
                                    ...prev,
                                    [item.id]: { to: prev[item.id]?.to ?? "", subject: e.target.value }
                                  }))
                                }
                                style={{
                                  flex: "1 1 220px",
                                  background: "#020617",
                                  color: "#f8fafc",
                                  border: "1px solid #334155",
                                  borderRadius: 6,
                                  padding: "7px 10px",
                                  fontSize: 12
                                }}
                              />
                              <button
                                type="button"
                                className="cc-btn-primary"
                                style={{ fontSize: 12 }}
                                disabled={busyKey === `send:${item.id}` || !(emailTargets[item.id]?.to ?? "").includes("@")}
                                onClick={() =>
                                  void mutate(
                                    `send:${item.id}`,
                                    {
                                      action: "send_approved_email",
                                      id: item.id,
                                      toEmail: emailTargets[item.id]?.to ?? "",
                                      subject: emailTargets[item.id]?.subject ?? item.title
                                    },
                                    `Sent Board-approved email to ${emailTargets[item.id]?.to ?? ""}`
                                  )
                                }
                              >
                                Send Approved Email via Resend
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* VIEW 2: 10-AGENT ORG CHART & HIRING GATES */}
      {subView === "org" && (
        <section className="cc-card" style={{ overflowX: "auto" }}>
          <h3 style={{ marginTop: 0 }}>CashCall 10-Agent Org Chart (Staged Hiring &amp; Monthly Budget Caps)</h3>
          <table className="cc-table">
            <thead>
              <tr>
                <th>Wave</th>
                <th>Agent &amp; Reporting Line</th>
                <th>Status</th>
                <th>Spend / Budget</th>
                <th>Metric Moved</th>
                <th>Board Control</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((a) => (
                <tr key={a.slug}>
                  <td>
                    <span className="cc-badge">Wave {a.wave}</span>
                  </td>
                  <td>
                    <strong>{a.display_name}</strong>{" "}
                    <code style={{ fontSize: 11 }}>{a.slug}</code>
                    <div style={{ fontSize: 12, color: "#94a3b8" }}>
                      Reports to: <code>{a.reports_to}</code> · Cron: <code>{a.heartbeat_cron}</code>
                    </div>
                    <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 2 }}>{a.charter_summary}</div>
                  </td>
                  <td>
                    <span className={statusBadge(a.status)}>{a.status}</span>
                  </td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>
                    <strong>{fmtCents(a.month_spend_cents)}</strong> / {fmtCents(a.monthly_budget_cents)}
                  </td>
                  <td style={{ fontSize: 12.5 }}>{a.primary_metric}</td>
                  <td>
                    {a.status === "ACTIVE" ? (
                      <button
                        type="button"
                        className="cc-btn-print"
                        style={{ fontSize: 12 }}
                        disabled={busyKey === `ag:${a.slug}`}
                        onClick={() =>
                          void mutate(
                            `ag:${a.slug}`,
                            { action: "set_agent_status", slug: a.slug, status: "PAUSED_BY_BOARD" },
                            `Paused ${a.display_name}.`
                          )
                        }
                      >
                        Pause Agent
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="cc-btn-primary"
                        style={{ fontSize: 12 }}
                        disabled={busyKey === `ag:${a.slug}`}
                        onClick={() =>
                          void mutate(
                            `ag:${a.slug}`,
                            { action: "set_agent_status", slug: a.slug, status: "ACTIVE" },
                            `Hired / Activated ${a.display_name}.`
                          )
                        }
                      >
                        Approve &amp; Hire
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* VIEW 3: FIRST 7-DAY SPRINT BOARD */}
      {subView === "sprint" && (
        <section className="cc-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h3 style={{ margin: 0 }}>First 7-Day Sprint Deliverables (Auditable in repo `paperclip/`)</h3>
          {tasks.map((t) => (
            <div
              key={t.id}
              style={{ border: "1px solid #334155", borderRadius: 10, padding: 14, background: "#0f172a" }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <div>
                  <span className="cc-badge" style={{ marginRight: 6 }}>
                    {t.sprint_window}
                  </span>
                  <span className={statusBadge(t.status)} style={{ marginRight: 8 }}>
                    {t.status}
                  </span>
                  <strong>{t.title}</strong>
                </div>
                <span style={{ fontSize: 12, color: "#94a3b8" }}>
                  Owner: <code>{t.owner_slug}</code> · Deadline: {t.deadline_label}
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: "#94a3b8", marginTop: 6 }}>
                <strong>Metric Moved:</strong> {t.metric_moved} · <strong>DoD:</strong> {t.definition_of_done}
              </div>
              <div style={{ fontSize: 13, color: "#e2e8f0", marginTop: 8 }}>{t.deliverable_md}</div>
            </div>
          ))}
        </section>
      )}

      {/* VIEW 4: PAPERCLIP CLI & WEBHOOK BRIDGE */}
      {subView === "bridge" && (
        <section className="cc-card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <h3 style={{ marginTop: 0 }}>Connect `github.com/paperclipai/paperclip` to CashCall.io</h3>
            <p style={{ fontSize: 13, color: "#cbd5e1", marginTop: 0 }}>
              Import the repository&apos;s <code>paperclip/</code> company package into your self-hosted Paperclip AI
              control plane and set <code>PAPERCLIP_WEBHOOK_SECRET</code> (32+ random hex chars) in Vercel and Paperclip.
            </p>
            <pre
              style={{
                padding: 12,
                borderRadius: 8,
                background: "#020617",
                color: "#34d399",
                fontSize: 12,
                overflowX: "auto",
                border: "1px solid #1e293b"
              }}
            >
{`# 1. Start Paperclip AI locally or on your ops VPS
npx paperclipai onboard --yes

# 2. Import CashCall's 10-agent company blueprint (agentcompanies/v1)
npx paperclipai company import ./paperclip --target new

# 3. Signed HTTP Adapter Endpoint (HMAC-SHA256 x-paperclip-signature + x-paperclip-timestamp)
POST ${data.bridgeWebhookUrl}`}
            </pre>
          </div>

          <div>
            <h4 style={{ margin: "0 0 8px" }}>Recent Signed Agent Heartbeat Runs</h4>
            {recentRuns.length === 0 ? (
              <p style={{ fontSize: 13, color: "#94a3b8", margin: 0 }}>
                No external Paperclip webhook heartbeats received yet. Once Paperclip AI pings{" "}
                <code>/api/webhooks/paperclip</code>, every run and cent spent appears here in real time.
              </p>
            ) : (
              <table className="cc-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Agent</th>
                    <th>Action</th>
                    <th>Status</th>
                    <th>Cost</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {recentRuns.map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontSize: 12 }}>{new Date(r.created_at).toLocaleString()}</td>
                      <td>
                        <code>{r.agent_slug}</code>
                      </td>
                      <td>{r.action_type}</td>
                      <td>
                        <span className={statusBadge(r.status)}>{r.status}</span>
                      </td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{fmtCents(r.cost_cents)}</td>
                      <td style={{ fontSize: 12.5 }}>{r.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
