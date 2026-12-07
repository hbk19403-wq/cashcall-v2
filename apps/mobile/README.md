# CashCall Mobile (`@cashcall/mobile` — Expo SDK 52+)

Native Android & iOS companion app implementing **CC-ARCH-MOB-001 (`v1.0-PROD`)** — engineered around the *Friday 6:00 PM Walk-In Cooler Test*.

> **Workspace Isolation Note:** Intentionally excluded from root npm `workspaces` in `../../package.json` (and isolated in `metro.config.js`) so Vercel's Next.js 15 / React 19 web deploy never conflicts with React 18 / React Native `0.76.9`.

## Quick Start (Android / iOS)
```bash
cd apps/mobile
npm install
npx expo start
```
- **Test in Expo Go immediately (no SQLCipher needed):** `EXPO_USE_SQLCIPHER=false npx expo start` and scan the QR code with Expo Go on Android.
- **Build standalone sideload Android `.apk` (includes SQLCipher encryption):**
  ```bash
  cd apps/mobile
  npm run build:android-apk
  ```
- **Backup GitHub Actions template:** Copy `apps/mobile/ci/android-apk.workflow.yml` into `.github/workflows/android-apk.yml` in GitHub to build a downloadable `.apk` artifact without local Android Studio or Expo EAS.

## Features Wired to `https://cashcall.io`
- **Auth & Hardware Keystore (`app/login.tsx`, `src/auth/AuthContext.tsx`):** `POST /api/auth/login` (`x-cc-client: mobile`) with scrypt password + 6-digit TOTP authenticator step-up, HMAC-signed `Bearer` session stored in Android Keystore / iOS Keychain (`expo-secure-store`), and `POST /api/auth/logout` server revocation.
- **Today Home Command (`app/(tabs)/index.tsx`):** Pull-to-refresh live `GET /api/dashboard/summary` (multi-store switcher, isolated Neon tenant silo badge, Chef/GM RBAC redaction) plus instant Guest Demo & `Good Day ✅ / Bad Day 🔴` modal (`app/sandbox.tsx`).
- **Live Camera & Offline Queue (`app/(tabs)/scan.tsx`, `src/offline/db.ts`):** `expo-camera` viewfinder with torch toggle, invoice alignment frame, multi-page batch capture (up to 12 pages), gallery import (`expo-image-picker`), SHA-256 local deduplication, SQLCipher-ready SQLite persistence, automatic `NetInfo` reconnect sync, and live `POST /api/invoices/ingest` pipeline check.
- **Food & Vendor Costs (`app/(tabs)/costs.tsx`):** Category filter pills (`Protein`, `Produce`, `Dairy`, `Dry Goods`), budget progress bars, cross-vendor spike tracker, and 1-tap `POST /api/price-guard/dispute` credit memo drafts.
- **Labor Pulse (`app/(tabs)/labor.tsx`):** Interactive 7-day touch bar chart (`M–S`) vs. `29.0%` target line with `Prep / Lunch / Dinner` shift & `1.14×` employer tax burden breakdown.
- **FinTech, GPO & Vault (`app/(tabs)/fintech.tsx`):** `$0 Free ACH` vs `Virtual Card` toggle, Android Strong Biometrics / Face ID step-up (`expo-local-authentication`), live `POST /api/ap/pay` submission, and biometric-locked Zero-Knowledge Document Vault preview.

## Before Play Store / App Store Submission
1. Set `APPLE_TEAM_ID` in Vercel Environment Variables (or replace `TEAMIDPLACEHOLDER` in `apps/web/src/app/.well-known/apple-app-site-association/route.ts`) with your 10-character Apple Developer Team ID.
2. Replace the placeholder SHA-256 fingerprint in `apps/web/public/.well-known/assetlinks.json` with your EAS / Google Play App Signing SHA-256 certificate fingerprint (run `eas credentials --platform android` to copy it).
3. Never commit `.env` secrets or bundle `@supabase/supabase-js`.
