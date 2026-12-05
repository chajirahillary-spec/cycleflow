import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const rateCheck = rateLimit(req, { limit: 15, windowMs: 60000, keyPrefix: 'portal-swap' });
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
    const { bookingId, newBikeId, pin, phone } = body;

    if (!bookingId || !newBikeId) {
      return NextResponse.json(
        { error: 'Missing bookingId or newBikeId' },
        { status: 400 }
      );
    }

    const bookingRef = adminDb.collection('bookings').doc(bookingId);
    const newBikeRef = adminDb.collection('bikes').doc(newBikeId);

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
            hasAuthPermission(userAuth.authContext, 'UPDATE_BOOKING')))
    );

    let updatedResult: any = null;

    await adminDb.runTransaction(async (transaction) => {
      // 1. ALL READS FIRST
      const bSnap = await transaction.get(bookingRef);
      if (!bSnap.exists) {
        throw new Error('Booking not found');
      }

      const booking = bSnap.data()!;
      if (booking.businessId !== businessId) {
        throw new Error('Unauthorized booking access');
      }

      // Verification gate
      if (!isStaff) {
        const pinMatch = pin && booking.reservationPin && String(pin).trim() === String(booking.reservationPin).trim();
        const phoneMatch = phone && booking.customerPhone && (
          normalizeKenyanPhone(phone).local === normalizeKenyanPhone(booking.customerPhone).local ||
          String(phone).replace(/\D/g, '') === String(booking.customerPhone).replace(/\D/g, '')
        );
        const uidMatch = callerUid && (booking.customerId === callerUid || booking.userId === callerUid);

        if (!pinMatch && !phoneMatch && !uidMatch) {
          throw new Error('Verification required: Valid reservation PIN, registered phone, or account login is required to swap bikes for this booking.');
        }
      }

      // Once the ride has started, bike swapping through customer workflow is not permitted
      if (booking.bookingStatus !== 'PENDING') {
        throw new Error(
          `Cannot swap bike when ride is ${booking.bookingStatus}. Bike swap is only available before ride starts.`
        );
      }

      if (booking.bikeId === newBikeId) {
        throw new Error('You have already reserved this bicycle.');
      }

      const oldBikeRef = adminDb!.collection('bikes').doc(booking.bikeId);
      const [oldBikeSnap, newBikeSnap] = await Promise.all([
        transaction.get(oldBikeRef),
        transaction.get(newBikeRef),
      ]);

      if (!newBikeSnap.exists) {
        throw new Error('Selected replacement bike does not exist.');
      }

      const newBike = newBikeSnap.data()!;
      if (newBike.businessId !== businessId) {
        throw new Error('Replacement bike does not belong to this organization.');
      }

      // Concurrency check: verify new bike is actually AVAILABLE
      if (newBike.status !== 'AVAILABLE') {
        throw new Error('Your selected bike is no longer available. Please choose another bike.');
      }

      // 2. ALL WRITES
      // Release previous bike
      if (oldBikeSnap.exists) {
        transaction.update(oldBikeRef, {
          status: 'AVAILABLE',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      // Reserve replacement bike
      transaction.update(newBikeRef, {
        status: 'RESERVED',
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Update booking
      transaction.update(bookingRef, {
        bikeId: newBikeId,
        bikeCode: newBike.bikeCode,
        bikeName: newBike.name,
        hourlyRate: newBike.hourlyRate || booking.hourlyRate,
        dailyRate: newBike.dailyRate || booking.dailyRate,
        isSwappedBooking: true,
        swappedFromBikeId: booking.bikeId,
        swappedFromBikeCode: booking.bikeCode,
        notes: (booking.notes || '') + ` [Bike swapped from ${booking.bikeCode} to ${newBike.bikeCode}]`,
        updatedAt: FieldValue.serverTimestamp(),
      });

      updatedResult = {
        bookingId,
        newBikeId,
        newBikeCode: newBike.bikeCode,
        newBikeName: newBike.name,
      };
    });

    return NextResponse.json({
      success: true,
      message: `Bike successfully changed to ${updatedResult.newBikeName}!`,
      ...updatedResult,
    });
  } catch (error: any) {
    console.error('Bike swap error:', error);
    return NextResponse.json({ error: error.message || 'Failed to change bike' }, { status: 400 });
  }
}
