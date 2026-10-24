import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { normalizeKenyanPhone, generatePhoneLookupKeys } from '@/lib/phoneUtils';

export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'portal-bookings' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { slug } = await ctx.params;
    const { searchParams } = new URL(req.url);
    const phone = searchParams.get('phone');
    const limitParam = parseInt(searchParams.get('limit') || '10', 10);
    const pageSize = Math.min(Math.max(1, limitParam), 50);
    const cursor = searchParams.get('cursor'); // ISO timestamp string

    if (!adminDb) return NextResponse.json({ error: 'Server error' }, { status: 500 });
    if (!phone) return NextResponse.json({ error: 'Phone number is required' }, { status: 400 });

    // Verify organization exists and portal is enabled
    let bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (snap.empty) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
      bizDoc = snap.docs[0];
    }
    const bizData = bizDoc.data()!;
    if (!bizData.portalEnabled && !bizData.settings?.portal?.enabled) {
      return NextResponse.json({ error: 'Portal not enabled' }, { status: 403 });
    }

    const businessId = bizDoc.id;
    const phoneKeys = generatePhoneLookupKeys(phone).slice(0, 30);

    // Check caller authentication
    const staffAuth = await verifyApiAuth(req, { requiredBusinessId: businessId }).catch(() => null);
    const isStaff = Boolean(staffAuth && !staffAuth.errorResponse);

    const userAuth = await verifyApiAuth(req, { skipBusinessCheck: true }).catch(() => null);
    const callerUid = userAuth && !userAuth.errorResponse ? userAuth.authContext?.uid : null;

    let isVerifiedCaller = isStaff;
    if (!isVerifiedCaller && callerUid) {
      const callerUserDoc = await adminDb.collection('users').doc(callerUid).get();
      const callerPhone = callerUserDoc.data()?.phone;
      if (callerPhone && normalizeKenyanPhone(callerPhone).local === normalizeKenyanPhone(phone).local) {
        isVerifiedCaller = true;
      }
    }

    // Query bookings for this phone number in this business
    const baseBookingsQuery = adminDb.collection('bookings')
      .where('businessId', '==', businessId)
      .where('customerPhone', 'in', phoneKeys);

    let bookingsSnap: FirebaseFirestore.QuerySnapshot;
    try {
      bookingsSnap = await baseBookingsQuery
        .orderBy('createdAt', 'desc')
        .limit(100)
        .get();
    } catch {
      bookingsSnap = await baseBookingsQuery
        .limit(100)
        .get();
    }

    // Map and normalize documents
    let allBookings = bookingsSnap.docs.map((doc) => {
      const d = doc.data();
      const createdAtIso = d.createdAt?.toDate?.()?.toISOString() ?? (typeof d.createdAt === 'string' ? d.createdAt : new Date().toISOString());
      
      const isGroupRide = d.bookingType === 'GROUP_RIDE' || Boolean(d.groupRideId);
      const rentalTypeDisplay = isGroupRide ? 'Group Ride' : (d.rentalType === 'daily' ? 'Full Day' : 'Hourly');

      return {
        id: doc.id,
        bookingCode: d.bookingCode || `BK-${doc.id.slice(0, 6).toUpperCase()}`,
        bikeCode: d.bikeCode || 'CF-BIKE',
        bikeName: d.bikeName || 'Cycleflow Bike',
        bookingStatus: d.bookingStatus,
        paymentStatus: d.paymentStatus || 'PENDING',
        rentalType: rentalTypeDisplay,
        isGroupRide,
        groupRideTitle: d.groupRideTitle || null,
        amountExpected: d.amountExpected || 0,
        amountPaid: d.amountPaid || 0,
        totalFare: d.totalFare !== undefined && d.totalFare !== null ? d.totalFare : (d.bookingStatus === 'COMPLETED' ? (d.amountPaid || d.amountExpected || 0) : null),
        loyaltyPointsEarned: d.bookingStatus === 'COMPLETED' ? (d.loyaltyPointsEarned ?? 0) : null,
        durationMinutes: d.durationMinutes ?? null,
        scheduledStartAt: d.scheduledStartAt?.toDate?.()?.toISOString() ?? null,
        scheduledEndAt: d.scheduledEndAt?.toDate?.()?.toISOString() ?? null,
        actualStartAt: d.actualStartAt?.toDate?.()?.toISOString() ?? null,
        actualReturnAt: d.actualReturnAt?.toDate?.()?.toISOString() ?? null,
        reservationExpiresAt: d.reservationExpiresAt?.toDate?.()?.toISOString() ?? null,
        claimedAt: d.claimedAt?.toDate?.()?.toISOString() ?? null,
        isSelfService: d.isSelfService || false,
        isReviewed: Boolean(d.isReviewed),
        scheduledDate: d.scheduledDate || null,
        reservationPin: isVerifiedCaller ? (d.reservationPin || null) : (d.reservationPin ? '••••' : null),
        createdAt: createdAtIso,
      };
    });

    // Sort descending by createdAt
    allBookings.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // Apply cursor if provided
    if (cursor) {
      const cursorTime = new Date(cursor).getTime();
      allBookings = allBookings.filter((b) => new Date(b.createdAt).getTime() < cursorTime);
    }

    // Paginate to pageSize
    const hasMore = allBookings.length > pageSize;
    const paginatedBookings = allBookings.slice(0, pageSize);
    const nextCursor = hasMore && paginatedBookings.length > 0 
      ? paginatedBookings[paginatedBookings.length - 1].createdAt 
      : null;

    return NextResponse.json({
      bookings: paginatedBookings,
      nextCursor,
      hasMore,
      totalCount: bookingsSnap.docs.length,
    });
  } catch (err: unknown) {
    console.error('Portal bookings GET error:', err);
    return NextResponse.json({ error: 'Failed to fetch bookings' }, { status: 500 });
  }
}