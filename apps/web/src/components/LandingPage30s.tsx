"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { TrustVaultSection } from "./TrustVaultSection";

export interface PricingTierView {
  readonly code: string;
  readonly vertical?: "RESTAURANT" | "HOTEL";
  readonly unitLabel?: "location" | "property";
  readonly name: string;
  readonly tagline: string;
  readonly annualUsd: number;
  readonly monthlyUsd: number;
  readonly badge: string;
  readonly popular?: boolean;
  readonly features: readonly string[];
}

interface LandingPage30sProps {
  readonly tiers: readonly PricingTierView[];
  readonly hotelTiers?: readonly PricingTierView[];
  readonly infraCostMonthlyUsd: number;
}

interface StoryBeat {
  readonly id: string;
  readonly label: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly timecode: string;
  readonly headline: string;
  readonly caption: string;
  readonly visualShot: string;
  readonly voiceover: string;
}

const VIDEO_DURATION = 66.92;

/** Exact millisecond-aligned chapter timestamps matched to /cashcall-explainer-vo.m4a (Female Studio Master) */
const VIDEO_BEATS: readonly StoryBeat[] = [
  {
    id: "leak",
    label: "0:00 The Leak",
    startSec: 0,
    endSec: 15.99,
    timecode: "0:00–0:16",
    headline: "Silent Broadliner Hikes & 30-Day CPA Lag",
    caption:
      "Most restaurants lose 4–7% of profit quietly to vendor price hikes and unflagged overtime before a CPA P&L arrives.",
    visualShot:
      "Warm 5:55 AM prep counter. Crumpled Sysco/US Foods invoices and spreadsheet; red highlight pulses over chicken jumping $124.80 → $139.00 (+11.4%).",
    voiceover:
      "Most restaurant owners don't lose profit in one big disaster. They quietly lose four to seven percent to hidden vendor price hikes and unflagged overtime, and don't see it until their CPA emails a P&L thirty days too late."
  },
  {
    id: "sync",
    label: "0:16 Auto-Sync",
    startSec: 15.99,
    endSec: 32.99,
    timecode: "0:16–0:33",
    headline: "Snap Invoices + Connect POS & Payroll in Minutes",
    caption:
      "Forward Sysco, US Foods, Restaurant Depot & Costco invoices and sync Toast, Clover, Square, ADP & Gusto automatically.",
    visualShot:
      "Paper invoices dissolve into a quick mobile camera snap and forwarded email. POS, Payroll, and broadliner feeds snap into one clean CashCall ledger.",
    voiceover:
      "CashCall fixes that in minutes. Snap a photo or forward your Sysco, US Foods, Restaurant Depot, and Costco invoices, and connect your POS and payroll. Every single line item is verified automatically, down to the ounce and pound."
  },
  {
    id: "alert",
    label: "0:33 6:00 AM Brief",
    startSec: 32.99,
    endSec: 49.65,
    timecode: "0:33–0:50",
    headline: "Wake Up to Yesterday's Profit, Gross Margin % & 1-Tap Dispute",
    caption:
      "6:00 AM WhatsApp/SMS brief shows exactly how much you made yesterday, Gross Margin %, labor & vendor overcharges—Reply 1 to dispute.",
    visualShot:
      "Owner holding coffee at 6:00 AM checks phone: You Made Yesterday $1,940.80 | Gross Margin 73.6% | Prime Cost 54.8% | Chicken Breast +11.4%. Taps Reply 1 → dispute emailed.",
    voiceover:
      "Every morning at six AM, before prep even starts, you get one plain-English WhatsApp or text showing exactly how much you made yesterday, your gross margin percentage, burdened labor, and every vendor overcharge. Reply one to dispute a hike on the spot."
  },
  {
    id: "cta",
    label: "0:50 30-Day Trial",
    startSec: 49.65,
    endSec: 66.92,
    timecode: "0:50–1:07",
    headline: "Built for Restaurants, Hotels & Motels — 30-Day Free Trial",
    caption:
      "Two-vertical hospitality margin OS priced below legacy ERPs. Launch the static sample sandbox or start your 30-day free trial—cancel anytime.",
    visualShot:
      "Pull-back across a morning prep counter and hotel front desk into the CashCall mobile command center and emerald CTA slate (cashcall.io).",
    voiceover:
      "Built for independent hospitality operators, at a fraction of legacy ERP cost. Launch the interactive sample sandbox right now, or request your thirty-day free trial at cashcall.io—cancel anytime in one click."
  }
];

const INTEGRATIONS = [
  { name: "Toast", category: "Restaurant POS" },
  { name: "Clover", category: "Restaurant POS" },
  { name: "Square", category: "Restaurant POS" },
  { name: "Cloudbeds", category: "Hotel PMS (CSV)" },
  { name: "Oracle OPERA", category: "Hotel PMS (PDF)" },
  { name: "Mews / Maestro", category: "Hotel PMS (CSV)" },
  { name: "Expedia / Booking", category: "OTA Audit (CSV)" },
  { name: "DoorDash / Uber Eats", category: "3PD Audit (CSV)" },
  { name: "Sysco & US Foods", category: "Broadliner OCR" },
  { name: "HD / Guest Supply", category: "Hotel Vendor OCR" },
  { name: "ADP & Gusto", category: "Payroll / Timeclock" },
  { name: "QuickBooks & Xero", category: "Accounting Sync" }
] as const;

const UNIQUE_VALUE_PILLARS = [
  {
    kicker: "DUAL-VERTICAL HOSPITALITY OS · 6:00 AM LOCAL TIME",
    title: "6:00 AM WhatsApp & SMS Margin Brief for Restaurants + Hotels",
    desc: "Restaurants wake up to True Net Sales, 7-day rolling Food Cost %, Burdened Labor %, and Prime Cost %. Hotels & Motels (20–150 keys) wake up to Occupancy %, ADR, RevPAR, accrued CPOR, Operating & Post-OTA Net RevPAR, and housekeeping minutes per room."
  },
  {
    kicker: "ZERO CONNECTOR PAYWALLS · COMPETITIVE TWO-VERTICAL PRICING",
    title: "Restaurants from $149/mo · Hotels & Motels from $179/mo",
    desc: "Legacy restaurant and hotel suites charge $330–$600+/property/mo and lock payroll, accounting, or multi-unit rollups behind add-ons. CashCall includes POS/PMS night-audit import, math-verified OCR, and CPA exports on transparent plans."
  },
  {
    kicker: "CPA-GRADE INTEGER PRECISION · ZERO INVENTED NUMBERS",
    title: "Exact Millicent Math Gate, Pack-Size Shrink & Utility Accruals",
    desc: "Every invoice passes a deterministic line-item arithmetic gate before touching your P&L. Pack-size shrinkflation, freight surcharges, OTA virtual card leaks, and monthly hotel utility bills are normalized and accrued cleanly—never fabricated when data is missing."
  },
  {
    kicker: "LENDER-READY REPORTING · 100% FORCE RLS SILO",
    title: "OpEx vs. CapEx/PIP Separation, SHA-256 Period Close & Isolated DB",
    desc: "Every tenant runs in an isolated PostgreSQL schema with 100% FORCE RLS, per-tenant AWS KMS envelope encryption, and strictly read-only CPA/Lender roles. FinTech Bill Pay, GPO rebates, and PIP financing are Roadmap modules with accounting & consent hooks ready today."
  }
] as const;

interface MatrixRow {
  readonly capability: string;
  readonly cashcall: string;
  readonly r365: string;
  readonly marginedge: string;
  readonly xtrachef: string;
  readonly spreadsheets: string;
  readonly highlight?: boolean;
}

const COMPETITOR_MATRIX: readonly MatrixRow[] = [
  {
    capability: "Monthly Price Per Location / Property (Annual)",
    cashcall: "Restaurants $149–$219 · Hotels $179–$299 · CPA $119–$149",
    r365: "$450–$600+ / mo",
    marginedge: "$330–$380 / mo",
    xtrachef: "$299+ / mo (Toast only)",
    spreadsheets: "$0 + 15+ hrs/mo owner time",
    highlight: true
  },
  {
    capability: "Dual-Vertical Support (Restaurants + Hotels & Motels)",
    cashcall: "✓ Both Verticals in One Platform",
    r365: "Restaurants Only",
    marginedge: "Restaurants Only",
    xtrachef: "Restaurants Only (Toast)",
    spreadsheets: "Manual Templates"
  },
  {
    capability: "6:00 AM Local-Time SMS & WhatsApp Digest (Timezone/DST Aware)",
    cashcall: "✓ Included (Role-Redacted + Deep Links)",
    r365: "✗ Desktop Portal Only",
    marginedge: "✗ Email Alerts Only",
    xtrachef: "✗ No Interactive Brief",
    spreadsheets: "✗ None"
  },
  {
    capability: "Hotel Night Audit (Occupancy, ADR, RevPAR, CPOR & Net RevPAR)",
    cashcall: "✓ Cloudbeds CSV, OPERA PDF & Custom CSV",
    r365: "✗ Not Supported",
    marginedge: "✗ Not Supported",
    xtrachef: "✗ Not Supported",
    spreadsheets: "Manual Night Audit Re-Key"
  },
  {
    capability: "OTA Virtual Card & 3PD Delivery Payout Reconciliation",
    cashcall: "✓ Uncharged VCCs, Commission Creep & Tax Gaps",
    r365: "Manual Reconciliation",
    marginedge: "✗ None",
    xtrachef: "✗ None",
    spreadsheets: "✗ Manual Cross-Check"
  },
  {
    capability: "Deterministic Math Gate, Pack-Size Shrink & Surcharge Isolation",
    cashcall: "✓ Exact Integer Millicents (Zero Auto-Post Hallucination)",
    r365: "Manual AP Review",
    marginedge: "24–48h Human Transcription",
    xtrachef: "Basic OCR",
    spreadsheets: "✗ Manual Typing"
  },
  {
    capability: "Lender-Ready Monthly P&L (OpEx vs. CapEx/PIP) + SHA-256 Close",
    cashcall: "✓ Read-Only CPA/Lender Roles + Tax CSVs",
    r365: "Paid Reporting Add-On",
    marginedge: "✗ Basic Accounting Export",
    xtrachef: "✗ None",
    spreadsheets: "✗ Unhashed Excel"
  },
  {
    capability: "Dedicated Isolated DB Schema + 100% FORCE RLS + AWS KMS",
    cashcall: "✓ Every Subscriber (55/55 Tables)",
    r365: "Shared Multi-Tenant DB",
    marginedge: "Shared Multi-Tenant DB",
    xtrachef: "Shared Multi-Tenant DB",
    spreadsheets: "Unencrypted Local Files"
  },
  {
    capability: "Embedded FinTech (Bill Pay, GPO Rebates & PIP Financing)",
    cashcall: "Roadmap (Vendor W-9, Ledger & Consent Hooks Live)",
    r365: "Paid AP Add-On",
    marginedge: "Bill Pay Add-On",
    xtrachef: "Basic AP",
    spreadsheets: "✗ Paper Checks / Manual"
  }
];

const FAQS = [
  {
    q: "How can CashCall deliver more features than Restaurant365 or MarginEdge at 60% less cost?",
    a: "Legacy ERPs carry heavy offshore manual data-entry teams and 24/7 legacy server infrastructure. CashCall runs modern multimodal Vision OCR gated by deterministic ±$0.02 math checks (<$0.04/invoice) and scale-to-zero isolated cloud databases (~$1.18/store/mo), passing those savings straight to operators."
  },
  {
    q: "Do I have to enter recipes or spend weeks setting up an ERP?",
    a: "No. CashCall works on Day 1 with zero ERP homework. Connect your restaurant POS and payroll—or import your hotel PMS night-audit CSV/PDF (Cloudbeds, OPERA, Mews, Maestro)—forward or snap vendor invoices, and wake up to your 6:00 AM profit brief and price-hike alerts."
  },
  {
    q: "Will my store managers, chefs, or outside CPAs see data they shouldn't?",
    a: "Never unless you allow it. Role-based permissions automatically hide salaried payroll from GMs, restrict Chefs to food cost and short-ship disputes, and lock CPA/Lender seats to strictly read-only monthly P&Ls, SHA-256 period closes, and tax exports."
  },
  {
    q: "Can I try the product without creating an account or entering a card?",
    a: "Yes. Click 'Launch Instant Demo (No Login)' anywhere on this page to explore our static sample hospitality sandbox—with zero database connection, zero outbound messages, exact integer math, price-creep alerts, and invoice disputes right now."
  }
] as const;

function formatTime(sec: number): string {
  const total = Math.max(0, Math.min(Math.round(VIDEO_DURATION), Math.floor(sec)));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export function LandingPage30s({ tiers, hotelTiers = [], infraCostMonthlyUsd }: LandingPage30sProps) {
  // Interactive Hero WhatsApp Dispute & Dual-Vertical Preview State
  const [disputeSent, setDisputeSent] = useState(false);
  const [heroVertical, setHeroVertical] = useState<"RESTAURANT" | "HOTEL">("RESTAURANT");
  const [pricingVertical, setPricingVertical] = useState<"RESTAURANT" | "HOTEL">("RESTAURANT");

  // Interactive 59s Studio-Voiceover Explainer Player State
  const audioRef = useRef<React.ComponentRef<"audio"> | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [audioDuration, setAudioDuration] = useState(VIDEO_DURATION);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showStoryboard, setShowStoryboard] = useState(false);

  // Interactive Savings Calculator & Billing Toggle
  const [monthlyFoodSpend, setMonthlyFoodSpend] = useState(36000);
  const [storeCount, setStoreCount] = useState(3);
  const [billing, setBilling] = useState<"ANNUAL" | "MONTHLY">("ANNUAL");

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  // Mobile Header Drawer Toggle
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  // Sync audio time smoothly to UI state at 60fps while playing
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setAudioDuration(audio.duration);
      }
    };
    const onTimeUpdate = () => {
      setCurrentSec(audio.currentTime);
    };
    const onEnded = () => {
      setIsPlaying(false);
      setCurrentSec(audio.duration || VIDEO_DURATION);
    };
    const onPause = () => setIsPlaying(false);
    const onPlay = () => setIsPlaying(true);

    audio.addEventListener("loadedmetadata", onLoaded);
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("play", onPlay);

    return () => {
      audio.removeEventListener("loadedmetadata", onLoaded);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("play", onPlay);
    };
  }, []);

  // High-frequency sync timer while playing for silky smooth scrubber bar
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      const audio = audioRef.current;
      if (audio) {
        setCurrentSec(audio.currentTime);
      }
    }, 120);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  const activeBeat = useMemo(() => {
    const found = VIDEO_BEATS.find((b) => currentSec >= b.startSec && currentSec < b.endSec);
    return found ?? VIDEO_BEATS[VIDEO_BEATS.length - 1]!;
  }, [currentSec]);

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
    } else {
      if (audio.currentTime >= (audio.duration || VIDEO_DURATION) - 0.25) {
        audio.currentTime = 0;
        setCurrentSec(0);
      }
      audio.muted = isMuted;
      void audio.play().catch(() => {
        setIsPlaying(false);
      });
    }
  };

  const handleReset = () => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setCurrentSec(0);
    setIsPlaying(false);
  };

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (audioRef.current) {
      audioRef.current.muted = nextMuted;
    }
  };

  const handleSeek = (sec: number, autoPlay: boolean) => {
    const clamped = Math.max(0, Math.min(audioDuration, sec));
    setCurrentSec(clamped);
    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = clamped;
      audio.muted = isMuted;
      if (autoPlay) {
        void audio.play().catch(() => {
          setIsPlaying(false);
        });
      }
    }
  };

  // Conservative 4.5% recoverable leak (3.0% broadliner creep/short-pays + 1.5% labor/fee recovery)
  const monthlySavings = Math.round(monthlyFoodSpend * storeCount * 0.045);
  const annualSavings = monthlySavings * 12;
  const activeTiers =
    pricingVertical === "HOTEL" && hotelTiers.length > 0 ? hotelTiers : tiers;
  const baseTier = activeTiers[0];
  const baseMonthlyPrice = baseTier
    ? billing === "ANNUAL"
      ? baseTier.annualUsd
      : baseTier.monthlyUsd
    : 149;
  const softwareCost = baseMonthlyPrice * storeCount;
  const competitorAnnualCost = 475 * storeCount * 12; // Midpoint vs R365 ($450-$600/mo)
  const softwareAnnualSavings = Math.max(0, competitorAnnualCost - softwareCost * 12);
  const roiMultiple = Math.max(1, Math.round(monthlySavings / Math.max(1, softwareCost)));

  return (
    <div className="cc-v3">
      {/* Broadcast-Mastered Female Studio Voiceover Track (Synced to Chapters & Scrubber) */}
      <audio ref={audioRef} src="/cashcall-explainer-vo.m4a?v=female-v2" preload="auto" />

      {/* 1. STICKY MINIMAL HEADER */}
      <header className="cc-v3-nav">
        <div className="cc-v3-wrap cc-v3-nav-inner">
          <Link href="/" className="cc-v3-brand" onClick={() => setMobileMenuOpen(false)}>
            <img
              src="/cashcall-logo.png"
              alt="CashCall logo"
              width={30}
              height={30}
              style={{ borderRadius: 8, display: "block", flexShrink: 0 }}
            />
            <span>CashCall</span>
            <span className="cc-v3-domain-chip">cashcall.io</span>
          </Link>

          <nav className="cc-v3-nav-links" aria-label="Main Navigation">
            <a href="#why-cashcall">Why CashCall</a>
            <a href="#explainer-video" className="cc-v3-nav-video">
              ▶ 1-Min Demo
            </a>
            <a href="#compare">Compare</a>
            <a href="#security-trust">Security</a>
            <a href="#pricing">Pricing</a>
            <Link href="/partners">CPA Partners</Link>
            <Link href="/investors">Investors</Link>
          </nav>

          <div className="cc-v3-nav-actions">
            <Link href="/sandbox" className="cc-v3-link-ghost cc-v3-hide-xs">
              Sandbox
            </Link>
            <Link href="/login" className="cc-v3-link-ghost cc-v3-hide-md">
              Sign In
            </Link>
            <Link href="/signup" className="cc-v3-btn-primary cc-v3-btn-sm">
              Free Trial →
            </Link>
            <button
              type="button"
              className="cc-v3-nav-toggle"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
            >
              {mobileMenuOpen ? "✕" : "☰"}
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <div className="cc-v3-mobile-drawer" role="navigation" aria-label="Mobile Navigation">
            <a href="#why-cashcall" onClick={() => setMobileMenuOpen(false)}>Why CashCall</a>
            <a href="#explainer-video" className="cc-v3-nav-video" onClick={() => setMobileMenuOpen(false)}>▶ Watch 1-Min Demo</a>
            <a href="#compare" onClick={() => setMobileMenuOpen(false)}>Compare vs. ERPs</a>
            <a href="#security-trust" onClick={() => setMobileMenuOpen(false)}>Security &amp; Vault</a>
            <a href="#pricing" onClick={() => setMobileMenuOpen(false)}>Pricing</a>
            <Link href="/partners" onClick={() => setMobileMenuOpen(false)}>CPA Partners</Link>
            <Link href="/investors" onClick={() => setMobileMenuOpen(false)}>Investors</Link>
            <Link href="/audit-free" onClick={() => setMobileMenuOpen(false)}>Free Invoice Audit</Link>
            <div className="cc-v3-drawer-actions">
              <Link href="/sandbox" className="cc-v3-btn-secondary cc-v3-btn-sm" onClick={() => setMobileMenuOpen(false)}>
                Live Sandbox
              </Link>
              <Link href="/login" className="cc-v3-btn-secondary cc-v3-btn-sm" onClick={() => setMobileMenuOpen(false)}>
                Sign In
              </Link>
            </div>
          </div>
        ) : null}
      </header>

      <main>
        {/* 2. HERO SECTION (5-SECOND EXECUTIVE VALUE PROPOSITION) */}
        <section className="cc-v3-hero">
          <div className="cc-v3-wrap cc-v3-hero-grid">
            <div className="cc-v3-hero-copy">
              <div className="cc-v3-eyebrow-pill">
                <span className="cc-v3-dot" aria-hidden="true" />
                Two-Vertical Hospitality OS · Restaurants + Hotels &amp; Motels (20–150 Keys)
              </div>

              <h1 className="cc-v3-h1">
                Know Your Exact Hospitality Margin Every Morning at{" "}
                <span className="cc-v3-em">6:00 AM.</span>
              </h1>

              <p className="cc-v3-lead">
                One financial command center for <strong>Restaurants</strong> and{" "}
                <strong>Hotels &amp; Motels (20–150 keys)</strong>. Turn POS, PMS night-audit
                exports, payroll, OTA/3PD payouts, and vendor invoices into a 6:00 AM local-time
                WhatsApp &amp; SMS brief plus lender-ready P&amp;Ls—starting at{" "}
                <strong>$149/location/mo</strong> for restaurants and{" "}
                <strong>$179/property/mo</strong> for hotels.
              </p>

              <div className="cc-v3-cta-row">
                <Link href="/sandbox" className="cc-v3-btn-primary">
                  Launch Instant Demo (No Login) →
                </Link>
                <Link href="/signup" className="cc-v3-btn-secondary">
                  Request 30-Day Full Trial
                </Link>
              </div>

              <div className="cc-v3-trust-row">
                <span>✓ Live in 24–72 hrs (no recipe setup)</span>
                <span>✓ POS &amp; Payroll sync always included</span>
                <span>✓ Save $18K+/yr vs. R365</span>
                <a href="#explainer-video" className="cc-v3-trust-video">
                  🔊 Play narrated walkthrough
                </a>
              </div>
            </div>

            {/* Interactive 6:00 AM WhatsApp Briefing + Live Prime-Cost Gauge */}
            <div className="cc-v3-hero-stage">
              <div className="cc-v3-stage-top">
                <span className="cc-v3-stage-live">
                  <span className="cc-v3-dot-live" />
                  6:00 AM Sample Brief ({heroVertical === "HOTEL" ? "Hotel 80-Key" : "Restaurant"})
                </span>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => setHeroVertical("RESTAURANT")}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 99,
                      border: "1px solid #334155",
                      background: heroVertical === "RESTAURANT" ? "#059669" : "#0f172a",
                      color: "#fff",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    Restaurant
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroVertical("HOTEL")}
                    style={{
                      padding: "4px 10px",
                      borderRadius: 99,
                      border: "1px solid #334155",
                      background: heroVertical === "HOTEL" ? "#059669" : "#0f172a",
                      color: "#fff",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer"
                    }}
                  >
                    Hotel / Motel
                  </button>
                </div>
              </div>

              <div className="cc-v3-stage-grid">
                <div className="cc-v3-wa-card">
                  <div className="cc-v3-wa-head">
                    <div className="cc-v3-wa-avatar" aria-hidden="true">
                      ⚡
                    </div>
                    <div>
                      <strong>CashCall 6:00 AM Brief (Sample Fixture)</strong>
                      <small>
                        {heroVertical === "HOTEL"
                          ? "6:00 AM Local · Night Audit Close"
                          : "6:00 AM Local · Yesterday's Close"}
                      </small>
                    </div>
                  </div>

                  {heroVertical === "HOTEL" ? (
                    <>
                      <div className="cc-v3-wa-metrics">
                        <div className="cc-v3-wa-total">
                          <span>Operating Net RevPAR</span>
                          <strong className="cc-v3-txt-ok">$73.11 / avail rm</strong>
                        </div>
                        <div>
                          <span>Occupancy · ADR · RevPAR</span>
                          <strong className="cc-v3-txt-ok">82.05% · $118.50 · $97.23</strong>
                        </div>
                        <div>
                          <span>Accrued CPOR (OpEx)</span>
                          <strong>$29.40 / occ rm</strong>
                        </div>
                        <div>
                          <span>Post-OTA Net RevPAR</span>
                          <strong className="cc-v3-txt-ok">$61.85 / avail rm</strong>
                        </div>
                      </div>

                      <div className="cc-v3-wa-alert">
                        <strong>Alert: Uncharged Expedia VCC</strong> ($412.80 Res #EXP-90412) +
                        Water $/occ-rm +28.4%.
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="cc-v3-wa-metrics">
                        <div className="cc-v3-wa-total">
                          <span>Illustrative Daily Profit</span>
                          <strong className="cc-v3-txt-ok">$1,940.80 / day</strong>
                        </div>
                        <div>
                          <span>Gross Margin</span>
                          <strong className="cc-v3-txt-ok">73.6% ($4,725)</strong>
                        </div>
                        <div>
                          <span>True Net Sales</span>
                          <strong>$6,420.00</strong>
                        </div>
                        <div>
                          <span>Food / Labor / Prime</span>
                          <strong className="cc-v3-txt-ok">26.4% · 28.4% · 54.8%</strong>
                        </div>
                      </div>

                      <div className="cc-v3-wa-alert">
                        <strong>Alert: Pack-Size Shrink +11.1%</strong> on Chicken Breast (40lb →
                        36lb same case price · +$266/wk).
                      </div>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => setDisputeSent((v) => !v)}
                    className={
                      disputeSent ? "cc-v3-dispute-btn cc-v3-dispute-sent" : "cc-v3-dispute-btn"
                    }
                  >
                    {disputeSent
                      ? "✓ Sample Dispute Workflow Simulated"
                      : heroVertical === "HOTEL"
                        ? "Tap to Simulate OTA VCC Audit Alert"
                        : 'Tap to Simulate Reply "1" → Dispute Hike'}
                  </button>
                </div>

                <div className="cc-v3-gauge-card">
                  <span className="cc-v3-gauge-label">
                    {heroVertical === "HOTEL" ? "SAMPLE OCCUPANCY" : "SAMPLE PRIME COST"}
                  </span>
                  <div className="cc-v3-gauge-ring">
                    <svg viewBox="0 0 120 120" className="cc-v3-gauge-svg" aria-hidden="true">
                      <circle cx="60" cy="60" r="48" fill="none" stroke="#1e293b" strokeWidth="12" />
                      <circle
                        cx="60"
                        cy="60"
                        r="48"
                        fill="none"
                        stroke="#10b981"
                        strokeWidth="12"
                        strokeLinecap="round"
                        strokeDasharray={heroVertical === "HOTEL" ? "247.5 301.6" : "165.3 301.6"}
                      />
                    </svg>
                    <div className="cc-v3-gauge-center">
                      <strong>{heroVertical === "HOTEL" ? "82.1%" : "54.8%"}</strong>
                      <span>{heroVertical === "HOTEL" ? "64 / 78 Avail" : "Healthy (<60%)"}</span>
                    </div>
                  </div>
                  <div className="cc-v3-gauge-meta">
                    <div>
                      <span>{heroVertical === "HOTEL" ? "CPOR OpEx" : "Target Ceiling"}</span>
                      <strong>{heroVertical === "HOTEL" ? "$29.40" : "60.0%"}</strong>
                    </div>
                    <div className="cc-v3-txt-ok">
                      <span>{heroVertical === "HOTEL" ? "Net RevPAR" : "Margin Cushion"}</span>
                      <strong>{heroVertical === "HOTEL" ? "$73.11" : "+5.2 pts"}</strong>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. NARRATED EXPLAINER VIDEO SHOWCASE WITH STUDIO VOICEOVER */}
        <section id="explainer-video" className="cc-v3-sec cc-v3-sec-tint">
          <div className="cc-v3-wrap cc-v3-narrow">
            <div className="cc-v3-sec-head">
              <span className="cc-v3-pill-sm">🔊 NARRATED 1-MINUTE PRODUCT WALKTHROUGH</span>
              <h2>Hear &amp; See How CashCall Protects Your Margin in Under 60 Seconds</h2>
              <p>
                Turn on sound and press Play—our narrated walkthrough shows how stacked vendor
                invoices and disconnected POS/payroll turn into one daily 6:00 AM profit brief.
              </p>
            </div>

            <div className="cc-v3-player">
              <div className="cc-v3-player-stage">
                <img
                  src="/cashcall-explainer-thumb.jpg"
                  alt="Restaurant owner checking 6:00 AM CashCall profit alert at morning prep counter"
                  className={
                    isPlaying || currentSec > 0
                      ? "cc-v3-player-bg cc-v3-player-bg-dim"
                      : "cc-v3-player-bg"
                  }
                />
                <div className="cc-v3-player-scrim" aria-hidden="true" />

                <div className="cc-v3-player-overlay">
                  <div className="cc-v3-player-topbar">
                    <span className="cc-v3-time-pill">
                      <span className="cc-v3-dot-live" />
                      {activeBeat.timecode} · {activeBeat.headline}
                    </span>

                    <div className="cc-v3-topbar-right">
                      {isPlaying && !isMuted && (
                        <span className="cc-v3-wave-pill" aria-label="Voiceover playing">
                          <span className="cc-v3-wave-bars" aria-hidden="true">
                            <i />
                            <i />
                            <i />
                            <i />
                          </span>
                          Voiceover On
                        </span>
                      )}
                      <span className="cc-v3-dur-pill">
                        {formatTime(currentSec)} / {formatTime(audioDuration)}
                      </span>
                    </div>
                  </div>

                  {/* Center Interactive Scene Canvas */}
                  <div className="cc-v3-player-center">
                    {!isPlaying && currentSec === 0 ? (
                      <div className="cc-v3-poster-cta">
                        <div className="cc-v3-poster-card">
                          <span className="cc-v3-poster-tag">6:00 AM · NARRATED WALKTHROUGH</span>
                          <strong>Sales: $6,420 · Prime Cost: 54.8%</strong>
                          <span className="cc-v3-poster-alert">
                            ⚠ Sysco Chicken Breast +11.4% (Inv #8841)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleTogglePlay}
                          className="cc-v3-play-hero-btn"
                          aria-label="Play narrated CashCall walkthrough with studio voiceover"
                        >
                          ▶ Play Narrated Walkthrough ({formatTime(audioDuration)})
                        </button>
                      </div>
                    ) : activeBeat.id === "leak" ? (
                      <div className="cc-v3-scene-two">
                        <div className="cc-v3-scene-box cc-v3-scene-err">
                          <small>PAPER INVOICE #8841 · SYSCO</small>
                          <strong>Chicken Breast 4/10 LB</strong>
                          <div className="cc-v3-price-jump">
                            <s>$124.80</s> <b>$139.00</b> <span>+11.4%</span>
                          </div>
                          <p>Buried in a 4-page PDF — missed until CPA close 30 days later.</p>
                        </div>
                        <div className="cc-v3-scene-box cc-v3-scene-warn">
                          <small>THE SILENT MARGIN DRAIN</small>
                          <strong>4%–7% Net Profit Lost</strong>
                          <p>Broadliner creep + Friday shift overtime erase half a store&apos;s margin.</p>
                        </div>
                      </div>
                    ) : activeBeat.id === "sync" ? (
                      <div className="cc-v3-scene-two">
                        <div className="cc-v3-scene-box">
                          <small>1. SNAP OR FORWARD INVOICES</small>
                          <strong>Sysco · US Foods · Depot · Costco</strong>
                          <p>Mobile camera snap or email forward — verified to ±$0.02 math accuracy.</p>
                        </div>
                        <div className="cc-v3-scene-box cc-v3-scene-ok">
                          <small>2. AUTO-SYNC POS &amp; PAYROLL</small>
                          <strong>Toast · Clover · Square + ADP · Gusto</strong>
                          <p>Every invoice line normalized automatically to exact $/lb and $/oz.</p>
                        </div>
                      </div>
                    ) : activeBeat.id === "alert" ? (
                      <div className="cc-v3-scene-alert-card">
                        <div className="cc-v3-scene-alert-top">
                          <span>☀ 6:00 AM WhatsApp Brief</span>
                          <small>Before Prep Starts</small>
                        </div>
                        <div className="cc-v3-scene-alert-kpis">
                          <div>
                            <small>You Made Yesterday</small>
                            <strong className="cc-v3-txt-ok">$1,940.80</strong>
                          </div>
                          <div>
                            <small>Gross Margin</small>
                            <strong className="cc-v3-txt-ok">73.6%</strong>
                          </div>
                          <div>
                            <small>Prime Cost</small>
                            <strong>54.8%</strong>
                          </div>
                        </div>
                        <div className="cc-v3-wa-alert">
                          ⚠ <strong>Chicken Breast +11.4%</strong> (Inv #8841) · Reply{" "}
                          <strong>1</strong> to email vendor rep dispute.
                        </div>
                      </div>
                    ) : (
                      <div className="cc-v3-scene-end">
                        <span className="cc-v3-time-pill">Restaurants + Hotels &amp; Motels</span>
                        <h3>Stop Running Your Hospitality Properties Blind for 30 Days.</h3>
                        <Link href="/sandbox" className="cc-v3-btn-primary">
                          Launch Instant Demo (No Login) →
                        </Link>
                      </div>
                    )}
                  </div>

                  {showCaptions && <div className="cc-v3-captions">{activeBeat.caption}</div>}
                </div>
              </div>

              {/* Audio Scrubber, Sound Toggle, Chapter Markers & Script Drawer */}
              <div className="cc-v3-player-bar">
                <div
                  role="slider"
                  aria-label="Explainer video timeline"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(audioDuration)}
                  aria-valuenow={Math.floor(currentSec)}
                  tabIndex={0}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    handleSeek(pct * audioDuration, true);
                  }}
                  className="cc-v3-scrubber"
                >
                  <div
                    className="cc-v3-scrubber-fill"
                    style={{ width: `${Math.min(100, (currentSec / Math.max(1, audioDuration)) * 100)}%` }}
                  />
                </div>

                <div className="cc-v3-controls-row">
                  <div className="cc-v3-ctrl-group">
                    <button type="button" onClick={handleTogglePlay} className="cc-v3-ctrl-play">
                      {isPlaying
                        ? "❚❚ Pause"
                        : currentSec >= audioDuration - 0.3
                          ? "↻ Replay"
                          : "▶ Play"}
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleMute}
                      className={!isMuted ? "cc-v3-ctrl-btn cc-v3-ctrl-on" : "cc-v3-ctrl-btn"}
                    >
                      {isMuted ? "🔇 Muted" : "🔊 Voice On"}
                    </button>
                    <button type="button" onClick={handleReset} className="cc-v3-ctrl-btn">
                      ↺ Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCaptions((c) => !c)}
                      className={showCaptions ? "cc-v3-ctrl-btn cc-v3-ctrl-on" : "cc-v3-ctrl-btn"}
                    >
                      CC {showCaptions ? "On" : "Off"}
                    </button>
                  </div>

                  <div className="cc-v3-chapters">
                    {VIDEO_BEATS.map((beat) => (
                      <button
                        key={beat.id}
                        type="button"
                        onClick={() => handleSeek(beat.startSec, true)}
                        className={
                          activeBeat.id === beat.id
                            ? "cc-v3-chap-btn cc-v3-chap-active"
                            : "cc-v3-chap-btn"
                        }
                      >
                        {beat.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowStoryboard((s) => !s)}
                    className="cc-v3-ctrl-btn"
                  >
                    {showStoryboard ? "Hide Script" : "Read Full Script & Shot List"}
                  </button>
                </div>

                {showStoryboard && (
                  <div className="cc-v3-script-grid">
                    {VIDEO_BEATS.map((beat) => (
                      <div key={beat.id} className="cc-v3-script-card">
                        <div className="cc-v3-script-head">
                          <span>{beat.timecode}</span>
                          <strong>{beat.headline}</strong>
                        </div>
                        <p className="cc-v3-script-vo">
                          <b>VO:</b> &ldquo;{beat.voiceover}&rdquo;
                        </p>
                        <p className="cc-v3-script-shot">
                          <b>Visual:</b> {beat.visualShot}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 4. INTEGRATION LOGO BAR */}
        <section className="cc-v3-logos">
          <div className="cc-v3-wrap">
            <p className="cc-v3-logos-title">
              NATIVE INTEGRATIONS INCLUDED ON EVERY PLAN — ZERO POS LOCK-IN
            </p>
            <div className="cc-v3-logo-row">
              {INTEGRATIONS.map((item) => (
                <div key={item.name} className="cc-v3-logo-chip">
                  <strong>{item.name}</strong>
                  <span>{item.category}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 5. UNIQUE VALUE PROPOSITION — WHAT NO ONE ELSE GIVES YOU */}
        <section id="why-cashcall" className="cc-v3-sec">
          <div className="cc-v3-wrap">
            <div className="cc-v3-sec-head">
              <span className="cc-v3-pill-sm">THE CASHCALL DIFFERENCE</span>
              <h2>What CashCall Gives Restaurant &amp; Hotel Operators That Legacy Suites Don&apos;t</h2>
              <p>
                CPA-grade accounting precision, OTA &amp; 3PD payout audits, and isolated per-tenant
                database security—engineered for independent restaurants and 20–150 key hotels.
              </p>
            </div>

            <div className="cc-v3-diff-grid">
              {UNIQUE_VALUE_PILLARS.map((p) => (
                <div key={p.title} className="cc-v3-diff-card">
                  <span className="cc-v3-diff-kicker">{p.kicker}</span>
                  <h3>{p.title}</h3>
                  <p>{p.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. COMPETITOR FEATURE & PRICING COMPARISON MATRIX */}
        <section id="compare" className="cc-v3-sec cc-v3-sec-tint">
          <div className="cc-v3-wrap">
            <div className="cc-v3-sec-head">
              <span className="cc-v3-pill-sm">SIDE-BY-SIDE FEATURE &amp; PRICING MATRIX</span>
              <h2>Enterprise Capabilities at a Fraction of Legacy ERP Pricing</h2>
              <p>
                Compare every capability and monthly per-location price side-by-side against
                Restaurant365, MarginEdge, Toast xtraCHEF, and manual spreadsheets.
              </p>
            </div>

            <div className="cc-v3-matrix-wrap">
              <table className="cc-v3-matrix">
                <thead>
                  <tr>
                    <th>Capability / Commercial Term</th>
                    <th className="cc-v3-col-win">
                      ⚡ CashCall v2
                      <small>Best Value · All-In</small>
                    </th>
                    <th>
                      Restaurant365
                      <small>Enterprise ERP</small>
                    </th>
                    <th>
                      MarginEdge
                      <small>Mid-Market Back-Office</small>
                    </th>
                    <th>
                      Toast xtraCHEF
                      <small>POS-Locked Add-On</small>
                    </th>
                    <th>
                      Spreadsheets + CPA
                      <small>Status Quo</small>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {COMPETITOR_MATRIX.map((row) => (
                    <tr key={row.capability} className={row.highlight ? "cc-v3-row-hl" : ""}>
                      <td className="cc-v3-cap-col">
                        <strong>{row.capability}</strong>
                      </td>
                      <td className="cc-v3-col-win-cell">
                        <strong>{row.cashcall}</strong>
                      </td>
                      <td>{row.r365}</td>
                      <td>{row.marginedge}</td>
                      <td>{row.xtrachef}</td>
                      <td>{row.spreadsheets}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Concrete Software Savings Callout */}
            <div className="cc-v3-matrix-callout">
              <div>
                <span className="cc-v3-pill-sm">REAL MULTI-UNIT MATH</span>
                <h3>A 5-Store Group Saves $18,000+ / Year on Software Fees Alone</h3>
                <p>
                  5 locations on CashCall Core cost <strong>$8,940/yr</strong> ($149/store/mo) vs.{" "}
                  <strong>$27,000–$36,000/yr</strong> on Restaurant365—before recovering a single
                  dollar of vendor overcharges or OTA/3PD payout discrepancies.
                </p>
              </div>
              <Link href="/sandbox" className="cc-v3-btn-primary">
                Inspect Live Demo →
              </Link>
            </div>
          </div>
        </section>

        {/* 7. HOW IT WORKS IN 3 STEPS */}
        <section id="how-it-works" className="cc-v3-sec">
          <div className="cc-v3-wrap">
            <div className="cc-v3-sec-head">
              <h2>Up and Running in 3 Simple Steps — Zero ERP Homework</h2>
              <p>Zero spreadsheets. Zero recipe building. Built for busy owners on their phone.</p>
            </div>

            <div className="cc-v3-three-col">
              {[
                {
                  step: "STEP 01",
                  title: "Snap or Forward Invoices",
                  desc: "Snap a phone photo on the loading dock (even offline in a walk-in cooler) or forward vendor & utility bills from Sysco, US Foods, HD Supply, or Guest Supply."
                },
                {
                  step: "STEP 02",
                  title: "Connect POS, PMS & Payroll",
                  desc: "Link Toast, Clover, or Square plus ADP/Gusto—or drop Cloudbeds CSV, Oracle OPERA PDF, and OTA/3PD payout statements behind our schema-validated importer."
                },
                {
                  step: "STEP 03",
                  title: "Get Your 6:00 AM Margin Text",
                  desc: "Wake up to yesterday's True Net Sales & Prime Cost (restaurants) or Occupancy, ADR, RevPAR, CPOR & Net RevPAR (hotels) via WhatsApp or SMS."
                }
              ].map((s) => (
                <div key={s.step} className="cc-v3-step-card">
                  <span className="cc-v3-step-num">{s.step}</span>
                  <h3>{s.title}</h3>
                  <p>{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 8. CORE FEATURES BENTO GRID */}
        <section className="cc-v3-sec cc-v3-sec-tint">
          <div className="cc-v3-wrap">
            <div className="cc-v3-sec-head">
              <h2>One Unified Financial OS Replacing 5 Disconnected Tools</h2>
            </div>

            <div className="cc-v3-bento">
              <div className="cc-v3-bento-card cc-v3-span-3">
                <span className="cc-v3-bento-tag cc-v3-tag-amber">Price Radar</span>
                <h3>Invoice Price-Creep Radar &amp; Pack-Size Shrink Detection</h3>
                <p>
                  Catches pack-size shrinkflation, isolated fuel/freight surcharges, and line-item
                  price jumps across broadliners and hotel suppliers—firing 1-tap vendor credit
                  requests and flagging invoices DISPUTED in your AP ledger until the credit lands.
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-3">
                <span className="cc-v3-bento-tag">Command Center</span>
                <h3>Multi-Unit Hospitality Command Center</h3>
                <p>
                  Compare restaurants and hotel properties side-by-side on web, iOS, or Android
                  tablets. Track restaurant True Net Sales &amp; Prime Cost alongside hotel
                  Occupancy %, ADR, RevPAR, accrued CPOR, and Net RevPAR.
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-2">
                <span className="cc-v3-bento-tag">Payout Audit</span>
                <h3>OTA Virtual Card &amp; 3PD Reconciliation</h3>
                <p>
                  Match Expedia &amp; Booking.com virtual cards to PMS folios and DoorDash / Uber
                  Eats payouts to POS sales—catching uncharged VCCs, commission creep, and tax gaps.
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-2">
                <span className="cc-v3-bento-tag">CPA &amp; Lender Portal</span>
                <h3>OpEx vs. CapEx/PIP P&amp;L + SHA-256 Close</h3>
                <p>
                  Strictly read-only CPA/Lender seats with deterministic SHA-256 period-close
                  hashes, Sales &amp; Occupancy Tax CSVs, and QuickBooks/Xero accounting exports.
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-2 cc-v3-bento-em">
                <span className="cc-v3-bento-tag cc-v3-tag-solid">Bank-Grade Privacy</span>
                <h3>Isolated Per-Tenant Vault</h3>
                <p>
                  Each restaurant or hotel organization runs inside a dedicated database silo with
                  100% FORCE RLS, per-tenant AWS KMS envelope encryption (~${infraCostMonthlyUsd}
                  /unit/mo architecture), and Owner / GM / Chef / CPA roles.
                </p>
                <Link href="/security" className="cc-v3-inline-link">
                  Inspect Security Architecture →
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 9. INTERACTIVE SAVINGS CALCULATOR + SIMPLE PRICING */}
        <section id="pricing" className="cc-v3-sec">
          <div className="cc-v3-wrap">
            <div className="cc-v3-sec-head">
              <h2>Transparent Two-Vertical Pricing Built for Operators</h2>
              <p>
                Every tier includes row-level isolated database security, POS or PMS night-audit
                sync, math-verified invoice OCR, CPA-ready exports, and 6:00 AM daily profit briefs.
              </p>
            </div>

            {/* Interactive Food-Spend Savings Calculator */}
            <div className="cc-v3-calc">
              <div className="cc-v3-calc-inputs">
                <span className="cc-v3-pill-sm">
                  ILLUSTRATIVE SAMPLE MARGIN &amp; ERP SAVINGS ESTIMATOR
                </span>

                <div className="cc-v3-slider-block">
                  <div className="cc-v3-slider-head">
                    <label htmlFor="v3-food-spend">Monthly Food &amp; Paper Spend (per store)</label>
                    <strong>${monthlyFoodSpend.toLocaleString()}/mo</strong>
                  </div>
                  <input
                    id="v3-food-spend"
                    type="range"
                    min={10000}
                    max={120000}
                    step={2000}
                    value={monthlyFoodSpend}
                    onChange={(e) => setMonthlyFoodSpend(Number(e.target.value))}
                  />
                  <div className="cc-v3-slider-ticks">
                    <span>$10K</span>
                    <span>$60K</span>
                    <span>$120K</span>
                  </div>
                </div>

                <div className="cc-v3-slider-block">
                  <div className="cc-v3-slider-head">
                    <label htmlFor="v3-store-count">Number of Locations</label>
                    <strong>
                      {storeCount} {storeCount === 1 ? "store" : "stores"}
                    </strong>
                  </div>
                  <input
                    id="v3-store-count"
                    type="range"
                    min={1}
                    max={25}
                    step={1}
                    value={storeCount}
                    onChange={(e) => setStoreCount(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="cc-v3-calc-result">
                <small>ILLUSTRATIVE ESTIMATE (4.5% LEAK ASSUMPTION)</small>
                <div className="cc-v3-calc-big">
                  ${monthlySavings.toLocaleString()}
                  <span>/mo</span>
                </div>
                <p>
                  <strong>${annualSavings.toLocaleString()}/yr</strong> recovered margin (~
                  <strong>{roiMultiple}×</strong> ROI) — plus{" "}
                  <strong>${softwareAnnualSavings.toLocaleString()}/yr</strong> saved in software
                  fees vs. legacy ERPs.
                </p>
                <Link href="/sandbox" className="cc-v3-btn-primary cc-v3-btn-full">
                  See Your Numbers in Live Demo →
                </Link>
              </div>
            </div>

            {/* Vertical + Billing Toggles */}
            {hotelTiers.length > 0 && (
              <div className="cc-v3-billing-toggle" style={{ marginBottom: 12 }}>
                <button
                  type="button"
                  onClick={() => setPricingVertical("RESTAURANT")}
                  className={pricingVertical === "RESTAURANT" ? "cc-v3-tog-active" : ""}
                >
                  Restaurants &amp; Groups ($149–$219)
                </button>
                <button
                  type="button"
                  onClick={() => setPricingVertical("HOTEL")}
                  className={pricingVertical === "HOTEL" ? "cc-v3-tog-active" : ""}
                >
                  Hotels &amp; Motels 20–150 Keys ($179–$299)
                </button>
              </div>
            )}

            <div className="cc-v3-billing-toggle">
              <button
                type="button"
                onClick={() => setBilling("ANNUAL")}
                className={billing === "ANNUAL" ? "cc-v3-tog-active" : ""}
              >
                Annual · Save 12% ($0 Setup)
              </button>
              <button
                type="button"
                onClick={() => setBilling("MONTHLY")}
                className={billing === "MONTHLY" ? "cc-v3-tog-active" : ""}
              >
                Monthly
              </button>
            </div>

            {/* Pricing Cards */}
            <div className="cc-v3-three-col">
              {activeTiers.map((tier) => {
                const price = billing === "ANNUAL" ? tier.annualUsd : tier.monthlyUsd;
                const unitText = tier.unitLabel === "property" ? "property" : "location";
                return (
                  <div
                    key={tier.code}
                    className={
                      tier.popular ? "cc-v3-price-card cc-v3-price-pop" : "cc-v3-price-card"
                    }
                  >
                    <div>
                      <div className="cc-v3-price-head">
                        <h3>{tier.name}</h3>
                        <span className="cc-v3-price-badge">{tier.badge}</span>
                      </div>
                      <p className="cc-v3-price-tag">{tier.tagline}</p>

                      <div className="cc-v3-price-num">
                        <strong>${price}</strong>
                        <span>/mo per {unitText}</span>
                      </div>

                      <ul className="cc-v3-price-list">
                        {tier.features.map((feat) => (
                          <li key={feat}>
                            <span>✓</span> {feat}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Link
                      href="/signup"
                      className={
                        tier.popular
                          ? "cc-v3-btn-primary cc-v3-btn-full"
                          : "cc-v3-btn-secondary cc-v3-btn-full"
                      }
                    >
                      Request 30-Day Free Trial →
                    </Link>
                  </div>
                );
              })}
            </div>
            <p style={{ textAlign: "center", color: "#94a3b8", fontSize: 12.5, marginTop: 18 }}>
              FinTech Roadmap Notice: Live ACH/virtual-card Bill Pay, GPO rebate payouts, and
              working-capital / PIP financing are Roadmap modules pending licensed partners;
              CashCall v2 currently provisions vendor W-9, payable status, append-only ledger &amp;
              consent hooks only.{" "}
              <Link href="/pricing" style={{ color: "#34d399" }}>
                View full two-vertical pricing table →
              </Link>
            </p>
          </div>
        </section>

        {/* 9B. LAYMAN-FRIENDLY SECURITY & PRIVACY PROMISE ("YOUR NUMBERS STAY YOURS") */}
        <TrustVaultSection />

        {/* 10. OPERATOR FAQ & FINAL CONVERSION BANNER */}
        <section className="cc-v3-sec cc-v3-sec-tint">
          <div className="cc-v3-wrap cc-v3-narrow">
            <div className="cc-v3-sec-head">
              <h2>Questions Hospitality Owners, Hoteliers &amp; CPAs Ask First</h2>
            </div>

            <div className="cc-v3-faq-list">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className="cc-v3-faq-item">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="cc-v3-faq-q"
                    >
                      <span>{item.q}</span>
                      <strong>{isOpen ? "−" : "+"}</strong>
                    </button>
                    {isOpen && <p className="cc-v3-faq-a">{item.a}</p>}
                  </div>
                );
              })}
            </div>

            <div className="cc-v3-final-cta">
              <span className="cc-v3-time-pill">
                Restaurants + Hotels &amp; Motels (20–150 Keys) · Zero ERP Bloat
              </span>
              <h2>Wake Up Tomorrow Knowing Your Exact Hospitality Margin.</h2>
              <p>
                Explore the static sample demo right now with zero sign-up—or upload recent vendor
                invoices for a free 90-Day Overcharge Audit.
              </p>
              <div className="cc-v3-cta-row cc-v3-cta-center">
                <Link href="/sandbox" className="cc-v3-btn-primary">
                  Launch Instant Demo (No Login) →
                </Link>
                <Link href="/signup" className="cc-v3-btn-dark-outline">
                  Request 30-Day Full Trial
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="cc-v3-footer">
        <div className="cc-v3-wrap cc-v3-footer-inner">
          <div>
            <strong>⚡ CashCall (cashcall.io)</strong> — Two-Vertical Hospitality Margin Command
            Center for Independent Restaurants &amp; Hotels/Motels (20–150 Keys)
          </div>
          <div className="cc-v3-footer-links">
            <Link href="/sandbox">Live Sandbox</Link>
            <Link href="/partners">CPA Partners ($119/loc)</Link>
            <Link href="/pricing">Pricing</Link>
            <Link href="/investors">Investors</Link>
            <Link href="/security">Security</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/dpa">DPA</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
