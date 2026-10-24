import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getKenyaDateString } from '@/lib/kenyaTime';

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug } = await ctx.params;
    const { searchParams } = new URL(req.url);
    const limitParam = parseInt(searchParams.get('limit') || '10', 10);
    const pageSize = Math.min(Math.max(1, limitParam), 50);
    const cursor = searchParams.get('cursor'); // 0-based offset or bike ID
    const statusFilter = searchParams.get('status'); // 'AVAILABLE' | 'RENTED' | 'MAINTENANCE' | null
    const scheduledDate = searchParams.get('scheduledDate') || searchParams.get('date'); // 'YYYY-MM-DD'
    const rentalType = searchParams.get('rentalType'); // 'hourly' | 'daily'
    const rideId = searchParams.get('rideId');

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
    const isPortalAllowed = Boolean(bizData.portalEnabled || bizData.settings?.portal?.enabled);
    if (!isPortalAllowed || bizData.status === 'suspended') {
      return NextResponse.json({ error: 'Public booking not enabled' }, { status: 403 });
    }

    const businessId = bizDoc.id;

    // Fetch fleet bikes, active bookings, and scheduled-date bookings in parallel
    const [bikesSnap, activeBookingsSnap, scheduledBookingsSnap, groupMembersSnap] = await Promise.all([
      adminDb.collection('bikes').where('businessId', '==', businessId).get(),
      adminDb
        .collection('bookings')
        .where('businessId', '==', businessId)
        .where('bookingStatus', 'in', ['PENDING', 'ACTIVE', 'CONFIRMED', 'SCHEDULED'])
        .get(),
      scheduledDate
        ? adminDb
            .collection('bookings')
            .where('businessId', '==', businessId)
            .where('scheduledDate', '==', scheduledDate)
            .where('bookingStatus', 'in', ['PENDING', 'ACTIVE', 'CONFIRMED', 'SCHEDULED'])
            .get()
        : Promise.resolve({ docs: [] }),
      scheduledDate
        ? adminDb
            .collection('groupRideMembers')
            .where('businessId', '==', businessId)
            .where('status', '==', 'ACTIVE')
            .get()
        : Promise.resolve({ docs: [] }),
    ]);

    const todayDateStr = getKenyaDateString();
    const effectiveDate = scheduledDate || todayDateStr;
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

    // Map of bikeId -> active booking status: 'RENTED' | 'RESERVED'
    const activeBikeBookings = new Map<string, 'RENTED' | 'RESERVED'>();
    for (const doc of activeBookingsSnap.docs) {
      const b = doc.data();
      if (!b.bikeId) continue;

      if (b.bookingStatus === 'ACTIVE') {
        // Genuinely on an active ride session right now
        activeBikeBookings.set(b.bikeId, 'RENTED');
      } else if (['PENDING', 'CONFIRMED', 'SCHEDULED'].includes(b.bookingStatus)) {
        const bookingDate = getBookingEffectiveDate(b);
        // A reservation for a later date (like Saturday) should NOT have the status rented or reserved
        // on them if the day has not reached. It only locks when that reserved day reaches.
        const isForEffectiveDate = bookingDate ? bookingDate === effectiveDate : true;
        if (isForEffectiveDate) {
          const isDaily = b.rentalType === 'daily';
          const isNotExpired = isDaily || (b.reservationExpiresAt && b.reservationExpiresAt.toMillis() > now);
          if (isNotExpired) {
            // It is RESERVED, NOT RENTED!
            if (activeBikeBookings.get(b.bikeId) !== 'RENTED') {
              activeBikeBookings.set(b.bikeId, 'RESERVED');
            }
          }
        }
      }
    }

    // If querying for a specific date (e.g. for Group Rides or Full Day Pass bookings)
    if (scheduledDate) {
      for (const doc of scheduledBookingsSnap.docs) {
        const b = doc.data();
        if (!b.bikeId) continue;
        const isDaily = b.rentalType === 'daily' || b.bookingStatus === 'SCHEDULED' || rentalType === 'daily';
        const isSameRide = rideId && b.groupRideId === rideId;
        const isGroupRide = b.bookingType === 'GROUP_RIDE';

        if (isDaily || isSameRide || isGroupRide) {
          if (b.bookingStatus === 'ACTIVE') {
            activeBikeBookings.set(b.bikeId, 'RENTED');
          } else if (activeBikeBookings.get(b.bikeId) !== 'RENTED') {
            activeBikeBookings.set(b.bikeId, 'RESERVED');
          }
        }
      }

      for (const doc of groupMembersSnap.docs) {
        const m = doc.data();
        if (!m.selectedBikeId) continue;
        if (m.scheduledDate === scheduledDate || (rideId && m.groupRideId === rideId)) {
          if (activeBikeBookings.get(m.selectedBikeId) !== 'RENTED') {
            activeBikeBookings.set(m.selectedBikeId, 'RESERVED');
          }
        }
      }
    }

    // Map bikes and determine authoritative availability
    const allBikes = bikesSnap.docs
      .map((doc) => {
        const d = doc.data();
        if (d.status === 'RETIRED') return null;

        // Authoritative availability calculation:
        // A bike is always available before being reserved or rented.
        // A bike reserved for a future date (e.g. Saturday) is AVAILABLE today.
        // Only when that date reaches does it become RESERVED.
        // And only once checked in does it become RENTED.
        let availability: 'AVAILABLE' | 'RESERVED' | 'RENTED' | 'MAINTENANCE' = 'AVAILABLE';
        const activeStatus = activeBikeBookings.get(doc.id);
        const isReservedForEffectiveDate = Array.isArray(d.scheduledDates) && d.scheduledDates.includes(effectiveDate);

        if (['MAINTENANCE', 'DAMAGED', 'LOST'].includes(d.status)) {
          availability = 'MAINTENANCE';
        } else if (activeStatus === 'RENTED' || d.status === 'RENTED') {
          availability = 'RENTED';
        } else if (activeStatus === 'RESERVED' || isReservedForEffectiveDate) {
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

        const totalRentals = typeof d.totalRentals === 'number' ? d.totalRentals : 0;

        return {
          id: doc.id,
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
          availability, // Customer-facing authoritative state: AVAILABLE | RESERVED | RENTED | MAINTENANCE
          scheduledDates: Array.isArray(d.scheduledDates) ? d.scheduledDates : [],
          totalRentals,
          isPopular: totalRentals >= 3 && availability === 'AVAILABLE',
          ratingAverage: d.ratingAverage || 5.0,
          reviewCount: d.reviewCount || 0,
        };
      })
      .filter(Boolean) as any[];

    // Sorting according to Section 13:
    // 1. Available & Frequently reserved (totalRentals desc)
    // 2. Other Available bikes
    // 3. Reserved for today
    // 4. Currently Rented
    // 5. Maintenance
    allBikes.sort((a, b) => {
      const getPriority = (bike: any) => {
        if (bike.availability === 'AVAILABLE') {
          return 0; // Top tier
        }
        if (bike.availability === 'RESERVED') {
          return 1;
        }
        if (bike.availability === 'RENTED') {
          return 2;
        }
        return 3; // Maintenance
      };

      const pA = getPriority(a);
      const pB = getPriority(b);

      if (pA !== pB) return pA - pB;

      // Within Available bikes, sort by totalRentals desc (frequently reserved first)
      if (a.availability === 'AVAILABLE' && b.availability === 'AVAILABLE') {
        if (b.totalRentals !== a.totalRentals) {
          return b.totalRentals - a.totalRentals;
        }
      }

      // Default secondary sort by bikeCode
      return a.bikeCode.localeCompare(b.bikeCode);
    });

    // Apply status filter server-side if provided
    let filteredBikes = allBikes;
    if (statusFilter && statusFilter !== 'ALL') {
      filteredBikes = allBikes.filter((b) => b.availability === statusFilter);
    }

    // Cursor Pagination (Section 11 & 96)
    const startIndex = cursor ? Math.max(0, parseInt(cursor, 10)) : 0;
    const paginatedBikes = filteredBikes.slice(startIndex, startIndex + pageSize);
    const nextIndex = startIndex + pageSize;
    const hasMore = nextIndex < filteredBikes.length;
    const nextCursor = hasMore ? String(nextIndex) : null;

    return NextResponse.json({
      success: true,
      bikes: paginatedBikes,
      nextCursor,
      hasMore,
      totalCount: filteredBikes.length,
      pricing: {
        hourlyRate: bizData.settings?.pricing?.hourlyRate || 50,
        dailyRate: bizData.settings?.pricing?.dailyRate || 300,
      },
      operatingHours: {
        start: bizData.settings?.portal?.operatingHoursStart || '07:00',
        end: bizData.settings?.portal?.operatingHoursEnd || '20:00',
      },
    });
  } catch (err: unknown) {
    console.error('Portal bikes GET error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}
