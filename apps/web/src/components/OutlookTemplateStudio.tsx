"use client";

import React, { useMemo, useState } from "react";
import {
  CASHCALL_SIGNATURE_PERSONAS,
  buildOutlookComposeUrl,
  buildOutlookSignatureHtml,
  buildOutlookSignaturePlainText,
  getCashCallEmailTemplates,
  type CashCallMailboxPersona
} from "../lib/email-brand-templates";

interface BrowserClipboardItemCtor {
  new (items: Record<string, Blob>): unknown;
}

async function copyRichHtmlToClipboard(html: string, plainText: string): Promise<"rich" | "plain"> {
  const win = window as unknown as {
    ClipboardItem?: BrowserClipboardItemCtor;
    navigator?: {
      clipboard?: {
        write?: (items: unknown[]) => Promise<void>;
        writeText?: (text: string) => Promise<void>;
      };
    };
  };

  if (win.ClipboardItem && win.navigator?.clipboard?.write) {
    try {
      const item = new win.ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plainText], { type: "text/plain" })
      });
      await win.navigator.clipboard.write([item]);
      return "rich";
    } catch {
      /* fallback below */
    }
  }
  await win.navigator?.clipboard?.writeText?.(plainText);
  return "plain";
}

export function OutlookTemplateStudio({ onNotice }: { onNotice: (msg: string) => void }) {
  const [open, setOpen] = useState(true);
  const [persona, setPersona] = useState<CashCallMailboxPersona>("founder");
  const [selectedTplId, setSelectedTplId] = useState("tpl_multi_unit_operator");

  const sigHtml = useMemo(() => buildOutlookSignatureHtml(persona), [persona]);
  const sigPlain = useMemo(() => buildOutlookSignaturePlainText(persona), [persona]);
  const templates = useMemo(() => getCashCallEmailTemplates(), []);
  const activeTpl = templates.find((t) => t.id === selectedTplId) ?? templates[0]!;

  const handleCopyRichSig = async () => {
    const mode = await copyRichHtmlToClipboard(sigHtml, sigPlain);
    onNotice(
      mode === "rich"
        ? `✓ Copied rich formatted CashCall signature (${CASHCALL_SIGNATURE_PERSONAS[persona].email}) — open Outlook Signature Settings and press ⌘V / Ctrl+V!`
        : `Copied plain-text signature (${CASHCALL_SIGNATURE_PERSONAS[persona].email}).`
    );
  };

  const handleCopyRawHtml = async () => {
    await window.navigator.clipboard?.writeText(sigHtml);
    onNotice(`Copied raw HTML signature markup for ${CASHCALL_SIGNATURE_PERSONAS[persona].email}.`);
  };

  const handleCopyRichTemplate = async () => {
    const mode = await copyRichHtmlToClipboard(activeTpl.htmlBody, activeTpl.plainBody);
    onNotice(
      mode === "rich"
        ? `✓ Copied rich branded HTML email template ("${activeTpl.name}") — paste directly into Outlook compose (⌘V)!`
        : `Copied plain-text template ("${activeTpl.name}").`
    );
  };

  return (
    <section className="cc-card" style={{ marginBottom: 0, borderColor: "#10b981" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <span className="cc-badge cc-badge-ok">MICROSOFT 365 · FOUNDER@CASHCALL.IO</span>
          <h3 style={{ margin: "6px 0 2px 0" }}>
            Outlook Branded Signature &amp; Professional Email Template Studio
          </h3>
          <p style={{ margin: 0, fontSize: 12.5, color: "#94a3b8" }}>
            1-click copy the formatted HTML signature (with logo &amp; CTA pills) and paste straight into{" "}
            <strong>Outlook Web → Settings → Mail → Compose and reply</strong>.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a
            href="https://outlook.office.com/mail/options/mail/messageContent"
            target="_blank"
            rel="noreferrer"
            className="cc-btn-primary"
            style={{ fontSize: 12, padding: "6px 12px", textDecoration: "none" }}
          >
            Open Outlook Signature Settings ↗
          </a>
          <button
            type="button"
            className="cc-btn-print"
            style={{ fontSize: 12, padding: "6px 12px" }}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Collapse Studio" : "Expand Studio"}
          </button>
        </div>
      </div>

      {open && (
        <div className="cc-grid" style={{ marginTop: 14, marginBottom: 0 }}>
          {/* LEFT: SIGNATURE BUILDER & LIVE WHITE-PAPER PREVIEW */}
          <div style={{ background: "#0b1220", padding: 14, borderRadius: 10, border: "1px solid #1f2937" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              <strong style={{ fontSize: 13.5, color: "#f8fafc" }}>1. Outlook Email Signature</strong>
              <select
                className="cc-select"
                style={{ width: 250, fontSize: 12 }}
                value={persona}
                onChange={(e) => setPersona(e.target.value as CashCallMailboxPersona)}
              >
                <option value="founder">founder@cashcall.io (Syam Ameya)</option>
                <option value="support">support@cashcall.io (Support &amp; Onboarding)</option>
                <option value="info">info@cashcall.io (Partnerships &amp; CPA)</option>
              </select>
            </div>

            <iframe
              title="Outlook Email Signature Preview"
              sandbox=""
              srcDoc={`<!doctype html><html><body style="margin:0;padding:12px 14px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;background:#ffffff;color:#0f172a;">${sigHtml}</body></html>`}
              style={{
                width: "100%",
                height: 200,
                background: "#ffffff",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                marginBottom: 10,
                display: "block"
              }}
            />

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="cc-btn-primary"
                style={{ fontSize: 12, padding: "6px 12px" }}
                onClick={() => void handleCopyRichSig()}
              >
                Copy Rich Signature for Outlook (⌘V)
              </button>
              <button
                type="button"
                className="cc-btn-print"
                style={{ fontSize: 12, padding: "6px 12px" }}
                onClick={() => void handleCopyRawHtml()}
              >
                Copy Raw HTML
              </button>
            </div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 8, lineHeight: 1.45 }}>
              <strong>Quick 10-sec Outlook install:</strong> Click <em>Copy Rich Signature</em> → click{" "}
              <em>Open Outlook Signature Settings ↗</em> → create signature named <code>CashCall</code> → press{" "}
              <code>⌘V</code> (Mac) / <code>Ctrl+V</code> (Win) → enable for <strong>New messages</strong> &amp;{" "}
              <strong>Replies</strong> → click <strong>Save</strong>.
            </div>
          </div>

          {/* RIGHT: 4 BRANDED OUTREACH & ONBOARDING TEMPLATES */}
          <div style={{ background: "#0b1220", padding: 14, borderRadius: 10, border: "1px solid #1f2937" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              <strong style={{ fontSize: 13.5, color: "#f8fafc" }}>2. Branded Email Templates</strong>
              <select
                className="cc-select"
                style={{ width: 290, fontSize: 12 }}
                value={selectedTplId}
                onChange={(e) => setSelectedTplId(e.target.value)}
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ fontSize: 11.5, color: "#cbd5e1", marginBottom: 6 }}>
              <strong>Subject:</strong> <code>{activeTpl.subject}</code>
            </div>
            <iframe
              title="Branded Email Template Preview"
              sandbox=""
              srcDoc={`<!doctype html><html><body style="margin:0;padding:14px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;font-size:12.5px;background:#ffffff;color:#0f172a;">${activeTpl.htmlBody}</body></html>`}
              style={{
                width: "100%",
                height: 230,
                background: "#ffffff",
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                marginBottom: 10,
                display: "block"
              }}
            />

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a
                href={buildOutlookComposeUrl({ subject: activeTpl.subject, body: activeTpl.plainBody })}
                target="_blank"
                rel="noreferrer"
                className="cc-btn-primary"
                style={{ fontSize: 12, padding: "6px 12px", textDecoration: "none" }}
              >
                Open in Outlook ↗
              </a>
              <button
                type="button"
                className="cc-btn-print"
                style={{ fontSize: 12, padding: "6px 12px" }}
                onClick={() => void handleCopyRichTemplate()}
              >
                Copy Rich HTML Email (⌘V)
              </button>
              <button
                type="button"
                className="cc-btn-print"
                style={{ fontSize: 12, padding: "6px 12px" }}
                onClick={() => {
                  void window.navigator.clipboard?.writeText(`Subject: ${activeTpl.subject}\n\n${activeTpl.plainBody}`);
                  onNotice(`Copied plain-text template ("${activeTpl.name}").`);
                }}
              >
                Copy Text
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
