import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { checkBikeAvailabilityConflict } from '@/lib/conflictEngine';
import { prepareCustomerResolutionInTx, commitCustomerResolutionInTx } from '@/lib/customerResolver';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';

type RouteContext = { params: Promise<{ slug: string; rideId: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug, rideId } = await ctx.params;
    if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

    const body = await req.json();
    const { bikeId, customerPhone, customerName, rentalType } = body;

    if (!bikeId || !customerPhone) {
      return NextResponse.json(
        { error: 'Missing bicycle selection or rider phone number.' },
        { status: 400 }
      );
    }

    const cleanPhone = customerPhone.replace(/\s+/g, '');
    const selectedRentalType: 'hourly' | 'daily' = rentalType === 'daily' ? 'daily' : 'hourly';

    // 1. Resolve approved business
    const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
    if (portalCheck.errorResponse || !portalCheck.business) {
      return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found or portal disabled' }, { status: 404 });
    }
    const businessId = portalCheck.business.id;
    const bizData = portalCheck.business.raw;

    // 2. Fetch Group Ride & enforce tenant ownership
    const rideRef = adminDb.collection('groupRides').doc(rideId);
    const rideSnap = await rideRef.get();
    if (!rideSnap.exists || rideSnap.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Group ride not found' }, { status: 404 });
    }
    const rideData = rideSnap.data()!;

    // 3. Verify user is enrolled as active participant
    const memberId = `${rideId}_${cleanPhone}`;
    const memberRef = adminDb.collection('groupRideMembers').doc(memberId);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists || memberSnap.data()?.status !== 'ACTIVE') {
      return NextResponse.json(
        { error: 'You must join this group ride before reserving a bike.' },
        { status: 403 }
      );
    }

    // 4. Calculate Scheduled Window & Date Locking
    const rideScheduledDate = rideData.scheduledAt?.toDate
      ? rideData.scheduledAt.toDate()
      : new Date(rideData.scheduledAt);
    
    // East Africa Time (UTC+3) calendar day string YYYY-MM-DD
    const eatDate = new Date(rideScheduledDate.getTime() + 3 * 3600 * 1000);
    const scheduledDateStr = eatDate.toISOString().slice(0, 10);
    const durationMinutes = rideData.estimatedDurationMinutes || 120;
    const isDaily = selectedRentalType === 'daily';

    // Full-day pass reserves for the entire calendar day
    const dayStartMs = new Date(scheduledDateStr + 'T00:00:00+03:00').getTime();
    const dayEndMs = new Date(scheduledDateStr + 'T23:59:59+03:00').getTime();

    const startMs = isDaily ? dayStartMs : rideScheduledDate.getTime();
    const endMs = isDaily ? dayEndMs : rideScheduledDate.getTime() + durationMinutes * 60 * 1000;

    // 5. Check Bike Conflict Matrix with full-day and cross-ride lock enforcement
    const conflictResult = await checkBikeAvailabilityConflict(
      businessId,
      bikeId,
      startMs,
      endMs,
      undefined,
      {
        rentalType: selectedRentalType,
        scheduledDate: scheduledDateStr,
        groupRideId: rideId,
        customerPhone: cleanPhone,
      }
    );

    if (conflictResult.hasConflict) {
      return NextResponse.json(
        { error: conflictResult.reason || 'Bicycle is not available for this ride schedule.' },
        { status: 409 }
      );
    }

    // 6. Fetch Bike details
    const bikeRef = adminDb.collection('bikes').doc(bikeId);
    const bikeSnap = await bikeRef.get();
    if (!bikeSnap.exists) {
      return NextResponse.json({ error: 'Bike not found.' }, { status: 404 });
    }
    const bikeData = bikeSnap.data()!;

    // 7. Check 25-Minute Server Lock
    const now = Date.now();
    const isWithin25Minutes = startMs - now <= 25 * 60 * 1000 && startMs - now >= -3600000;

    // 8. Generate 6-digit secure PIN and Booking Code
    const pin = crypto.randomInt(100000, 1000000).toString();
    const randomCode = Math.floor(1000 + Math.random() * 9000).toString();
    const bookingCode = `GRP-${randomCode}`;

    // Pricing calculation
    const hourlyRate = bikeData.hourlyRate || bizData.settings?.pricing?.hourlyRate || 50;
    const dailyRate = bikeData.dailyRate || bizData.settings?.pricing?.dailyRate || 300;
    const expectedFare = isDaily ? dailyRate : Math.ceil(durationMinutes / 60) * hourlyRate;

    const bookingRef = adminDb.collection('bookings').doc();

    await adminDb.runTransaction(async (transaction) => {
      // Atomic double-booking check inside transaction for the same group ride
      const [conflictMemberSnap, customerCandidate] = await Promise.all([
        transaction.get(
          adminDb!.collection('groupRideMembers')
            .where('groupRideId', '==', rideId)
            .where('selectedBikeId', '==', bikeId)
            .where('status', '==', 'ACTIVE')
        ),
        prepareCustomerResolutionInTx(transaction, businessId, cleanPhone),
      ]);
      const isClaimedByOther = conflictMemberSnap.docs.some((d) => d.id !== memberId);
      if (isClaimedByOther) {
        throw new Error('This bicycle was just chosen by another rider in this group ride. Please choose a different bike.');
      }

      const resolvedCustomer = commitCustomerResolutionInTx(transaction, customerCandidate, {
        businessId,
        phone: cleanPhone,
        name: customerName || memberSnap.data()?.customerName || 'Group Rider',
      });

      // Create Linked Group Ride Booking Record
      transaction.set(bookingRef, {
        id: bookingRef.id,
        businessId,
        bookingCode,
        bookingType: 'GROUP_RIDE',
        groupRideId: rideId,
        groupRideTitle: rideData.title,
        customerId: resolvedCustomer.customerId,
        customerName: customerName || memberSnap.data()?.customerName || 'Group Rider',
        customerPhone: resolvedCustomer.localPhone || cleanPhone,
        canonicalCustomerPhone: resolvedCustomer.canonicalPhone || null,
        bikeId,
        bikeCode: bikeData.bikeCode,
        bikeName: bikeData.name,
        scheduledDate: scheduledDateStr,
        scheduledStartAt: Timestamp.fromMillis(startMs),
        scheduledEndAt: Timestamp.fromMillis(endMs),
        actualStartAt: null,
        actualReturnAt: null,
        bookingStatus: 'CONFIRMED',
        paymentStatus: 'PENDING',
        amountExpected: expectedFare,
        amountPaid: 0,
        hourlyRate,
        dailyRate,
        rentalType: selectedRentalType,
        durationMinutes: null,
        totalFare: null,
        reservationPin: pin,
        isSelfService: true,
        // Hold lock expires after scheduled ride end or day end
        reservationExpiresAt: Timestamp.fromMillis(endMs + 30 * 60 * 1000),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Update Member Record with Selected Bike & Booking Reference
      transaction.update(memberRef, {
        customerId: resolvedCustomer.customerId,
        selectedBikeId: bikeId,
        selectedBikeCode: bikeData.bikeCode,
        selectedBikeName: bikeData.name,
        rentalType: selectedRentalType,
        scheduledDate: scheduledDateStr,
        bookingId: bookingRef.id,
        bookingCode,
        reservationPin: pin,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Update Bike Document: Add date to scheduledDates and apply 25-minute transition if imminent
      const bikeUpdate: Record<string, any> = {
        scheduledDates: FieldValue.arrayUnion(scheduledDateStr),
        currentBookingId: bookingRef.id,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (isWithin25Minutes) {
        bikeUpdate.status = 'GROUP_RIDE_RESERVED';
        bikeUpdate.reservedForGroupRideId = rideId;
        bikeUpdate.reservedForGroupRideTitle = rideData.title;
        bikeUpdate.reservedRiderName = customerName || memberSnap.data()?.customerName || 'Group Rider';
        bikeUpdate.reservedRiderPhone = cleanPhone;
        bikeUpdate.reservedRideStartAt = Timestamp.fromMillis(startMs);
      }
      transaction.set(bikeRef, bikeUpdate, { merge: true });
    });

    return NextResponse.json({
      success: true,
      message: `Bike ${bikeData.bikeCode} (${bikeData.name}) reserved for ${rideData.title}!`,
      bookingId: bookingRef.id,
      bookingCode,
      reservationPin: pin,
      bikeName: bikeData.name,
      bikeCode: bikeData.bikeCode,
    });
  } catch (err: unknown) {
    console.error('Group ride bike selection error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to allocate bike for group ride' },
      { status: 500 }
    );
  }
}
