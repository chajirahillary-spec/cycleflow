import type { EventItem } from '@/lib/cms/types';

function escapeIcsText(value: string): string {
  return (value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsDate(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Parses human-readable CMS date + optional time strings (e.g. "October 18, 2026" & "07:00 AM")
 * into a UTC Date representing East Africa Time (UTC+3), falling back to a default upcoming Saturday.
 */
export function parseEventStartDate(dateStr?: string, timeStr?: string): Date {
  const rawDate = (dateStr || '').trim();
  const isoDateMatch = rawDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T)/);
  const parsed = rawDate ? Date.parse(rawDate) : NaN;

  let year: number;
  let month: number;
  let day: number;

  if (isoDateMatch) {
    year = parseInt(isoDateMatch[1], 10);
    month = parseInt(isoDateMatch[2], 10) - 1;
    day = parseInt(isoDateMatch[3], 10);
  } else if (!Number.isNaN(parsed)) {
    const localDate = new Date(parsed);
    year = localDate.getFullYear();
    month = localDate.getMonth();
    day = localDate.getDate();
  } else {
    const fallback = new Date(Date.now() + 7 * 86400000);
    year = fallback.getUTCFullYear();
    month = fallback.getUTCMonth();
    day = fallback.getUTCDate();
  }

  let hours = 7;
  let minutes = 0;
  if (timeStr) {
    const match = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (match) {
      hours = parseInt(match[1], 10);
      minutes = parseInt(match[2], 10);
      const meridiem = (match[3] || '').toUpperCase();
      if (meridiem === 'PM' && hours < 12) hours += 12;
      if (meridiem === 'AM' && hours === 12) hours = 0;
    }
  }

  // Construct timestamp in Africa/Nairobi (UTC+3) converted to UTC
  return new Date(Date.UTC(year, month, day, hours - 3, minutes, 0));
}

export function buildEventIcs(event: {
  id?: string;
  title: string;
  description?: string;
  date?: string;
  time?: string;
  location?: string;
  durationHours?: number;
}): string {
  const start = parseEventStartDate(event.date, event.time);
  const end = new Date(start.getTime() + (event.durationHours || 3) * 3600 * 1000);
  const uid = `${(event.id || event.title).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${start.getTime()}@cycleflow.co.ke`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Egerton Campus Cruisers//CycleFlow Events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatIcsDate(new Date())}`,
    `DTSTART:${formatIcsDate(start)}`,
    `DTEND:${formatIcsDate(end)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `DESCRIPTION:${escapeIcsText(event.description || 'Egerton Campus Cruisers Cycling Event')}`,
    `LOCATION:${escapeIcsText(event.location || 'Egerton University, Njoro')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return lines.join('\r\n');
}

export function downloadEventIcs(event: Partial<EventItem> & { title: string; location?: string }): void {
  if (typeof window === 'undefined') return;
  const icsContent = buildEventIcs({
    id: event.id,
    title: event.title,
    description: [event.description, event.logistics].filter(Boolean).join('\n\n'),
    date: event.date,
    time: event.time,
    location: event.location || 'Egerton University Main Campus, Njoro',
  });
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${event.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'egerton-ride'}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
