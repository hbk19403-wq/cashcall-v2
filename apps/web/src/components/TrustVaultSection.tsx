"use client";

import React, { useState } from "react";
import Link from "next/link";

const PROMISES = [
  {
    badge: "PRIVATE VAULT",
    title: "Locked to Your Key — No Peeking, No Selling",
    body: "Every invoice, night-audit export, supplier price, and daily margin number is encrypted inside your hospitality organization's own silo with a dedicated AWS KMS key. Our support team cannot view your books unless you explicitly grant a temporary 2-hour read-only support pass—permanently logged."
  },
  {
    badge: "100% FORCE RLS",
    title: "Strict Property & Location Walls (55/55 Tables)",
    body: "Your restaurant or hotel group lives in its own isolated PostgreSQL schema—never mixed with other operators and never sold to distributors, OTAs, or competitors. Inside your team, GMs, chefs, and read-only CPAs/lenders only see the exact metrics their role allows."
  },
  {
    badge: "READ-ONLY CONNECTIONS",
    title: "Bank-Level Login & Safe POS / PMS Sync",
    body: "Connecting Toast, Square, Clover, ADP, or Gusto—or importing Cloudbeds/OPERA night audits—never lets CashCall change your POS/PMS settings or move funds. Every login uses TOTP two-step verification, and mobile apps lock sessions inside Android Keystore / iOS Keychain."
  }
] as const;

const OWNER_FAQS = [
  {
    q: "Does CashCall sell my supplier prices, room rates, or sales data to third parties?",
    a: "Never—not now, not ever. Your vendor invoices, food/utility costs, and hotel RevPAR margins belong 100% to you. CashCall does not share tenant data with third parties; any future cross-tenant regional benchmark or GPO program is strictly opt-in and governed by an append-only consent ledger."
  },
  {
    q: "What happens if I manage 1 unit vs. 20+ restaurants and hotels?",
    a: "CashCall scales cleanly under one login. Whether you run one kitchen, an independent 40-key motel, or a 25+ unit hospitality portfolio across states, each location stays neatly scoped for its GM, chef, or CPA while you get a 6:00 AM roll-up in each property's local timezone."
  },
  {
    q: "Can I export or delete all my invoices and data anytime I want?",
    a: "Yes, with zero lock-in and zero penalty. You can export your original invoices, lender-ready P&Ls, and Sales & Occupancy Tax CSVs anytime and cancel in 1 click. If you close your account, we revoke sessions and cryptographically shred your tenant encryption key."
  }
] as const;

export function TrustVaultSection() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section id="security-trust" className="cc-v3-sec">
      <div className="cc-v3-wrap">
        <div className="cc-v3-sec-head">
          <span className="cc-v3-pill-sm">YOUR NUMBERS STAY YOURS · ZERO JARGON PRIVACY</span>
          <h2>Your Restaurant &amp; Hotel Numbers Stay Locked in Your Own Isolated Vault.</h2>
          <p>
            No shared spreadsheets, no leaked supplier prices or ADR data, and zero data ever sold
            to distributors, OTAs, or competitors. You stay in complete control from day one.
          </p>
        </div>

        <div className="cc-v3-three-col" style={{ marginBottom: 32 }}>
          {PROMISES.map((item) => (
            <div
              key={item.title}
              style={{
                background: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: 16,
                padding: 24,
                boxShadow: "0 4px 16px rgba(15, 23, 42, 0.04)",
                display: "flex",
                flexDirection: "column",
                gap: 10
              }}
            >
              <span
                style={{
                  width: "fit-content",
                  background: "#0f172a",
                  color: "#34d399",
                  fontSize: 11,
                  fontWeight: 800,
                  letterSpacing: "0.06em",
                  padding: "4px 10px",
                  borderRadius: 6
                }}
              >
                {item.badge}
              </span>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: "#0f172a" }}>
                {item.title}
              </h3>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.65, color: "#475569" }}>
                {item.body}
              </p>
            </div>
          ))}
        </div>

        <div
          className="cc-v3-narrow"
          style={{
            margin: "0 auto",
            background: "#f8fafc",
            border: "1px solid #e2e8f0",
            borderRadius: 18,
            padding: 24
          }}
        >
          <h3 style={{ margin: "0 0 14px 0", fontSize: 19, fontWeight: 800, color: "#0f172a" }}>
            Straight Answers for Hospitality Owners &amp; Hoteliers
          </h3>
          <div className="cc-v3-faq-list" style={{ marginBottom: 18 }}>
            {OWNER_FAQS.map((faq, idx) => {
              const isOpen = openIdx === idx;
              return (
                <div key={faq.q} className="cc-v3-faq-item">
                  <button
                    type="button"
                    onClick={() => setOpenIdx(isOpen ? null : idx)}
                    className="cc-v3-faq-q"
                    aria-expanded={isOpen}
                  >
                    <span>{faq.q}</span>
                    <strong>{isOpen ? "−" : "+"}</strong>
                  </button>
                  {isOpen && <p className="cc-v3-faq-a">{faq.a}</p>}
                </div>
              );
            })}
          </div>

          <div
            style={{
              background: "#0f172a",
              color: "#f8fafc",
              borderRadius: 14,
              padding: "16px 20px",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12
            }}
          >
            <span style={{ fontSize: 14, color: "#cbd5e1" }}>
              Want to verify everything before connecting your restaurant or hotel?
            </span>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link href="/sandbox" className="cc-v3-btn-primary cc-v3-btn-sm">
                Launch Instant Sandbox →
              </Link>
              <Link href="/security" className="cc-v3-btn-dark-outline cc-v3-btn-sm">
                Full Security Architecture
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
