/**
 * CashCall v2.0 — Static Sample Preview Fixtures (Dual-Vertical)
 *
 * Strictly labeled as static sample fixtures — opens no database connection,
 * performs zero client-side money math, and sends zero messages. All live
 * authenticated tenant figures come pre-formatted from the CashCall server.
 */

export interface SampleRestaurantPreview {
  readonly isSampleFixture: true;
  readonly vertical: "RESTAURANT";
  readonly locationName: string;
  readonly businessDate: string;
  readonly syncLabel: string;
  readonly netSalesFormatted: string;
  readonly foodCost7dFormatted: string;
  readonly foodTargetFormatted: string;
  readonly laborCostFormatted: string;
  readonly laborTargetFormatted: string;
  readonly primeCostFormatted: string;
  readonly alerts: readonly {
    readonly id: string;
    readonly category: "PACK_SIZE_SHRINK" | "LABOR_OVERTIME_DRIFT";
    readonly title: string;
    readonly detail: string;
    readonly impactFormatted: string;
    readonly severity: "CRITICAL" | "WARN";
  }[];
}

export interface SampleHotelPreview {
  readonly isSampleFixture: true;
  readonly vertical: "HOTEL";
  readonly propertyName: string;
  readonly franchiseLabel: string;
  readonly businessDate: string;
  readonly syncLabel: string;
  readonly occupiedRoomsLabel: string;
  readonly occupancyFormatted: string;
  readonly adrFormatted: string;
  readonly revparFormatted: string;
  readonly cporFormatted: string;
  readonly netRevparOperatingFormatted: string;
  readonly netRevparPostOtaFormatted: string;
  readonly alerts: readonly {
    readonly id: string;
    readonly category: "UNCHARGED_VCC" | "UTILITY_PER_OCC_ROOM_SPIKE" | "HOUSEKEEPING_MIN_PER_ROOM";
    readonly title: string;
    readonly detail: string;
    readonly impactFormatted: string;
    readonly severity: "CRITICAL" | "WARN";
  }[];
}

export const SAMPLE_RESTAURANT_PREVIEW: SampleRestaurantPreview = {
  isSampleFixture: true,
  vertical: "RESTAURANT",
  locationName: "Sample Bistro — Main St (Fixture)",
  businessDate: "2026-11-20",
  syncLabel: "Sample fixture · Sign in for live POS sync",
  netSalesFormatted: "$10,038.00",
  foodCost7dFormatted: "27.4%",
  foodTargetFormatted: "≤ 28.0%",
  laborCostFormatted: "29.1%",
  laborTargetFormatted: "≤ 29.0%",
  primeCostFormatted: "56.5%",
  alerts: [
    {
      id: "sample-rest-1",
      category: "PACK_SIZE_SHRINK",
      title: "Chicken Breast Case Shrunk 40lb → 36lb",
      detail: "Same $120.00 case price · Effective unit cost +11.11% ($3.33/lb vs $3.00/lb baseline)",
      impactFormatted: "+$266.40/wk",
      severity: "CRITICAL"
    },
    {
      id: "sample-rest-2",
      category: "LABOR_OVERTIME_DRIFT",
      title: "Friday Dinner Overtime Drift (+3.2 hrs)",
      detail: "2 BOH line cooks exceeded 40.0 hrs/wk threshold",
      impactFormatted: "+$96.00 prem",
      severity: "WARN"
    }
  ]
};

export const SAMPLE_HOTEL_PREVIEW: SampleHotelPreview = {
  isSampleFixture: true,
  vertical: "HOTEL",
  propertyName: "Sample Roadside Inn — 80 Keys (Fixture)",
  franchiseLabel: "Independent Limited-Service",
  businessDate: "2026-11-20",
  syncLabel: "Sample fixture · Sign in for live PMS night audit",
  occupiedRoomsLabel: "64 / 78 avail (2 OOO)",
  occupancyFormatted: "82.05%",
  adrFormatted: "$118.50",
  revparFormatted: "$97.23",
  cporFormatted: "$29.40",
  netRevparOperatingFormatted: "$73.11",
  netRevparPostOtaFormatted: "$61.85",
  alerts: [
    {
      id: "sample-hotel-1",
      category: "UNCHARGED_VCC",
      title: "Expedia Virtual Card Uncharged (Res #EXP-90412)",
      detail: "Guest checked out; $412.80 VCC authorization never settled in PMS folio",
      impactFormatted: "$412.80 at risk",
      severity: "CRITICAL"
    },
    {
      id: "sample-hotel-2",
      category: "UTILITY_PER_OCC_ROOM_SPIKE",
      title: "Water & Sewer $/Occ Room +28.4%",
      detail: "$5.92/occ room vs $4.61 30-day accrued baseline — inspect running toilets/boiler",
      impactFormatted: "+$83.84/day",
      severity: "WARN"
    }
  ]
};

export const SAMPLE_HOUSEKEEPING_DAYS = [
  {
    businessDate: "2026-11-20",
    checkoutsCount: 34,
    stayoversCount: 30,
    workedMinutes: 1580,
    overtimeMinutes: 95,
    burdenedLaborFormatted: "$692.40",
    minutesPerCheckoutEqFormatted: "36.7 min",
    alertThresholdMin: 35,
    isOverThreshold: true
  },
  {
    businessDate: "2026-11-19",
    checkoutsCount: 28,
    stayoversCount: 32,
    workedMinutes: 1210,
    overtimeMinutes: 0,
    burdenedLaborFormatted: "$518.20",
    minutesPerCheckoutEqFormatted: "30.8 min",
    alertThresholdMin: 35,
    isOverThreshold: false
  },
  {
    businessDate: "2026-11-18",
    checkoutsCount: 31,
    stayoversCount: 26,
    workedMinutes: 1260,
    overtimeMinutes: 0,
    burdenedLaborFormatted: "$539.60",
    minutesPerCheckoutEqFormatted: "31.5 min",
    alertThresholdMin: 35,
    isOverThreshold: false
  }
] as const;

export const SAMPLE_RESTAURANT_LABOR_DAYS = [
  {
    key: "fri",
    short: "F",
    label: "Fri Nov 20 (Sample)",
    pctFormatted: "29.1%",
    overTarget: true,
    totalFormatted: "$2,923.87",
    burdenTaxFormatted: "$359.07",
    otLabel: "3.2h OT",
    shifts: [
      { name: "Prep (06:00–11:00)", hrs: "24.0h reg · 0 OT", cost: "$465.12" },
      { name: "Lunch (11:00–16:00)", hrs: "56.0h reg · 0 OT", cost: "$1,021.44" },
      { name: "Dinner (16:00–23:30)", hrs: "74.0h reg + 3.2h OT ⚠", cost: "$1,437.31" }
    ]
  },
  {
    key: "thu",
    short: "T",
    label: "Thu Nov 19 (Sample)",
    pctFormatted: "28.1%",
    overTarget: false,
    totalFormatted: "$2,442.10",
    burdenTaxFormatted: "$299.91",
    otLabel: "On Target",
    shifts: [
      { name: "Prep (06:00–11:00)", hrs: "22.0h reg · 0 OT", cost: "$426.36" },
      { name: "Lunch (11:00–16:00)", hrs: "50.0h reg · 0 OT", cost: "$912.00" },
      { name: "Dinner (16:00–23:00)", hrs: "60.0h reg · 0 OT", cost: "$1,103.74" }
    ]
  },
  {
    key: "wed",
    short: "W",
    label: "Wed Nov 18 (Sample)",
    pctFormatted: "28.4%",
    overTarget: false,
    totalFormatted: "$2,285.90",
    burdenTaxFormatted: "$280.72",
    otLabel: "On Target",
    shifts: [
      { name: "Prep (06:00–11:00)", hrs: "20.0h reg · 0 OT", cost: "$392.00" },
      { name: "Lunch (11:00–16:00)", hrs: "46.0h reg · 0 OT", cost: "$839.04" },
      { name: "Dinner (16:00–22:30)", hrs: "56.0h reg · 0 OT", cost: "$1,054.86" }
    ]
  }
] as const;
