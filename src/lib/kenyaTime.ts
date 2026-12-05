/**
 * CycleFlow — Kenya Timezone Utilities (EAT - East Africa Time, UTC+3)
 * Backward-compatible wrapper around `orgTime.ts` defaulting to `'Africa/Nairobi'`.
 */

import {
  DEFAULT_ORG_TIMEZONE,
  formatOrgDate,
  formatOrgDateTime,
  formatOrgTime,
  getOrgDateString,
  getOrgGreeting,
  getOrgHour,
  getOrgLiveClockString,
  getOrgNow,
  getOrgTimeString,
  toDateSafe,
  toOrgISOString,
} from './orgTime';

export const KENYA_TIMEZONE = DEFAULT_ORG_TIMEZONE;

/**
 * Returns the current Date representing Kenya time.
 */
export function getKenyaNow(): Date {
  return getOrgNow();
}

/**
 * Returns the current hour (0-23) in Kenya timezone (EAT, UTC+3).
 */
export function getKenyaHour(date: Date = new Date(), tz: string = KENYA_TIMEZONE): number {
  return getOrgHour(date, tz);
}

/**
 * Returns the appropriate greeting ("Good morning", "Good afternoon", "Good evening")
 * strictly based on Kenya local time.
 */
export function getKenyaGreeting(date: Date = new Date(), tz: string = KENYA_TIMEZONE): string {
  const hour = getOrgHour(date, tz);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Formats a timestamp strictly in Kenya Timezone (e.g. "2:30 PM").
 */
export function formatKenyaTime(
  date: Date | number | string | null | undefined,
  tz: string = KENYA_TIMEZONE
): string {
  return formatOrgTime(date, tz);
}

/**
 * Formats a date strictly in Kenya Timezone (e.g. "Apr 10, 2026" or "YYYY-MM-DD" when format === 'iso').
 */
export function formatKenyaDate(
  date: Date | number | string | null | undefined,
  options?: Intl.DateTimeFormatOptions | 'iso' | 'short' | 'long',
  tz: string = KENYA_TIMEZONE
): string {
  if (options === 'iso') {
    const d = toDateSafe(date);
    return d ? getOrgDateString(d, tz) : '';
  }
  const resolvedOpts: Intl.DateTimeFormatOptions | undefined =
    options === 'short'
      ? { month: 'short', day: 'numeric' }
      : options === 'long'
      ? { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' }
      : options;
  return formatOrgDate(date, tz, resolvedOpts);
}

/**
 * Formats both date and time strictly in Kenya Timezone (e.g. "Apr 10, 2026, 2:30 PM").
 */
export function formatKenyaDateTime(
  date: Date | number | string | null | undefined,
  includeSecondsOrTz: boolean | string = KENYA_TIMEZONE
): string {
  const tz = typeof includeSecondsOrTz === 'string' ? includeSecondsOrTz : KENYA_TIMEZONE;
  return formatOrgDateTime(date, tz);
}

/**
 * Returns "HH:MM" (24-hour format, `00:00`..`23:59`) in Kenya Timezone.
 */
export function getKenyaTimeString(
  date: Date = new Date(),
  tz: string = KENYA_TIMEZONE
): string {
  return getOrgTimeString(toDateSafe(date) ?? new Date(), tz);
}

/**
 * Returns live ticking clock string in Kenya Timezone (e.g. "2:30:45 PM").
 */
export function getKenyaLiveClockString(
  date: Date = new Date(),
  tz: string = KENYA_TIMEZONE
): string {
  return getOrgLiveClockString(date, tz, true);
}

/**
 * Returns YYYY-MM-DD string in Kenya Timezone.
 */
export function getKenyaDateString(
  date: Date = new Date(),
  tz: string = KENYA_TIMEZONE
): string {
  return getOrgDateString(date, tz);
}

/**
 * Converts YYYY-MM-DD and HH:MM in organization timezone (default Kenya +03:00) into an ISO string.
 */
export function toKenyaISOString(
  dateStr: string,
  timeStr: string,
  tz: string = KENYA_TIMEZONE
): string {
  return toOrgISOString(dateStr, timeStr, tz);
}

export { getOrgGreeting };
