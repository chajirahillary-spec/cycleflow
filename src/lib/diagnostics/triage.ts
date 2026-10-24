/**
 * Stage-1 deterministic triage: area, severity and "expected / noise" classification.
 * Pure functions (no I/O) so they are trivially unit-testable.
 */

import type { IssueArea, IssueSeverity, RawErrorEvent } from './types';

const CLIENT_NOISE_PATTERNS: RegExp[] = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,
  /chrome-extension:\/\//i,
  /moz-extension:\/\//i,
  /safari-extension:\/\//i,
  /AbortError/i,
  /The operation was aborted/i,
  /signal is aborted/i,
  /Non-Error promise rejection captured/i,
  /Loading chunk [\w-]+ failed/i, // stale deploy; the user just refreshes
  /ChunkLoadError/i,
  /NEXT_REDIRECT/,
  /NEXT_NOT_FOUND/,
  /Failed to fetch RSC payload/i,
];

const SERVER_NOISE_PATTERNS: RegExp[] = [/NEXT_REDIRECT/, /NEXT_NOT_FOUND/, /Dynamic server usage/i];

export function isNoise(e: RawErrorEvent): boolean {
  const hay = `${e.errorName || ''} ${e.message || ''} ${(e.stack || '').slice(0, 400)}`;
  const patterns = e.source === 'client' ? CLIENT_NOISE_PATTERNS : SERVER_NOISE_PATTERNS;
  return patterns.some((re) => re.test(hay));
}

/** Daraja / M-Pesa outcomes caused by the customer, not by us. Counted, never alerted. */
const EXPECTED_MPESA_RESULT_CODES = new Set([1, 1001, 1019, 1032, 1037, 2001]);

export function isExpectedOutcome(e: RawErrorEvent): boolean {
  if (e.mpesa?.resultCode !== undefined && EXPECTED_MPESA_RESULT_CODES.has(e.mpesa.resultCode) && e.source !== 'detector') {
    return true;
  }
  return false;
}

export function deriveArea(e: RawErrorEvent): IssueArea {
  if (e.area) return e.area;
  const hay = `${e.routeKey || ''} ${e.routePath || ''} ${e.path || ''} ${e.code || ''}`.toLowerCase();
  if (e.mpesa || /mpesa|stk|daraja|stk-callback/.test(hay) || e.external?.provider === 'daraja') return 'mpesa';
  if (/payment|wallet|redeem/.test(hay)) return 'payments';
  if (/loyalty|reward/.test(hay)) return 'loyalty';
  if (/booking|reserve|return|swap|cancel/.test(hay)) return 'bookings';
  if (/\bpos\b|\/pos/.test(hay)) return 'pos';
  if (/fleet|bike|maintenance/.test(hay)) return 'fleet';
  if (/cron|expire|reconcile/.test(hay)) return 'cron';
  if (/auth|login|signup|invite|staff|permission/.test(hay)) return 'auth';
  if (/cms|website|blog|egerton|gallery/.test(hay)) return 'cms';
  if (/platform|businesses/.test(hay)) return 'platform';
  if (/portal|group-rides/.test(hay)) return 'portal';
  return 'other';
}

export function deriveSeverity(e: RawErrorEvent, area: IssueArea): IssueSeverity {
  if (e.severity) return e.severity;
  const isServerSide = e.source === 'server' || e.source === 'external' || e.source === 'cron';

  // Money paths: any unexpected failure is at least P1.
  if (area === 'mpesa' || area === 'payments') {
    return isServerSide || e.source === 'detector' ? 'P1' : 'P2';
  }
  if (e.source === 'detector') return 'P2';
  if (isServerSide) {
    if (area === 'auth' || area === 'bookings' || area === 'cron') return 'P1';
    return 'P2';
  }
  // Client-side errors.
  return e.status && e.status >= 500 ? 'P2' : 'P3';
}

/** Best-effort tenant detection from a portal path when the caller did not know the business. */
export function businessFromPath(path?: string): string | undefined {
  if (!path) return undefined;
  const m = path.match(/^\/(?:api\/)?portal\/([^/?#]+)/);
  return m ? decodeURIComponent(m[1]) : undefined;
}
