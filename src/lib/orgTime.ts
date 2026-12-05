/**
 * CycleFlow — Organization Timezone Utilities
 *
 * Defaults to East Africa Time ('Africa/Nairobi', UTC+3) when an organization
 * has not configured a custom IANA timezone, and uses `hourCycle: 'h23'`
 * everywhere so midnight is formatted as `00:xx` (never `24:xx`).
 */

export const DEFAULT_ORG_TIMEZONE = 'Africa/Nairobi';

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/**
 * Validates an IANA timezone identifier, falling back to `DEFAULT_ORG_TIMEZONE`
 * when missing or invalid.
 */
export function resolveTimeZone(tz?: string | null): string {
  const candidate = typeof tz === 'string' ? tz.trim() : '';
  if (!candidate) return DEFAULT_ORG_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_ORG_TIMEZONE;
  }
}

/**
 * Safely converts a Date, epoch millis, ISO string, or Firestore Timestamp-like
 * object into a valid `Date` (or `null` if unparseable).
 */
export function toDateSafe(input: unknown): Date | null {
  if (input == null) return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'number' || typeof input === 'string') {
    if (typeof input === 'string' && !input.trim()) return null;
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof input === 'object') {
    const obj = input as {
      toDate?: () => Date;
      seconds?: number;
      _seconds?: number;
      nanoseconds?: number;
      _nanoseconds?: number;
    };
    if (typeof obj.toDate === 'function') {
      const d = obj.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number') {
      const nanos =
        typeof obj.nanoseconds === 'number'
          ? obj.nanoseconds
          : typeof obj._nanoseconds === 'number'
          ? obj._nanoseconds
          : 0;
      const d = new Date(secs * 1000 + Math.floor(nanos / 1_000_000));
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  return null;
}

/**
 * Extracts wall-clock date & time components for an instant in the given timezone.
 */
export function getZonedParts(date: Date, tz?: string | null): ZonedDateParts {
  const timeZone = resolveTimeZone(tz);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = dtf.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const rawHour = Number(map.hour ?? 0);
  return {
    year: Number(map.year ?? 1970),
    month: Number(map.month ?? 1),
    day: Number(map.day ?? 1),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(map.minute ?? 0),
    second: Number(map.second ?? 0),
  };
}

/**
 * Returns the UTC offset in minutes for `timeZone` at instant `date`
 * (e.g. +180 for `Africa/Nairobi`).
 */
export function getTimeZoneOffsetMinutes(date: Date, tz?: string | null): number {
  const p = getZonedParts(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  // Truncate sub-second milliseconds from `date` to match `getZonedParts` precision.
  const utcFloor = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((asUtc - utcFloor) / 60000);
}

/**
 * Formats a minute offset (e.g. 180 -> `+03:00`, -300 -> `-05:00`, 0 -> `Z`).
 */
export function formatOffsetString(offsetMinutes: number): string {
  if (offsetMinutes === 0) return 'Z';
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

/**
 * Returns a Date representing the current wall-clock instant.
 * Kept for compatibility with `getKenyaNow()`.
 */
export function getOrgNow(): Date {
  return new Date();
}

/**
 * Returns the 0..23 hour in the organization's timezone.
 */
export function getOrgHour(date: unknown = new Date(), tz?: string | null): number {
  const d = toDateSafe(date) ?? new Date();
  return getZonedParts(d, tz).hour;
}

/**
 * Returns a time-of-day greeting in the organization's timezone.
 */
export function getOrgGreeting(tz?: string | null): string {
  const hour = getOrgHour(new Date(), tz);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Returns `YYYY-MM-DD` in the organization's timezone.
 */
export function getOrgDateString(date: unknown = new Date(), tz?: string | null): string {
  const d = toDateSafe(date) ?? new Date();
  const p = getZonedParts(d, tz);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * Returns 24-hour `HH:mm` in the organization's timezone (`00:00`..`23:59`).
 */
export function getOrgTimeString(date: unknown = new Date(), tz?: string | null): string {
  const d = toDateSafe(date) ?? new Date();
  const p = getZonedParts(d, tz);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/**
 * Returns 12-hour live clock string (e.g., `2:30 PM` or `2:30:15 PM`) in the organization's timezone.
 */
export function getOrgLiveClockString(
  date: unknown = new Date(),
  tz?: string | null,
  includeSeconds = false
): string {
  const d = toDateSafe(date) ?? new Date();
  const timeZone = resolveTimeZone(tz);
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    ...(includeSeconds ? { second: '2-digit' } : {}),
    hour12: true,
  }).format(d);
}

/**
 * Formats a time value for display (e.g. `2:30 PM`). Returns `'—'` when null/invalid.
 */
export function formatOrgTime(date: unknown, tz?: string | null): string {
  const d = toDateSafe(date);
  if (!d) return '—';
  const timeZone = resolveTimeZone(tz);
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/**
 * Formats a date value for display (e.g. `Nov 28, 2026`). Returns `'—'` when null/invalid.
 */
export function formatOrgDate(
  date: unknown,
  tz?: string | null,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = toDateSafe(date);
  if (!d) return '—';
  const timeZone = resolveTimeZone(tz);
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...options,
  }).format(d);
}

/**
 * Formats both date and time for display (e.g. `Nov 28, 2026, 2:30 PM`).
 */
export function formatOrgDateTime(date: unknown, tz?: string | null): string {
  const d = toDateSafe(date);
  if (!d) return '—';
  const timeZone = resolveTimeZone(tz);
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

/**
 * Converts an organization-local `YYYY-MM-DD` and `HH:mm` into an exact JS `Date`
 * using a two-pass offset lookup so DST transitions resolve accurately.
 */
export function parseOrgDateTime(
  dateStr: string,
  timeStr: string,
  tz?: string | null
): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  const timeMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((timeStr || '').trim());
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? 0);

  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour < 0 || hour > 23 ||
    minute < 0 || minute > 59 ||
    second < 0 || second > 59
  ) {
    return null;
  }

  const timeZone = resolveTimeZone(tz);
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const firstGuess = new Date(naiveUtc);
  const offset1 = getTimeZoneOffsetMinutes(firstGuess, timeZone);
  const secondGuess = new Date(naiveUtc - offset1 * 60000);
  const offset2 = getTimeZoneOffsetMinutes(secondGuess, timeZone);
  if (offset2 === offset1) return secondGuess;
  return new Date(naiveUtc - offset2 * 60000);
}

/**
 * Converts an organization-local `YYYY-MM-DD` + `HH:mm` into an ISO-8601 timestamp
 * string carrying the timezone's offset (e.g. `2026-11-28T14:30:00+03:00`).
 */
export function toOrgISOString(
  dateStr?: string | null,
  timeStr?: string | null,
  tz?: string | null
): string {
  const timeZone = resolveTimeZone(tz);
  const resolvedDate =
    dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())
      ? dateStr.trim()
      : getOrgDateString(new Date(), timeZone);
  const resolvedTime =
    timeStr && /^\d{1,2}:\d{2}(:\d{2})?$/.test(timeStr.trim())
      ? timeStr.trim()
      : getOrgTimeString(new Date(), timeZone);

  const timeMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(resolvedTime)!;
  const hh = timeMatch[1].padStart(2, '0');
  const mm = timeMatch[2].padStart(2, '0');
  const ss = (timeMatch[3] ?? '00').padStart(2, '0');

  const instant = parseOrgDateTime(resolvedDate, `${hh}:${mm}:${ss}`, timeZone) ?? new Date();
  const offsetStr = formatOffsetString(getTimeZoneOffsetMinutes(instant, timeZone));
  return `${resolvedDate}T${hh}:${mm}:${ss}${offsetStr}`;
}

/**
 * Pure calendar arithmetic on a `YYYY-MM-DD` string without local/UTC drift.
 */
export function addDaysToDateStr(dateStr: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!match) return dateStr;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Returns the UTC start and end `Date` bounds for an organization-local `YYYY-MM-DD` day.
 */
export function getOrgDayBounds(
  dateStr?: string | null,
  tz?: string | null
): { start: Date; end: Date; dateStr: string } {
  const timeZone = resolveTimeZone(tz);
  const targetDate = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? dateStr
    : getOrgDateString(new Date(), timeZone);
  const start = parseOrgDateTime(targetDate, '00:00:00', timeZone) ?? new Date();
  const nextDate = addDaysToDateStr(targetDate, 1);
  const nextStart = parseOrgDateTime(nextDate, '00:00:00', timeZone) ?? new Date(start.getTime() + 86_400_000);
  const end = new Date(nextStart.getTime() - 1);
  return { start, end, dateStr: targetDate };
}

/**
 * Returns short timezone abbreviation (e.g. `EAT`, `UTC`, `GMT+3`) for display badges.
 */
export function getOrgTimeZoneLabel(tz?: string | null, date: Date = new Date()): string {
  const timeZone = resolveTimeZone(tz);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(date);
    return parts.find((p) => p.type === 'timeZoneName')?.value || timeZone;
  } catch {
    return timeZone;
  }
}
