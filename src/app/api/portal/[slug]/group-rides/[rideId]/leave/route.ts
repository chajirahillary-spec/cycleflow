import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';

export async function POST(req: Request, ctx: { params: Promise<{ slug: string; rideId: string }> }) {
  const { slug, rideId } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Not found or portal disabled' }, { status: 404 });
  }
  const businessId = portalCheck.business.id;

  try {
    const body = await req.json();
    const { customerPhone } = body;

    if (!customerPhone) {
      return NextResponse.json({ error: 'Customer phone is required' }, { status: 400 });
    }

    const memberId = `${rideId}_${customerPhone}`;
    const memberRef = adminDb.collection('groupRideMembers').doc(memberId);
    const memberSnap = await memberRef.get();

    if (!memberSnap.exists || memberSnap.data()?.status !== 'ACTIVE' || (memberSnap.data()?.businessId && memberSnap.data()?.businessId !== businessId)) {
      return NextResponse.json({ error: 'You are not an active participant in this ride.' }, { status: 400 });
    }

    const mData = memberSnap.data()!;
    if (mData.role === 'ORGANIZER') {
      return NextResponse.json({ error: 'Organizers cannot leave the ride. You can cancel the ride from the ride details screen if you need to.' }, { status: 400 });
    }

    const rideRef = adminDb.collection('groupRides').doc(rideId);
    const rideSnap = await rideRef.get();

    if (!rideSnap.exists || rideSnap.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Ride not found' }, { status: 404 });
    }

    const rideData = rideSnap.data()!;
    if (rideData.status === 'IN_PROGRESS' || rideData.status === 'COMPLETED') {
      return NextResponse.json({ error: `Cannot leave a ride that is already ${rideData.status.toLowerCase()}.` }, { status: 400 });
    }

    await adminDb.runTransaction(async (transaction) => {
      // Release any allocated bike and cancel linked booking
      if (mData.bookingId) {
        const bookingRef = adminDb!.collection('bookings').doc(mData.bookingId);
        transaction.update(bookingRef, {
          bookingStatus: 'CANCELLED',
          cancellationReason: 'Rider left group ride',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (mData.selectedBikeId) {
        const bikeDocRef = adminDb!.collection('bikes').doc(mData.selectedBikeId);
        const bikeSnap = await transaction.get(bikeDocRef);
        const rideScheduledDate = rideData.scheduledAt?.toDate
          ? rideData.scheduledAt.toDate()
          : new Date(rideData.scheduledAt);
        const eatDate = new Date(rideScheduledDate.getTime() + 3 * 3600 * 1000);
        const scheduledDateStr = mData.scheduledDate || eatDate.toISOString().slice(0, 10);

        const bikeUpdate: Record<string, any> = {
          scheduledDates: FieldValue.arrayRemove(scheduledDateStr),
          updatedAt: FieldValue.serverTimestamp(),
        };
        if (
          bikeSnap.exists &&
          bikeSnap.data()?.status === 'GROUP_RIDE_RESERVED' &&
          bikeSnap.data()?.reservedForGroupRideId === rideId
        ) {
          bikeUpdate.status = 'AVAILABLE';
          bikeUpdate.reservedForGroupRideId = FieldValue.delete();
          bikeUpdate.reservedForGroupRideTitle = FieldValue.delete();
          bikeUpdate.reservedRiderName = FieldValue.delete();
          bikeUpdate.reservedRiderPhone = FieldValue.delete();
          bikeUpdate.reservedRideStartAt = FieldValue.delete();
        }

        transaction.set(bikeDocRef, bikeUpdate, { merge: true });
      }

      // Set member status to LEFT
      transaction.update(memberRef, {
        status: 'LEFT',
        selectedBikeId: null,
        selectedBikeCode: null,
        selectedBikeName: null,
        bookingId: null,
        bookingCode: null,
        leftAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Recalculate remaining active members
      const activeMembersSnap = await transaction.get(
        adminDb!.collection('groupRideMembers')
          .where('groupRideId', '==', rideId)
          .where('status', '==', 'ACTIVE')
      );

      const remainingCount = Math.max(0, activeMembersSnap.docs.filter((d) => d.id !== memberId).length);
      const newStatus = rideData.status === 'FULL' ? 'PUBLISHED' : rideData.status;

      transaction.update(rideRef, {
        currentParticipantsCount: remainingCount,
        status: newStatus,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Post chat notice
      const chatDocRef = adminDb!.collection('groupRideMessages').doc();
      transaction.set(chatDocRef, {
        id: chatDocRef.id,
        groupRideId: rideId,
        businessId,
        senderPhone: 'SYSTEM',
        senderName: 'Cycleflow Bot',
        message: `${mData.customerName} has left the ride. A spot has opened up!`,
        isAnnouncement: false,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({ success: true, message: 'You have left the group ride.' });
  } catch (err: unknown) {
    console.error('Group ride leave POST error:', err);
    return NextResponse.json({ error: 'Failed to leave ride' }, { status: 500 });
  }
}
