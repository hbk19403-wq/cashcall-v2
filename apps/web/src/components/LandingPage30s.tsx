"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { TrustVaultSection } from "./TrustVaultSection";

export interface PricingTierView {
  readonly code: string;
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
    headline: "Built Across 35+ Live Kitchens — 30-Day Free Trial",
    caption:
      "Operator-built across 35+ locations at 60% less than legacy ERPs. Launch the live sandbox or start your 30-day free trial—cancel anytime.",
    visualShot:
      "Pull-back across a smiling morning prep crew into the live CashCall mobile command center and emerald CTA slate (cashcall.io).",
    voiceover:
      "Built by restaurateurs operating over thirty-five locations, at sixty percent less than legacy ERPs. Launch the live interactive sandbox right now, or request your thirty-day free trial at cashcall.io—cancel anytime in one click."
  }
];

const INTEGRATIONS = [
  { name: "Toast", category: "POS" },
  { name: "Clover", category: "POS" },
  { name: "Square", category: "POS" },
  { name: "Maghil", category: "POS" },
  { name: "Sysco", category: "Broadliner" },
  { name: "US Foods", category: "Broadliner" },
  { name: "Restaurant Depot", category: "Cash & Carry" },
  { name: "Costco", category: "Wholesale" },
  { name: "ADP", category: "Payroll" },
  { name: "Gusto", category: "Payroll" },
  { name: "QuickBooks", category: "Accounting" },
  { name: "Xero", category: "Accounting" }
] as const;

const UNIQUE_VALUE_PILLARS = [
  {
    kicker: "ONLY ON CASHCALL · ACTIONABLE MOBILE LOOP",
    title: "6:00 AM WhatsApp Profit Brief + Reply-1 Auto-Dispute",
    desc: "Legacy tools force you into 40-tab desktop dashboards. CashCall texts yesterday's CPA-exact prime cost at 6:00 AM—and replying '1' automatically crops the overcharged invoice line, attaches your 90-day baseline, and emails your broadliner rep for a credit memo."
  },
  {
    kicker: "55%–70% LOWER COST · ZERO FEATURE PAYWALLS",
    title: "POS, Payroll & 2-Way QBO Sync Included at $149/mo",
    desc: "Enterprise ERPs charge $330–$600+/store/mo and lock payroll, accounting, or multi-unit rollups behind expensive add-ons. CashCall includes POS, burdened labor, OCR, and balanced 2-way QuickBooks/Xero sync on every single tier."
  },
  {
    kicker: "CPA-GRADE PRECISION · ZERO HALLUCINATION",
    title: "±$0.02 Math-Verified OCR & Surcharge Isolation",
    desc: "Every catch-weight and broadliner invoice passes a strict BigInt math gate before touching your P&L or QuickBooks. Hidden fuel, drop-size, and split-case surcharges are automatically isolated out of Food CoGS."
  },
  {
    kicker: "NET PROFIT CENTER · BANK-GRADE PRIVACY",
    title: "$0 Free ACH Bill-Pay, 1–3% GPO CashBack & Isolated DB",
    desc: "Earn quarterly Dining Alliance manufacturer rebates on the exact food you already buy, pay vendors via $0 Free ACH with short-pay holds, and keep every store inside its own isolated database silo + per-tenant AES-256 KMS key."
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
    capability: "Monthly Price Per Location (Annual)",
    cashcall: "$149 Core · $219 Pro · $119 CPA",
    r365: "$450–$600+ / mo",
    marginedge: "$330–$380 / mo",
    xtrachef: "$299+ / mo (Toast only)",
    spreadsheets: "$0 + 15+ hrs/mo owner time",
    highlight: true
  },
  {
    capability: "Time to First Live Profit Insight",
    cashcall: "24–72 Hours (Zero Recipe Setup)",
    r365: "60–90 Days (ERP Onboarding)",
    marginedge: "2–4 Weeks",
    xtrachef: "2–4 Weeks",
    spreadsheets: "30–45 Days (CPA Lag)"
  },
  {
    capability: "6:00 AM Interactive WhatsApp Brief + Reply-1 Dispute",
    cashcall: "✓ Included (1-Tap Credit Email)",
    r365: "✗ Desktop Portal Only",
    marginedge: "✗ Email Alerts Only",
    xtrachef: "✗ No Interactive Dispute",
    spreadsheets: "✗ None"
  },
  {
    capability: "POS + Payroll + 2-Way QBO/Xero Sync Included",
    cashcall: "✓ Every Tier (POS-Agnostic)",
    r365: "Paid Add-On Modules",
    marginedge: "QBO Sync · Limited Payroll",
    xtrachef: "Locked to Toast POS",
    spreadsheets: "✗ Manual Entry"
  },
  {
    capability: "Deterministic ±$0.02 Math Gate & $/lb Normalization",
    cashcall: "✓ 0.0% False Auto-Post",
    r365: "Manual AP Review",
    marginedge: "24–48h Human Transcription",
    xtrachef: "Basic OCR",
    spreadsheets: "✗ Manual Typing"
  },
  {
    capability: "Automatic Fuel & Drop-Fee Isolation from Food CoGS",
    cashcall: "✓ Isolated Automatically",
    r365: "Manual GL Coding",
    marginedge: "✗ Mixed in Food %",
    xtrachef: "✗ Mixed in Food %",
    spreadsheets: "✗ Hidden in Totals"
  },
  {
    capability: "15-Min Mobile Key-Item Inventory CoGS (Mode B)",
    cashcall: "✓ Included (Pro & CPA)",
    r365: "Full-Shelf ERP Required",
    marginedge: "Full Count Setup",
    xtrachef: "Recipe-Heavy Setup",
    spreadsheets: "✗ Clipboard / Excel"
  },
  {
    capability: "Anonymous Regional Peer Benchmarks (k≥5 Stores)",
    cashcall: "✓ Included (Pro & CPA)",
    r365: "✗ None",
    marginedge: "✗ None",
    xtrachef: "✗ None",
    spreadsheets: "✗ None"
  },
  {
    capability: "$0 Free ACH Bill-Pay + Short-Pay Credit Hold",
    cashcall: "✓ Included (Dual-Control >$2.5K)",
    r365: "Paid AP Add-On",
    marginedge: "Bill Pay Add-On",
    xtrachef: "Basic AP",
    spreadsheets: "✗ Paper Checks / Manual"
  },
  {
    capability: "Built-In GPO Manufacturer CashBack (1%–3% Rebates)",
    cashcall: "✓ Dining Alliance Integrated",
    r365: "✗ Separate Contract",
    marginedge: "✗ None",
    xtrachef: "✗ None",
    spreadsheets: "✗ None"
  },
  {
    capability: "Dedicated Isolated DB Silo + Per-Tenant AES-256 KMS",
    cashcall: "✓ Every Subscriber",
    r365: "Shared Multi-Tenant DB",
    marginedge: "Shared Multi-Tenant DB",
    xtrachef: "Shared Multi-Tenant DB",
    spreadsheets: "Unencrypted Local Files"
  }
];

const FAQS = [
  {
    q: "How can CashCall deliver more features than Restaurant365 or MarginEdge at 60% less cost?",
    a: "Legacy ERPs carry heavy offshore manual data-entry teams and 24/7 legacy server infrastructure. CashCall runs modern multimodal Vision OCR gated by deterministic ±$0.02 math checks (<$0.04/invoice) and scale-to-zero isolated cloud databases (~$1.18/store/mo), passing those savings straight to operators."
  },
  {
    q: "Do I have to enter recipes or spend weeks setting up an ERP?",
    a: "No. CashCall works on Day 1 with zero recipe homework. Connect your POS and payroll, forward your invoices (or snap a photo at the back door), and wake up to your first 6:00 AM profit text and price-hike alerts within 24–72 hours."
  },
  {
    q: "Will my store managers or chefs see owner salaries or total bank profit?",
    a: "Never unless you allow it. Role-based permissions automatically hide salaried payroll from GMs and restrict Chefs to food cost, key-item counts, and vendor short-ship disputes."
  },
  {
    q: "Can I try the live product without creating an account or entering a card?",
    a: "Yes. Click 'Launch Instant Demo (No Login)' anywhere on this page to explore our live multi-store restaurant sandbox with exact P&L math, price-creep alerts, and invoice disputes right now."
  }
] as const;

function formatTime(sec: number): string {
  const total = Math.max(0, Math.min(Math.round(VIDEO_DURATION), Math.floor(sec)));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export function LandingPage30s({ tiers, infraCostMonthlyUsd }: LandingPage30sProps) {
  // Interactive Hero WhatsApp Dispute State
  const [disputeSent, setDisputeSent] = useState(false);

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
  const baseTier = tiers[0];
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
                Built by Restaurateurs Operating 35+ Locations · 60% Less Than Legacy ERPs
              </div>

              <h1 className="cc-v3-h1">
                Know Your Exact Restaurant Profit Every Morning at{" "}
                <span className="cc-v3-em">6:00 AM.</span>
              </h1>

              <p className="cc-v3-lead">
                The only restaurant financial command center that turns your POS, payroll, and
                broadliner invoices into an actionable 6:00 AM WhatsApp profit brief with 1-tap
                vendor dispute recovery, $0 ACH bill-pay, and 2-way QuickBooks sync—starting at{" "}
                <strong>$149/store/mo</strong>.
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
                  6:00 AM Daily Profit Briefing
                </span>
                <span className="cc-v3-mono-xs">WhatsApp · SMS · Mobile</span>
              </div>

              <div className="cc-v3-stage-grid">
                <div className="cc-v3-wa-card">
                  <div className="cc-v3-wa-head">
                    <div className="cc-v3-wa-avatar" aria-hidden="true">
                      ⚡
                    </div>
                    <div>
                      <strong>CashCall Morning Text</strong>
                      <small>6:00 AM · Yesterday&apos;s Close</small>
                    </div>
                  </div>

                  <div className="cc-v3-wa-metrics">
                    <div className="cc-v3-wa-total">
                      <span>You Made Yesterday</span>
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
                    <strong>Alert: Chicken Breast +11.4%</strong> on Invoice #8841 ($3.16 → $3.52/lb
                    · +$284/wk impact).
                  </div>

                  <button
                    type="button"
                    onClick={() => setDisputeSent((v) => !v)}
                    className={
                      disputeSent ? "cc-v3-dispute-btn cc-v3-dispute-sent" : "cc-v3-dispute-btn"
                    }
                  >
                    {disputeSent
                      ? "✓ Credit Dispute Sent to Rep (Owner CC'd)"
                      : 'Tap to Simulate Reply "1" → Dispute Hike'}
                  </button>
                </div>

                <div className="cc-v3-gauge-card">
                  <span className="cc-v3-gauge-label">LIVE PRIME COST</span>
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
                        strokeDasharray="165.3 301.6"
                      />
                    </svg>
                    <div className="cc-v3-gauge-center">
                      <strong>54.8%</strong>
                      <span>Healthy (&lt;60%)</span>
                    </div>
                  </div>
                  <div className="cc-v3-gauge-meta">
                    <div>
                      <span>Target Ceiling</span>
                      <strong>60.0%</strong>
                    </div>
                    <div className="cc-v3-txt-ok">
                      <span>Margin Cushion</span>
                      <strong>+5.2 pts</strong>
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
                        <span className="cc-v3-time-pill">Built Across 35+ Live Kitchens</span>
                        <h3>Stop Running Your Restaurant Blind for 30 Days.</h3>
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
              <h2>What CashCall Gives Restaurant Owners That No One Else Does</h2>
              <p>
                Enterprise-grade accounting precision, automated vendor recovery, and bank-level
                data isolation—engineered for 1–50 unit operators at a fraction of legacy ERP cost.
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
                  dollar of vendor overcharges or Dining Alliance GPO rebates.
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
                  desc: "Snap a quick phone photo on the loading dock or auto-forward vendor emails from Sysco, US Foods, Restaurant Depot, or Costco."
                },
                {
                  step: "STEP 02",
                  title: "Connect POS & Payroll",
                  desc: "Link Toast, Clover, Square, or Maghil plus ADP, Gusto, or QuickBooks Payroll in under 5 minutes. We backfill 60–90 days automatically."
                },
                {
                  step: "STEP 03",
                  title: "Get Your 6:00 AM Profit Text",
                  desc: "Wake up to yesterday's True Net Sales, Prime Cost %, and exact vendor price-hike alerts via WhatsApp or SMS—reply 1 to dispute."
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
                <h3>Invoice Price-Creep Radar &amp; Short-Pay Recovery</h3>
                <p>
                  Catches pack-size shrinkflation, hidden fuel surcharges, and line-item price jumps
                  across every broadliner—firing 1-tap vendor credit requests and holding AP payment
                  until the credit memo lands.
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-3">
                <span className="cc-v3-bento-tag">Command Center</span>
                <h3>Multi-Store Prime-Cost Command Center</h3>
                <p>
                  Compare 1 store or 35 locations side-by-side on your phone. Track True Net Sales
                  (stripped of 3PD commissions, tax &amp; tips), Mode B Key-Item CoGS, and Overtime
                  Burdened Labor reconciled to the exact cent.
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-2">
                <span className="cc-v3-bento-tag">Market Intel</span>
                <h3>Regional Price Benchmarks</h3>
                <p>
                  Know instantly whether a beef or oil jump is market-wide inflation or just your
                  rep creeping your margin (k≥5 anonymous peer groups).
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-2">
                <span className="cc-v3-bento-tag">Document Vault</span>
                <h3>Smart SHA-256 Vault + 2-Way QBO</h3>
                <p>
                  Searchable, duplicate-blocked invoice &amp; compliance archive that pushes
                  balanced double-entry sales JEs, bills, and vendor credits to QuickBooks &amp; Xero.
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-2 cc-v3-bento-em">
                <span className="cc-v3-bento-tag cc-v3-tag-solid">Bank-Grade Privacy</span>
                <h3>Isolated Per-Tenant Vault</h3>
                <p>
                  Your restaurant runs inside its own dedicated database silo encrypted with a
                  per-tenant AES-256 AWS KMS key (~${infraCostMonthlyUsd}/store/mo architecture) and
                  strict Owner / GM / Chef role permissions.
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
              <h2>Transparent Pricing That Pays for Itself in Week One</h2>
              <p>
                Every tier includes isolated database security, POS &amp; Payroll sync, 2-way
                QuickBooks/Xero sync, and 6:00 AM daily profit briefs.
              </p>
            </div>

            {/* Interactive Food-Spend Savings Calculator */}
            <div className="cc-v3-calc">
              <div className="cc-v3-calc-inputs">
                <span className="cc-v3-pill-sm">INTERACTIVE MARGIN &amp; ERP SAVINGS CALCULATOR</span>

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
                <small>EST. RECOVERABLE PROFIT (4.5% LEAK)</small>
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

            {/* Billing Interval Toggle */}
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
              {tiers.map((tier) => {
                const price = billing === "ANNUAL" ? tier.annualUsd : tier.monthlyUsd;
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
                        <span>/mo per location</span>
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
          </div>
        </section>

        {/* 9B. LAYMAN-FRIENDLY SECURITY & PRIVACY PROMISE ("YOUR NUMBERS STAY YOURS") */}
        <TrustVaultSection />

        {/* 10. OPERATOR FAQ & FINAL CONVERSION BANNER */}
        <section className="cc-v3-sec cc-v3-sec-tint">
          <div className="cc-v3-wrap cc-v3-narrow">
            <div className="cc-v3-sec-head">
              <h2>Questions Restaurant Owners &amp; CPAs Ask First</h2>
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
                Built Across 35+ Live Kitchens · Zero Setup Friction
              </span>
              <h2>Wake Up Tomorrow Knowing Your Exact Profit.</h2>
              <p>
                Explore the live multi-store demo right now with zero sign-up—or upload 5 recent
                vendor invoices for a free 90-Day Overcharge Audit.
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
            <strong>⚡ CashCall (cashcall.io)</strong> — Daily Prime-Cost Command Center for
            Independent &amp; Multi-Unit Restaurants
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
