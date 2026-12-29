"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AdminSalesCrmPanel } from "./AdminSalesCrmPanel";
import { AdminPaperclipBoardPanel } from "./AdminPaperclipBoardPanel";

type AdminTab = "overview" | "subscriptions" | "finance" | "telemetry" | "invites" | "crm" | "users" | "health" | "paperclip";

interface OverviewData {
  readonly admin: { email: string; uid: string };
  readonly boundaryNotice: string;
  readonly kpis: {
    saasMrrUsd: number;
    blendedMrrUsd: number;
    saasArrUsd: number;
    blendedArrUsd: number;
    estGpoMonthlyUsd: number;
    estEmbeddedApMonthlyUsd: number;
    totalTenants: number;
    payingLocations: number;
    trialLocations: number;
    pastDueLocations: number;
    churnedLocations: number;
    targetNrrPct: number;
    infraCostPerStoreUsd: number;
    totalOcrProcessed: number;
    totalEdiProcessed: number;
    totalWhatsappSent: number;
    inviteFunnel: { total_invites: number; consumed_invites: number; open_invites: number };
    trialRequestFunnel?: {
      total_requests: number;
      pending_requests: number;
      approved_requests: number;
      redeemed_requests: number;
    };
  };
  readonly finance?: {
    subscribedClients: {
      totalClients: number;
      payingClients: number;
      trialClients: number;
      cardsOnFileCount: number;
      cancelingClients: number;
      pastDueClients: number;
      pendingTrialRequests: number;
    };
    ar: {
      activeSubscriptionArMonthlyUsd: number;
      trialConversionPipelineArUsd: number;
      pastDueArUsd: number;
      gpoPartnerRebateArUsd: number;
      totalMonthlyArUsd: number;
    };
    ap: {
      embeddedApBillPayVolumeUsd: number;
      operatorGpoRebatesPayableUsd: number;
      cloudInfraPayableMonthlyUsd: number;
      llmOcrCostPayableUsd: number;
      totalMonthlyApUsd: number;
      netPlatformContributionUsd: number;
    };
    recentPaymentEvents: Array<{
      id: string;
      event_type: string;
      severity: string;
      tenant_id: string | null;
      actor_email: string | null;
      created_at: string;
      metadata_json: Record<string, unknown>;
    }>;
  };
  readonly usage: Array<{
    tenant_id: string;
    display_name: string;
    slug: string;
    usage_month: string;
    ocr_invoices_processed: number;
    edi_invoices_processed: number;
    llm_tokens_cost_millicents: string;
    whatsapp_messages_sent: number;
  }>;
  readonly systemHealth: Record<string, unknown>;
  readonly migrations: Array<{
    id: string;
    target_schema_version: number;
    ring: number;
    tenant_id: string;
    status: string;
    invariant_check_passed: boolean | null;
    started_at: string;
  }>;
  readonly auditLogs: Array<{
    id: string;
    event_type: string;
    severity: string;
    tenant_id: string | null;
    actor_email: string | null;
    ip_address: string | null;
    metadata_json: Record<string, unknown>;
    created_at: string;
  }>;
}

interface SubscriptionRow {
  readonly tenant_id: string;
  readonly slug: string;
  readonly display_name: string;
  readonly tenant_status: string;
  readonly owner_email: string | null;
  readonly plan_code: string | null;
  readonly licensed_locations: number | null;
  readonly stripe_customer_id: string | null;
  readonly stripe_subscription_id: string | null;
  readonly stripe_status?: string | null;
  readonly card_brand?: string | null;
  readonly card_last4?: string | null;
  readonly trial_ends_at: string | null;
  readonly current_period_end: string | null;
  readonly cancel_at_period_end: boolean | null;
  readonly monthlyRevenueUsd: number;
  readonly estimatedLtvUsd: number;
}

interface InviteRow {
  readonly id: string;
  readonly email: string;
  readonly intended_role: string;
  readonly tenant_name: string | null;
  readonly funnelStatus: string;
  readonly expires_at: string;
  readonly consumed_at: string | null;
  readonly created_by_email: string | null;
}

interface TrialRequestRow {
  readonly id: string;
  readonly full_name: string;
  readonly work_email: string;
  readonly phone_e164: string | null;
  readonly restaurant_name: string;
  readonly location_count: number;
  readonly current_pos: string;
  readonly current_payroll: string;
  readonly status: string;
  readonly created_at: string;
}

interface AuditLeadRow {
  readonly id: string;
  readonly work_email: string;
  readonly restaurant_name: string;
  readonly phone_e164: string | null;
  readonly location_count: number;
  readonly source_mode: string;
  readonly files_analyzed: number;
  readonly extraction_mode: string;
  readonly detected_vendors: readonly string[];
  readonly totalSpendFormatted: string;
  readonly surchargesAnnualFormatted: string;
  readonly priceCreepAnnualFormatted: string;
  readonly totalRecoverableAnnualFormatted: string;
  readonly status: string;
  readonly created_at: string;
}

interface UserRow {
  readonly id: string;
  readonly email: string;
  readonly full_name: string;
  readonly is_super_admin: boolean;
  readonly mfa_required: boolean;
  readonly status: string;
  readonly active_sessions: number;
  readonly memberships: Array<{ tenantName: string; role: string; status: string }>;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): void {
  const escape = (v: string | number | boolean | null | undefined) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const PAGE_SIZE = 10;

export function SuperAdminConsole({
  adminEmail,
  initialTab
}: {
  adminEmail: string;
  initialTab?: string | undefined;
}) {
  const validInitialTab = (t?: string): AdminTab =>
    t === "subscriptions" ||
    t === "finance" ||
    t === "telemetry" ||
    t === "invites" ||
    t === "crm" ||
    t === "users" ||
    t === "health" ||
    t === "paperclip"
      ? t
      : "overview";

  const [tab, setTab] = useState<AdminTab>(() => validInitialTab(initialTab));
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [subs, setSubs] = useState<SubscriptionRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [trialRequests, setTrialRequests] = useState<TrialRequestRow[]>([]);
  const [auditLeads, setAuditLeads] = useState<AuditLeadRow[]>([]);
  const [posFilter, setPosFilter] = useState("ALL");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Search, Filter & Pagination
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);

  // Invite Form State (single or bulk comma/newline-separated)
  const [inviteEmails, setInviteEmails] = useState("");
  const [inviteRole, setInviteRole] = useState("OWNER");
  const [inviteTenantId, setInviteTenantId] = useState("");
  const [inviteHours, setInviteHours] = useState(72);
  const [mintedLinks, setMintedLinks] = useState<Array<{ email: string; magicLink: string }>>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, subRes, invRes, reqRes, leadRes, usrRes] = await Promise.all([
        fetch("/api/admin/overview", { cache: "no-store" }),
        fetch("/api/admin/subscriptions", { cache: "no-store" }),
        fetch("/api/admin/invites", { cache: "no-store" }),
        fetch("/api/admin/trial-requests", { cache: "no-store" }),
        fetch("/api/admin/audit-leads", { cache: "no-store" }),
        fetch("/api/admin/users", { cache: "no-store" })
      ]);
      if (ovRes.ok) setOverview((await ovRes.json()) as OverviewData);
      if (subRes.ok) setSubs(((await subRes.json()) as { subscriptions: SubscriptionRow[] }).subscriptions);
      if (invRes.ok) setInvites(((await invRes.json()) as { invites: InviteRow[] }).invites);
      if (reqRes.ok) setTrialRequests(((await reqRes.json()) as { requests: TrialRequestRow[] }).requests);
      if (leadRes.ok) setAuditLeads(((await leadRes.json()) as { leads: AuditLeadRow[] }).leads);
      if (usrRes.ok) setUsers(((await usrRes.json()) as { users: UserRow[] }).users);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    setTab(validInitialTab(initialTab));
  }, [initialTab]);

  useEffect(() => {
    setPage(1);
  }, [tab, search, statusFilter]);

  const q = search.trim().toLowerCase();

  const filteredSubs = useMemo(() => {
    return subs.filter((s) => {
      const matchQ =
        !q ||
        s.display_name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        (s.owner_email ?? "").toLowerCase().includes(q);
      const matchS = statusFilter === "ALL" || s.tenant_status === statusFilter;
      return matchQ && matchS;
    });
  }, [subs, q, statusFilter]);

  const filteredInvites = useMemo(() => {
    return invites.filter((i) => {
      const matchQ = !q || i.email.toLowerCase().includes(q) || i.intended_role.toLowerCase().includes(q);
      const matchS = statusFilter === "ALL" || i.funnelStatus === statusFilter;
      return matchQ && matchS;
    });
  }, [invites, q, statusFilter]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchQ =
        !q ||
        u.email.toLowerCase().includes(q) ||
        u.full_name.toLowerCase().includes(q) ||
        u.memberships.some((m) => m.tenantName.toLowerCase().includes(q));
      const matchS = statusFilter === "ALL" || u.status === statusFilter;
      return matchQ && matchS;
    });
  }, [users, q, statusFilter]);

  const handleSubAction = async (
    tenantId: string,
    action: "EXTEND_TRIAL" | "SWITCH_PLAN" | "APPLY_COMP_MONTH" | "TOGGLE_CANCEL",
    extra: Record<string, unknown>
  ) => {
    const res = await fetch("/api/admin/subscriptions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tenantId, action, reason: `Admin action by ${adminEmail}`, ...extra })
    });
    if (res.ok) {
      setNotice(`Audit-logged ${action} applied to ${tenantId}.`);
      await loadAll();
    } else {
      setNotice(`Action ${action} rejected (${res.status}).`);
    }
  };

  const handleMintInvites = async (e: React.FormEvent) => {
    e.preventDefault();
    const emails = inviteEmails
      .split(/[\n,;]+/)
      .map((x) => x.trim())
      .filter((x) => x.includes("@"));
    if (emails.length === 0) {
      setNotice("Enter at least one valid email address.");
      return;
    }
    const res = await fetch("/api/admin/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        emails,
        intendedRole: inviteRole,
        tenantId: inviteTenantId || null,
        expiresHours: inviteHours
      })
    });
    if (res.ok) {
      const data = (await res.json()) as { created: Array<{ email: string; magicLink: string }> };
      setMintedLinks(data.created);
      setInviteEmails("");
      setNotice(`Minted ${data.created.length} single-use 256-bit invite link(s). Copy now — shown once.`);
      await loadAll();
    } else {
      setNotice(`Invite creation failed (${res.status}).`);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    const res = await fetch("/api/admin/invites", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inviteId })
    });
    if (res.ok) {
      setNotice(`Invite ${inviteId} revoked and audit-logged.`);
      await loadAll();
    }
  };

  const handleTrialRequestAction = async (
    requestId: string,
    email: string,
    action: "APPROVE" | "RESEND_INVITE" | "REJECT"
  ) => {
    const res = await fetch("/api/admin/trial-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId, action, trialDays: 30, expiresHours: 72 })
    });
    if (res.ok) {
      const data = (await res.json()) as { inviteUrl?: string; emailSent?: boolean };
      if (data.inviteUrl) {
        setMintedLinks([{ email, magicLink: data.inviteUrl }]);
        setNotice(
          `${action} succeeded for ${email} (${data.emailSent ? "branded invite email dispatched via Resend" : "copy one-time invite link below"}).`
        );
      } else {
        setNotice(`${action} applied to ${email} (audit-logged).`);
      }
      await loadAll();
    } else {
      setNotice(`Trial request ${action} failed (${res.status}).`);
    }
  };

  const handleAuditLeadAction = async (
    leadId: string,
    email: string,
    payload:
      | { action: "MINT_TRIAL_INVITE" }
      | { action: "SET_STATUS"; status: "NEW" | "CONTACTED" | "CONVERTED_TRIAL" | "ARCHIVED" }
  ) => {
    const res = await fetch("/api/admin/audit-leads", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leadId, ...payload })
    });
    if (res.ok) {
      const data = (await res.json()) as { inviteUrl?: string; emailSent?: boolean };
      if (data.inviteUrl) {
        setMintedLinks([{ email, magicLink: data.inviteUrl }]);
        setNotice(
          `Minted 30-day trial invite for Overcharge Audit lead ${email} (${data.emailSent ? "emailed via Resend + copy WhatsApp link below" : "copy one-time link below"}).`
        );
      } else {
        setNotice(`Updated Overcharge Audit lead ${email}.`);
      }
      await loadAll();
    } else {
      setNotice(`Audit lead update failed (${res.status}).`);
    }
  };

  const handleUserAction = async (
    userId: string,
    action: "SUSPEND" | "REACTIVATE" | "REVOKE_SESSIONS" | "RESET_MFA"
  ) => {
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, action, reason: `Super-admin security action by ${adminEmail}` })
    });
    if (res.ok) {
      setNotice(`Executed ${action} on user ${userId} (audit-logged).`);
      await loadAll();
    } else {
      setNotice(`User action failed (${res.status}).`);
    }
  };

  const pagedSubs = filteredSubs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pagedInvites = filteredInvites.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pagedUsers = filteredUsers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <div>
          <span className="cc-badge cc-badge-ok">SUPER-ADMIN CONTROL PLANE · MFA VERIFIED</span>
          <h1 style={{ margin: "6px 0 4px 0", fontSize: 26 }}>CashCall Platform Operations (/admin)</h1>
          <p style={{ margin: 0, color: "#94a3b8", fontSize: 13 }}>
            Signed in as <strong>{adminEmail}</strong> · Strictly Control Plane metadata, billing &amp; aggregate telemetry (zero customer P&amp;L or invoice line items).
          </p>
        </div>
        <button type="button" className="cc-btn-primary" onClick={() => void loadAll()}>
          ↻ Refresh Telemetry
        </button>
      </div>

      {notice && (
        <div className="cc-card" style={{ borderColor: "#10b981", background: "#064e3b", color: "#ecfdf5", padding: "12px 16px" }}>
          {notice}
        </div>
      )}

      {/* 8 Super-Admin Operational Modules */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
        {(
          [
            ["overview", "1. Executive Overview"],
            ["subscriptions", "2. Subscribed Clients"],
            ["finance", "3. Payments, AR & AP"],
            ["invites", "4. Trial & Audit Leads"],
            ["crm", "5. Sales CRM (40 Targets)"],
            ["telemetry", "6. Usage & OCR Telemetry"],
            ["users", "7. Users & Orgs"],
            ["health", "8. System Health & Audits"],
            ["paperclip", "9. Paperclip AI Board"]
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setStatusFilter("ALL");
              setSearch("");
              window.history.replaceState({}, "", id === "overview" ? "/admin" : `/admin?tab=${id}`);
            }}
            className={tab === id ? "cc-btn-primary" : "cc-btn-print"}
            style={{ fontSize: 13 }}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && !overview ? (
        <div className="cc-card">Loading live Neon Control Plane telemetry...</div>
      ) : null}

      {/* MODULE 1: EXECUTIVE OVERVIEW & REVENUE COMMAND */}
      {tab === "overview" && overview && (
        <>
          <div className="cc-grid">
            <div className="cc-card">
              <div style={{ fontSize: 12, color: "#94a3b8" }}>SaaS MRR / ARR</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: "#34d399" }}>
                ${overview.kpis.saasMrrUsd.toLocaleString()}/mo
              </div>
              <small style={{ color: "#94a3b8" }}>${overview.kpis.saasArrUsd.toLocaleString()} annualized</small>
            </div>
            <div className="cc-card">
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Blended MRR (SaaS + GPO + AP)</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: "#6ee7b7" }}>
                ${overview.kpis.blendedMrrUsd.toLocaleString()}/mo
              </div>
              <small style={{ color: "#94a3b8" }}>
                GPO ${overview.kpis.estGpoMonthlyUsd}/mo · AP ${overview.kpis.estEmbeddedApMonthlyUsd}/mo
              </small>
            </div>
            <div className="cc-card">
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Paying vs. Trial / Churned Locations</div>
              <div style={{ fontSize: 26, fontWeight: 800 }}>
                {overview.kpis.payingLocations} <span style={{ fontSize: 14, color: "#94a3b8" }}>paying</span>
              </div>
              <small style={{ color: "#94a3b8" }}>
                {overview.kpis.trialLocations} trial · {overview.kpis.pastDueLocations} past_due · {overview.kpis.churnedLocations} churned
              </small>
            </div>
            <div className="cc-card">
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Target NRR &amp; Cloud Unit Cost</div>
              <div style={{ fontSize: 26, fontWeight: 800 }}>{overview.kpis.targetNrrPct}% NRR</div>
              <small style={{ color: "#94a3b8" }}>
                ~${overview.kpis.infraCostPerStoreUsd}/store/mo isolated silo infra
              </small>
            </div>
          </div>

          <div className="cc-card" style={{ borderColor: "#10b981", background: "#042f2e" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div>
                <span className="cc-badge cc-badge-ok">PRIORITY 2 MILESTONE · FIRST 50 PAYING ROOFTOPS</span>
                <h3 style={{ margin: "6px 0 2px 0" }}>
                  {overview.kpis.payingLocations} / 50 Paying Rooftops · ${overview.kpis.saasMrrUsd.toLocaleString()} / $9,000 MRR
                </h3>
                <div style={{ fontSize: 12.5, color: "#a7f3d0" }}>
                  Pipeline: {overview.kpis.trialLocations} active trial rooftops ($
                  {(overview.finance?.ar.trialConversionPipelineArUsd ?? 0).toLocaleString()}/mo
                  projected) · {overview.finance?.subscribedClients.pendingTrialRequests ?? 0} pending approvals
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="cc-btn-print"
                  style={{ fontSize: 12 }}
                  onClick={() => {
                    const url = `${window.location.origin}/partners`;
                    void window.navigator.clipboard?.writeText(url);
                    setNotice(`Copied CPA Partner Wholesale link (${url}) to clipboard.`);
                  }}
                >
                  Copy /partners CPA Link
                </button>
                <button
                  type="button"
                  className="cc-btn-primary"
                  style={{ fontSize: 12 }}
                  onClick={() => setTab("invites")}
                >
                  Approve Pending Clients →
                </button>
              </div>
            </div>
            <div className="cc-bar-track" style={{ marginTop: 10 }}>
              <div
                className="cc-bar-fill"
                style={{
                  width: `${Math.min(100, Math.max(4, Math.round((overview.kpis.payingLocations / 50) * 100)))}%`
                }}
              />
            </div>
          </div>

          <div className="cc-card">
            <h3 style={{ marginTop: 0 }}>Platform AR, AP, Stripe Payments &amp; Subscribed Clients Snapshot</h3>
            <div className="cc-grid" style={{ marginBottom: 12 }}>
              <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Subscribed Clients</div>
                <strong style={{ fontSize: 20, color: "#f8fafc" }}>
                  {overview.finance?.subscribedClients.totalClients ?? overview.kpis.totalTenants} Orgs
                </strong>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                  {overview.finance?.subscribedClients.payingClients ?? 0} paying ·{" "}
                  {overview.finance?.subscribedClients.trialClients ?? 0} trial ·{" "}
                  {overview.finance?.subscribedClients.cardsOnFileCount ?? 0} cards on Stripe
                </div>
              </div>
              <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Platform AR (Monthly Receivables)</div>
                <strong style={{ fontSize: 20, color: "#34d399" }}>
                  ${(overview.finance?.ar.totalMonthlyArUsd ?? overview.kpis.saasMrrUsd).toLocaleString()}
                </strong>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                  Trial pipeline ${(overview.finance?.ar.trialConversionPipelineArUsd ?? 0).toLocaleString()} · Past-due ${(overview.finance?.ar.pastDueArUsd ?? 0).toLocaleString()}
                </div>
              </div>
              <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Platform AP (Payables &amp; Infra)</div>
                <strong style={{ fontSize: 20, color: "#fbbf24" }}>
                  ${(overview.finance?.ap.totalMonthlyApUsd ?? 0).toLocaleString()}
                </strong>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                  Infra ${(overview.finance?.ap.cloudInfraPayableMonthlyUsd ?? 0).toFixed(2)} · OCR AI ${(overview.finance?.ap.llmOcrCostPayableUsd ?? 0).toFixed(2)}
                </div>
              </div>
              <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Pending Trial Approvals</div>
                <strong style={{ fontSize: 20, color: "#6ee7b7" }}>
                  {overview.finance?.subscribedClients.pendingTrialRequests ?? 0} Waiting
                </strong>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                  {overview.kpis.inviteFunnel.consumed_invites} / {overview.kpis.inviteFunnel.total_invites} invites redeemed
                </div>
              </div>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="cc-btn-primary" style={{ fontSize: 12 }} onClick={() => setTab("subscriptions")}>
                View All Subscribed Clients →
              </button>
              <button type="button" className="cc-btn-print" style={{ fontSize: 12 }} onClick={() => setTab("finance")}>
                Open Payments, AR &amp; AP Ledger →
              </button>
              <button type="button" className="cc-btn-print" style={{ fontSize: 12 }} onClick={() => setTab("invites")}>
                Review Pending Trial Requests →
              </button>
            </div>
          </div>

          <div className="cc-card">
            <h3 style={{ marginTop: 0 }}>Subscribed Clients Roster (Live Control Plane)</h3>
            <div style={{ overflowX: "auto" }}>
              <table className="cc-table">
                <thead>
                  <tr>
                    <th>Client Organization</th>
                    <th>Owner</th>
                    <th>Plan &amp; Locations</th>
                    <th>Stripe Card</th>
                    <th>Status</th>
                    <th>MRR</th>
                  </tr>
                </thead>
                <tbody>
                  {subs.slice(0, 10).map((s) => (
                    <tr key={s.tenant_id}>
                      <td>
                        <strong>{s.display_name}</strong>
                        <div style={{ fontSize: 11, color: "#94a3b8" }}>{s.slug}</div>
                      </td>
                      <td>{s.owner_email ?? "—"}</td>
                      <td>
                        <code>{s.plan_code ?? "TRIAL_30D"}</code> ({s.licensed_locations ?? 1} loc)
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {s.card_last4
                          ? `${(s.card_brand ?? "CARD").toUpperCase()} •••• ${s.card_last4}`
                          : s.stripe_subscription_id
                            ? "Card on Stripe"
                            : "Not attached"}
                      </td>
                      <td>
                        <span className={s.tenant_status === "ACTIVE" ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
                          {s.cancel_at_period_end ? "CANCELING" : s.tenant_status}
                        </span>
                      </td>
                      <td>${s.monthlyRevenueUsd}/mo</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* MODULE 3: PAYMENTS PROCESSING, PLATFORM AR & PLATFORM AP LEDGER */}
      {tab === "finance" && overview?.finance && (
        <>
          <div className="cc-grid">
            <div className="cc-card" style={{ borderColor: "#10b981" }}>
              <div style={{ fontSize: 12, color: "#6ee7b7", fontWeight: 700 }}>PLATFORM ACCOUNTS RECEIVABLE (AR)</div>
              <div style={{ fontSize: 28, fontWeight: 800, margin: "6px 0" }}>
                ${overview.finance.ar.totalMonthlyArUsd.toLocaleString()}/mo
              </div>
              <div style={{ fontSize: 12.5, color: "#cbd5e1", lineHeight: 1.7 }}>
                <div>Active SaaS Subscriptions AR: <strong>${overview.finance.ar.activeSubscriptionArMonthlyUsd.toLocaleString()}</strong></div>
                <div>Day-30 Trial Conversion Pipeline AR: <strong>${overview.finance.ar.trialConversionPipelineArUsd.toLocaleString()}</strong></div>
                <div>Past-Due / Dunning AR: <strong style={{ color: overview.finance.ar.pastDueArUsd > 0 ? "#fca5a5" : "#34d399" }}>${overview.finance.ar.pastDueArUsd.toLocaleString()}</strong></div>
                <div>GPO Partner Rev-Share AR (0.5%): <strong>${overview.finance.ar.gpoPartnerRebateArUsd.toLocaleString()}</strong></div>
              </div>
            </div>

            <div className="cc-card" style={{ borderColor: "#f59e0b" }}>
              <div style={{ fontSize: 12, color: "#fcd34d", fontWeight: 700 }}>PLATFORM ACCOUNTS PAYABLE (AP) &amp; BILL-PAY</div>
              <div style={{ fontSize: 28, fontWeight: 800, margin: "6px 0" }}>
                ${overview.finance.ap.totalMonthlyApUsd.toLocaleString()}/mo
              </div>
              <div style={{ fontSize: 12.5, color: "#cbd5e1", lineHeight: 1.7 }}>
                <div>Client Embedded ACH Bill-Pay Volume: <strong>${overview.finance.ap.embeddedApBillPayVolumeUsd.toLocaleString()}/mo</strong></div>
                <div>Operator GPO CashBack Payable (2.0%): <strong>${overview.finance.ap.operatorGpoRebatesPayableUsd.toLocaleString()}</strong></div>
                <div>Isolated Neon Silo Infra Payable: <strong>${overview.finance.ap.cloudInfraPayableMonthlyUsd.toFixed(2)}</strong></div>
                <div>Anthropic Vision OCR AI Payable: <strong>${overview.finance.ap.llmOcrCostPayableUsd.toFixed(2)}</strong></div>
              </div>
            </div>

            <div className="cc-card" style={{ borderColor: "#38bdf8" }}>
              <div style={{ fontSize: 12, color: "#7dd3fc", fontWeight: 700 }}>STRIPE PAYMENT GATEWAY STATUS</div>
              <div style={{ fontSize: 28, fontWeight: 800, margin: "6px 0", color: "#34d399" }}>
                {overview.finance.subscribedClients.cardsOnFileCount} Cards Active
              </div>
              <div style={{ fontSize: 12.5, color: "#cbd5e1", lineHeight: 1.7 }}>
                <div>Stripe API: <strong>{overview.systemHealth["stripeApi"] ? "Connected" : "Missing"}</strong></div>
                <div>Webhook Signing: <strong>{overview.systemHealth["stripeWebhook"] ? "Verified" : "Missing"}</strong></div>
                <div>Canceling at Period End: <strong>{overview.finance.subscribedClients.cancelingClients}</strong></div>
                <div>Net Platform Contribution: <strong style={{ color: "#34d399" }}>${overview.finance.ap.netPlatformContributionUsd.toLocaleString()}/mo</strong></div>
              </div>
            </div>
          </div>

          <div className="cc-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Live Stripe Payment, Subscription &amp; Cancellation Events</h3>
              <button
                type="button"
                className="cc-btn-print"
                onClick={() =>
                  downloadCsv(
                    "cashcall-stripe-payments-ledger.csv",
                    ["Time", "Event", "Severity", "Tenant ID", "Actor", "Details"],
                    overview.finance!.recentPaymentEvents.map((e) => [
                      e.created_at,
                      e.event_type,
                      e.severity,
                      e.tenant_id,
                      e.actor_email,
                      JSON.stringify(e.metadata_json)
                    ])
                  )
                }
              >
                Export Ledger CSV
              </button>
            </div>
            {overview.finance.recentPaymentEvents.length === 0 ? (
              <p style={{ color: "#94a3b8", fontSize: 13 }}>
                No Stripe payment or subscription events recorded yet. Events stream here in real
                time as clients add cards for 30-day free trials, renew, or cancel.
              </p>
            ) : (
              <table className="cc-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Event Type</th>
                    <th>Tenant</th>
                    <th>Actor</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.finance.recentPaymentEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td style={{ fontSize: 11 }}>{new Date(ev.created_at).toLocaleString()}</td>
                      <td><code>{ev.event_type}</code></td>
                      <td style={{ fontSize: 11 }}>{ev.tenant_id ?? "—"}</td>
                      <td style={{ fontSize: 11 }}>{ev.actor_email ?? "Stripe Webhook"}</td>
                      <td style={{ fontSize: 11, maxWidth: 320, wordBreak: "break-word" }}>
                        {JSON.stringify(ev.metadata_json)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {/* MODULE 2: SUBSCRIPTIONS & BILLING MANAGEMENT */}
      {tab === "subscriptions" && (
        <div className="cc-card">
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "space-between", marginBottom: 14 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                className="cc-input"
                style={{ width: 240 }}
                placeholder="Search org, slug, or owner email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select className="cc-select" style={{ width: 160 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="TRIAL">TRIAL</option>
                <option value="PAST_DUE">PAST_DUE</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>
            <button
              type="button"
              className="cc-btn-print"
              onClick={() =>
                downloadCsv(
                  "cashcall-subscriptions.csv",
                  ["Tenant ID", "Org", "Owner Email", "Plan", "Locations", "Status", "Monthly USD", "Est LTV USD", "Stripe Customer"],
                  filteredSubs.map((s) => [
                    s.tenant_id, s.display_name, s.owner_email, s.plan_code, s.licensed_locations, s.tenant_status, s.monthlyRevenueUsd, s.estimatedLtvUsd, s.stripe_customer_id
                  ])
                )
              }
            >
              Export CSV
            </button>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="cc-table">
              <thead>
                <tr>
                  <th>Organization</th>
                  <th>Owner</th>
                  <th>Plan / Locs</th>
                  <th>Status</th>
                  <th>MRR / LTV</th>
                  <th>Stripe IDs</th>
                  <th>Audited Admin Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedSubs.map((s) => (
                  <tr key={s.tenant_id}>
                    <td>
                      <strong>{s.display_name}</strong>
                      <div style={{ fontSize: 11, color: "#94a3b8" }}>{s.slug}</div>
                    </td>
                    <td>{s.owner_email ?? "—"}</td>
                    <td>
                      <code>{s.plan_code ?? "UNSET"}</code> ({s.licensed_locations ?? 1} loc)
                    </td>
                    <td>
                      <span className={s.tenant_status === "ACTIVE" ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
                        {s.tenant_status}
                      </span>
                    </td>
                    <td>
                      ${s.monthlyRevenueUsd}/mo · <small>${s.estimatedLtvUsd} LTV</small>
                    </td>
                    <td style={{ fontSize: 11 }}>
                      {s.stripe_customer_id ?? "—"}
                      <br />
                      {s.stripe_subscription_id ?? ""}
                      {s.card_last4 ? (
                        <div style={{ color: "#34d399" }}>
                          {(s.card_brand ?? "CARD").toUpperCase()} •••• {s.card_last4}
                        </div>
                      ) : null}
                      {s.cancel_at_period_end ? (
                        <div style={{ color: "#fbbf24" }}>CANCELING AT PERIOD END</div>
                      ) : null}
                    </td>
                    <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="cc-btn-print"
                        style={{ fontSize: 11, padding: "4px 8px" }}
                        onClick={() => void handleSubAction(s.tenant_id, "EXTEND_TRIAL", { addDays: 14 })}
                      >
                        +14d Trial
                      </button>
                      <button
                        type="button"
                        className="cc-btn-print"
                        style={{ fontSize: 11, padding: "4px 8px" }}
                        onClick={() => void handleSubAction(s.tenant_id, "APPLY_COMP_MONTH", { months: 1 })}
                      >
                        +1 Comp Mo
                      </button>
                      <button
                        type="button"
                        className="cc-btn-primary"
                        style={{ fontSize: 11, padding: "4px 8px" }}
                        onClick={() => void handleSubAction(s.tenant_id, "SWITCH_PLAN", { planCode: "PRO_219_ANNUAL" })}
                      >
                        Set Pro $219
                      </button>
                      <button
                        type="button"
                        className="cc-btn-print"
                        style={{ fontSize: 11, padding: "4px 8px" }}
                        onClick={() =>
                          void handleSubAction(s.tenant_id, "TOGGLE_CANCEL", {
                            cancelAtPeriodEnd: !s.cancel_at_period_end
                          })
                        }
                      >
                        {s.cancel_at_period_end ? "Resume" : "Cancel"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}>
            <button type="button" className="cc-btn-print" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
            <span>Page {page} of {Math.max(1, Math.ceil(filteredSubs.length / PAGE_SIZE))} ({filteredSubs.length} orgs)</span>
            <button type="button" className="cc-btn-print" disabled={page * PAGE_SIZE >= filteredSubs.length} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        </div>
      )}

      {/* MODULE 3: PLATFORM USAGE & FINTECH TELEMETRY */}
      {tab === "telemetry" && overview && (
        <div className="cc-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Per-Tenant Usage, OCR &amp; 6:00 AM Brief Telemetry (Metadata Only)</h3>
            <button
              type="button"
              className="cc-btn-print"
              onClick={() =>
                downloadCsv(
                  "cashcall-usage-telemetry.csv",
                  ["Tenant", "Month", "OCR Invoices", "EDI Invoices", "WhatsApp Briefs Sent"],
                  overview.usage.map((u) => [u.display_name, u.usage_month, u.ocr_invoices_processed, u.edi_invoices_processed, u.whatsapp_messages_sent])
                )
              }
            >
              Export CSV
            </button>
          </div>
          {overview.usage.length === 0 ? (
            <p style={{ color: "#94a3b8" }}>No monthly usage rollups recorded yet. Usage populates automatically as invoices and morning briefs process.</p>
          ) : (
            <table className="cc-table">
              <thead>
                <tr>
                  <th>Restaurant Group</th>
                  <th>Usage Month</th>
                  <th>OCR Invoices</th>
                  <th>$0 EDI Invoices</th>
                  <th>6:00 AM Briefs Sent</th>
                </tr>
              </thead>
              <tbody>
                {overview.usage.map((u) => (
                  <tr key={`${u.tenant_id}-${u.usage_month}`}>
                    <td><strong>{u.display_name}</strong> ({u.slug})</td>
                    <td>{u.usage_month}</td>
                    <td>{u.ocr_invoices_processed}</td>
                    <td>{u.edi_invoices_processed}</td>
                    <td>{u.whatsapp_messages_sent}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* MODULE 4: TRIAL APPROVAL QUEUE, OVERCHARGE AUDIT LEADS & INVITES */}
      {tab === "invites" && (
        <>
          <div className="cc-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0 }}>
                  Inbound Overcharge Audit Leads — /audit-free ({auditLeads.filter((l) => l.status === "NEW").length} New)
                </h3>
                <p style={{ margin: "4px 0 0 0", fontSize: 12.5, color: "#94a3b8" }}>
                  Warm restaurant prospects who uploaded broadliner invoices or ran the savings calculator. Convert any lead to a 30-day trial invite in 1 click.
                </p>
              </div>
              {auditLeads.length > 0 && (
                <button
                  type="button"
                  className="cc-btn-print"
                  onClick={() =>
                    downloadCsv(
                      "cashcall-overcharge-audit-leads.csv",
                      ["Audit ID", "Restaurant", "Email", "Phone", "Locs", "Files", "Est Annual Recovery", "Vendors", "Status", "Created"],
                      auditLeads.map((l) => [
                        l.id,
                        l.restaurant_name,
                        l.work_email,
                        l.phone_e164,
                        l.location_count,
                        l.files_analyzed,
                        l.totalRecoverableAnnualFormatted,
                        l.detected_vendors.join("; "),
                        l.status,
                        l.created_at
                      ])
                    )
                  }
                >
                  Export Leads CSV
                </button>
              )}
            </div>

            {auditLeads.length === 0 ? (
              <p style={{ color: "#94a3b8", fontSize: 13 }}>
                No overcharge audit leads yet. Share <code>https://cashcall.io/audit-free</code> in your outreach to populate this queue automatically.
              </p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="cc-table">
                  <thead>
                    <tr>
                      <th>Restaurant / Contact</th>
                      <th>Locs / Files</th>
                      <th>Est. Annual Recovery</th>
                      <th>Status</th>
                      <th>Conversion Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLeads.map((l) => (
                      <tr key={l.id}>
                        <td>
                          <strong>{l.restaurant_name}</strong>
                          <div style={{ fontSize: 12, color: "#94a3b8" }}>
                            {l.work_email} {l.phone_e164 ? `· ${l.phone_e164}` : ""}
                          </div>
                          <div style={{ fontSize: 11, color: "#64748b" }}>
                            {l.detected_vendors.join(", ") || l.source_mode}
                          </div>
                        </td>
                        <td>
                          <strong>{l.location_count} loc</strong>
                          <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                            {l.files_analyzed} invoice{l.files_analyzed === 1 ? "" : "s"}
                          </div>
                        </td>
                        <td>
                          <strong style={{ color: "#34d399" }}>{l.totalRecoverableAnnualFormatted}/yr</strong>
                          <div style={{ fontSize: 11, color: "#94a3b8" }}>
                            Creep {l.priceCreepAnnualFormatted} · Fees {l.surchargesAnnualFormatted}
                          </div>
                        </td>
                        <td>
                          <span
                            className={
                              l.status === "CONVERTED_TRIAL"
                                ? "cc-badge cc-badge-ok"
                                : l.status === "NEW" || l.status === "CONTACTED"
                                  ? "cc-badge cc-badge-warn"
                                  : "cc-badge cc-badge-err"
                            }
                          >
                            {l.status}
                          </span>
                        </td>
                        <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {l.status !== "CONVERTED_TRIAL" && (
                            <button
                              type="button"
                              className="cc-btn-primary"
                              style={{ fontSize: 11, padding: "4px 8px" }}
                              onClick={() =>
                                void handleAuditLeadAction(l.id, l.work_email, { action: "MINT_TRIAL_INVITE" })
                              }
                            >
                              Send 30d Trial Invite
                            </button>
                          )}
                          {l.status === "NEW" && (
                            <button
                              type="button"
                              className="cc-btn-print"
                              style={{ fontSize: 11, padding: "4px 8px" }}
                              onClick={() =>
                                void handleAuditLeadAction(l.id, l.work_email, {
                                  action: "SET_STATUS",
                                  status: "CONTACTED"
                                })
                              }
                            >
                              Mark Contacted
                            </button>
                          )}
                          {l.status !== "ARCHIVED" && (
                            <button
                              type="button"
                              className="cc-btn-print"
                              style={{ fontSize: 11, padding: "4px 8px" }}
                              onClick={() =>
                                void handleAuditLeadAction(l.id, l.work_email, {
                                  action: "SET_STATUS",
                                  status: "ARCHIVED"
                                })
                              }
                            >
                              Archive
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="cc-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0 }}>
                  Inbound 30-Day Trial Access Requests ({trialRequests.filter((r) => r.status === "PENDING").length} Pending)
                </h3>
                <p style={{ margin: "4px 0 0 0", fontSize: 12.5, color: "#94a3b8" }}>
                  Approving generates a single-use 72-hour 256-bit invite link and dispatches a branded welcome email via Resend.
                </p>
              </div>
              <select
                className="cc-select"
                style={{ width: 160 }}
                value={posFilter}
                onChange={(e) => setPosFilter(e.target.value)}
              >
                <option value="ALL">All POS Systems</option>
                <option value="Toast">Toast</option>
                <option value="Clover">Clover</option>
                <option value="Square">Square</option>
                <option value="Maghil">Maghil</option>
                <option value="Other">Other</option>
              </select>
            </div>

            {trialRequests.length === 0 ? (
              <p style={{ color: "#94a3b8", fontSize: 13 }}>No inbound trial requests yet. Visitors submit via /signup.</p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="cc-table">
                  <thead>
                    <tr>
                      <th>Restaurant / Contact</th>
                      <th>Locs</th>
                      <th>POS / Payroll</th>
                      <th>Status</th>
                      <th>Approval Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trialRequests
                      .filter((r) => posFilter === "ALL" || r.current_pos === posFilter)
                      .map((r) => (
                        <tr key={r.id}>
                          <td>
                            <strong>{r.restaurant_name}</strong>
                            <div style={{ fontSize: 12, color: "#94a3b8" }}>
                              {r.full_name} · {r.work_email} {r.phone_e164 ? `· ${r.phone_e164}` : ""}
                            </div>
                          </td>
                          <td><strong>{r.location_count}</strong></td>
                          <td style={{ fontSize: 12 }}>
                            <code>{r.current_pos}</code> / <code>{r.current_payroll}</code>
                          </td>
                          <td>
                            <span
                              className={
                                r.status === "REDEEMED"
                                  ? "cc-badge cc-badge-ok"
                                  : r.status === "PENDING" || r.status === "APPROVED"
                                    ? "cc-badge cc-badge-warn"
                                    : "cc-badge cc-badge-err"
                              }
                            >
                              {r.status}
                            </span>
                          </td>
                          <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {r.status === "PENDING" && (
                              <>
                                <button
                                  type="button"
                                  className="cc-btn-primary"
                                  style={{ fontSize: 11, padding: "4px 8px" }}
                                  onClick={() => void handleTrialRequestAction(r.id, r.work_email, "APPROVE")}
                                >
                                  Approve &amp; Send Invite
                                </button>
                                <button
                                  type="button"
                                  className="cc-btn-print"
                                  style={{ fontSize: 11, padding: "4px 8px" }}
                                  onClick={() => void handleTrialRequestAction(r.id, r.work_email, "REJECT")}
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {r.status === "APPROVED" && (
                              <button
                                type="button"
                                className="cc-btn-print"
                                style={{ fontSize: 11, padding: "4px 8px" }}
                                onClick={() => void handleTrialRequestAction(r.id, r.work_email, "RESEND_INVITE")}
                              >
                                Resend Fresh 72h Link
                              </button>
                            )}
                            {r.status === "REDEEMED" && <span style={{ fontSize: 12, color: "#34d399" }}>Active 30d Trial</span>}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <form className="cc-card" onSubmit={(e) => void handleMintInvites(e)}>
            <h3 style={{ marginTop: 0 }}>Mint Single or Bulk 256-Bit Beta / Operator Invites</h3>
            <p style={{ fontSize: 13, color: "#94a3b8", marginTop: 0 }}>
              Generates single-use 256-bit CSPRNG invite links (only SHA-256 hash stored in Postgres). Paste one or multiple emails separated by commas or newlines.
            </p>
            <div className="cc-grid" style={{ marginBottom: 12 }}>
              <textarea
                className="cc-input"
                rows={4}
                placeholder="owner@restaurant.com, hotel@motelgroup.com, cpa@hospitalityfirm.com"
                value={inviteEmails}
                onChange={(e) => setInviteEmails(e.target.value)}
              />
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <select className="cc-select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
                  <option value="OWNER">OWNER (Restaurant / Hotel Owner)</option>
                  <option value="CPA_READONLY">CPA_READONLY (Read-Only CPA Portal)</option>
                  <option value="LENDER_VIEWER">LENDER_VIEWER (Read-Only Lender / Franchisor)</option>
                  <option value="CPA_ADVISOR">CPA_ADVISOR</option>
                  <option value="MULTI_UNIT_DIRECTOR">MULTI_UNIT_DIRECTOR</option>
                  <option value="GM">GM</option>
                  <option value="CHEF">CHEF</option>
                  <option value="AP_CLERK">AP_CLERK</option>
                  <option value="VIEWER">VIEWER (Read-Only)</option>
                </select>
                <select
                  className="cc-select"
                  value={inviteTenantId}
                  onChange={(e) => setInviteTenantId(e.target.value)}
                  aria-label="Target Tenant Organization"
                >
                  <option value="">New Isolated Hospitality Tenant (30-Day Trial)</option>
                  {subs.map((s) => (
                    <option key={s.tenant_id} value={s.tenant_id}>
                      Attach to Existing: {s.display_name} ({s.slug})
                    </option>
                  ))}
                </select>
                <input
                  className="cc-input"
                  type="number"
                  min={1}
                  max={720}
                  value={inviteHours}
                  onChange={(e) => setInviteHours(Number(e.target.value))}
                  placeholder="Expiry (hours)"
                />
                <button type="submit" className="cc-btn-primary">
                  Mint Secure Invite Link(s)
                </button>
              </div>
            </div>

            {mintedLinks.length > 0 && (
              <div style={{ background: "#064e3b", padding: 12, borderRadius: 8, marginTop: 10 }}>
                <strong>One-Time Magic Invite Links (Copy Now):</strong>
                {mintedLinks.map((m) => (
                  <div
                    key={m.email}
                    style={{
                      marginTop: 8,
                      fontSize: 12,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8
                    }}
                  >
                    <div style={{ wordBreak: "break-all" }}>
                      <strong>{m.email}:</strong> <code>{m.magicLink}</code>
                    </div>
                    <button
                      type="button"
                      className="cc-btn-print"
                      style={{ fontSize: 11, padding: "4px 8px" }}
                      onClick={() => {
                        const waText = `Your private CashCall 30-day free trial invite is ready ($0.00 due today, cancel anytime in 1 click):\n\n${m.magicLink}\n\nActivate in 2 minutes to turn on your 6:00 AM daily profit & Gross Margin % brief.`;
                        void window.navigator.clipboard?.writeText(waText);
                        setNotice(`Copied ready-to-send WhatsApp/SMS invite message for ${m.email}!`);
                      }}
                    >
                      Copy WhatsApp Invite
                    </button>
                  </div>
                ))}
              </div>
            )}
          </form>

          <div className="cc-card">
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <input className="cc-input" style={{ width: 220 }} placeholder="Search invite email..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <select className="cc-select" style={{ width: 170 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="ALL">All Funnel States</option>
                  <option value="INVITED">INVITED</option>
                  <option value="SIGNED_UP">SIGNED_UP</option>
                  <option value="EXPIRED_OR_REVOKED">EXPIRED_OR_REVOKED</option>
                </select>
              </div>
              <button
                type="button"
                className="cc-btn-print"
                onClick={() =>
                  downloadCsv(
                    "cashcall-invites.csv",
                    ["ID", "Email", "Role", "Status", "Expires At", "Consumed At"],
                    filteredInvites.map((i) => [i.id, i.email, i.intended_role, i.funnelStatus, i.expires_at, i.consumed_at])
                  )
                }
              >
                Export CSV
              </button>
            </div>

            <table className="cc-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Funnel Status</th>
                  <th>Expires</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pagedInvites.map((i) => (
                  <tr key={i.id}>
                    <td><strong>{i.email}</strong></td>
                    <td><code>{i.intended_role}</code></td>
                    <td>
                      <span className={i.funnelStatus === "SIGNED_UP" ? "cc-badge cc-badge-ok" : i.funnelStatus === "INVITED" ? "cc-badge cc-badge-warn" : "cc-badge cc-badge-err"}>
                        {i.funnelStatus}
                      </span>
                    </td>
                    <td style={{ fontSize: 12 }}>{new Date(i.expires_at).toLocaleString()}</td>
                    <td>
                      {i.funnelStatus === "INVITED" ? (
                        <button type="button" className="cc-btn-print" style={{ fontSize: 11, padding: "4px 8px" }} onClick={() => void handleRevokeInvite(i.id)}>
                          Revoke
                        </button>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* MODULE 5: FOUNDING-SALES CRM (40 VERIFIED TARGETS) */}
      {tab === "crm" && <AdminSalesCrmPanel onNotice={(msg) => setNotice(msg)} />}

      {/* MODULE 9: PAPERCLIP AI BOARD COMMAND CENTER */}
      {tab === "paperclip" && <AdminPaperclipBoardPanel onNotice={(msg) => setNotice(msg)} />}

      {/* MODULE 6: USER, ORG & SEAT DIRECTORY */}
      {tab === "users" && (
        <div className="cc-card">
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
            <input className="cc-input" style={{ width: 260 }} placeholder="Search user email, name, or restaurant..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <button
              type="button"
              className="cc-btn-print"
              onClick={() =>
                downloadCsv(
                  "cashcall-users.csv",
                  ["User ID", "Email", "Full Name", "Status", "SuperAdmin", "Active Sessions"],
                  filteredUsers.map((u) => [u.id, u.email, u.full_name, u.status, u.is_super_admin, u.active_sessions])
                )
              }
            >
              Export CSV
            </button>
          </div>
          <table className="cc-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Memberships</th>
                <th>Status / Sessions</th>
                <th>Security Actions (Audit-Logged)</th>
              </tr>
            </thead>
            <tbody>
              {pagedUsers.map((u) => (
                <tr key={u.id}>
                  <td>
                    <strong>{u.full_name}</strong> {u.is_super_admin && <span className="cc-badge cc-badge-ok">SUPER-ADMIN</span>}
                    <div style={{ fontSize: 12, color: "#94a3b8" }}>{u.email}</div>
                  </td>
                  <td style={{ fontSize: 12 }}>
                    {u.memberships.map((m) => `${m.tenantName} (${m.role})`).join(", ") || "—"}
                  </td>
                  <td>
                    <span className={u.status === "ACTIVE" ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-err"}>{u.status}</span>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>{u.active_sessions} active session(s)</div>
                  </td>
                  <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {u.status === "ACTIVE" ? (
                      <button type="button" className="cc-btn-print" style={{ fontSize: 11, padding: "4px 8px" }} onClick={() => void handleUserAction(u.id, "SUSPEND")}>
                        Suspend
                      </button>
                    ) : (
                      <button type="button" className="cc-btn-primary" style={{ fontSize: 11, padding: "4px 8px" }} onClick={() => void handleUserAction(u.id, "REACTIVATE")}>
                        Reactivate
                      </button>
                    )}
                    <button type="button" className="cc-btn-print" style={{ fontSize: 11, padding: "4px 8px" }} onClick={() => void handleUserAction(u.id, "REVOKE_SESSIONS")}>
                      Kill Sessions
                    </button>
                    <button type="button" className="cc-btn-print" style={{ fontSize: 11, padding: "4px 8px" }} onClick={() => void handleUserAction(u.id, "RESET_MFA")}>
                      Reset MFA
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* MODULE 6: SYSTEM HEALTH, WEBHOOKS & IMMUTABLE AUDIT LOGS */}
      {tab === "health" && overview && (
        <>
          <div className="cc-card">
            <h3 style={{ marginTop: 0 }}>Live Cloud Services, HITL Queue &amp; Webhook Health</h3>
            <div className="cc-grid" style={{ marginBottom: 0 }}>
              {Object.entries(overview.systemHealth).map(([k, v]) => (
                <div key={k} style={{ background: "#0f172a", padding: 12, borderRadius: 8, border: "1px solid #1f2937" }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>{k}</div>
                  <div style={{ fontWeight: 800, marginTop: 4, color: v === true || v === "CONNECTED" ? "#34d399" : "#f8fafc" }}>
                    {String(v)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="cc-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Immutable Control Plane Security &amp; Admin Audit Logs</h3>
              <button
                type="button"
                className="cc-btn-print"
                onClick={() =>
                  downloadCsv(
                    "cashcall-audit-logs.csv",
                    ["Event ID", "Time", "Severity", "Event Type", "Actor Email", "IP", "Metadata"],
                    overview.auditLogs.map((a) => [a.id, a.created_at, a.severity, a.event_type, a.actor_email, a.ip_address, JSON.stringify(a.metadata_json)])
                  )
                }
              >
                Export CSV
              </button>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="cc-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Severity</th>
                    <th>Event Type</th>
                    <th>Actor / IP</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td style={{ fontSize: 12, whiteSpace: "nowrap" }}>{new Date(a.created_at).toLocaleString()}</td>
                      <td>
                        <span className={a.severity === "CRITICAL" ? "cc-badge cc-badge-err" : a.severity === "WARN" ? "cc-badge cc-badge-warn" : "cc-badge cc-badge-ok"}>
                          {a.severity}
                        </span>
                      </td>
                      <td><code>{a.event_type}</code></td>
                      <td style={{ fontSize: 12 }}>
                        {a.actor_email ?? "system"}
                        <div style={{ color: "#94a3b8" }}>{a.ip_address ?? "—"}</div>
                      </td>
                      <td style={{ fontSize: 11, maxWidth: 320, wordBreak: "break-word" }}>
                        <code>{JSON.stringify(a.metadata_json)}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
