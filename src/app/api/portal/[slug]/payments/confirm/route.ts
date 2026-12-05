import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { getLoyaltyConfig } from '@/lib/loyaltyEngine';
import {
  ConflictSettlementError,
  commitBookingSettlementInTx,
  prepareBookingSettlementInTx,
} from '@/lib/payments/settleBooking';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'portal-confirm-payment' });
    if (!rateCheck.success) {
      return createRateLimitResponse(rateCheck.reset);
    }

    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    // Resolve approved business
    const { requireApprovedPortalBusiness } = await import('@/lib/mpesa/business');
    const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_PUBLIC');
    if (portalCheck.errorResponse || !portalCheck.business) {
      return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }
    const businessId = portalCheck.business.id;
    const codePrefix = (portalCheck.business.raw.codePrefix as string) || (businessId === 'swift-pedals' ? 'SP' : 'CF');

    // Security Gate: Confirmation of payment at station desk requires authenticated staff
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'RECORD_PAYMENT',
      orgAccessMode: 'SETTLE_EXISTING_RENTAL',
    });
    if (errorResponse) return errorResponse;
    if (!authContext!.isPlatformAdmin && authContext!.businessId !== businessId) {
      return NextResponse.json({ error: 'Forbidden: Cross-organization confirmation denied.' }, { status: 403 });
    }

    const { uid: callerUid, email: callerEmail } = authContext!;
    const body = await req.json();
    const {
      bookingId,
      paymentMethod = 'cash',
      paymentReference,
      amountReceived,
      idempotencyKey,
      notes,
    } = body;

    if (!bookingId) {
      return NextResponse.json({ error: 'Missing bookingId' }, { status: 400 });
    }

    const bookingRef = adminDb.collection('bookings').doc(bookingId);
    const preSnap = await bookingRef.get();
    if (!preSnap.exists) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }
    const preBooking = preSnap.data()!;
    if (preBooking.businessId !== businessId) {
      return NextResponse.json({ error: 'Unauthorized booking access' }, { status: 403 });
    }

    const loyaltyCfg = await getLoyaltyConfig(businessId).catch(() => ({ rules: [], rewards: [] }));

    const settlementResult = await adminDb.runTransaction(async (transaction) => {
      const [bSnap, customerState] = await Promise.all([
        transaction.get(bookingRef),
        prepareBookingSettlementInTx(
          transaction,
          businessId,
          bookingId,
          preBooking.customerId,
          preBooking.customerPhone,
          codePrefix
        ),
      ]);

      if (!bSnap.exists) {
        throw new Error('Booking not found');
      }
      const booking = bSnap.data()!;
      if (booking.businessId !== businessId) {
        throw new Error('Unauthorized booking access');
      }

      return commitBookingSettlementInTx(transaction, {
        businessId,
        bookingId,
        bookingRef,
        booking,
        customerState,
        amountReceived,
        paymentMethod,
        mpesaReceiptNumber: paymentMethod === 'mpesa' ? paymentReference || null : null,
        loyaltyRules: loyaltyCfg.rules || [],
        loyaltyRewards: loyaltyCfg.rewards || [],
        recordedBy: callerEmail || callerUid,
        notes: notes || 'Desk portal payment confirmed',
        idempotencyKey: idempotencyKey || undefined,
      });
    });

    return NextResponse.json({
      success: true,
      message: 'Payment confirmed! Official receipt generated.',
      receiptNumber: settlementResult.receiptNumber,
      receiptId: settlementResult.receiptId,
      paymentId: settlementResult.paymentId,
      pointsEarned: settlementResult.pointsEarned,
    });
  } catch (error: any) {
    if (error instanceof ConflictSettlementError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error('Payment confirmation error:', error);
    return NextResponse.json({ error: error.message || 'Failed to confirm payment' }, { status: 400 });
  }
}
