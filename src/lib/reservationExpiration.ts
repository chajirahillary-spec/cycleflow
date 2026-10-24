import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';

export interface ExpirationResult {
  bookingId: string;
  bookingCode: string;
  bikeId: string;
  bikeCode: string;
  status: 'EXPIRED' | 'SKIPPED' | 'ALREADY_ACTIVE' | 'ERROR';
  bikeReleased: boolean;
  reason?: string;
}

/**
 * Helper to determine whether any reservation (daily or hourly) has elapsed.
 * 1. Hourly: expires when reservationExpiresAt has passed (or createdAt + 25m hold window).
 * 2. Daily / Full-day: expires when the reserved calendar day in EAT (UTC+3) has ended (23:59:59+03:00).
 */
export function checkReservationExpiry(
  booking: any,
  nowMs: number = Date.now()
): { isOverdue: boolean; reason: string } {
  if (!booking) return { isOverdue: false, reason: 'Invalid booking' };

  if (booking.bookingStatus === 'ACTIVE') {
    return { isOverdue: false, reason: 'Reservation has already transitioned into an active rental.' };
  }
  if (['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(booking.bookingStatus)) {
    return { isOverdue: false, reason: `Booking is already ${booking.bookingStatus}` };
  }

  const isDaily = booking.rentalType === 'daily';

  if (isDaily) {
    // Determine the calendar date of this daily reservation in EAT (+03:00)
    let dateStr: string | null = booking.scheduledDate || null;
    if (!dateStr && booking.scheduledStartAt) {
      const ms = booking.scheduledStartAt.toMillis
        ? booking.scheduledStartAt.toMillis()
        : (booking.scheduledStartAt.toDate ? booking.scheduledStartAt.toDate().getTime() : new Date(booking.scheduledStartAt).getTime());
      const eatDate = new Date(ms + 3 * 3600 * 1000);
      dateStr = eatDate.toISOString().slice(0, 10);
    }
    if (!dateStr && booking.createdAt) {
      const ms = booking.createdAt.toMillis
        ? booking.createdAt.toMillis()
        : (booking.createdAt.toDate ? booking.createdAt.toDate().getTime() : new Date(booking.createdAt).getTime());
      const eatDate = new Date(ms + 3 * 3600 * 1000);
      dateStr = eatDate.toISOString().slice(0, 10);
    }

    if (dateStr) {
      // Full-day reservation expires at the end of the reserved day (23:59:59 EAT)
      const dayEndMs = new Date(dateStr + 'T23:59:59+03:00').getTime();
      const explicitExpiresMs = booking.reservationExpiresAt?.toMillis
        ? booking.reservationExpiresAt.toMillis()
        : (booking.reservationExpiresAt?.seconds ? booking.reservationExpiresAt.seconds * 1000 : null);

      const effectiveExpiryMs = explicitExpiresMs ? Math.min(explicitExpiresMs, dayEndMs) : dayEndMs;

      if (nowMs > effectiveExpiryMs) {
        return {
          isOverdue: true,
          reason: `Full-day reservation day (${dateStr}) has elapsed without station claim`,
        };
      }
      return { isOverdue: false, reason: `Reserved for ${dateStr}` };
    }

    if (booking.reservationExpiresAt) {
      const expMs = booking.reservationExpiresAt.toMillis
        ? booking.reservationExpiresAt.toMillis()
        : (booking.reservationExpiresAt.seconds ? booking.reservationExpiresAt.seconds * 1000 : new Date(booking.reservationExpiresAt).getTime());
      if (expMs <= nowMs) {
        return { isOverdue: true, reason: 'Full-day reservation hold window elapsed without station claim' };
      }
      return { isOverdue: false, reason: 'Hold window active' };
    }

    return { isOverdue: false, reason: 'Unable to determine reserved date' };
  }

  // Hourly / advance hold reservation
  if (booking.reservationExpiresAt) {
    const expMs = booking.reservationExpiresAt.toMillis
      ? booking.reservationExpiresAt.toMillis()
      : (booking.reservationExpiresAt.seconds ? booking.reservationExpiresAt.seconds * 1000 : new Date(booking.reservationExpiresAt).getTime());

    if (expMs <= nowMs) {
      return {
        isOverdue: true,
        reason: 'Reservation window elapsed without station claim',
      };
    }
    return { isOverdue: false, reason: 'Reservation window active' };
  }

  // Hourly booking fallback (missing reservationExpiresAt)
  if (booking.scheduledDate) {
    const dayEndMs = new Date(booking.scheduledDate + 'T23:59:59+03:00').getTime();
    if (nowMs > dayEndMs) {
      return {
        isOverdue: true,
        reason: `Scheduled reservation date (${booking.scheduledDate}) has elapsed without station claim`,
      };
    }
  } else if (booking.createdAt) {
    const createdMs = booking.createdAt.toMillis
      ? booking.createdAt.toMillis()
      : (booking.createdAt.seconds ? booking.createdAt.seconds * 1000 : new Date(booking.createdAt).getTime());
    const holdMs = 25 * 60 * 1000;
    if (nowMs > createdMs + holdMs) {
      return {
        isOverdue: true,
        reason: 'Reservation hold window elapsed without station claim',
      };
    }
  }

  return { isOverdue: false, reason: 'Reservation hold active' };
}

/**
 * Concurrency-safe atomic expiration of a single reservation.
 * Guarantees that:
 * 1. An active rental is NEVER expired or released.
 * 2. An expired reservation releases the bike and returns it to AVAILABLE.
 * 3. Race conditions between staff Start Ride and background expiration are eliminated via Firestore transactions.
 */
export async function expireReservationAtomic(
  bookingId: string,
  expectedBusinessId?: string,
  knownBikeId?: string
): Promise<ExpirationResult> {
  if (!adminDb) {
    throw new Error('Firebase Admin SDK not initialized');
  }

  const bookingRef = adminDb.collection('bookings').doc(bookingId);
  const bikesCollection = adminDb.collection('bikes');

  let result: ExpirationResult = {
    bookingId,
    bookingCode: '',
    bikeId: '',
    bikeCode: '',
    status: 'ERROR',
    bikeReleased: false,
  };

  await adminDb.runTransaction(async (transaction) => {
    // 1. ALL READS FIRST (parallelized when knownBikeId is available)
    const initialBikeRef = knownBikeId ? bikesCollection.doc(knownBikeId) : null;
    const [bookingSnap, initialBikeSnap] = await Promise.all([
      transaction.get(bookingRef),
      initialBikeRef ? transaction.get(initialBikeRef) : Promise.resolve(null),
    ]);

    if (!bookingSnap.exists) {
      result = { ...result, status: 'SKIPPED', reason: 'Booking not found' };
      return;
    }

    const booking = bookingSnap.data()!;
    result.bookingCode = booking.bookingCode || '';
    result.bikeId = booking.bikeId || '';
    result.bikeCode = booking.bikeCode || '';

    // Verify tenant isolation
    if (expectedBusinessId && booking.businessId !== expectedBusinessId) {
      result = { ...result, status: 'SKIPPED', reason: 'Tenant boundary mismatch' };
      return;
    }

    // Critical check: If the reservation is already an ACTIVE rental, DO NOT touch it!
    if (booking.bookingStatus === 'ACTIVE') {
      result = {
        ...result,
        status: 'ALREADY_ACTIVE',
        reason: 'Reservation has already transitioned into an active rental. Immunity preserved.',
      };
      return;
    }

    // If already completed, cancelled, or expired, skip
    if (booking.bookingStatus === 'COMPLETED') {
      result = { ...result, status: 'SKIPPED', reason: 'Booking already completed' };
      return;
    }
    if (booking.bookingStatus === 'CANCELLED') {
      result = { ...result, status: 'SKIPPED', reason: 'Booking already cancelled' };
      return;
    }
    if (booking.bookingStatus === 'EXPIRED') {
      result = { ...result, status: 'SKIPPED', reason: 'Booking already marked expired' };
      return;
    }

    // Verify hold window or full-day window has elapsed
    const nowMs = Date.now();
    const expiryCheck = checkReservationExpiry(booking, nowMs);
    if (!expiryCheck.isOverdue) {
      result = { ...result, status: 'SKIPPED', reason: expiryCheck.reason };
      return;
    }

    // Resolve bike document (use pre-fetched snapshot if bikeId matches knownBikeId)
    let bikeSnap: FirebaseFirestore.DocumentSnapshot | null = initialBikeSnap;
    let bikeRef: FirebaseFirestore.DocumentReference | null = initialBikeRef;
    if (booking.bikeId && booking.bikeId !== knownBikeId) {
      bikeRef = bikesCollection.doc(booking.bikeId);
      bikeSnap = await transaction.get(bikeRef);
    } else if (!booking.bikeId) {
      bikeRef = null;
      bikeSnap = null;
    }

    // 2. ALL WRITES SECOND
    // Mark reservation as EXPIRED
    transaction.update(bookingRef, {
      bookingStatus: 'EXPIRED',
      expiredAt: FieldValue.serverTimestamp(),
      notes: (booking.notes || '') + ` [Auto-expired: ${expiryCheck.reason}]`,
      updatedAt: FieldValue.serverTimestamp(),
    });

    let bikeReleased = false;

    if (bikeRef && bikeSnap && bikeSnap.exists) {
      const bikeData = bikeSnap.data()!;

      // Protection against reassignment race condition:
      // Only release the bike to AVAILABLE if:
      // 1. The bike is in RESERVED or GROUP_RIDE_RESERVED status (or assigned to this booking)
      // 2. The bike is NOT in RENTED or MAINTENANCE status
      // 3. The bike's currentBookingId matches THIS booking (or is unset)
      const isReservedStatus = ['RESERVED', 'GROUP_RIDE_RESERVED'].includes(bikeData.status);
      const isMatchingAssignment = !bikeData.currentBookingId || bikeData.currentBookingId === bookingId;

      const bikeUpdates: Record<string, any> = {
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (isReservedStatus && isMatchingAssignment) {
        bikeUpdates.status = 'AVAILABLE';
        bikeUpdates.currentBookingId = null;
        bikeUpdates.reservedForGroupRideId = FieldValue.delete();
        bikeUpdates.reservedForGroupRideTitle = FieldValue.delete();
        bikeUpdates.reservedRiderName = FieldValue.delete();
        bikeUpdates.reservedRiderPhone = FieldValue.delete();
        bikeUpdates.reservedRideStartAt = FieldValue.delete();
        bikeReleased = true;
      } else if (bikeData.currentBookingId === bookingId && bikeData.status !== 'RENTED') {
        bikeUpdates.currentBookingId = null;
        if (['RESERVED', 'GROUP_RIDE_RESERVED'].includes(bikeData.status)) {
          bikeUpdates.status = 'AVAILABLE';
        }
        bikeReleased = true;
      }

      if (booking.scheduledDate) {
        bikeUpdates.scheduledDates = FieldValue.arrayRemove(booking.scheduledDate);
      }

      if (Object.keys(bikeUpdates).length > 1) {
        transaction.update(bikeRef, bikeUpdates);
      }
    }

    result = {
      ...result,
      status: 'EXPIRED',
      bikeReleased,
      reason: expiryCheck.reason,
    };
  });

  return result;
}

/**
 * Scan and expire all overdue reservations across all businesses or for a specific business.
 * Handles both hourly hold expiration and full-day reservation expiration.
 */
export async function expireOverdueReservations(businessId?: string): Promise<{
  totalChecked: number;
  expiredCount: number;
  results: ExpirationResult[];
}> {
  if (!adminDb) {
    throw new Error('Firebase Admin SDK not initialized');
  }

  let query: FirebaseFirestore.Query = adminDb
    .collection('bookings')
    .where('bookingStatus', 'in', ['PENDING', 'SCHEDULED', 'CONFIRMED']);

  if (businessId) {
    query = query.where('businessId', '==', businessId);
  }

  const snapshot = await query.get();
  const nowMs = Date.now();

  const overdueDocs = snapshot.docs.filter((d) => {
    const b = d.data();
    return checkReservationExpiry(b, nowMs).isOverdue;
  });

  const results: ExpirationResult[] = [];
  let expiredCount = 0;

  // Process overdue reservations in parallel chunks of 5
  const CHUNK_SIZE = 5;
  for (let i = 0; i < overdueDocs.length; i += CHUNK_SIZE) {
    const chunk = overdueDocs.slice(i, i + CHUNK_SIZE);
    const chunkResults = await Promise.all(
      chunk.map(async (doc) => {
        const bData = doc.data();
        try {
          return await expireReservationAtomic(doc.id, businessId, bData.bikeId);
        } catch (err) {
          console.error(`[ReservationExpiration] Error expiring booking ${doc.id}:`, err);
          return {
            bookingId: doc.id,
            bookingCode: bData.bookingCode || '',
            bikeId: bData.bikeId || '',
            bikeCode: bData.bikeCode || '',
            status: 'ERROR' as const,
            bikeReleased: false,
            reason: err instanceof Error ? err.message : 'Unknown error',
          };
        }
      })
    );

    for (const res of chunkResults) {
      results.push(res);
      if (res.status === 'EXPIRED') {
        expiredCount++;
      }
    }
  }

  return {
    totalChecked: overdueDocs.length,
    expiredCount,
    results,
  };
}
