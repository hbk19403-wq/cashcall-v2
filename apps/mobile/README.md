# CashCall Mobile (`@cashcall/mobile` — Expo SDK 52+)

Native iOS & Android companion app implementing **CC-ARCH-MOB-001 (`v1.0-PROD`)** — engineered around the *Friday 6:00 PM Walk-In Cooler Test*.

> **Workspace Isolation Note:** Intentionally excluded from root npm `workspaces` in `../../package.json` so Vercel's Next.js 15 (React 19) web deploy stays lean and avoids React 18 / React Native peer conflicts. Install & run directly inside `apps/mobile`.

## Quick Start
```bash
cd apps/mobile
npm install
npx expo start
```

## Before App Store / Play Store Submission
1. Set `APPLE_TEAM_ID` in Vercel Environment Variables (or replace `TEAMIDPLACEHOLDER` in `apps/web/src/app/.well-known/apple-app-site-association/route.ts`) with your 10-character Apple Developer Team ID.
2. Replace the placeholder SHA-256 fingerprint in `apps/web/public/.well-known/assetlinks.json` with your Google Play App Signing certificate fingerprint.
3. Add `react-native-vision-camera` & `react-native-ssl-public-key-pinning` in an EAS custom dev build (`eas build --profile preview`).
4. Never commit `.env` secrets or bundle `@supabase/supabase-js` (all auth uses CashCall's signed HTTPS API + `expo-secure-store`).

## Included Modules
- `app/(tabs)/_layout.tsx` — 5-slot thumb-zone tab bar (`Today`, `Costs`, elevated `Scan` FAB, `Labor`, `FinTech`) with `>=48×48pt` touch targets
- `app/(tabs)/index.tsx` — Today Home Command (`+$1,847 / 18.4%` hero card, store pill, alerts)
- `app/(tabs)/costs.tsx`, `scan.tsx`, `labor.tsx`, `fintech.tsx` — Starter screens aligned with `CC-ARCH-MOB-001`
- `app/sandbox.tsx` — Guest `Good Day ✅` / `Bad Day 🔴` toggle
- `src/api/mobile-dto.ts` — Shared Zod schemas (integer cents, zero floating-point money)
- `src/offline/scan-queue.ts` — SQLCipher offline invoice queue + SHA-256 dedup + `±20%` jitter exponential backoff
- `src/security/biometric-gate.ts` — iOS Keychain / Android Keystore session adapter + FaceID/TouchID step-up gate
