"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";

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

const VIDEO_DURATION = 50;

const VIDEO_BEATS: readonly StoryBeat[] = [
  {
    id: "leak",
    label: "0:00 The Leak",
    startSec: 0,
    endSec: 10,
    timecode: "0:00–0:10",
    headline: "Silent Broadliner Hikes & 30-Day CPA Lag",
    caption:
      "Most restaurants lose 4–7% of profit quietly to vendor price hikes and overtime before a CPA P&L arrives.",
    visualShot:
      "Warm 5:55 AM prep counter. Crumpled Sysco/US Foods invoices and spreadsheet; red highlight pulses over chicken jumping $124.80 → $139.00 (+11.4%).",
    voiceover:
      "Most restaurant owners don't lose money in one big disaster—they bleed four to seven percent of profit quietly on vendor price hikes and overtime, and don't see it until their CPA emails a P&L thirty days too late."
  },
  {
    id: "sync",
    label: "0:10 Auto-Sync",
    startSec: 10,
    endSec: 25,
    timecode: "0:10–0:25",
    headline: "Snap Invoices + Connect POS & Payroll in Minutes",
    caption:
      "Forward Sysco, US Foods, Restaurant Depot & Costco invoices and sync Toast, Clover, Square, ADP & Gusto automatically.",
    visualShot:
      "Paper invoices dissolve into a quick mobile camera snap and forwarded email. POS, Payroll, and broadliner feeds snap into one clean CashCall ledger.",
    voiceover:
      "CashCall fixes that in minutes. Snap a photo or forward your Sysco, US Foods, Restaurant Depot, and Costco invoices—and connect your POS and payroll. CashCall reads every line item automatically, down to the ounce and pound."
  },
  {
    id: "alert",
    label: "0:25 6:00 AM Alert",
    startSec: 25,
    endSec: 40,
    timecode: "0:25–0:40",
    headline: "Wake Up to Your 6:00 AM Profit Text & 1-Tap Dispute",
    caption:
      "Daily WhatsApp/SMS brief shows true sales, prime cost & exact line-item spikes—Reply 1 to dispute on the spot.",
    visualShot:
      "Owner holding coffee at 6:00 AM checks phone: Sales $6,420 | Prime Cost 54.8% | Chicken Breast +11.4% (Inv #8841). Taps Reply 1 → dispute emailed.",
    voiceover:
      "Every morning at 6:00 AM—before prep even starts—you get one plain-English WhatsApp or text with yesterday's true sales, burdened labor, prime cost, and every vendor overcharge. Reply one to dispute a hike on the spot."
  },
  {
    id: "cta",
    label: "0:40 Try Free",
    startSec: 40,
    endSec: 50,
    timecode: "0:40–0:50",
    headline: "Built Across 35+ Live Kitchens — Launch Demo Now",
    caption:
      "Operator-built across 35+ restaurant locations. Test the live interactive sandbox with zero sign-up or start free.",
    visualShot:
      "Pull-back across a smiling morning prep crew into the live CashCall mobile command center and emerald CTA slate (cashcall.io/sandbox).",
    voiceover:
      "Built by restaurateurs operating over thirty-five locations. Try the live interactive demo right now with zero sign-up—or start your free fourteen-day trial at cashcall.io."
  }
];

const INTEGRATIONS = [
  { name: "Toast", category: "POS" },
  { name: "Clover", category: "POS" },
  { name: "Square", category: "POS" },
  { name: "Sysco", category: "Broadliner" },
  { name: "US Foods", category: "Broadliner" },
  { name: "Restaurant Depot", category: "Cash & Carry" },
  { name: "Costco", category: "Wholesale" },
  { name: "ADP", category: "Payroll" },
  { name: "Gusto", category: "Payroll" },
  { name: "QuickBooks", category: "Accounting" }
] as const;

const FAQS = [
  {
    q: "Do I have to build recipes or spend weeks setting up an ERP?",
    a: "No. CashCall delivers Day-1 value with zero recipe homework. Connect your POS and payroll, forward your invoices (or snap a photo at the back door), and wake up to your first 6:00 AM profit text and price-hike alerts within 24–72 hours."
  },
  {
    q: "How accurate is invoice reading on catch-weight meat and messy paper bills?",
    a: "Every single invoice runs through a strict ±$0.02 math check (quantity × unit price = line total, and line sum + tax + surcharges = invoice total) before it ever touches your profit numbers or QuickBooks. Anything uncertain routes to human verification first."
  },
  {
    q: "Will my store managers or chefs see owner salaries or total bank profit?",
    a: "Never unless you allow it. Role-based permissions automatically hide salaried payroll from GMs and limit Chefs to food cost, key-item counts, and vendor short-ship disputes."
  },
  {
    q: "Can I try the live product without creating an account or entering a card?",
    a: "Yes. Click 'Launch Instant Demo (No Login)' anywhere on this page to explore our live multi-store restaurant sandbox with exact P&L math, price-creep alerts, and invoice disputes right now."
  }
] as const;

function formatTime(sec: number): string {
  const s = Math.max(0, Math.min(VIDEO_DURATION, Math.floor(sec)));
  return `0:${s < 10 ? "0" : ""}${s}`;
}

export function LandingPage30s({ tiers, infraCostMonthlyUsd }: LandingPage30sProps) {
  // Interactive Hero WhatsApp Dispute State
  const [disputeSent, setDisputeSent] = useState(false);

  // Interactive 50s Explainer Video Player State
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showStoryboard, setShowStoryboard] = useState(false);

  // Interactive Savings Calculator & Billing Toggle
  const [monthlyFoodSpend, setMonthlyFoodSpend] = useState(32000);
  const [storeCount, setStoreCount] = useState(2);
  const [billing, setBilling] = useState<"ANNUAL" | "MONTHLY">("ANNUAL");

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentSec((prev) => {
        if (prev + 0.25 >= VIDEO_DURATION) {
          setIsPlaying(false);
          return VIDEO_DURATION;
        }
        return Number((prev + 0.25).toFixed(2));
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  const activeBeat = useMemo(() => {
    const found = VIDEO_BEATS.find((b) => currentSec >= b.startSec && currentSec < b.endSec);
    return found ?? VIDEO_BEATS[VIDEO_BEATS.length - 1]!;
  }, [currentSec]);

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
  const roiMultiple = Math.max(1, Math.round(monthlySavings / Math.max(1, softwareCost)));

  const handleTogglePlay = () => {
    if (currentSec >= VIDEO_DURATION) {
      setCurrentSec(0);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const handleJumpBeat = (sec: number) => {
    setCurrentSec(sec);
    setIsPlaying(true);
  };

  return (
    <div className="cc-v3">
      {/* 1. STICKY MINIMAL HEADER */}
      <header className="cc-v3-nav">
        <div className="cc-v3-wrap cc-v3-nav-inner">
          <Link href="/" className="cc-v3-brand">
            <span className="cc-v3-brand-icon" aria-hidden="true">
              ⚡
            </span>
            <span>CashCall</span>
            <span className="cc-v3-domain-chip">cashcall.io</span>
          </Link>

          <nav className="cc-v3-nav-links" aria-label="Main Navigation">
            <a href="#how-it-works">How It Works</a>
            <a href="#explainer-video" className="cc-v3-nav-video">
              ▶ Watch 50s Video
            </a>
            <a href="#pricing">Pricing</a>
            <Link href="/investors">Investors</Link>
          </nav>

          <div className="cc-v3-nav-actions">
            <Link href="/sandbox" className="cc-v3-link-ghost">
              Live Sandbox
            </Link>
            <Link href="/login" className="cc-v3-link-ghost cc-v3-hide-sm">
              Sign In
            </Link>
            <Link href="/audit-free" className="cc-v3-btn-primary cc-v3-btn-sm">
              Start Free →
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* 2. HERO SECTION (5-SECOND OPERATOR COMPREHENSION) */}
        <section className="cc-v3-hero">
          <div className="cc-v3-wrap cc-v3-hero-grid">
            <div className="cc-v3-hero-copy">
              <div className="cc-v3-eyebrow-pill">
                <span className="cc-v3-dot" aria-hidden="true" />
                Built by Restaurateurs Operating 35+ Locations
              </div>

              <h1 className="cc-v3-h1">
                Know Your Exact Restaurant Profit Every Morning at{" "}
                <span className="cc-v3-em">6:00 AM.</span>
              </h1>

              <p className="cc-v3-lead">
                CashCall tracks your POS sales, payroll, and vendor invoices automatically—catching
                hidden price hikes on food and paper before they drain your margin.
              </p>

              <div className="cc-v3-cta-row">
                <Link href="/sandbox" className="cc-v3-btn-primary">
                  Launch Instant Demo (No Login) →
                </Link>
                <Link href="/audit-free" className="cc-v3-btn-secondary">
                  Start 14-Day Free Trial
                </Link>
              </div>

              <div className="cc-v3-trust-row">
                <span>✓ Live in 10 minutes</span>
                <span>✓ No recipe homework</span>
                <span>✓ POS &amp; Payroll sync included</span>
                <a href="#explainer-video" className="cc-v3-trust-video">
                  ▶ Watch 50s explainer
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
                {/* WhatsApp Briefing Card */}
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
                    <div>
                      <span>True Net Sales</span>
                      <strong>$6,420.00</strong>
                    </div>
                    <div>
                      <span>Food Cost (7-Day)</span>
                      <strong className="cc-v3-txt-ok">26.4%</strong>
                    </div>
                    <div>
                      <span>Burdened Labor</span>
                      <strong className="cc-v3-txt-ok">28.4%</strong>
                    </div>
                    <div className="cc-v3-wa-total">
                      <span>Prime Cost</span>
                      <strong className="cc-v3-txt-ok">54.8%</strong>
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

                {/* Live Prime-Cost Radial Gauge */}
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

        {/* 3. 50-SECOND EXPLAINER VIDEO SHOWCASE + SCRIPT/STORYBOARD */}
        <section id="explainer-video" className="cc-v3-sec cc-v3-sec-tint">
          <div className="cc-v3-wrap cc-v3-narrow">
            <div className="cc-v3-sec-head">
              <span className="cc-v3-pill-sm">▶ 50-SECOND PRODUCT WALKTHROUGH</span>
              <h2>See How CashCall Protects Your Margin in 50 Seconds</h2>
              <p>
                Watch how stacked paper invoices and disconnected POS/payroll turn into one crisp
                6:00 AM profit text before kitchen prep starts.
              </p>
            </div>

            <div className="cc-v3-player">
              {/* 16:9 Stage with real generated 6:00 AM morning kitchen thumbnail */}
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
                    <span className="cc-v3-dur-pill">
                      {formatTime(currentSec)} / 0:50
                    </span>
                  </div>

                  {/* Center Interactive Scene Canvas */}
                  <div className="cc-v3-player-center">
                    {!isPlaying && currentSec === 0 ? (
                      <div className="cc-v3-poster-cta">
                        <div className="cc-v3-poster-card">
                          <span className="cc-v3-poster-tag">6:00 AM · LIVE MARGIN BRIEF</span>
                          <strong>Sales: $6,420 · Prime Cost: 54.8%</strong>
                          <span className="cc-v3-poster-alert">
                            ⚠ Sysco Chicken Breast +11.4% (Inv #8841)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleTogglePlay}
                          className="cc-v3-play-hero-btn"
                          aria-label="Play 50-second CashCall walkthrough"
                        >
                          ▶ Play 50s Walkthrough (0:50)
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
                            <small>True Sales</small>
                            <strong>$6,420</strong>
                          </div>
                          <div>
                            <small>Prime Cost</small>
                            <strong className="cc-v3-txt-ok">54.8%</strong>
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

                  {/* Live Closed Captions */}
                  {showCaptions && (
                    <div className="cc-v3-captions">{activeBeat.caption}</div>
                  )}
                </div>
              </div>

              {/* Player Scrubber + Chapter Markers + Transcript Toggle */}
              <div className="cc-v3-player-bar">
                <div
                  role="slider"
                  aria-label="Explainer video timeline"
                  aria-valuemin={0}
                  aria-valuemax={VIDEO_DURATION}
                  aria-valuenow={Math.floor(currentSec)}
                  tabIndex={0}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    setCurrentSec(Math.round(pct * VIDEO_DURATION));
                  }}
                  className="cc-v3-scrubber"
                >
                  <div
                    className="cc-v3-scrubber-fill"
                    style={{ width: `${(currentSec / VIDEO_DURATION) * 100}%` }}
                  />
                </div>

                <div className="cc-v3-controls-row">
                  <div className="cc-v3-ctrl-group">
                    <button type="button" onClick={handleTogglePlay} className="cc-v3-ctrl-play">
                      {isPlaying ? "❚❚ Pause" : currentSec >= VIDEO_DURATION ? "↻ Replay" : "▶ Play"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentSec(0);
                        setIsPlaying(false);
                      }}
                      className="cc-v3-ctrl-btn"
                    >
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
                        onClick={() => handleJumpBeat(beat.startSec)}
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
                    {showStoryboard ? "Hide 50s Script" : "Read 50s Script & Shot List"}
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
              CONNECTS WITH THE POS, VENDORS, PAYROLL &amp; ACCOUNTING TOOLS YOU ALREADY USE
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

        {/* 5. THE PROBLEM VS. CASHCALL (3-CARD CONTRAST) */}
        <section className="cc-v3-sec">
          <div className="cc-v3-wrap">
            <div className="cc-v3-sec-head">
              <h2>Why 3–5% Restaurant Margins Quietly Disappear</h2>
              <p>You work 70 hours a week—your numbers shouldn&apos;t arrive a month late.</p>
            </div>

            <div className="cc-v3-three-col">
              {[
                {
                  painTitle: "Silent Vendor Price Creep",
                  painDesc:
                    "Broadliners swap pack sizes or bump chicken, oil, and paper 8–15% mid-month without a word.",
                  fixTitle: "Instant Line-Item Alerts",
                  fixDesc:
                    "CashCall normalizes every invoice to $/lb and flags spikes over 3% at 6:00 AM so you dispute immediately."
                },
                {
                  painTitle: "Labor & Sales Disconnect",
                  painDesc:
                    "DoorDash and UberEats fees inflate POS sales while Friday overtime quietly wrecks labor targets.",
                  fixTitle: "True Net Sales + Burdened Labor",
                  fixDesc:
                    "Strips 3PD commissions, sales tax, and tips automatically—showing true daily prime cost in one view."
                },
                {
                  painTitle: "30-Day-Late CPA P&Ls",
                  painDesc:
                    "Learning last month lost money on the 20th of next month is an autopsy, not control.",
                  fixTitle: "Daily 6:00 AM Steering Wheel",
                  fixDesc:
                    "Wake up every morning to yesterday's exact profit picture—before the prep crew clocks in."
                }
              ].map((item) => (
                <div key={item.painTitle} className="cc-v3-contrast-card">
                  <div>
                    <span className="cc-v3-badge-warn">⚠ The Old Way</span>
                    <h3>{item.painTitle}</h3>
                    <p>{item.painDesc}</p>
                  </div>
                  <div className="cc-v3-fix-box">
                    <span className="cc-v3-badge-ok">✓ With CashCall</span>
                    <strong>{item.fixTitle}</strong>
                    <p>{item.fixDesc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. HOW IT WORKS IN 3 STEPS */}
        <section id="how-it-works" className="cc-v3-sec cc-v3-sec-tint">
          <div className="cc-v3-wrap">
            <div className="cc-v3-sec-head">
              <h2>Up and Running in 3 Simple Steps</h2>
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
                  desc: "Link Toast, Clover, or Square plus ADP, Gusto, or QuickBooks Payroll in under 5 minutes. We backfill 60–90 days automatically."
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

        {/* 7. CORE FEATURES BENTO GRID */}
        <section className="cc-v3-sec">
          <div className="cc-v3-wrap">
            <div className="cc-v3-sec-head">
              <h2>Everything You Need to Protect Every Store&apos;s Bottom Line</h2>
            </div>

            <div className="cc-v3-bento">
              <div className="cc-v3-bento-card cc-v3-span-3">
                <span className="cc-v3-bento-tag cc-v3-tag-amber">Price Radar</span>
                <h3>Invoice Price-Creep Radar</h3>
                <p>
                  Catches pack-size shrinkflation, hidden fuel surcharges, and line-item price jumps
                  across every broadliner—and fires 1-tap vendor credit requests with cropped proof.
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-3">
                <span className="cc-v3-bento-tag">Command Center</span>
                <h3>Live Prime-Cost Command Center</h3>
                <p>
                  Compare 1 store or 35 locations side-by-side on your phone. Track True Net Sales,
                  Mode B Key-Item Food Cost, and Overtime Burdened Labor reconciled to the exact cent.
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
                <h3>Smart SHA-256 Document Vault</h3>
                <p>
                  Searchable, duplicate-blocked invoice &amp; compliance archive that prevents
                  double-counted bills and syncs cleanly two-way with QuickBooks Online and Xero.
                </p>
              </div>

              <div className="cc-v3-bento-card cc-v3-span-2 cc-v3-bento-em">
                <span className="cc-v3-bento-tag cc-v3-tag-solid">Bank-Grade Privacy</span>
                <h3>Isolated Per-Tenant Vault</h3>
                <p>
                  Your restaurant runs in its own dedicated database silo encrypted with a
                  per-tenant AES-256 AWS KMS key (~${infraCostMonthlyUsd}/store/mo architecture) and
                  strict Owner / GM / Chef permissions.
                </p>
                <Link href="/security" className="cc-v3-inline-link">
                  Inspect Security Architecture →
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 8. INTERACTIVE SAVINGS CALCULATOR + SIMPLE PRICING */}
        <section id="pricing" className="cc-v3-sec cc-v3-sec-tint">
          <div className="cc-v3-wrap">
            <div className="cc-v3-sec-head">
              <h2>Simple Pricing That Pays for Itself in Week One</h2>
              <p>
                Every tier includes POS sync, Payroll sync, QuickBooks/Xero sync, and 6:00 AM
                morning briefs—never paywalled.
              </p>
            </div>

            {/* Interactive Food-Spend Savings Calculator */}
            <div className="cc-v3-calc">
              <div className="cc-v3-calc-inputs">
                <span className="cc-v3-pill-sm">INTERACTIVE MARGIN RECOVERY CALCULATOR</span>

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
                  That&apos;s <strong>${annualSavings.toLocaleString()}/year</strong> back in your
                  margin—roughly <strong>{roiMultiple}×</strong> your Core plan cost.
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
                Annual (Save ~12% + $0 Onboarding)
              </button>
              <button
                type="button"
                onClick={() => setBilling("MONTHLY")}
                className={billing === "MONTHLY" ? "cc-v3-tog-active" : ""}
              >
                Month-to-Month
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
                      href="/audit-free"
                      className={
                        tier.popular
                          ? "cc-v3-btn-primary cc-v3-btn-full"
                          : "cc-v3-btn-secondary cc-v3-btn-full"
                      }
                    >
                      Start 14-Day Free Trial →
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 9. OPERATOR FAQ & FINAL CONVERSION BANNER */}
        <section className="cc-v3-sec">
          <div className="cc-v3-wrap cc-v3-narrow">
            <div className="cc-v3-sec-head">
              <h2>Questions Restaurant Owners Ask First</h2>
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
                <Link href="/audit-free" className="cc-v3-btn-dark-outline">
                  Start 14-Day Free Trial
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
