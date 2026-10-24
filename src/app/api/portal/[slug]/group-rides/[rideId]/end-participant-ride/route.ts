import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { calculateGroupRidePoints } from '@/lib/groupRides';

type RouteContext = { params: Promise<{ slug: string; rideId: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug, rideId } = await ctx.params;
    if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

    const body = await req.json();
    const { customerPhone, bookingId, rating, comment } = body;

    if (!customerPhone) {
      return NextResponse.json({ error: 'Customer phone number is required' }, { status: 400 });
    }

    const cleanPhone = customerPhone.replace(/\s+/g, '');

    // 1. Resolve business
    let bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (snap.empty) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
      bizDoc = snap.docs[0];
    }
    const businessId = bizDoc.id;
    const bizData = bizDoc.data()!;

    // 2. Fetch Group Ride
    const rideRef = adminDb.collection('groupRides').doc(rideId);
    const rideSnap = await rideRef.get();
    if (!rideSnap.exists) {
      return NextResponse.json({ error: 'Group ride not found' }, { status: 404 });
    }
    const rideData = rideSnap.data()!;

    // 3. Find participant member record
    const memberId = `${rideId}_${cleanPhone}`;
    const memberRef = adminDb.collection('groupRideMembers').doc(memberId);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) {
      return NextResponse.json({ error: 'Participant not enrolled in this ride' }, { status: 404 });
    }
    const memberData = memberSnap.data()!;

    // 4. Find linked booking record
    let targetBookingId = bookingId || memberData.bookingId;
    let bookingRef = targetBookingId ? adminDb.collection('bookings').doc(targetBookingId) : null;
    let bookingSnap = bookingRef ? await bookingRef.get() : null;

    if (!bookingSnap?.exists) {
      // Lookup booking by query if not stored directly
      const q = await adminDb
        .collection('bookings')
        .where('businessId', '==', businessId)
        .where('customerPhone', '==', cleanPhone)
        .where('groupRideId', '==', rideId)
        .limit(1)
        .get();

      if (!q.empty) {
        bookingRef = q.docs[0].ref;
        bookingSnap = q.docs[0];
      }
    }

    const now = Date.now();
    let finalFare = 0;
    let durationMinutes = 60;
    let bikeId: string | null = null;
    let bikeCode: string | null = null;
    let bikeName: string | null = null;

    const pointsCalc = calculateGroupRidePoints(
      rideData.distanceKm || 15,
      memberData.role === 'ORGANIZER' || cleanPhone === rideData.organizerPhone
    );
    const earnedPoints = pointsCalc.totalPoints;

    await adminDb.runTransaction(async (transaction) => {
      // If a bike was booked for this group ride
      if (bookingSnap && bookingSnap.exists && bookingRef) {
        const b = bookingSnap.data()!;
        bikeId = b.bikeId;
        bikeCode = b.bikeCode;
        bikeName = b.bikeName;

        const startMs = b.actualStartAt?.toMillis
          ? b.actualStartAt.toMillis()
          : (b.scheduledStartAt?.toMillis ? b.scheduledStartAt.toMillis() : now - 3600000);

        durationMinutes = Math.max(1, Math.round((now - startMs) / 60000));

        if (b.rentalType === 'daily') {
          finalFare = b.dailyRate || 300;
        } else {
          const hourlyRate = b.hourlyRate || 50;
          const hours = Math.ceil(durationMinutes / 60);
          finalFare = hours * hourlyRate;
        }

        // Update booking to COMPLETED, paymentStatus PENDING at station (Section 54, 83)
        transaction.update(bookingRef, {
          actualReturnAt: FieldValue.serverTimestamp(),
          durationMinutes,
          totalFare: finalFare,
          bookingStatus: 'COMPLETED',
          paymentStatus: 'PENDING',
          loyaltyPointsEarned: earnedPoints,
          isReviewed: Boolean(rating),
          updatedAt: FieldValue.serverTimestamp(),
        });

        // Release bike back to AVAILABLE (Section 38 & 43)
        if (bikeId) {
          const bikeDocRef = adminDb!.collection('bikes').doc(bikeId);
          transaction.update(bikeDocRef, {
            status: 'AVAILABLE',
            reservedForGroupRideId: FieldValue.delete(),
            reservedForGroupRideTitle: FieldValue.delete(),
            reservedRiderName: FieldValue.delete(),
            reservedRiderPhone: FieldValue.delete(),
            reservedRideStartAt: FieldValue.delete(),
            totalRentals: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      // Mark member completedAt
      transaction.update(memberRef, {
        completedAt: FieldValue.serverTimestamp(),
        pointsAwarded: earnedPoints,
        finalFare,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Award loyalty points to customer record (Section 56)
      const custQuery = await adminDb!.collection('customers')
        .where('businessId', '==', businessId)
        .where('phone', '==', cleanPhone)
        .limit(1)
        .get();

      if (!custQuery.empty) {
        const custDoc = custQuery.docs[0];
        const currentBalance = custDoc.data().loyaltyPoints || 0;
        const newBalance = currentBalance + earnedPoints;

        transaction.update(custDoc.ref, {
          loyaltyPoints: newBalance,
          lifetimePoints: FieldValue.increment(earnedPoints),
          updatedAt: FieldValue.serverTimestamp(),
        });

        // Create loyalty ledger transaction (Section 61)
        const ledgerRef = adminDb!.collection('loyaltyTransactions').doc();
        transaction.set(ledgerRef, {
          id: ledgerRef.id,
          businessId,
          customerId: custDoc.id,
          customerPhone: cleanPhone,
          type: 'EARN',
          points: earnedPoints,
          source: 'GROUP_RIDE_COMPLETION',
          rideId,
          description: `Group Ride Completion: ${rideData.title}`,
          balanceBefore: currentBalance,
          balanceAfter: newBalance,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      // If user provided a bike review (Section 53 & 86)
      if (bikeId && rating) {
        const cleanRating = Math.max(1, Math.min(5, Math.round(Number(rating))));
        const reviewRef = adminDb!.collection('reviews').doc();
        transaction.set(reviewRef, {
          id: reviewRef.id,
          businessId,
          bikeId,
          bikeCode,
          bikeName,
          rideId,
          bookingId: bookingSnap?.id || null,
          groupRideId: rideId,
          customerId: cleanPhone,
          customerName: memberData.customerName || 'Group Rider',
          rating: cleanRating,
          comment: comment ? String(comment).trim().slice(0, 500) : '',
          rentalType: 'group_ride',
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: 'Group ride ended successfully!',
      finalFare,
      durationMinutes,
      loyaltyPointsAwarded: earnedPoints,
      bikeCode,
      bikeName,
      paymentStatus: 'PENDING',
    });
  } catch (err: unknown) {
    console.error('End participant group ride error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to end group ride' },
      { status: 500 }
    );
  }
}
