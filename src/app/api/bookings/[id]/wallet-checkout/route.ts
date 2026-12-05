import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { checkDistributedRateLimit } from '@/lib/rateLimitDistributed';
import { lookupCustomerByPhone } from '@/lib/customerResolver';
import { settleBookingWithWallet } from '@/lib/wallet/payments';
import { isSafeDocId } from '@/lib/customers/searchPure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/bookings/[id]/wallet-checkout
 * Authorized staff endpoint for settling an eligible rental directly using the customer's
 * organization-specific Digital Wallet balance.
 *
 * Security & financial invariants:
 * - Enforces `PROCESS_WALLET_PAYMENT` (distinct from `VIEW_WALLET_OVERVIEW` / `VIEW_WALLET_TRANSACTIONS`).
 * - Enforces approved organization (`orgAccessMode: 'OPERATION'`) + org/customer wallet spend gate.
 * - Never trusts client-supplied amounts; settles authoritative server booking fare (all-or-nothing).
 * - Delegates atomic ledger + journal + booking + receipt writes solely to `settleBookingWithWallet`.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'staff-wallet-checkout' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'PROCESS_WALLET_PAYMENT',
    orgAccessMode: 'OPERATION',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { uid, email, businessId, role } = authContext!;
  const { id: bookingId } = await ctx.params;
  if (!isSafeDocId(bookingId)) {
    return NextResponse.json({ error: 'Invalid booking identifier.' }, { status: 400 });
  }

  const dist = await checkDistributedRateLimit(`staff-wallet-checkout:${uid}`, {
    limit: 30,
    windowMs: 60_000,
  }).catch(() => ({ success: true }));
  if (!dist.success) {
    return NextResponse.json(
      { error: 'Too many checkout submissions. Wait a moment before retrying.' },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  // Reject client-injected payment amounts to prevent fare tampering.
  if (
    body.amount !== undefined ||
    body.amountKes !== undefined ||
    body.amountMinor !== undefined ||
    body.customAmount !== undefined
  ) {
    return NextResponse.json(
      { error: 'Wallet checkout amounts are determined strictly by the rental fare engine.' },
      { status: 400 }
    );
  }

  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  if (idempotencyKey.length < 8) {
    return NextResponse.json({ error: 'A valid idempotencyKey is required.' }, { status: 400 });
  }

  const bSnap = await adminDb.collection('bookings').doc(bookingId).get();
  if (!bSnap.exists) {
    return NextResponse.json({ error: 'Booking not found.' }, { status: 404 });
  }
  const booking = bSnap.data()!;
  if (booking.businessId !== businessId) {
    return NextResponse.json({ error: 'Booking does not belong to this organization.' }, { status: 403 });
  }

  // Resolve canonical customer strictly inside this organization (do not accept arbitrary walletId from client).
  let customerId = typeof booking.customerId === 'string' && isSafeDocId(booking.customerId) ? booking.customerId : '';
  let customerPhone = String(booking.customerPhone || '');
  if (customerId) {
    const cSnap = await adminDb.collection('customers').doc(customerId).get();
    if (!cSnap.exists || cSnap.data()?.businessId !== businessId || cSnap.data()?.status === 'ARCHIVED') {
      customerId = '';
    } else {
      customerPhone = String(cSnap.data()!.phone || customerPhone);
    }
  }
  if (!customerId && customerPhone) {
    const lookup = await lookupCustomerByPhone(businessId, customerPhone);
    if (lookup.primaryDoc?.exists) {
      customerId = lookup.primaryDoc.id;
      customerPhone = String(lookup.primaryDoc.data()?.phone || customerPhone);
    }
  }

  if (!customerId) {
    return NextResponse.json(
      {
        error: 'Unable to identify a verified customer wallet for this rental. No amount has been deducted.',
        code: 'CUSTOMER_UNRESOLVED',
      },
      { status: 409 }
    );
  }

  const res = await settleBookingWithWallet({
    businessId,
    bookingId,
    walletId: customerId,
    customerId,
    uid,
    customerPhone,
    actorType: 'staff',
    actorLabel: `Staff (${email || uid} · ${role})`,
    idempotencyKey,
    redeemLoyalty: false,
  });

  if (!res.ok) {
    return NextResponse.json(
      {
        error: res.error,
        code: res.code,
        availableKes: typeof res.availableMinor === 'number' ? res.availableMinor / 100 : undefined,
        requiredKes: typeof res.requiredMinor === 'number' ? res.requiredMinor / 100 : undefined,
        shortfallKes: typeof res.shortfallMinor === 'number' ? res.shortfallMinor / 100 : undefined,
      },
      { status: res.status }
    );
  }

  await adminDb
    .collection('auditLogs')
    .doc()
    .set({
      businessId,
      action: 'STAFF_WALLET_CHECKOUT',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: bookingId,
      details: {
        customerId,
        walletPaymentId: res.walletPaymentId,
        amountKes: res.amountKes,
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
