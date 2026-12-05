import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';

type RouteContext = { params: Promise<{ slug: string; rideId: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug, rideId } = await ctx.params;
    if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

    const body = await req.json();
    const { customerPhone } = body;

    if (!customerPhone) {
      return NextResponse.json({ error: 'Customer phone number is required' }, { status: 400 });
    }

    const cleanPhone = customerPhone.replace(/\s+/g, '');

    // 1. Resolve approved business
    const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
    if (portalCheck.errorResponse || !portalCheck.business) {
      return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found or portal disabled' }, { status: 404 });
    }
    const businessId = portalCheck.business.id;

    // 2. Verify group ride exists, belongs to org, and is IN_PROGRESS
    const rideRef = adminDb.collection('groupRides').doc(rideId);
    const rideSnap = await rideRef.get();
    if (!rideSnap.exists || rideSnap.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Group ride not found' }, { status: 404 });
    }
    const rideData = rideSnap.data()!;

    if (rideData.status !== 'IN_PROGRESS') {
      return NextResponse.json(
        { error: `Cannot start individual ride. Group ride status is '${rideData.status}'. The organizer must start the group ride first.` },
        { status: 400 }
      );
    }

    // 3. Verify member enrollment
    const memberId = `${rideId}_${cleanPhone}`;
    const memberRef = adminDb.collection('groupRideMembers').doc(memberId);
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists || memberSnap.data()?.status !== 'ACTIVE') {
      return NextResponse.json({ error: 'You are not enrolled in this ride' }, { status: 403 });
    }
    const memberData = memberSnap.data()!;

    // 4. Find linked booking
    let bookingId = memberData.bookingId;
    let bookingRef = bookingId ? adminDb.collection('bookings').doc(bookingId) : null;
    let bookingSnap = bookingRef ? await bookingRef.get() : null;

    if (!bookingSnap?.exists) {
      // Fallback query
      const q = await adminDb.collection('bookings')
        .where('businessId', '==', businessId)
        .where('customerPhone', '==', cleanPhone)
        .where('groupRideId', '==', rideId)
        .where('bookingStatus', 'in', ['CONFIRMED', 'PENDING', 'SCHEDULED'])
        .limit(1)
        .get();
      if (!q.empty) {
        bookingRef = q.docs[0].ref;
        bookingSnap = q.docs[0];
        bookingId = q.docs[0].id;
      }
    }

    if (!bookingSnap?.exists || !bookingRef) {
      return NextResponse.json(
        { error: 'No bike reservation found. Please select a bike first.' },
        { status: 404 }
      );
    }

    const booking = bookingSnap.data()!;

    // Check if already active
    if (booking.bookingStatus === 'ACTIVE') {
      return NextResponse.json({
        success: true,
        alreadyActive: true,
        bookingId,
        bookingCode: booking.bookingCode,
        actualStartAt: booking.actualStartAt?.toDate?.()?.toISOString() || new Date().toISOString(),
        message: 'Your ride is already active!',
      });
    }

    if (!['CONFIRMED', 'PENDING', 'SCHEDULED'].includes(booking.bookingStatus)) {
      return NextResponse.json(
        { error: `Cannot start ride with booking status '${booking.bookingStatus}'.` },
        { status: 400 }
      );
    }

    // 5. Start the individual ride in a transaction
    await adminDb.runTransaction(async (transaction) => {
      const bSnap = await transaction.get(bookingRef!);
      if (!bSnap.exists) throw new Error('Booking not found');

      const b = bSnap.data()!;
      if (b.bookingStatus === 'ACTIVE') return; // Idempotent

      if (!['CONFIRMED', 'PENDING', 'SCHEDULED'].includes(b.bookingStatus)) {
        throw new Error(`Cannot start ride with status '${b.bookingStatus}'.`);
      }

      // Update booking to ACTIVE
      transaction.update(bookingRef!, {
        bookingStatus: 'ACTIVE',
        actualStartAt: FieldValue.serverTimestamp(),
        claimedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Update bike to RENTED
      if (b.bikeId) {
        const bikeRef = adminDb!.collection('bikes').doc(b.bikeId);
        transaction.update(bikeRef, {
          status: 'RENTED',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: 'Your ride has started! Ride safe.',
      bookingId,
      bookingCode: booking.bookingCode,
      bikeCode: booking.bikeCode || memberData.selectedBikeCode,
      bikeName: booking.bikeName || memberData.selectedBikeName,
      actualStartAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    console.error('Start participant ride error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to start ride' },
      { status: 500 }
    );
  }
}
