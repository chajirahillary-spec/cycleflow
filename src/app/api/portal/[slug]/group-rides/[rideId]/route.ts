import { NextResponse, NextRequest } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { calculateDistanceKm, calculateGroupRidePoints, EGERTON_COORDINATES } from '@/lib/groupRides';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

function maskPhone(phone: string, isSelf: boolean): string {
  if (isSelf || !phone) return phone;
  if (phone.length <= 6) return phone;
  return `${phone.slice(0, 4)}***${phone.slice(-3)}`;
}

export async function GET(req: Request, ctx: { params: Promise<{ slug: string; rideId: string }> }) {
  const { slug, rideId } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_PUBLIC');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Not found or portal disabled' }, { status: 404 });
  }
  const businessId = portalCheck.business.id;

  const { searchParams } = new URL(req.url);
  const userPhone = searchParams.get('phone') || '';

  try {
    const rideRef = adminDb.collection('groupRides').doc(rideId);
    const rideSnap = await rideRef.get();

    if (!rideSnap.exists || rideSnap.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Group ride not found' }, { status: 404 });
    }

    const d = rideSnap.data()!;
    const rideLat = d.startLatitude ?? EGERTON_COORDINATES.latitude;
    const rideLng = d.startLongitude ?? EGERTON_COORDINATES.longitude;
    const distanceToStartKm = calculateDistanceKm(
      EGERTON_COORDINATES.latitude,
      EGERTON_COORDINATES.longitude,
      rideLat,
      rideLng
    );

    // Fetch members
    const membersSnap = await adminDb.collection('groupRideMembers')
      .where('groupRideId', '==', rideId)
      .where('status', '==', 'ACTIVE')
      .get();

    let userMembership: any = null;

    const members = membersSnap.docs.map((mDoc) => {
      const mData = mDoc.data();
      const isSelf = userPhone && mData.customerPhone === userPhone;
      if (isSelf) {
        userMembership = {
          id: mDoc.id,
          role: mData.role,
          safetyGuidelineVersion: mData.safetyGuidelineVersion,
          safetyAcknowledgedAt: mData.safetyAcknowledgedAt?.toDate?.()?.toISOString() ?? null,
          pointsAwarded: mData.pointsAwarded ?? null,
          selectedBikeId: mData.selectedBikeId ?? null,
          selectedBikeCode: mData.selectedBikeCode ?? null,
          selectedBikeName: mData.selectedBikeName ?? null,
          rentalType: mData.rentalType ?? null,
          bookingId: mData.bookingId ?? null,
          bookingCode: mData.bookingCode ?? null,
          reservationPin: mData.reservationPin ?? null,
        };
      }

      return {
        id: mDoc.id,
        customerName: mData.customerName,
        customerPhoneMasked: maskPhone(mData.customerPhone, Boolean(isSelf)),
        role: mData.role || 'MEMBER',
        joinedAt: mData.joinedAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
        isOrganizer: mData.role === 'ORGANIZER',
        selectedBikeCode: mData.selectedBikeCode ?? null,
      };
    });

    // Check latest safety guidelines version
    const safetyDoc = await adminDb.collection('safetyGuidelines').doc('groupRide').get();
    const activeSafetyVersion = safetyDoc.exists ? (safetyDoc.data()?.version || 1) : 1;

    // Fetch up to 3 recent messages for live preview (Section 30)
    const messagesSnap = await adminDb.collection('groupRideMessages')
      .where('groupRideId', '==', rideId)
      .limit(10)
      .get()
      .catch(() => ({ docs: [] } as any));

    const recentMessages = messagesSnap.docs.map((doc: any) => {
      const md = doc.data();
      return {
        id: doc.id,
        senderName: md.senderName || 'Rider',
        message: md.message || '',
        isAnnouncement: Boolean(md.isAnnouncement),
        createdAt: md.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      };
    }).sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 3);

    return NextResponse.json({
      ride: {
        id: rideSnap.id,
        businessId: d.businessId,
        title: d.title,
        description: d.description || '',
        routeName: d.routeName || '',
        startLocationName: d.startLocationName || d.meetingPoint || 'Egerton Station',
        startLatitude: rideLat,
        startLongitude: rideLng,
        destinationName: d.destinationName || '',
        distanceKm: d.distanceKm || 10,
        estimatedDurationMinutes: d.estimatedDurationMinutes || 60,
        distanceToStartKm,
        meetingPoint: d.startLocationName || d.meetingPoint || 'Egerton Station',
        scheduledAt: d.scheduledAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
        startedAt: d.startedAt?.toDate?.()?.toISOString() ?? null,
        completedAt: d.completedAt?.toDate?.()?.toISOString() ?? null,
        maxParticipants: d.maxParticipants || 20,
        currentParticipantsCount: members.length,
        difficulty: d.difficulty || 'Easy',
        pace: d.pace || 'Moderate (15-20 km/h)',
        status: d.status || 'PUBLISHED',
        ...(userPhone && d.organizerPhone === userPhone ? { organizerPhone: d.organizerPhone } : {}),
        organizerPhoneMasked: maskPhone(d.organizerPhone, userPhone === d.organizerPhone),
        organizerName: d.organizerName,
        requiredGear: d.requiredGear || ['Helmet', 'Water Bottle'],
        coverImageUrl: d.coverImageUrl || null,
        basePointsReward: d.basePointsReward || 10,
        distancePointsReward: d.distancePointsReward || 2,
        organizerBonusPoints: d.organizerBonusPoints || 5,
        safetyGuidelineVersion: d.safetyGuidelineVersion || 1,
        cancellationReason: d.cancellationReason || null,
        createdAt: d.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      },
      members,
      recentMessages,
      currentUser: {
        isMember: Boolean(userMembership),
        isOrganizer: Boolean(userPhone && d.organizerPhone === userPhone),
        membership: userMembership,
        needsSafetyReacknowledgement: userMembership
          ? userMembership.safetyGuidelineVersion < activeSafetyVersion
          : false,
      },
      activeSafetyVersion,
    });
  } catch (err: unknown) {
    console.error('Group ride detail GET error:', err);
    return NextResponse.json({ error: 'Failed to fetch ride details' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ slug: string; rideId: string }> }) {
  const { slug, rideId } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const rateCheck = rateLimit(req, { limit: 20, windowMs: 60000, keyPrefix: 'group-ride-patch' });
  if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

  const { requireApprovedPortalBusiness } = await import('@/lib/mpesa/business');
  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Not found or portal disabled' }, { status: 404 });
  }
  const businessId = portalCheck.business.id;

  try {
    const body = await req.json();
    const { action, callerPhone, cancellationReason, title, description, startLocationName, scheduledAt } = body;

    const rideRef = adminDb.collection('groupRides').doc(rideId);
    const rideSnap = await rideRef.get();

    if (!rideSnap.exists || rideSnap.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Ride not found' }, { status: 404 });
    }

    const rideData = rideSnap.data()!;

    // Security Gate: Verify server staff session (matching tenant + permission) OR organizer phone match
    const { hasAuthPermission } = await import('@/lib/groupCheckoutAuth');
    const staffAuth = req.headers.get('Authorization')?.startsWith('Bearer ')
      ? await verifyApiAuth(req).catch(() => null)
      : null;
    const isStaff = Boolean(
      staffAuth &&
        !staffAuth.errorResponse &&
        staffAuth.authContext &&
        (staffAuth.authContext.isPlatformAdmin ||
          (staffAuth.authContext.businessId === businessId &&
            hasAuthPermission(staffAuth.authContext, 'MANAGE_GROUP_RIDES')))
    );

    if (!isStaff) {
      if (!callerPhone || rideData.organizerPhone !== callerPhone) {
        return NextResponse.json({ error: 'Forbidden: Only the ride organizer or authorized staff can modify or update the ride state.' }, { status: 403 });
      }
    }

    // ── ACTION: START RIDE ───────────────────────────────────────────────────
    if (action === 'start') {
      if (rideData.status === 'COMPLETED' || rideData.status === 'CANCELLED') {
        return NextResponse.json({ error: `Cannot start a ride with status ${rideData.status}` }, { status: 400 });
      }

      await rideRef.update({
        status: 'IN_PROGRESS',
        startedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Post announcement
      await adminDb.collection('groupRideMessages').add({
        groupRideId: rideId,
        businessId,
        senderPhone: callerPhone || rideData.organizerPhone,
        senderName: rideData.organizerName,
        senderRole: 'ORGANIZER',
        message: '🏁 Ride has officially started! Stay together, follow your lead rider, and ride safe!',
        isAnnouncement: true,
        createdAt: FieldValue.serverTimestamp(),
      });

      return NextResponse.json({ success: true, status: 'IN_PROGRESS' });
    }

    // ── ACTION: COMPLETE RIDE (LOYALTY REWARDS DISTRIBUTION) ────────────────
    if (action === 'complete') {
      if (rideData.status === 'COMPLETED') {
        return NextResponse.json({ error: 'This ride has already been completed.' }, { status: 400 });
      }

      const dist = rideData.distanceKm || 10;
      const pointsConfig = calculateGroupRidePoints(dist, false);

      // Fetch all active members
      const membersSnap = await adminDb.collection('groupRideMembers')
        .where('groupRideId', '==', rideId)
        .where('status', '==', 'ACTIVE')
        .get();

      const completionTimestamp = Timestamp.now();

      // Pre-fetch customer documents by phone in batches of 30 outside the transaction
      const uniquePhones = Array.from(
        new Set(
          membersSnap.docs
            .map((d) => d.data().customerPhone as string)
            .filter(Boolean)
        )
      );
      const customerRefByPhone = new Map<string, FirebaseFirestore.DocumentReference>();
      for (let i = 0; i < uniquePhones.length; i += 30) {
        const batchPhones = uniquePhones.slice(i, i + 30);
        const custSnap = await adminDb
          .collection('customers')
          .where('businessId', '==', businessId)
          .where('phone', 'in', batchPhones)
          .get();
        for (const cDoc of custSnap.docs) {
          const phone = cDoc.data().phone;
          if (phone && !customerRefByPhone.has(phone)) {
            customerRefByPhone.set(phone, cDoc.ref);
          }
        }
      }

      await adminDb.runTransaction(async (transaction) => {
        // 1. ALL READS FIRST: Batch-fetch all idempotency ledger docs before any writes
        const memberEntries = membersSnap.docs.map((mDoc) => {
          const mData = mDoc.data();
          const isOrganizer = mData.role === 'ORGANIZER' || mData.customerPhone === rideData.organizerPhone;
          const memberPoints = calculateGroupRidePoints(dist, isOrganizer);
          const idempotencyKey = `GROUP_RIDE_${rideId}_${mData.customerPhone}`;
          const ledgerDocRef = adminDb!.collection('loyaltyTransactions').doc(idempotencyKey);
          return { mDoc, mData, memberPoints, idempotencyKey, ledgerDocRef };
        });

        const ledgerSnaps =
          memberEntries.length > 0
            ? await transaction.getAll(...memberEntries.map((e) => e.ledgerDocRef))
            : [];

        // 2. ALL WRITES SECOND: Update ride status to COMPLETED
        transaction.update(rideRef, {
          status: 'COMPLETED',
          completedAt: completionTimestamp,
          updatedAt: FieldValue.serverTimestamp(),
        });

        // 3. Award loyalty points to each active participant
        for (let i = 0; i < memberEntries.length; i++) {
          const { mDoc, mData, memberPoints, idempotencyKey, ledgerDocRef } = memberEntries[i];
          const ledgerSnap = ledgerSnaps[i];

          if (!ledgerSnap.exists) {
            const custRef = customerRefByPhone.get(mData.customerPhone) || null;
            const customerId = custRef ? custRef.id : null;

            if (custRef) {
              // Bump customer's loyalty ledger
              transaction.update(custRef, {
                loyaltyPoints: FieldValue.increment(memberPoints.totalPoints),
                lifetimePoints: FieldValue.increment(memberPoints.totalPoints),
                updatedAt: FieldValue.serverTimestamp(),
              });
            }

            // Write ledger entry
            transaction.set(ledgerDocRef, {
              id: idempotencyKey,
              businessId,
              customerId,
              customerPhone: mData.customerPhone,
              customerName: mData.customerName,
              type: 'EARN',
              points: memberPoints.totalPoints,
              reason: `Group ride completion: "${rideData.title}" (${dist} km)`,
              metadata: {
                groupRideId: rideId,
                rideTitle: rideData.title,
                distanceKm: dist,
                basePoints: memberPoints.basePoints,
                distanceBonus: memberPoints.distanceBonus,
                organizerBonus: memberPoints.organizerBonus,
              },
              createdAt: FieldValue.serverTimestamp(),
            });

            // Update member document with awarded points
            transaction.update(mDoc.ref, {
              completedAt: completionTimestamp,
              pointsAwarded: memberPoints.totalPoints,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }

        // Post chat announcement
        const chatDocRef = adminDb!.collection('groupRideMessages').doc();
        transaction.set(chatDocRef, {
          id: chatDocRef.id,
          groupRideId: rideId,
          businessId,
          senderPhone: callerPhone || rideData.organizerPhone,
          senderName: rideData.organizerName,
          senderRole: 'ORGANIZER',
          message: `🎉 Ride completed! Thank you all for coming out. ${pointsConfig.totalPoints} PedalPoints have been credited to your loyalty accounts!`,
          isAnnouncement: true,
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      return NextResponse.json({
        success: true,
        message: `Ride completed! Awarded points to ${membersSnap.docs.length} participants.`,
        status: 'COMPLETED',
      });
    }

    // ── ACTION: CANCEL RIDE ──────────────────────────────────────────────────
    if (action === 'cancel') {
      if (rideData.status === 'COMPLETED') {
        return NextResponse.json({ error: 'Cannot cancel a completed ride.' }, { status: 400 });
      }

      await rideRef.update({
        status: 'CANCELLED',
        cancellationReason: cancellationReason || 'Cancelled by organizer',
        cancelledAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      await adminDb.collection('groupRideMessages').add({
        groupRideId: rideId,
        businessId,
        senderPhone: callerPhone || rideData.organizerPhone,
        senderName: rideData.organizerName,
        senderRole: 'ORGANIZER',
        message: `⚠️ This ride has been cancelled by the organizer. Reason: ${cancellationReason || 'No reason provided'}.`,
        isAnnouncement: true,
        createdAt: FieldValue.serverTimestamp(),
      });

      return NextResponse.json({ success: true, status: 'CANCELLED' });
    }

    // ── ACTION: UPDATE DETAILS ──────────────────────────────────────────────
    if (action === 'update') {
      const updates: Record<string, any> = { updatedAt: FieldValue.serverTimestamp() };
      if (title) updates.title = title.trim();
      if (description !== undefined) updates.description = description.trim();
      if (startLocationName) updates.startLocationName = startLocationName.trim();
      if (scheduledAt) updates.scheduledAt = Timestamp.fromDate(new Date(scheduledAt));

      await rideRef.update(updates);
      return NextResponse.json({ success: true, message: 'Ride details updated successfully' });
    }

    return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (err: unknown) {
    console.error('Group ride PATCH error:', err);
    return NextResponse.json({ error: 'Failed to update ride' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ slug: string; rideId: string }> }) {
  const { slug, rideId } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const rateCheck = rateLimit(req, { limit: 10, windowMs: 60000, keyPrefix: 'group-ride-delete' });
  if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

  try {
    // Verify business
    const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
    if (portalCheck.errorResponse || !portalCheck.business) {
      return portalCheck.errorResponse || NextResponse.json({ error: 'Business not found' }, { status: 404 });
    }
    const businessId = portalCheck.business.id;

    const rideRef = adminDb.collection('groupRides').doc(rideId);
    const rideDoc = await rideRef.get();
    if (!rideDoc.exists || rideDoc.data()?.businessId !== businessId) {
      return NextResponse.json({ error: 'Ride not found' }, { status: 404 });
    }

    // Security Gate: Staff or Organizer only
    const { hasAuthPermission } = await import('@/lib/groupCheckoutAuth');
    const staffAuth = req.headers.get('Authorization')?.startsWith('Bearer ')
      ? await verifyApiAuth(req).catch(() => null)
      : null;
    const isStaff = Boolean(
      staffAuth &&
        !staffAuth.errorResponse &&
        staffAuth.authContext &&
        (staffAuth.authContext.isPlatformAdmin ||
          (staffAuth.authContext.businessId === businessId &&
            hasAuthPermission(staffAuth.authContext, 'MANAGE_GROUP_RIDES')))
    );

    const url = new URL(req.url);
    const callerPhone = url.searchParams.get('phone');
    const isOrganizer = callerPhone && rideDoc.data()?.organizerPhone === callerPhone;

    if (!isStaff && !isOrganizer) {
      return NextResponse.json({ error: 'Forbidden: Only the ride organizer or authorized staff can delete this group ride.' }, { status: 403 });
    }

    // Delete ride and all member docs
    const membersSnap = await adminDb.collection('groupRideMembers')
      .where('groupRideId', '==', rideId).get();
    const msgSnap = await adminDb.collection('groupRideMessages')
      .where('groupRideId', '==', rideId).get();
    
    const batch = adminDb.batch();
    membersSnap.docs.forEach((d) => batch.delete(d.ref));
    msgSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(rideRef);
    await batch.commit();

    return NextResponse.json({ success: true, message: 'Group ride deleted successfully' });
  } catch (err: unknown) {
    console.error('Delete group ride error:', err);
    return NextResponse.json({ error: 'Failed to delete ride' }, { status: 500 });
  }
}

