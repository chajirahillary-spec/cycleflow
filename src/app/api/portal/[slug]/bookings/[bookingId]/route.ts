import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { calculateFare } from '@/lib/pricing';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

/**
 * GET /api/portal/[slug]/bookings/[bookingId]
 * Customer-safe single booking lookup for the Customer Portal (live ride, hold, return, group live ride).
 * Never exposes staff-only audit fields or unverified reservation PINs.
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; bookingId: string }> }
) {
  const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'portal-booking-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { slug, bookingId } = await ctx.params;
  if (!adminDb) {
    return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
  }

  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_PUBLIC');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found or portal disabled' }, { status: 404 });
  }
  const business = portalCheck.business;

  const docSnap = await adminDb.collection('bookings').doc(bookingId).get();
  if (!docSnap.exists) {
    return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
  }

  const b = docSnap.data()!;
  if (b.businessId !== business.id) {
    return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
  }

  const userAuth = req.headers.get('Authorization')?.startsWith('Bearer ')
    ? await verifyApiAuth(req, { skipBusinessCheck: true, orgAccessMode: 'READ' }).catch(() => null)
    : null;
  const callerUid = userAuth && !userAuth.errorResponse ? userAuth.authContext?.uid : null;
  const isStaff = Boolean(
    userAuth &&
      !userAuth.errorResponse &&
      (userAuth.authContext?.isPlatformAdmin || userAuth.authContext?.businessId === business.id)
  );
  const queryPhone = req.nextUrl.searchParams.get('phone') || '';
  const queryPin = req.nextUrl.searchParams.get('pin') || '';
  const phoneMatch = Boolean(
    queryPhone &&
      b.customerPhone &&
      normalizeKenyanPhone(queryPhone).local === normalizeKenyanPhone(b.customerPhone).local
  );
  const pinMatch = Boolean(queryPin && b.reservationPin && String(queryPin).trim() === String(b.reservationPin).trim());
  const uidMatch = Boolean(callerUid && (b.userId === callerUid || b.customerId === callerUid));
  const canExposeSensitive = isStaff || phoneMatch || pinMatch || uidMatch;

  const startMs =
    b.actualStartAt?.toMillis?.() ??
    b.scheduledStartAt?.toMillis?.() ??
    Date.now();
  const isDaily = b.rentalType === 'daily';
  const liveCalc =
    b.bookingStatus === 'ACTIVE'
      ? calculateFare(new Date(startMs), new Date(), isDaily)
      : null;

  return NextResponse.json({
    booking: {
      id: docSnap.id,
      bookingCode: b.bookingCode,
      businessId: b.businessId,
      customerName: b.customerName,
      customerPhone: canExposeSensitive ? b.customerPhone : undefined,
      bikeId: b.bikeId,
      bikeCode: b.bikeCode,
      bikeName: b.bikeName,
      bookingStatus: b.bookingStatus,
      paymentStatus: b.paymentStatus,
      paymentMethod: b.paymentMethod || null,
      rentalType: b.rentalType || 'hourly',
      hourlyRate: b.hourlyRate || 50,
      dailyRate: b.dailyRate || 300,
      reservationPin: canExposeSensitive ? (b.reservationPin || null) : null,
      scheduledStartAt: b.scheduledStartAt?.toDate?.()?.toISOString?.() || null,
      actualStartAt: b.actualStartAt?.toDate?.()?.toISOString?.() || null,
      scheduledEndAt: b.scheduledEndAt?.toDate?.()?.toISOString?.() || null,
      originalScheduledEndAt: b.originalScheduledEndAt?.toDate?.()?.toISOString?.() || null,
      actualReturnAt: b.actualReturnAt?.toDate?.()?.toISOString?.() || null,
      reservationExpiresAt: b.reservationExpiresAt?.toDate?.()?.toISOString?.() || null,
      durationMinutes: b.durationMinutes ?? (liveCalc ? Math.floor(liveCalc.durationMinutes) : 0),
      totalFare: b.totalFare ?? liveCalc?.totalFare ?? 0,
      paidCashAmount: Number(b.paidCashAmount || 0),
      outstandingBalance: b.outstandingBalance ?? null,
      receiptNumber: b.receiptNumber || null,
      mpesaReceiptNumber: b.mpesaReceiptNumber || null,
      groupRideId: b.groupRideId || null,
      groupRideTitle: b.groupRideTitle || null,
      isGroupBooking: Boolean(b.isGroupBooking),
    },
  });
}
