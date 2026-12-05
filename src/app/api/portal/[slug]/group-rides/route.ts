import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { calculateDistanceKm, calculateGroupRidePoints, EGERTON_COORDINATES } from '@/lib/groupRides';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { GroupRideDifficulty, GroupRidePace } from '@/lib/types';

async function getBusinessId(slug: string, mode: 'PORTAL_PUBLIC' | 'PORTAL_OPERATION' = 'PORTAL_PUBLIC'): Promise<{ businessId: string | null; errorResponse?: NextResponse }> {
  const check = await requireApprovedPortalBusiness(slug, mode);
  if (check.errorResponse || !check.business) {
    return { businessId: null, errorResponse: check.errorResponse };
  }
  return { businessId: check.business.id };
}

export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const { businessId, errorResponse } = await getBusinessId(slug);
  if (!businessId) return errorResponse || NextResponse.json({ error: 'Not found or portal disabled' }, { status: 404 });

  const { searchParams } = new URL(req.url);
  const radiusKm = Number(searchParams.get('radius')) || 50; // 50 km default geographic discovery radius
  const userLat = Number(searchParams.get('lat')) || EGERTON_COORDINATES.latitude;
  const userLng = Number(searchParams.get('lng')) || EGERTON_COORDINATES.longitude;
  const difficultyFilter = searchParams.get('difficulty');
  const paceFilter = searchParams.get('pace');
  const statusFilter = searchParams.get('status'); // 'all', 'upcoming', or specific status
  const customerPhone = searchParams.get('phone');

  try {
    let snap: FirebaseFirestore.QuerySnapshot;
    try {
      snap = await adminDb.collection('groupRides')
        .where('businessId', '==', businessId)
        .orderBy('scheduledAt', 'desc')
        .limit(100)
        .get();
    } catch {
      snap = await adminDb.collection('groupRides')
        .where('businessId', '==', businessId)
        .limit(100)
        .get();
    }

    // Check if current user has an active upcoming ride (1-group-at-a-time rule)
    let userActiveRideId: string | null = null;
    if (customerPhone) {
      const memberSnap = await adminDb.collection('groupRideMembers')
        .where('businessId', '==', businessId)
        .where('customerPhone', '==', customerPhone)
        .where('status', '==', 'ACTIVE')
        .get();

      const memberRideIds = Array.from(
        new Set(memberSnap.docs.map((mDoc) => mDoc.data().groupRideId as string).filter(Boolean))
      );
      if (memberRideIds.length > 0) {
        const rideRefs = memberRideIds.map((id) => adminDb!.collection('groupRides').doc(id));
        const rideSnaps = await adminDb.getAll(...rideRefs);
        for (const rDoc of rideSnaps) {
          if (rDoc.exists) {
            const rStatus = rDoc.data()?.status;
            if (['PUBLISHED', 'FULL', 'IN_PROGRESS'].includes(rStatus)) {
              userActiveRideId = rDoc.id;
              break;
            }
          }
        }
      }
    }

    const allRides = snap.docs.map((doc) => {
      const d = doc.data();
      const rideLat = d.startLatitude ?? EGERTON_COORDINATES.latitude;
      const rideLng = d.startLongitude ?? EGERTON_COORDINATES.longitude;
      const distanceToStartKm = calculateDistanceKm(userLat, userLng, rideLat, rideLng);

      return {
        id: doc.id,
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
        completedAt: d.completedAt?.toDate?.()?.toISOString() ?? null,
        maxParticipants: d.maxParticipants || 20,
        currentParticipantsCount: d.currentParticipantsCount ?? (d.participants?.length || 0),
        difficulty: d.difficulty || 'Easy',
        pace: d.pace || 'Moderate (15-20 km/h)',
        status: d.status || 'PUBLISHED',
        organizerPhone: d.organizerPhone || '',
        organizerName: d.organizerName || 'Station Leader',
        requiredGear: d.requiredGear || ['Helmet', 'Water Bottle'],
        coverImageUrl: d.coverImageUrl || null,
        basePointsReward: d.basePointsReward || 10,
        distancePointsReward: d.distancePointsReward || 2,
        organizerBonusPoints: d.organizerBonusPoints || 5,
        safetyGuidelineVersion: d.safetyGuidelineVersion || 1,
        createdAt: d.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
      };
    });

    // Filter by geographic proximity (default 50 km radius)
    let filtered = allRides.filter((r) => r.distanceToStartKm <= radiusKm);

    // Filter by difficulty
    if (difficultyFilter && difficultyFilter !== 'ALL') {
      filtered = filtered.filter((r) => r.difficulty.toLowerCase() === difficultyFilter.toLowerCase());
    }

    // Filter by pace
    if (paceFilter && paceFilter !== 'ALL') {
      filtered = filtered.filter((r) => r.pace.toLowerCase().includes(paceFilter.toLowerCase()));
    }

    // Filter by status
    if (statusFilter === 'UPCOMING' || !statusFilter) {
      filtered = filtered.filter((r) => ['PUBLISHED', 'FULL', 'IN_PROGRESS'].includes(r.status));
      filtered.sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
    } else if (statusFilter === 'PAST') {
      filtered = filtered.filter((r) => ['COMPLETED', 'CANCELLED'].includes(r.status));
      filtered.sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime());
    } else if (statusFilter !== 'ALL') {
      filtered = filtered.filter((r) => r.status === statusFilter);
    }

    return NextResponse.json({
      rides: filtered,
      userActiveRideId,
      referenceLocation: EGERTON_COORDINATES,
      radiusKm,
    });
  } catch (err: unknown) {
    console.error('Group rides GET error:', err);
    return NextResponse.json({ error: 'Failed to fetch rides' }, { status: 500 });
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });

  const { businessId, errorResponse } = await getBusinessId(slug, 'PORTAL_OPERATION');
  if (!businessId) return errorResponse || NextResponse.json({ error: 'Not found or portal disabled' }, { status: 404 });

  try {
    const body = await req.json();
    const {
      title,
      description,
      routeName,
      startLocationName,
      startLatitude,
      startLongitude,
      destinationName,
      distanceKm,
      estimatedDurationMinutes,
      scheduledAt,
      maxParticipants,
      difficulty,
      pace,
      organizerPhone,
      organizerName,
      requiredGear,
      coverImageUrl,
      safetyGuidelineVersion,
    } = body;

    // Validation
    if (!title || !startLocationName || !scheduledAt || !organizerPhone || !organizerName) {
      return NextResponse.json({ error: 'Missing mandatory ride details' }, { status: 400 });
    }

    const dist = Number(distanceKm) || 10;
    const maxPart = Number(maxParticipants) || 15;
    const durMin = Number(estimatedDurationMinutes) || 60;
    const lat = Number(startLatitude) || EGERTON_COORDINATES.latitude;
    const lng = Number(startLongitude) || EGERTON_COORDINATES.longitude;

    // Fetch active safety guidelines version
    const safetyDoc = await adminDb.collection('safetyGuidelines').doc('groupRide').get();
    const activeSafetyVersion = safetyDoc.exists ? (safetyDoc.data()?.version || 1) : 1;

    if (!safetyGuidelineVersion || Number(safetyGuidelineVersion) < activeSafetyVersion) {
      return NextResponse.json({
        error: `You must acknowledge the latest Safety Guidelines (v${activeSafetyVersion}) before publishing a group ride.`,
        requiredVersion: activeSafetyVersion,
      }, { status: 400 });
    }

    // 1-group-at-a-time rule enforcement for organizer
    const activeMemberQuery = await adminDb.collection('groupRideMembers')
      .where('businessId', '==', businessId)
      .where('customerPhone', '==', organizerPhone)
      .where('status', '==', 'ACTIVE')
      .get();

    const activeRideIds = Array.from(
      new Set(activeMemberQuery.docs.map((doc) => doc.data().groupRideId as string).filter(Boolean))
    );
    if (activeRideIds.length > 0) {
      const rideRefs = activeRideIds.map((id) => adminDb!.collection('groupRides').doc(id));
      const rideDocs = await adminDb.getAll(...rideRefs);
      for (const rideDoc of rideDocs) {
        if (rideDoc.exists) {
          const status = rideDoc.data()?.status;
          if (['PUBLISHED', 'FULL', 'IN_PROGRESS'].includes(status)) {
            return NextResponse.json({
              error: '1-Group-At-A-Time Rule: You are already an active organizer or participant in an upcoming ride. You must complete or leave your current ride before organizing a new one.',
              conflictingRideId: rideDoc.id,
              conflictingRideTitle: rideDoc.data()?.title,
            }, { status: 409 });
          }
        }
      }
    }

    // Points calculation
    const points = calculateGroupRidePoints(dist, true);

    const newRideRef = adminDb.collection('groupRides').doc();
    const scheduledDate = new Date(scheduledAt);

    await adminDb.runTransaction(async (transaction) => {
      // Create ride doc
      transaction.set(newRideRef, {
        id: newRideRef.id,
        businessId,
        title: title.trim(),
        description: description ? description.trim() : '',
        routeName: routeName ? routeName.trim() : title.trim(),
        startLocationName: startLocationName.trim(),
        startLatitude: lat,
        startLongitude: lng,
        destinationName: destinationName ? destinationName.trim() : '',
        distanceKm: dist,
        estimatedDurationMinutes: durMin,
        scheduledAt: Timestamp.fromDate(scheduledDate),
        maxParticipants: maxPart,
        currentParticipantsCount: 1, // Organizer is member #1
        difficulty: (difficulty as GroupRideDifficulty) || 'Moderate',
        pace: (pace as GroupRidePace) || 'Moderate (15-20 km/h)',
        status: 'PUBLISHED',
        organizerPhone,
        organizerName,
        requiredGear: Array.isArray(requiredGear) && requiredGear.length > 0
          ? requiredGear
          : ['Helmet', 'Water Bottle'],
        coverImageUrl: coverImageUrl || null,
        basePointsReward: points.basePoints,
        distancePointsReward: points.distanceBonus,
        organizerBonusPoints: points.organizerBonus,
        safetyGuidelineVersion: Number(safetyGuidelineVersion),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Register organizer as member
      const memberDocId = `${newRideRef.id}_${organizerPhone}`;
      const memberRef = adminDb!.collection('groupRideMembers').doc(memberDocId);

      transaction.set(memberRef, {
        id: memberDocId,
        groupRideId: newRideRef.id,
        businessId,
        customerPhone: organizerPhone,
        customerName: organizerName,
        role: 'ORGANIZER',
        status: 'ACTIVE',
        safetyGuidelineVersion: Number(safetyGuidelineVersion),
        safetyAcknowledgedAt: FieldValue.serverTimestamp(),
        joinedAt: FieldValue.serverTimestamp(),
      });

      // Post initial welcome announcement to the ride chat
      const chatDocRef = adminDb!.collection('groupRideMessages').doc();
      transaction.set(chatDocRef, {
        id: chatDocRef.id,
        groupRideId: newRideRef.id,
        businessId,
        senderPhone: organizerPhone,
        senderName: organizerName,
        senderRole: 'ORGANIZER',
        message: `Welcome to "${title.trim()}"! Let's ride safe together. Meeting at ${startLocationName.trim()}. Please arrive 10 minutes early with your helmet on.`,
        isAnnouncement: true,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    // Notify all customers of this business about the new group ride
    try {
      const notifRef = adminDb!.collection('notifications').doc();
      await notifRef.set({
        id: notifRef.id,
        businessId,
        type: 'GROUP_RIDE_CREATED',
        title: 'New Group Ride',
        message: `${organizerName} organized a group ride: "${title}" on ${new Date(scheduledAt).toLocaleDateString('en-KE', { weekday: 'short', day: 'numeric', month: 'short' })}.`,
        rideId: newRideRef.id,
        rideTitle: title,
        read: false,
        targetType: 'ALL_CUSTOMERS', // all portal customers of this business
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch (notifErr) {
      console.error('Failed to create group ride notification:', notifErr);
      // non-fatal
    }

    return NextResponse.json({
      success: true,
      message: 'Group ride successfully created and published!',
      rideId: newRideRef.id,
    });
  } catch (err: unknown) {
    console.error('Group rides POST error:', err);
    return NextResponse.json({ error: 'Failed to create group ride' }, { status: 500 });
  }
}