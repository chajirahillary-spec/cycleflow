import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getKenyaDateString } from '@/lib/kenyaTime';

type RouteContext = { params: Promise<{ slug: string; bikeId: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug, bikeId } = await ctx.params;
    const { searchParams } = new URL(req.url);
    const scheduledDate = searchParams.get('scheduledDate') || searchParams.get('date');
    const todayDateStr = getKenyaDateString();
    const effectiveDate = scheduledDate || todayDateStr;

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    // Resolve business
    let bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (!snap.empty) {
        bizDoc = snap.docs[0];
      }
    }

    if (!bizDoc.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const bizData = bizDoc.data()!;
    const businessId = bizDoc.id;

    // Try finding bike by document ID first, or by bikeCode if slugified
    let bikeDoc = await adminDb.collection('bikes').doc(bikeId).get();
    if (!bikeDoc.exists) {
      const byCodeSnap = await adminDb
        .collection('bikes')
        .where('businessId', '==', businessId)
        .where('bikeCode', '==', bikeId.toUpperCase())
        .limit(1)
        .get();
      if (!byCodeSnap.empty) {
        bikeDoc = byCodeSnap.docs[0];
      }
    }

    if (!bikeDoc.exists) {
      return NextResponse.json({ error: 'Bike not found' }, { status: 404 });
    }

    const d = bikeDoc.data()!;
    if (d.businessId !== businessId) {
      return NextResponse.json({ error: 'Bike does not belong to this organization' }, { status: 403 });
    }

    // Check active bookings for this bike to authoritatively compute availability
    const activeBookingsSnap = await adminDb
      .collection('bookings')
      .where('businessId', '==', businessId)
      .where('bikeId', '==', bikeDoc.id)
      .where('bookingStatus', 'in', ['PENDING', 'ACTIVE', 'CONFIRMED', 'SCHEDULED'])
      .limit(10)
      .get();

    const now = Date.now();

    const getBookingEffectiveDate = (b: any): string | null => {
      if (b.scheduledDate && typeof b.scheduledDate === 'string' && b.scheduledDate.trim()) {
        return b.scheduledDate.trim();
      }
      const ts = b.scheduledStartAt || b.createdAt;
      if (!ts) return null;
      const d = ts.toDate ? ts.toDate() : new Date(ts);
      if (!isNaN(d.getTime())) {
        return getKenyaDateString(d);
      }
      return null;
    };

    let isRented = false;
    let isReserved = false;

    for (const bDoc of activeBookingsSnap.docs) {
      const bData = bDoc.data();
      if (bData.bookingStatus === 'ACTIVE') {
        isRented = true;
        break;
      } else if (['PENDING', 'CONFIRMED', 'SCHEDULED'].includes(bData.bookingStatus)) {
        const bookingDate = getBookingEffectiveDate(bData);
        // A reservation for a later date (like Saturday) should NOT have the status rented or reserved
        // on them if the day has not reached. It only locks when that reserved day reaches.
        const isForEffectiveDate = bookingDate ? bookingDate === effectiveDate : true;
        if (isForEffectiveDate) {
          const isDaily = bData.rentalType === 'daily';
          const isNotExpired = isDaily || (bData.reservationExpiresAt && bData.reservationExpiresAt.toMillis() > now);
          if (isNotExpired) {
            isReserved = true;
          }
        }
      }
    }

    let availability: 'AVAILABLE' | 'RESERVED' | 'RENTED' | 'MAINTENANCE' = 'AVAILABLE';
    const isReservedForEffectiveDate = Array.isArray(d.scheduledDates) && d.scheduledDates.includes(effectiveDate);

    if (['MAINTENANCE', 'DAMAGED', 'LOST', 'RETIRED'].includes(d.status)) {
      availability = 'MAINTENANCE';
    } else if (isRented || d.status === 'RENTED') {
      availability = 'RENTED';
    } else if (isReserved || isReservedForEffectiveDate) {
      availability = 'RESERVED';
    } else if (d.status === 'RESERVED' || d.status === 'GROUP_RIDE_RESERVED') {
      const reservedTimeMs = d.reservedRideStartAt?.toDate ? d.reservedRideStartAt.toDate().getTime() : 0;
      const reservedDateStr = reservedTimeMs ? getKenyaDateString(new Date(reservedTimeMs)) : null;
      if (reservedDateStr && reservedDateStr !== effectiveDate) {
        availability = 'AVAILABLE';
      } else {
        availability = 'RESERVED';
      }
    } else {
      availability = 'AVAILABLE';
    }

    const bike = {
      id: bikeDoc.id,
      bikeCode: d.bikeCode || 'CF-BIKE',
      name: d.name,
      category: d.category || 'City/Hybrid Bike',
      type: d.type || 'Standard',
      brand: d.brand || '',
      color: d.color || '',
      imageUrl: d.imageUrl || null,
      location: d.location || bizData.location || 'Main Station',
      hourlyRate: d.hourlyRate || bizData.settings?.pricing?.hourlyRate || 50,
      dailyRate: d.dailyRate || bizData.settings?.pricing?.dailyRate || 300,
      specifications: d.specifications || {},
      availability,
      scheduledDates: Array.isArray(d.scheduledDates) ? d.scheduledDates : [],
      ratingAverage: (Number(d.reviewCount) || 0) > 0 && d.ratingAverage ? d.ratingAverage : null,
      reviewCount: d.reviewCount || 0,
      favoriteCount: Number(d.favoriteCount) || 0,
      performanceClass: d.performanceClass || 'standard',
    };

    return NextResponse.json({
      success: true,
      bike,
    });
  } catch (error: any) {
    console.error('Fetch bike error:', error);
    return NextResponse.json({ error: error.message || 'Internal error' }, { status: 500 });
  }
}
