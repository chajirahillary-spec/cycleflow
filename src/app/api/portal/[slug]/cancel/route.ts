import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const rateCheck = rateLimit(req, { limit: 15, windowMs: 60000, keyPrefix: 'portal-cancel' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const body = await req.json();
    const { bookingId, pin, phone } = body;

    if (!bookingId) {
      return NextResponse.json({ error: 'Missing bookingId' }, { status: 400 });
    }

    const bookingRef = adminDb.collection('bookings').doc(bookingId);

    // Resolve business
    let bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (!snap.empty) bizDoc = snap.docs[0];
    }
    const businessId = bizDoc.exists ? bizDoc.id : slug;

    // Check staff authorization
    const staffAuth = await verifyApiAuth(req, { requiredBusinessId: businessId }).catch(() => null);
    const isStaff = Boolean(staffAuth && !staffAuth.errorResponse);

    // Check customer user auth
    const userAuth = await verifyApiAuth(req, { skipBusinessCheck: true }).catch(() => null);
    const callerUid = userAuth && !userAuth.errorResponse ? userAuth.authContext?.uid : null;

    await adminDb.runTransaction(async (transaction) => {
      const bSnap = await transaction.get(bookingRef);
      if (!bSnap.exists) {
        throw new Error('Booking not found');
      }

      const booking = bSnap.data()!;

      // Verification gate
      if (!isStaff) {
        const pinMatch = pin && booking.reservationPin && String(pin).trim() === String(booking.reservationPin).trim();
        const phoneMatch = phone && booking.customerPhone && (
          normalizeKenyanPhone(phone).local === normalizeKenyanPhone(booking.customerPhone).local ||
          String(phone).replace(/\D/g, '') === String(booking.customerPhone).replace(/\D/g, '')
        );
        const uidMatch = callerUid && (booking.customerId === callerUid || booking.userId === callerUid);

        if (!pinMatch && !phoneMatch && !uidMatch) {
          throw new Error('Verification required: Valid reservation PIN, registered phone, or account login is required to cancel this booking.');
        }
      }

      if (!['PENDING', 'SCHEDULED', 'CONFIRMED'].includes(booking.bookingStatus)) {
        throw new Error('Only active reservations can be cancelled from the portal.');
      }

      const bikeRef = adminDb!.collection('bikes').doc(booking.bikeId);

      transaction.update(bookingRef, {
        bookingStatus: 'CANCELLED',
        holdCancelledAt: FieldValue.serverTimestamp(),
        notes: (booking.notes || '') + ' [Cancelled by customer from portal]',
        updatedAt: FieldValue.serverTimestamp(),
      });

      const bikeUpdates: Record<string, any> = {
        status: 'AVAILABLE',
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (booking.scheduledDate) {
        bikeUpdates.scheduledDates = FieldValue.arrayRemove(booking.scheduledDate);
      }
      transaction.update(bikeRef, bikeUpdates);
    });

    return NextResponse.json({
      success: true,
      message: 'Reservation cancelled. The bike has been released.',
    });
  } catch (error: any) {
    console.error('Cancel reservation error:', error);
    return NextResponse.json({ error: error.message || 'Failed to cancel reservation' }, { status: 400 });
  }
}
