import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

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

    // Resolve business
    let bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (!snap.empty) {
        bizDoc = snap.docs[0];
      }
    }

    if (!bizDoc.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const businessId = bizDoc.id;

    // Security Gate: Confirmation of cash payment at station desk requires authenticated staff
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredBusinessId: businessId,
      requiredPermission: 'RECORD_PAYMENT',
    });
    if (errorResponse) return errorResponse;

    const { uid: callerUid, email: callerEmail } = authContext!;
    const body = await req.json();
    const { bookingId, paymentMethod = 'cash' } = body;

    if (!bookingId) {
      return NextResponse.json({ error: 'Missing bookingId' }, { status: 400 });
    }

    const bookingRef = adminDb.collection('bookings').doc(bookingId);

    await adminDb.runTransaction(async (transaction) => {
      const bSnap = await transaction.get(bookingRef);
      if (!bSnap.exists) {
        throw new Error('Booking not found');
      }

      const booking = bSnap.data()!;
      if (booking.businessId !== businessId) {
        throw new Error('Unauthorized booking access');
      }

      const amount = booking.totalFare ?? booking.amountExpected ?? 0;

      transaction.update(bookingRef, {
        paymentStatus: 'PAID',
        paymentMethod,
        amountPaid: amount,
        paymentConfirmedAt: FieldValue.serverTimestamp(),
        paymentConfirmedBy: callerEmail || callerUid,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Record in payments collection
      const paymentRef = adminDb!.collection('payments').doc();
      transaction.set(paymentRef, {
        id: paymentRef.id,
        businessId,
        bookingId,
        bookingCode: booking.bookingCode,
        customerId: booking.customerId,
        customerName: booking.customerName,
        amount,
        currency: 'KES',
        method: paymentMethod,
        status: 'paid',
        recordedBy: callerEmail || callerUid,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      message: 'Payment confirmed! Receipt is marked as settled.',
    });
  } catch (error: any) {
    console.error('Payment confirmation error:', error);
    return NextResponse.json({ error: error.message || 'Failed to confirm payment' }, { status: 400 });
  }
}
