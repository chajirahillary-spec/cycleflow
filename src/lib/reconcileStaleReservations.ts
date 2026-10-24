import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { checkReservationExpiry, expireReservationAtomic } from '@/lib/reservationExpiration';

export interface ReconciliationReport {
  timestamp: string;
  dryRun: boolean;
  totalPendingChecked: number;
  expiredBookingsReconciled: Array<{
    bookingId: string;
    bookingCode: string;
    bikeId: string;
    bikeCode: string;
    customerName: string;
    expiredAt: string;
    action: string;
  }>;
  stuckBikesReconciled: Array<{
    bikeId: string;
    bikeCode: string;
    name: string;
    previousStatus: string;
    newStatus: string;
    reason: string;
  }>;
}

const RECONCILE_COOLDOWN_MS = 60 * 1000; // 60-second cooldown per business
const reconcileCooldownCache = new Map<
  string,
  { expiresAt: number; report: ReconciliationReport }
>();

/**
 * Safely reconciles stale reservations and orphaned RESERVED bikes.
 * Includes a dryRun mode to inspect changes before execution and a 60s per-business cooldown.
 */
export async function reconcileStaleReservations(
  dryRun: boolean = true,
  businessId?: string
): Promise<ReconciliationReport> {
  if (!adminDb) {
    throw new Error('Firebase Admin SDK not initialized');
  }

  const nowMs = Date.now();
  const cacheKey = `${businessId || 'ALL'}:${dryRun ? 'dry' : 'live'}`;
  const cached = reconcileCooldownCache.get(cacheKey);
  if (cached && cached.expiresAt > nowMs) {
    return cached.report;
  }

  const report: ReconciliationReport = {
    timestamp: new Date().toISOString(),
    dryRun,
    totalPendingChecked: 0,
    expiredBookingsReconciled: [],
    stuckBikesReconciled: [],
  };

  // 1. Fetch all active and pending/scheduled/confirmed bookings in a single query
  let bookingsQuery: FirebaseFirestore.Query = adminDb
    .collection('bookings')
    .where('bookingStatus', 'in', ['PENDING', 'SCHEDULED', 'CONFIRMED', 'ACTIVE']);

  if (businessId) {
    bookingsQuery = bookingsQuery.where('businessId', '==', businessId);
  }

  const bookingsSnap = await bookingsQuery.get();
  const bikesWithValidReservationOrActive = new Set<string>();

  for (const doc of bookingsSnap.docs) {
    const b = doc.data();

    if (b.bookingStatus === 'ACTIVE') {
      if (b.bikeId) {
        bikesWithValidReservationOrActive.add(b.bikeId);
      }
      continue;
    }

    report.totalPendingChecked += 1;
    const expiryCheck = checkReservationExpiry(b, nowMs);

    if (expiryCheck.isOverdue) {
      if (!dryRun) {
        await expireReservationAtomic(doc.id, businessId);
      }

      report.expiredBookingsReconciled.push({
        bookingId: doc.id,
        bookingCode: b.bookingCode || '',
        bikeId: b.bikeId || '',
        bikeCode: b.bikeCode || '',
        customerName: b.customerName || 'Customer',
        expiredAt: new Date().toISOString(),
        action: dryRun ? 'WOULD_EXPIRE' : 'EXPIRED',
      });
    } else if (b.bikeId) {
      bikesWithValidReservationOrActive.add(b.bikeId);
    }
  }

  // 2. Identify orphaned bikes stuck in RESERVED or GROUP_RIDE_RESERVED using in-memory set
  let bikesQuery: FirebaseFirestore.Query = adminDb
    .collection('bikes')
    .where('status', 'in', ['RESERVED', 'GROUP_RIDE_RESERVED']);

  if (businessId) {
    bikesQuery = bikesQuery.where('businessId', '==', businessId);
  }

  const bikesSnap = await bikesQuery.get();
  const stuckBikeRefs: FirebaseFirestore.DocumentReference[] = [];

  for (const bDoc of bikesSnap.docs) {
    const bike = bDoc.data();

    if (!bikesWithValidReservationOrActive.has(bDoc.id)) {
      // The bike is genuinely orphaned!
      if (!dryRun) {
        stuckBikeRefs.push(bDoc.ref);
      }

      report.stuckBikesReconciled.push({
        bikeId: bDoc.id,
        bikeCode: bike.bikeCode || '',
        name: bike.name || '',
        previousStatus: bike.status,
        newStatus: 'AVAILABLE',
        reason: 'No active rental or unexpired reservation was holding this bike.',
      });
    }
  }

  // Batch update orphaned bikes in chunks of 400
  if (!dryRun && stuckBikeRefs.length > 0) {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < stuckBikeRefs.length; i += CHUNK_SIZE) {
      const chunk = stuckBikeRefs.slice(i, i + CHUNK_SIZE);
      const batch = adminDb.batch();
      for (const ref of chunk) {
        batch.update(ref, {
          status: 'AVAILABLE',
          currentBookingId: null,
          reservedForGroupRideId: FieldValue.delete(),
          reservedForGroupRideTitle: FieldValue.delete(),
          reservedRiderName: FieldValue.delete(),
          reservedRiderPhone: FieldValue.delete(),
          reservedRideStartAt: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      await batch.commit();
    }
  }

  reconcileCooldownCache.set(cacheKey, {
    expiresAt: Date.now() + RECONCILE_COOLDOWN_MS,
    report,
  });

  return report;
}
