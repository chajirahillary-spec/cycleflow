import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { getOrgHour, resolveTimeZone, toDateSafe } from '@/lib/orgTime';
import type { CustomerBikePreferenceItem, CustomerBikePreferences } from '@/lib/types';

function getPeriodOfDay(hour: number): string {
  if (hour < 12) return 'Morning (Before 12 PM)';
  if (hour < 17) return 'Afternoon (12 PM – 5 PM)';
  return 'Evening (After 5 PM)';
}

/**
 * Computes a customer's bike preferences strictly from verified rental history,
 * explicit favorites (`customerFavorites`), and verified ride ratings (`reviews`).
 */
export async function recomputeCustomerBikePreferences(
  businessId: string,
  customerId: string
): Promise<CustomerBikePreferences | null> {
  if (!adminDb || !businessId || !customerId) return null;

  const docId = `${businessId}_${customerId}`;
  const [bizSnap, bookingsSnap, bikesSnap, favsSnap, reviewsSnap] = await Promise.all([
    adminDb.collection('businesses').doc(businessId).get(),
    adminDb
      .collection('bookings')
      .where('businessId', '==', businessId)
      .where('customerId', '==', customerId)
      .get(),
    adminDb.collection('bikes').where('businessId', '==', businessId).get(),
    adminDb
      .collection('customerFavorites')
      .where('businessId', '==', businessId)
      .where('customerId', '==', customerId)
      .get(),
    adminDb
      .collection('reviews')
      .where('businessId', '==', businessId)
      .where('customerId', '==', customerId)
      .get(),
  ]);

  const tz = resolveTimeZone(bizSnap.data()?.timezone);
  const bikesById = new Map(bikesSnap.docs.map((d) => [d.id, d.data()]));
  const favoriteBikeIds = favsSnap.docs.map((d) => String(d.data()?.bikeId)).filter(Boolean);
  const favSet = new Set(favoriteBikeIds);

  const ratingByBike = new Map<string, { sum: number; count: number }>();
  for (const rDoc of reviewsSnap.docs) {
    const r = rDoc.data();
    if (!r.bikeId) continue;
    const prev = ratingByBike.get(r.bikeId) || { sum: 0, count: 0 };
    prev.sum += Number(r.rating) || 0;
    prev.count += 1;
    ratingByBike.set(r.bikeId, prev);
  }

  const bikeStats = new Map<string, CustomerBikePreferenceItem>();
  const categoryCounts = new Map<string, number>();
  const typeCounts = new Map<string, number>();
  const periodCounts = new Map<string, number>();
  let totalMinutes = 0;
  let completedTripsCount = 0;
  let mostRecentBikeId: string | null = null;
  let mostRecentMs = 0;

  for (const bDoc of bookingsSnap.docs) {
    const b = bDoc.data();
    const st = String(b.bookingStatus || '').toUpperCase();
    if (st === 'CANCELLED' || st === 'EXPIRED' || st === 'PENDING' || st === 'HOLD') continue;
    if (!b.bikeId) continue;

    const bike = bikesById.get(b.bikeId);
    const category = bike?.category || 'Standard';
    const bikeType = bike?.type || 'Standard';

    completedTripsCount += 1;
    const mins = Number(b.durationMinutes) || 0;
    totalMinutes += mins;

    const startD = toDateSafe(b.actualStartAt) || toDateSafe(b.scheduledStartAt) || toDateSafe(b.createdAt);
    const startIso = startD ? startD.toISOString() : null;
    if (startD) {
      if (startD.getTime() >= mostRecentMs) {
        mostRecentMs = startD.getTime();
        mostRecentBikeId = b.bikeId;
      }
      const pLabel = getPeriodOfDay(getOrgHour(startD, tz));
      periodCounts.set(pLabel, (periodCounts.get(pLabel) || 0) + 1);
    }

    categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
    typeCounts.set(bikeType, (typeCounts.get(bikeType) || 0) + 1);

    const existing = bikeStats.get(b.bikeId);
    const rev = ratingByBike.get(b.bikeId);
    const avgRating = rev && rev.count > 0 ? Number((rev.sum / rev.count).toFixed(1)) : null;

    if (existing) {
      existing.rentalsCount += 1;
      existing.repeatCount = Math.max(0, existing.rentalsCount - 1);
      existing.totalMinutes += mins;
      if (startIso && (!existing.lastRentedAt || startIso > existing.lastRentedAt)) {
        existing.lastRentedAt = startIso;
      }
    } else {
      bikeStats.set(b.bikeId, {
        bikeId: b.bikeId,
        bikeCode: bike?.bikeCode || b.bikeCode || b.bikeId,
        bikeName: bike?.name || b.bikeName || 'Bike',
        category,
        type: bikeType,
        rentalsCount: 1,
        repeatCount: 0,
        totalMinutes: mins,
        lastRentedAt: startIso,
        averageRating: avgRating,
        isFavorited: favSet.has(b.bikeId),
      });
    }
  }

  // Ensure favorited bikes not yet rented are still represented cleanly
  for (const fBikeId of favoriteBikeIds) {
    if (!bikeStats.has(fBikeId) && bikesById.has(fBikeId)) {
      const bike = bikesById.get(fBikeId)!;
      bikeStats.set(fBikeId, {
        bikeId: fBikeId,
        bikeCode: bike.bikeCode || fBikeId,
        bikeName: bike.name || 'Bike',
        category: bike.category || 'Standard',
        type: bike.type || 'Standard',
        rentalsCount: 0,
        repeatCount: 0,
        totalMinutes: 0,
        lastRentedAt: null,
        averageRating: null,
        isFavorited: true,
      });
    }
  }

  const bikeBreakdown = Array.from(bikeStats.values()).sort(
    (a, b) => b.rentalsCount - a.rentalsCount || (b.isFavorited ? 1 : 0) - (a.isFavorited ? 1 : 0)
  );
  const topBike = bikeBreakdown.find((b) => b.rentalsCount > 0) || null;
  const topCategory = Array.from(categoryCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const topType = Array.from(typeCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const preferredPeriod = Array.from(periodCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  const payload = {
    id: docId,
    businessId,
    customerId,
    topBikeId: topBike?.bikeId || null,
    topBikeCode: topBike?.bikeCode || null,
    topBikeName: topBike?.bikeName || null,
    topBikeRentals: topBike?.rentalsCount || 0,
    topBikeRepeats: topBike?.repeatCount || 0,
    topCategory,
    topType,
    favoriteBikeIds,
    avgRentalMinutes: completedTripsCount > 0 ? Math.round(totalMinutes / completedTripsCount) : 0,
    preferredPeriodOfDay: preferredPeriod,
    mostRecentBikeId,
    bikeBreakdown: bikeBreakdown.slice(0, 15),
    lastCalculatedAt: FieldValue.serverTimestamp(),
  };

  await adminDb.collection('customerBikePreferences').doc(docId).set(payload, { merge: true });
  return payload as unknown as CustomerBikePreferences;
}
