import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { runDetectors } from '@/lib/diagnostics/detectors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Only a shared secret (Cloud Scheduler) or a platform admin may trigger detectors.
 * NOTE: unlike /api/cron we deliberately do NOT trust the `x-appengine-cron` header — outside App
 * Engine nothing strips it, so any client could spoof it.
 */
function isCronAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const custom = req.headers.get('x-cron-secret');
  if (custom && safeEqual(custom, secret)) return true;
  const auth = req.headers.get('authorization');
  return !!auth && auth.startsWith('Bearer ') && safeEqual(auth.slice(7), secret);
}

async function handle(req: NextRequest) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'cron-diagnostics' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  if (!isCronAuthorized(req)) {
    const auth = await verifyApiAuth(req, { allowPlatformAdminOnly: true, skipBusinessCheck: true }).catch(() => null);
    if (!auth || auth.errorResponse) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  try {
    const summary = await runDetectors();
    return NextResponse.json({ success: summary.errors.length === 0, ...summary });
  } catch (error) {
    console.warn('[Diagnostics] detector run failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Detector run failed' }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
