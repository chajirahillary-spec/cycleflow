import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { checkDistributedRateLimit } from '@/lib/rateLimitDistributed';
import { isSafeDocId } from '@/lib/customers/searchPure';
import { executeSplitCheckout } from '@/lib/payments/splitCheckout';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/bookings/[id]/split-checkout
 * Multi-method checkout orchestration across Digital Wallet, Loyalty Points, Cash, and M-Pesa STK Push.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'booking-split-checkout' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredAnyPermissions: ['RECORD_PAYMENT', 'RETURN_BOOKING'],
    orgAccessMode: 'OPERATION',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { uid, email, businessId, role, isPlatformAdmin } = authContext!;
  const { id: bookingId } = await ctx.params;
  if (!isSafeDocId(bookingId)) {
    return NextResponse.json({ error: 'Invalid booking identifier.' }, { status: 400 });
  }

  const dist = await checkDistributedRateLimit(`split-checkout:${uid}`, {
    limit: 30,
    windowMs: 60_000,
  }).catch(() => ({ success: true }));
  if (!dist.success) {
    return NextResponse.json(
      { error: 'Too many split checkout requests. Wait a moment before retrying.' },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  if (idempotencyKey.length < 8) {
    return NextResponse.json({ error: 'A valid idempotencyKey is required.' }, { status: 400 });
  }

  const walletKes = body.walletKes !== undefined ? Number(body.walletKes) : 0;
  const loyaltyKes = body.loyaltyKes !== undefined ? Number(body.loyaltyKes) : 0;
  const loyaltyPoints = body.loyaltyPoints !== undefined ? Number(body.loyaltyPoints) : undefined;
  const cashKes = body.cashKes !== undefined ? Number(body.cashKes) : 0;
  const mpesaKes = body.mpesaKes !== undefined ? Number(body.mpesaKes) : 0;

  if (walletKes > 0 && !isPlatformAdmin && !hasAuthPermission(authContext!, 'PROCESS_WALLET_PAYMENT')) {
    return NextResponse.json(
      { error: 'Forbidden: Missing PROCESS_WALLET_PAYMENT permission to use Digital Wallet.' },
      { status: 403 }
    );
  }

  const res = await executeSplitCheckout({
    businessId,
    bookingId,
    uid,
    email,
    actorLabel: `Staff (${email || uid} · ${role})`,
    idempotencyKey,
    walletKes,
    loyaltyKes,
    loyaltyPoints,
    cashKes,
    mpesaKes,
    mpesaPhone: typeof body.mpesaPhone === 'string' ? body.mpesaPhone.trim() : undefined,
    payerName: typeof body.payerName === 'string' ? body.payerName.trim() : undefined,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error, code: res.code }, { status: res.status });
  }

  await adminDb
    .collection('auditLogs')
    .doc()
    .set({
      businessId,
      action: 'SPLIT_BOOKING_CHECKOUT',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: bookingId,
      details: {
        walletKes: res.walletKes,
        loyaltyAppliedKes: res.loyaltyAppliedKes,
        loyaltyPointsUsed: res.loyaltyPointsUsed,
        cashKes: res.cashKes,
        mpesaKes: res.mpesaKes,
        fullyPaid: res.fullyPaid,
        stkInitiated: res.stkInitiated,
        checkoutRequestId: res.checkoutRequestId,
        receiptNumber: res.receiptNumber,
        duplicate: res.duplicate,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    })
    .catch(() => undefined);

  return NextResponse.json({
    success: true,
    ...res,
  });
}
