"use client";

import React, { useState } from "react";
import Link from "next/link";

const PROMISES = [
  {
    badge: "PRIVATE VAULT",
    title: "Locked to Your Key — No Peeking, No Selling",
    body: "Every invoice, supplier price, and daily profit number is locked inside your restaurant's own encrypted vault with a dedicated digital key created only for your business. Our support team cannot view your books unless you explicitly turn on a temporary 2-hour support pass—and every action is permanently logged."
  },
  {
    badge: "100% ISOLATED",
    title: "Strict Store-by-Store Walls",
    body: "Your restaurant's data lives in its own separate digital safe—never mixed with other restaurants and never sold or shared with Sysco, US Foods, food brokers, or local competitors. Inside your team, you decide who sees what so managers and chefs never see owner salaries or total bank profit unless you allow it."
  },
  {
    badge: "READ-ONLY CONNECTIONS",
    title: "Bank-Level Login & Safe POS Sync",
    body: "Connecting Toast, Square, Clover, ADP, or Gusto never lets CashCall change your POS settings, edit payroll, or move money—we only read your daily sales and labor totals to send your 6:00 AM profit brief. Every owner login uses two-step phone verification, just like your business bank."
  }
] as const;

const OWNER_FAQS = [
  {
    q: "Does CashCall sell my supplier prices or sales data to food distributors?",
    a: "Never—not now, not ever. Your vendor invoices, food costs, and profit margins belong 100% to you. CashCall makes money from your simple monthly subscription, never by selling your purchasing data to broadliners, brokers, or competitors. If you opt into regional benchmarks, we only show anonymous market averages once at least 5 independent restaurants buy the same item."
  },
  {
    q: "What happens if I manage 1 restaurant vs. 20+ locations?",
    a: "CashCall scales automatically under one login. Whether you run one kitchen or 25+ locations across multiple states, each store stays neatly separated for its own GM and chef while you get one clean morning roll-up of daily profit, gross margin, and food cost across your group—billed simply per active location."
  },
  {
    q: "Can I export or delete all my invoices and data anytime I want?",
    a: "Yes, with zero lock-in and zero penalty. You can export your original vendor invoices and financial reports anytime and cancel in 1 click. If you ever close your account, we permanently destroy your vault's private encryption key so your records can never be opened again."
  }
] as const;

export function TrustVaultSection() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section id="security-trust" className="cc-v3-sec">
      <div className="cc-v3-wrap">
        <div className="cc-v3-sec-head">
          <span className="cc-v3-pill-sm">YOUR NUMBERS STAY YOURS · ZERO JARGON PRIVACY</span>
          <h2>Your Restaurant&apos;s Numbers Are Locked in a Private Vault Built Just for You.</h2>
          <p>
            No shared spreadsheets, no leaked supplier prices, and zero data ever sold to
            distributors or competitors. You stay in complete control of every invoice and profit
            dollar—from day one.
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
            Straight Answers for Skeptical Restaurant Owners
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
              Want to verify everything before connecting your store?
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
