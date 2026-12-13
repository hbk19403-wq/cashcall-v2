/**
 * CashCall v2.0 — Phase 5 IANA Timezone, DST & Business-Date Digest Scheduler.
 *
 * Engineering Rules enforced:
 *   - NEVER buckets by UTC (`Date.now() - 86_400_000` is forbidden because it breaks
 *     across US timezones and 23h/25h Daylight Saving Time transitions).
 *   - Uses native `Intl.DateTimeFormat` against each location's IANA timezone +
 *     restaurant business-day cutoff (default 04:00 local) or hotel PMS night-audit
 *     local time (default 03:00 local).
 *   - Correctly handles DST Spring-Forward (23-hour days, skipped local hours) and
 *     DST Fall-Back (25-hour days, repeated local hours).
 */

export interface LocalDateTimeParts {
  readonly timeZone: string;
  readonly year: number;
  readonly month: number; // 1..12
  readonly day: number; // 1..31
  readonly hour: number; // 0..23
  readonly minute: number; // 0..59
  readonly second: number; // 0..59
  readonly localDateIso: string; // YYYY-MM-DD
  readonly localTimeHhMm: string; // HH:MM
  readonly localMinutesSinceMidnight: number; // 0..1439
  /** Local wall-clock offset from UTC in minutes (e.g. -300 for EST, -240 for EDT). */
  readonly utcOffsetMinutes: number;
}

const FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = FORMATTER_CACHE.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    FORMATTER_CACHE.set(timeZone, fmt);
  }
  return fmt;
}

/** Validates that a string is a real IANA timezone supported by the runtime ICU database. */
export function isValidIanaTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone.trim().length < 3) return false;
  try {
    getFormatter(timeZone.trim());
    return true;
  } catch {
    return false;
  }
}

/**
 * Converts a UTC epoch millisecond timestamp into exact wall-clock date/time parts
 * in the target IANA timezone, including exact UTC offset (reflecting DST).
 */
export function getLocalDateTimeParts(
  utcInstantMs: number,
  timeZone: string
): LocalDateTimeParts {
  const fmt = getFormatter(timeZone);
  const parts = fmt.formatToParts(new Date(utcInstantMs));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }

  const year = Number(map["year"]);
  const month = Number(map["month"]);
  const day = Number(map["day"]);
  const rawHour = Number(map["hour"]);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map["minute"]);
  const second = Number(map["second"]);

  const localDateIso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const localTimeHhMm = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

  // Exact offset = (wall clock expressed as UTC ms) - (actual UTC instant floored to second)
  const wallAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const actualSecMs = Math.floor(utcInstantMs / 1000) * 1000;
  const utcOffsetMinutes = Math.round((wallAsUtcMs - actualSecMs) / 60_000);

  return {
    timeZone,
    year,
    month,
    day,
    hour,
    minute,
    second,
    localDateIso,
    localTimeHhMm,
    localMinutesSinceMidnight: hour * 60 + minute,
    utcOffsetMinutes
  };
}

/** Parses `"HH:MM"` or `"HH:MM:SS"` into integer minutes since midnight (`0..1439`). */
export function parseLocalTimeToMinutes(raw: string): number {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw.trim());
  if (!m) {
    throw new Error(`INVALID_LOCAL_TIME: ${raw}`);
  }
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`INVALID_LOCAL_TIME_RANGE: ${raw}`);
  }
  return hour * 60 + minute;
}

/** Pure calendar-date subtraction (immune to 23h/25h DST days). */
export function subtractCalendarDays(isoDate: string, days: number): string {
  const [yStr, mStr, dStr] = isoDate.split("-");
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) - days));
  return `${String(dt.getUTCFullYear()).padStart(4, "0")}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Resolves the target completed business date for a morning digest strictly using
 * the location's IANA timezone and business-day cutoff / PMS night-audit time.
 *
 * Example (Restaurant cutoff 04:00, Hotel night-audit 03:00):
 *   - At 06:00 AM local on 2026-03-08 (Spring Forward morning) -> completed business date is 2026-03-07.
 *   - At 02:30 AM local on 2026-03-08 (before cutoff/night-audit) -> yesterday's shift is still open,
 *     so the most recently completed business date is 2026-03-06.
 */
export function resolveTargetBusinessDateForDigest(params: {
  readonly utcInstantMs: number;
  readonly timeZone: string;
  readonly vertical: "RESTAURANT" | "HOTEL";
  readonly businessDayCutoffLocal?: string;
  readonly nightAuditLocalTime?: string;
}): string {
  const local = getLocalDateTimeParts(params.utcInstantMs, params.timeZone);
  const cutoffRaw =
    params.vertical === "HOTEL"
      ? (params.nightAuditLocalTime ?? "03:00:00")
      : (params.businessDayCutoffLocal ?? "04:00:00");
  const cutoffMinutes = parseLocalTimeToMinutes(cutoffRaw);

  const daysBack = local.localMinutesSinceMidnight < cutoffMinutes ? 2 : 1;
  return subtractCalendarDays(local.localDateIso, daysBack);
}

/**
 * Evaluates whether a cron tick at `utcInstantMs` falls inside a user's configured
 * local send-time window (`[sendTimeLocal, sendTimeLocal + windowMinutes)`).
 *
 * Also catches spring-forward DST gaps: if a user scheduled e.g. `02:30` on a spring-forward
 * Sunday where clocks jumped `01:59 -> 03:00`, the `03:00` tick detects the forward offset jump
 * across `targetMinutes` so the digest is delivered promptly rather than silently dropped.
 */
export function isWithinLocalSendWindow(params: {
  readonly utcInstantMs: number;
  readonly timeZone: string;
  readonly sendTimeLocal: string;
  readonly windowMinutes?: number;
}): {
  readonly due: boolean;
  readonly local: LocalDateTimeParts;
  readonly targetMinutes: number;
  readonly springForwardCatchup: boolean;
} {
  const windowMin = params.windowMinutes ?? 60;
  const local = getLocalDateTimeParts(params.utcInstantMs, params.timeZone);
  const targetMinutes = parseLocalTimeToMinutes(params.sendTimeLocal);

  if (
    local.localMinutesSinceMidnight >= targetMinutes &&
    local.localMinutesSinceMidnight < targetMinutes + windowMin
  ) {
    return { due: true, local, targetMinutes, springForwardCatchup: false };
  }

  // Check if a spring-forward DST jump skipped right over `targetMinutes` within the past `windowMin`
  const prev = getLocalDateTimeParts(params.utcInstantMs - windowMin * 60_000, params.timeZone);
  const offsetJumpMinutes = local.utcOffsetMinutes - prev.utcOffsetMinutes;
  if (
    offsetJumpMinutes > 0 &&
    prev.localDateIso === local.localDateIso &&
    prev.localMinutesSinceMidnight < targetMinutes &&
    local.localMinutesSinceMidnight >= targetMinutes &&
    local.localMinutesSinceMidnight < targetMinutes + offsetJumpMinutes + windowMin
  ) {
    return { due: true, local, targetMinutes, springForwardCatchup: true };
  }

  return { due: false, local, targetMinutes, springForwardCatchup: false };
}
