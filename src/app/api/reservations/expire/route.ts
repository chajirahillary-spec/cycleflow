import { NextRequest, NextResponse } from 'next/server';
import { expireOverdueReservations } from '@/lib/reservationExpiration';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

function isCronAuthorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('Authorization');
  const customHeader = req.headers.get('x-cron-secret');

  if (cronSecret) {
    if (customHeader === cronSecret) return true;
    if (authHeader === `Bearer ${cronSecret}`) return true;
  }
  if (req.headers.get('x-appengine-cron') === 'true') return true;

  return false;
}

async function verifyAccess(req: NextRequest, businessId?: string) {
  if (isCronAuthorized(req)) return null;

  const authResult = await verifyApiAuth(req, {
    requiredBusinessId: businessId,
    requiredPermission: 'MANAGE_FLEET',
  }).catch(() => null);

  if (!authResult || authResult.errorResponse) {
    return NextResponse.json({ error: 'Unauthorized: Valid CRON_SECRET or staff token required' }, { status: 401 });
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 20, windowMs: 60000, keyPrefix: 'reservations-expire' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const businessId = req.nextUrl.searchParams.get('businessId') || undefined;
    const authError = await verifyAccess(req, businessId);
    if (authError) return authError;

    const result = await expireOverdueReservations(businessId);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Reservation expiration error:', error);
    return NextResponse.json({ error: error.message || 'Failed to expire reservations' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 20, windowMs: 60000, keyPrefix: 'reservations-expire' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const body = await req.json().catch(() => ({}));
    const businessId = body.businessId || undefined;
    const authError = await verifyAccess(req, businessId);
    if (authError) return authError;

    const result = await expireOverdueReservations(businessId);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Reservation expiration error:', error);
    return NextResponse.json({ error: error.message || 'Failed to expire reservations' }, { status: 500 });
  }
}
