import { adminDb } from '@/lib/firebase/admin';

export interface ConflictCheckResult {
  hasConflict: boolean;
  reason?: string;
  conflictingBookingId?: string;
}

/**
 * Validates that a customer does not already belong to an upcoming group ride (Section 76: One group ride at a time)
 */
export async function checkCustomerGroupRideConflict(
  businessId: string,
  customerPhone: string,
  excludeRideId?: string
): Promise<ConflictCheckResult> {
  if (!adminDb) throw new Error('Database not initialized');

  const cleanPhone = customerPhone.replace(/\s+/g, '');

  const membershipsSnap = await adminDb
    .collection('groupRideMembers')
    .where('businessId', '==', businessId)
    .where('customerPhone', '==', cleanPhone)
    .where('status', '==', 'ACTIVE')
    .get();

  const candidateRideIds = Array.from(
    new Set(
      membershipsSnap.docs
        .map((mDoc) => mDoc.data().groupRideId as string)
        .filter((id) => Boolean(id) && id !== excludeRideId)
    )
  );

  if (candidateRideIds.length > 0) {
    const rideRefs = candidateRideIds.map((id) => adminDb!.collection('groupRides').doc(id));
    const rideSnaps = await adminDb.getAll(...rideRefs);
    for (const rideSnap of rideSnaps) {
      if (rideSnap.exists) {
        const r = rideSnap.data()!;
        if (['PUBLISHED', 'FULL', 'IN_PROGRESS'].includes(r.status)) {
          return {
            hasConflict: true,
            reason: `You are already enrolled in upcoming group ride "${r.title}". You must complete or leave that ride before joining another.`,
            conflictingBookingId: r.id || rideSnap.id,
          };
        }
      }
    }
  }

  return { hasConflict: false };
}

export interface ConflictCheckOptions {
  rentalType?: 'hourly' | 'daily';
  scheduledDate?: string; // YYYY-MM-DD
  groupRideId?: string;
  customerPhone?: string;
}

/**
 * Validates whether a bike is available for a proposed rental window (Section 40, 41, 42, 77: Conflict Matrix).
 * Checks:
 * - Active rides
 * - Normal reservations
 * - Group ride bike reservations (same group ride, other group rides on same day, full-day locks)
 * - Maintenance / Damaged / Retired status
 */
export async function checkBikeAvailabilityConflict(
  businessId: string,
  bikeId: string,
  startTimeMs: number,
  endTimeMs: number,
  excludeBookingId?: string,
  options?: ConflictCheckOptions
): Promise<ConflictCheckResult> {
  if (!adminDb) throw new Error('Database not initialized');

  // Helper to extract EAT (UTC+3) calendar date string YYYY-MM-DD
  const toEatDateString = (msOrDate: number | Date | string): string => {
    const d = typeof msOrDate === 'number' ? new Date(msOrDate) : new Date(msOrDate);
    const eatDate = new Date(d.getTime() + 3 * 3600 * 1000);
    return eatDate.toISOString().slice(0, 10);
  };

  const targetDateStr = options?.scheduledDate || toEatDateString(startTimeMs);
  const isProposedDaily = options?.rentalType === 'daily';
  const cleanPhone = options?.customerPhone ? options.customerPhone.replace(/\s+/g, '') : null;

  // Fetch bike document, active group ride allocations, and active/scheduled bookings in parallel
  const [bikeSnap, membersSnap, bookingsSnap] = await Promise.all([
    adminDb.collection('bikes').doc(bikeId).get(),
    adminDb
      .collection('groupRideMembers')
      .where('businessId', '==', businessId)
      .where('selectedBikeId', '==', bikeId)
      .where('status', '==', 'ACTIVE')
      .get(),
    adminDb
      .collection('bookings')
      .where('businessId', '==', businessId)
      .where('bikeId', '==', bikeId)
      .where('bookingStatus', 'in', ['PENDING', 'ACTIVE', 'CONFIRMED', 'SCHEDULED'])
      .get(),
  ]);

  // 1. Check bike condition status
  if (!bikeSnap.exists) {
    return { hasConflict: true, reason: 'Bicycle document not found in fleet.' };
  }

  const bikeData = bikeSnap.data()!;
  if (['MAINTENANCE', 'DAMAGED', 'LOST', 'RETIRED'].includes(bikeData.status)) {
    return {
      hasConflict: true,
      reason: `Bike ${bikeData.bikeCode || ''} is currently unavailable due to ${bikeData.status.toLowerCase()}.`,
    };
  }

  // If the bike document already has this date in scheduledDates and either reservation is full day
  if (bikeData.scheduledDates && Array.isArray(bikeData.scheduledDates) && bikeData.scheduledDates.includes(targetDateStr)) {
    if (isProposedDaily) {
      return {
        hasConflict: true,
        reason: `Bike ${bikeData.bikeCode || ''} is already reserved for a ride on ${targetDateStr}. Full-day bookings require an unreserved bike.`,
      };
    }
  }

  const now = Date.now();

  // 2. Check group ride member allocations directly
  const otherRideMembers: FirebaseFirestore.DocumentData[] = [];
  for (const mDoc of membersSnap.docs) {
    const m = mDoc.data();

    // Ignore if it's the same customer updating their own allocation
    if (cleanPhone && m.customerPhone === cleanPhone) {
      continue;
    }

    // Case A: Another member in the SAME group ride has already selected this bike
    if (options?.groupRideId && m.groupRideId === options.groupRideId) {
      return {
        hasConflict: true,
        reason: `Bike ${bikeData.bikeCode || ''} is already reserved by another rider (${m.customerName || 'Group Member'}) in this ride.`,
      };
    }

    if (m.groupRideId) {
      otherRideMembers.push(m);
    }
  }

  // Case B: A member in a DIFFERENT group ride has selected this bike (batch-fetched via getAll)
  if (otherRideMembers.length > 0) {
    const uniqueOtherRideIds = Array.from(new Set(otherRideMembers.map((m) => m.groupRideId as string)));
    const otherRideRefs = uniqueOtherRideIds.map((id) => adminDb!.collection('groupRides').doc(id));
    const otherRideSnaps = await adminDb.getAll(...otherRideRefs);
    const otherRideMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();
    for (const snap of otherRideSnaps) {
      otherRideMap.set(snap.id, snap);
    }

    for (const m of otherRideMembers) {
      const otherRideSnap = otherRideMap.get(m.groupRideId);
      if (otherRideSnap && otherRideSnap.exists) {
        const otherRide = otherRideSnap.data()!;
        if (['PUBLISHED', 'FULL', 'IN_PROGRESS'].includes(otherRide.status)) {
          const otherStartMs = otherRide.scheduledAt?.toMillis
            ? otherRide.scheduledAt.toMillis()
            : new Date(otherRide.scheduledAt).getTime();
          const otherDateStr = toEatDateString(otherStartMs);

          if (otherDateStr === targetDateStr) {
            const isOtherDaily = m.rentalType === 'daily';
            // If either member booked full-day (daily) pass on this date, block completely
            if (isProposedDaily || isOtherDaily) {
              return {
                hasConflict: true,
                reason: `Bike ${bikeData.bikeCode || ''} is already reserved for group ride "${otherRide.title}" on ${targetDateStr}. Full-day bookings reserve the bike for the entire day.`,
              };
            }

            // If both are hourly, check if group ride schedules overlap
            const otherDurationMin = otherRide.estimatedDurationMinutes || 120;
            const otherEndMs = otherStartMs + otherDurationMin * 60 * 1000;
            const overlaps = Math.max(startTimeMs, otherStartMs) < Math.min(endTimeMs, otherEndMs);
            if (overlaps) {
              return {
                hasConflict: true,
                reason: `Bike ${bikeData.bikeCode || ''} is already reserved for group ride "${otherRide.title}" during this schedule.`,
              };
            }
          }
        }
      }
    }
  }

  // 3. Check all active, pending, confirmed & advance scheduled bookings for this bike in this business

  for (const doc of bookingsSnap.docs) {
    if (excludeBookingId && doc.id === excludeBookingId) continue;
    const b = doc.data();

    // If active ride currently in progress
    if (b.bookingStatus === 'ACTIVE') {
      return {
        hasConflict: true,
        reason: `Bike ${b.bikeCode || ''} is currently on an active trip with another rider.`,
        conflictingBookingId: doc.id,
      };
    }

    // Determine calendar date of the existing booking
    const bStartMs = b.scheduledStartAt?.toMillis
      ? b.scheduledStartAt.toMillis()
      : b.scheduledDate
      ? new Date(b.scheduledDate + 'T00:00:00+03:00').getTime()
      : now;

    const bDateStr = b.scheduledDate || toEatDateString(bStartMs);
    const bIsDaily = b.rentalType === 'daily' || b.bookingStatus === 'SCHEDULED';

    // If on the same calendar day and EITHER is daily (full-day pass)
    if (bDateStr === targetDateStr && (isProposedDaily || bIsDaily)) {
      // If it's the same user checking, skip
      if (cleanPhone && b.customerPhone === cleanPhone) continue;

      const typeDesc = b.bookingType === 'GROUP_RIDE' ? 'a group ride' : 'a full-day pass';
      return {
        hasConflict: true,
        reason: `Bike ${b.bikeCode || ''} is already reserved for ${typeDesc} on ${targetDateStr}. Full-day bookings reserve the bike for the entire day.`,
        conflictingBookingId: doc.id,
      };
    }

    // If in the same group ride
    if (b.groupRideId && options?.groupRideId && b.groupRideId === options.groupRideId) {
      if (!cleanPhone || b.customerPhone !== cleanPhone) {
        return {
          hasConflict: true,
          reason: `Bike ${b.bikeCode || ''} has already been reserved by another rider in this group ride.`,
          conflictingBookingId: doc.id,
        };
      }
    }

    // Overlap calculation for hourly / scheduled windows
    const bEndMs = b.scheduledEndAt?.toMillis
      ? b.scheduledEndAt.toMillis()
      : bIsDaily
      ? new Date(bDateStr + 'T23:59:59+03:00').getTime()
      : b.reservationExpiresAt?.toMillis
      ? b.reservationExpiresAt.toMillis()
      : bStartMs + 2 * 3600 * 1000;

    // Check if hold has expired (for PENDING non-daily bookings)
    if (b.bookingStatus === 'PENDING' && !bIsDaily) {
      const expiresAtMs = b.reservationExpiresAt?.toMillis
        ? b.reservationExpiresAt.toMillis()
        : b.reservationExpiresAt
        ? new Date(b.reservationExpiresAt).getTime()
        : 0;
      if (expiresAtMs > 0 && expiresAtMs <= now) {
        // Expired hold - does not conflict
        continue;
      }
    }

    const overlaps = Math.max(startTimeMs, bStartMs) < Math.min(endTimeMs, bEndMs);
    if (overlaps) {
      if (cleanPhone && b.customerPhone === cleanPhone) continue;
      const typeDesc = b.bookingType === 'GROUP_RIDE' ? 'an upcoming group ride' : 'another reservation';
      return {
        hasConflict: true,
        reason: `Bike ${b.bikeCode || ''} is already reserved for ${typeDesc} during this time window.`,
        conflictingBookingId: doc.id,
      };
    }
  }

  return { hasConflict: false };
}
