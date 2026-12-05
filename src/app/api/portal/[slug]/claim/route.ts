import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { expireReservationAtomic } from '@/lib/reservationExpiration';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'portal-claim' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
    if (portalCheck.errorResponse || !portalCheck.business) {
      return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found or portal disabled' }, { status: 404 });
    }
    const businessId = portalCheck.business.id;

    const body = await req.json();
    const { bookingId, checkOnly, phone, pin } = body;

    if (!bookingId) {
      return NextResponse.json({ error: 'Missing bookingId' }, { status: 400 });
    }

    const bookingRef = adminDb.collection('bookings').doc(bookingId);
    let bookingDoc = await bookingRef.get();

    if (!bookingDoc.exists) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    let currentBooking = bookingDoc.data()!;
    if (currentBooking.businessId !== businessId) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    const userAuth = req.headers.get('Authorization')?.startsWith('Bearer ')
      ? await verifyApiAuth(req, { skipBusinessCheck: true }).catch(() => null)
      : null;
    const callerUid = userAuth && !userAuth.errorResponse ? userAuth.authContext?.uid : null;
    const isStaff = Boolean(
      userAuth &&
        !userAuth.errorResponse &&
        userAuth.authContext &&
        (userAuth.authContext.isPlatformAdmin ||
          (userAuth.authContext.businessId === businessId &&
            hasAuthPermission(userAuth.authContext, 'CREATE_BOOKING')))
    );

    // Just-in-time authoritative expiration check
    const nowMs = Date.now();
    if (
      ['PENDING', 'CONFIRMED', 'SCHEDULED'].includes(currentBooking.bookingStatus) &&
      currentBooking.rentalType !== 'daily' &&
      currentBooking.reservationExpiresAt &&
      currentBooking.reservationExpiresAt.toMillis() <= nowMs
    ) {
      await expireReservationAtomic(bookingId);
      bookingDoc = await bookingRef.get();
      currentBooking = bookingDoc.data()!;
    }

    // Read-only status check query
    if (checkOnly) {
      const phoneMatch = phone && currentBooking.customerPhone && (
        normalizeKenyanPhone(phone).local === normalizeKenyanPhone(currentBooking.customerPhone).local ||
        String(phone).replace(/\D/g, '') === String(currentBooking.customerPhone).replace(/\D/g, '')
      );
      const pinMatch = pin && currentBooking.reservationPin && String(pin).trim() === String(currentBooking.reservationPin).trim();
      const uidMatch = callerUid && (currentBooking.customerId === callerUid || currentBooking.userId === callerUid);

      const canExposePin = isStaff || phoneMatch || pinMatch || uidMatch;

      return NextResponse.json({
        success: true,
        booking: {
          id: bookingDoc.id,
          bookingCode: currentBooking.bookingCode,
          bikeId: currentBooking.bikeId,
          bikeCode: currentBooking.bikeCode,
          bikeName: currentBooking.bikeName,
          customerName: currentBooking.customerName || 'Customer',
          rentalType: currentBooking.rentalType || 'hourly',
          bookingStatus: currentBooking.bookingStatus,
          paymentStatus: currentBooking.paymentStatus,
          paymentMethod: currentBooking.paymentMethod || null,
          secondaryPaymentMethod: currentBooking.secondaryPaymentMethod || null,
          totalFare: Number(currentBooking.totalFare ?? currentBooking.amountExpected ?? 0),
          amountExpected: Number(currentBooking.amountExpected ?? currentBooking.totalFare ?? 0),
          amountPaid: Number(currentBooking.amountPaid || 0),
          loyaltyDiscountAmount: Number(currentBooking.loyaltyDiscountAmount || 0),
          loyaltyPointsRedeemed: Number(currentBooking.loyaltyPointsRedeemed || 0),
          loyaltyPointsEarned: Number(currentBooking.loyaltyPointsEarned || 0),
          durationMinutes: Number(currentBooking.durationMinutes || 0),
          billableHours: Number(currentBooking.billableHours || 1),
          mpesaReceiptNumber: currentBooking.mpesaReceiptNumber || null,
          latestReceiptNumber: currentBooking.latestReceiptNumber || null,
          paymentReference: currentBooking.paymentReference || null,
          reservationExpiresAt: currentBooking.reservationExpiresAt?.toDate?.()?.toISOString() || null,
          actualStartAt: currentBooking.actualStartAt?.toDate?.()?.toISOString() || null,
          scheduledDate: currentBooking.scheduledDate || null,
          groupRideId: currentBooking.groupRideId || null,
          groupRideTitle: currentBooking.groupRideTitle || null,
          reservationPin: canExposePin ? (currentBooking.reservationPin || null) : (currentBooking.reservationPin ? '••••' : null),
        },
      });
    }

    // Operational separation: Customers cannot self-activate rides. Attendant starts the rental at the station.
    return NextResponse.json(
      { error: 'Self-service ride activation is disabled. Please present your reservation pass and Station PIN to the attendant at the rental desk.' },
      { status: 403 }
    );
  } catch (error: unknown) {
    console.error('Start ride error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to start ride' },
      { status: 400 }
    );
  }
}
