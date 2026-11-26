import { timingSafeEqual } from 'node:crypto';

/**
 * Extracts a Daraja callback token (min length 16) from an `stk-callback` or
 * `tx-status-callback` URL. Returns `null` if no valid token is present.
 */
export function extractCallbackTokenFromUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  const match = url.trim().match(/\/api\/payments\/(?:stk-callback|tx-status-callback)\/([^/?#]+)/);
  const candidate = match?.[1] ? decodeURIComponent(match[1]).trim() : '';
  return candidate.length >= 16 ? candidate : null;
}

/**
 * Constant-time comparison of an incoming route token against all valid configured tokens.
 */
export function matchCallbackToken(received: string, validTokens: string[]): boolean {
  const clean = typeof received === 'string' ? received.trim() : '';
  if (clean.length < 16 || validTokens.length === 0) return false;
  const a = Buffer.from(clean);
  for (const expected of validTokens) {
    const cleanExpected = typeof expected === 'string' ? expected.trim() : '';
    if (cleanExpected.length < 16) continue;
    const b = Buffer.from(cleanExpected);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  return false;
}
