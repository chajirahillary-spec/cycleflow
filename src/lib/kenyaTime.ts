/**
 * Swift Pedals — Kenya Timezone Utilities (EAT - East Africa Time, UTC+3)
 * Timezone: 'Africa/Nairobi'
 */

export const KENYA_TIMEZONE = 'Africa/Nairobi';

/**
 * Returns current Date in Kenya Time
 */
export function getKenyaNow(): Date {
  return new Date();
}

/**
 * Returns the current hour (0-23) in Kenya Time
 */
export function getKenyaHour(date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: KENYA_TIMEZONE,
    hour: 'numeric',
    hour12: false,
  }).formatToParts(date);
  const hourPart = parts.find(p => p.type === 'hour');
  return hourPart ? parseInt(hourPart.value, 10) : date.getUTCHours() + 3;
}

/**
 * Returns appropriate dynamic greeting based on Kenyan time of day
 */
export function getKenyaGreeting(date: Date = new Date()): string {
  const hour = getKenyaHour(date);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Formats time in Kenya Time (HH:mm or HH:mm:ss)
 */
export function formatKenyaTime(
  date: Date | string | number | null | undefined,
  includeSeconds = false
): string {
  if (!date) return '—';
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '—';

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: KENYA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: includeSeconds ? '2-digit' : undefined,
    hour12: false,
  }).format(d);
}

/**
 * Formats date in Kenya Time (e.g. "30 Aug 2026")
 */
export function formatKenyaDate(
  date: Date | string | number | null | undefined,
  formatType: 'short' | 'medium' | 'long' | 'iso' = 'medium'
): string {
  if (!date) return '—';
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '—';

  if (formatType === 'iso') {
    return getKenyaDateString(d);
  }

  if (formatType === 'short') {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: KENYA_TIMEZONE,
      day: 'numeric',
      month: 'short',
    }).format(d);
  }

  if (formatType === 'long') {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: KENYA_TIMEZONE,
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
  }

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: KENYA_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/**
 * Formats combined date and time in Kenya Time (e.g. "30 Aug 2026, 13:45 EAT")
 */
export function formatKenyaDateTime(
  date: Date | string | number | null | undefined,
  showZone = false
): string {
  if (!date) return '—';
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '—';

  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: KENYA_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);

  return showZone ? `${formatted} EAT` : formatted;
}

/**
 * Returns "HH:mm" formatted string in Kenya Time suitable for <input type="time" />
 */
export function getKenyaTimeString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: KENYA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find(p => p.type === 'hour')?.value || '00';
  const minute = parts.find(p => p.type === 'minute')?.value || '00';
  return `${hour}:${minute}`;
}

/**
 * Returns "HH:mm:ss" formatted string in Kenya Time suitable for live digital clocks
 */
export function getKenyaLiveClockString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: KENYA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find(p => p.type === 'hour')?.value || '00';
  const minute = parts.find(p => p.type === 'minute')?.value || '00';
  const second = parts.find(p => p.type === 'second')?.value || '00';
  return `${hour}:${minute}:${second}`;
}

/**
 * Returns "YYYY-MM-DD" formatted string in Kenya Time suitable for <input type="date" />
 */
export function getKenyaDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: KENYA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find(p => p.type === 'year')?.value || '2026';
  const month = parts.find(p => p.type === 'month')?.value || '01';
  const day = parts.find(p => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

/**
 * Combines date string ("YYYY-MM-DD") and time string ("HH:mm") into an ISO string with +03:00 Kenya Timezone offset.
 * Example: toKenyaISOString("2026-08-30", "14:30") -> "2026-08-30T14:30:00+03:00"
 */
export function toKenyaISOString(dateStr: string, timeStr: string): string {
  return `${dateStr}T${timeStr}:00+03:00`;
}
