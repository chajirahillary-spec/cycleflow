/**
 * Shared helpers for the Super-Admin diagnostics API routes — SERVER ONLY.
 * Every route MUST call requirePlatformAdmin(): the client-side `cf_platform_admin` cookie is only a
 * UX gate and must never be trusted for this data.
 */

import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';

export interface PlatformAdminIdentity {
  uid: string;
  email: string;
}

export async function requirePlatformAdmin(
  req: NextRequest
): Promise<{ admin: PlatformAdminIdentity; errorResponse?: undefined } | { admin?: undefined; errorResponse: NextResponse }> {
  const { authContext, errorResponse } = await verifyApiAuth(req, {
    allowPlatformAdminOnly: true,
    skipBusinessCheck: true,
  });
  if (errorResponse || !authContext) {
    return { errorResponse: errorResponse ?? NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  return { admin: { uid: authContext.uid, email: authContext.email } };
}

/** Recursively converts Firestore Timestamps to ISO strings so the payload is JSON-friendly. */
export function serialize<T>(value: T): T {
  if (value instanceof Timestamp) return value.toDate().toISOString() as unknown as T;
  if (Array.isArray(value)) return value.map((v) => serialize(v)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = serialize(v);
    return out as T;
  }
  return value;
}

/** Last N hourly bucket counts (oldest → newest), zero-filled, for sparklines. */
export function trendFromBuckets(buckets: Record<string, number> | undefined, hours = 24): number[] {
  const out: number[] = [];
  const p = (n: number) => String(n).padStart(2, '0');
  for (let i = hours - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 3_600_000);
    const key = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}`;
    out.push(Number(buckets?.[key]) || 0);
  }
  return out;
}
