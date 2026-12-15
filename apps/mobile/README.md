# CashCall Mobile (`@cashcall/mobile` v2.0.0 — Expo SDK 52+)

Native Android (API 26–35, `.aab`) & iOS companion app for **Restaurants + Hotels & Motels (20–150 keys)** — engineered around the *Friday 6:00 PM Walk-In Cooler & Front-Desk Test*, CameraX + ML Kit offline scanning, hardware keystore/biometrics, and `>= 600dp` tablet split master-detail layouts.

> **Workspace Isolation Note:** Intentionally excluded from root npm `workspaces` in `../../package.json` (and isolated in `metro.config.js`) so Vercel's Next.js 15 / React 19 web deploy never conflicts with React 18 / React Native `0.76.9`.

## Quick Start & Production `.aab` Builds
```bash
cd apps/mobile
npm install
npx expo start
```
- **Test in Expo Go immediately (no SQLCipher needed):** `EXPO_USE_SQLCIPHER=false npx expo start` and scan the QR code with Expo Go.
- **Build Google Play Store Android App Bundle (`.aab`, API 26–35, CameraX + ML Kit, SQLCipher):**
  ```bash
  cd apps/mobile
  npx eas-cli login
  npm run build:android-aab
  ```
- **Build standalone sideload preview `.apk`:**
  ```bash
  cd apps/mobile
  npm run build:android-apk
  ```
- **GitHub Actions CI template (no local JDK/Android Studio required):** Copy `apps/mobile/ci/android-apk.workflow.yml` into `.github/workflows/android-release.yml` to build downloadable `.aab` or `.apk` artifacts directly in GitHub Actions.

## Features Wired to `https://cashcall.io`
- **Auth, Hardware Keystore & Biometric Lock (`app/login.tsx`, `src/auth/AuthContext.tsx`):** `POST /api/auth/login` (`x-cc-client: mobile`) with scrypt password + 6-digit TOTP authenticator step-up, HMAC-signed `Bearer` session stored in Android Keystore / iOS Keychain (`expo-secure-store`), OS biometric unlock (`expo-local-authentication`), and `POST /api/auth/logout` server revocation.
- **Dual-Vertical Command Center (`app/(tabs)/index.tsx`, `src/layout/responsive.ts`):** Pull-to-refresh live `GET /api/dashboard/summary` for Restaurants (True Net Sales, 7D Food %, Labor %, Prime Cost %) and Hotels & Motels (Occupancy %, ADR, RevPAR, CPOR, Net RevPAR), plus `>= 600dp` tablet split-pane layouts and static Guest Sandbox (`app/sandbox.tsx`).
- **CameraX + ML Kit Offline Scanner (`app/(tabs)/scan.tsx`, `plugins/withCameraXAndMlKit.js`, `src/offline/db.ts`):** Multi-page batch capture (up to 12 pages) for restaurant broadliner invoices, hotel night-audit sheets, and utility bills, SHA-256 local deduplication, SQLCipher-ready SQLite persistence, and automatic `NetInfo` reconnect upload.
- **Costs, Labor & FinTech Hooks (`app/(tabs)/costs.tsx`, `labor.tsx`, `fintech.tsx`):** Vendor price-creep alerts, kitchen & housekeeping labor drill-downs, and Roadmap FinTech Hooks console (zero money movement, credit, or third-party data sharing).
- **Verified Deep Links (`src/navigation/deep-links.ts`):** Strict host/path allowlist rejecting traversal/hostile URLs and routing 6:00 AM SMS/WhatsApp deep links into exact vertical/location views.

## Before Play Store / App Store Submission
1. **Android App Links (`/.well-known/assetlinks.json`):** Run `npx eas-cli credentials --platform android` (or copy the **App signing key certificate SHA-256** from Google Play Console → *App Integrity*) and set `ANDROID_SHA256_CERT_FINGERPRINTS` in Vercel Project Environment Variables (`cashcall-v2.1`). Comma-separate Play App Signing + Upload key fingerprints if testing both.
2. **iOS Universal Links (`/.well-known/apple-app-site-association`):** Set `APPLE_TEAM_ID` (your 10-character Apple Developer Team ID) in Vercel Project Environment Variables (`cashcall-v2.1`).
3. Verify both live endpoints return `X-CashCall-AppLinks-Status: configured` and `X-CashCall-UniversalLinks-Status: configured` after redeploying. Never commit `.env` secrets or keystores.
