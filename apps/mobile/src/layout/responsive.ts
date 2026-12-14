/**
 * CashCall v2.0 — Responsive Phone & Tablet Breakpoint Engine
 *
 * Pure TypeScript (zero React Native runtime imports) enforcing the Phase 8
 * specification:
 *   - Phones (< 600dp): single-column stacked thumb-zone layout
 *   - Tablets & foldables (>= 600dp): two-pane split master-detail layout for
 *     hotel front desks, back-office counters, and multi-unit directors.
 */

export const TABLET_MIN_WIDTH_DP = 600;
export const WIDE_TABLET_MIN_WIDTH_DP = 960;

export interface ResponsiveLayoutMetrics {
  readonly widthDp: number;
  readonly heightDp: number;
  readonly mode: "phone" | "tablet";
  readonly isTablet: boolean;
  readonly isWideTablet: boolean;
  readonly isLandscape: boolean;
  readonly kpiColumns: 2 | 3;
  readonly masterWidthPct: number;
  readonly detailWidthPct: number;
  readonly contentPadding: number;
  readonly maxContentWidth: number;
}

export function computeResponsiveLayout(
  widthDp: number,
  heightDp: number
): ResponsiveLayoutMetrics {
  const safeW = Number.isFinite(widthDp) && widthDp > 0 ? widthDp : 390;
  const safeH = Number.isFinite(heightDp) && heightDp > 0 ? heightDp : 844;
  const isTablet = safeW >= TABLET_MIN_WIDTH_DP;
  const isWideTablet = safeW >= WIDE_TABLET_MIN_WIDTH_DP;
  const isLandscape = safeW > safeH;

  if (!isTablet) {
    return {
      widthDp: safeW,
      heightDp: safeH,
      mode: "phone",
      isTablet: false,
      isWideTablet: false,
      isLandscape,
      kpiColumns: 2,
      masterWidthPct: 100,
      detailWidthPct: 100,
      contentPadding: 16,
      maxContentWidth: safeW
    };
  }

  return {
    widthDp: safeW,
    heightDp: safeH,
    mode: "tablet",
    isTablet: true,
    isWideTablet,
    isLandscape,
    kpiColumns: 3,
    masterWidthPct: isWideTablet ? 34 : 38,
    detailWidthPct: isWideTablet ? 66 : 62,
    contentPadding: isWideTablet ? 24 : 20,
    maxContentWidth: 1360
  };
}
