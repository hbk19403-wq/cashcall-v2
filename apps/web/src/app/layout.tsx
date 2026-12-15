import React from "react";
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { AppShell } from "../components/AppShell";
import "./globals.css";

const SITE_URL = "https://cashcall.io";
const SITE_TITLE =
  "CashCall — 6:00 AM Hospitality Margin Command Center for Restaurants, Hotels & Motels";
const SITE_DESCRIPTION =
  "Two-vertical financial command center for independent restaurants and hotels & motels (20–150 keys). Daily 6:00 AM SMS/WhatsApp digests, Prime Cost, Occupancy, ADR, RevPAR, CPOR, Net RevPAR, OTA & 3PD payout reconciliation, and lender-ready P&Ls—starting at $149/mo.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: "CashCall",
  title: {
    default: SITE_TITLE,
    template: "%s | CashCall"
  },
  description: SITE_DESCRIPTION,
  manifest: "/manifest.json",
  alternates: {
    canonical: SITE_URL
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/cashcall-logo.png", type: "image/png", sizes: "256x256" }
    ],
    shortcut: "/favicon.ico",
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }]
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "CashCall (cashcall.io)",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    locale: "en_US",
    images: [
      {
        url: `${SITE_URL}/og-cashcall.jpg`,
        secureUrl: `${SITE_URL}/og-cashcall.jpg`,
        width: 1200,
        height: 630,
        type: "image/jpeg",
        alt: "CashCall — 6:00 AM Hospitality Margin Command Center for Restaurants, Hotels & Motels"
      }
    ]
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [`${SITE_URL}/og-cashcall.jpg`]
  }
};

export const viewport: Viewport = {
  themeColor: "#059669",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover"
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading x-nonce forces per-request SSR nonce stamping on all Next.js hydration scripts (AUD-007).
  // x-cc-user-id is stripped on ingress by middleware and stamped ONLY after verifying the signed session.
  const hdrs = await headers();
  const nonce = hdrs.get("x-nonce") ?? undefined;
  const isAuthenticated = Boolean(hdrs.get("x-cc-user-id"));

  return (
    <html lang="en" data-csp-nonce={nonce ? "active" : "none"}>
      <body>
        <AppShell isAuthenticated={isAuthenticated}>{children}</AppShell>
      </body>
    </html>
  );
}
