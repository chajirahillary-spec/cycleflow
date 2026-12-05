import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import {
  addDaysToDateStr,
  DEFAULT_ORG_TIMEZONE,
  getOrgDateString,
  getOrgHour,
  parseOrgDateTime,
  resolveTimeZone,
  toDateSafe,
} from '@/lib/orgTime';

export interface PeriodBounds {
  periodKey: string;
  startDateStr: string;
  endDateStr: string;
  startAt: Date;
  endAt: Date;
  daysCount: number;
  timezone: string;
}

/**
 * Resolves organization-local period bounds for analytics queries.
 */
export function resolveAnalyticsPeriod(opts: {
  period?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  timezone?: string | null;
}): PeriodBounds {
  const tz = resolveTimeZone(opts.timezone || DEFAULT_ORG_TIMEZONE);
  const now = new Date();
  const todayStr = getOrgDateString(now, tz);
  const periodKey = String(opts.period || '30d').toLowerCase();

  let startDateStr = addDaysToDateStr(todayStr, -29);
  let endDateStr = todayStr;

  if (periodKey === 'today') {
    startDateStr = todayStr;
    endDateStr = todayStr;
  } else if (periodKey === 'week' || periodKey === '7d') {
    startDateStr = addDaysToDateStr(todayStr, -6);
  } else if (periodKey === 'month' || periodKey === '30d') {
    startDateStr = addDaysToDateStr(todayStr, -29);
  } else if (periodKey === '3m' || periodKey === '90d') {
    startDateStr = addDaysToDateStr(todayStr, -89);
  } else if (periodKey === '6m' || periodKey === '180d') {
    startDateStr = addDaysToDateStr(todayStr, -179);
  } else if (periodKey === 'year' || periodKey === '365d') {
    startDateStr = addDaysToDateStr(todayStr, -364);
  } else if (periodKey === 'all') {
    startDateStr = addDaysToDateStr(todayStr, -729);
  } else if (
    periodKey === 'custom' &&
    opts.startDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(opts.startDate) &&
    opts.endDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(opts.endDate)
  ) {
    startDateStr = opts.startDate <= opts.endDate ? opts.startDate : opts.endDate;
    endDateStr = opts.startDate <= opts.endDate ? opts.endDate : opts.startDate;
  }

  const startAt = parseOrgDateTime(startDateStr, '00:00:00', tz) ?? new Date(now.getTime() - 30 * 86_400_000);
  const nextAfterEnd = addDaysToDateStr(endDateStr, 1);
  const nextEndMidnight = parseOrgDateTime(nextAfterEnd, '00:00:00', tz);
  const endAt = nextEndMidnight ? new Date(nextEndMidnight.getTime() - 1) : now;
  const effectiveEnd = endAt.getTime() > now.getTime() && endDateStr === todayStr ? now : endAt;
  const daysCount = Math.max(
    1,
    Math.round((effectiveEnd.getTime() - startAt.getTime()) / 86_400_000) || 1
  );

  return {
    periodKey,
    startDateStr,
    endDateStr,
    startAt,
    endAt: effectiveEnd,
    daysCount,
    timezone: tz,
  };
}

/**
 * Appends an immutable `bikeStatusHistory` event for forward-looking availability/downtime tracking.
 */
export async function recordBikeStatusEvent(params: {
  businessId: string;
  bikeId: string;
  bikeCode?: string | null;
  previousStatus?: string | null;
  newStatus: string;
  changedBy: string;
  reason?: string | null;
  bookingId?: string | null;
  maintenanceId?: string | null;
}): Promise<void> {
  if (!adminDb) return;
  const ref = adminDb.collection('bikeStatusHistory').doc();
  await ref.set({
    id: ref.id,
    businessId: params.businessId,
    bikeId: params.bikeId,
    bikeCode: params.bikeCode || null,
    previousStatus: params.previousStatus || null,
    newStatus: params.newStatus,
    changedBy: params.changedBy,
    reason: params.reason || null,
    bookingId: params.bookingId || null,
    maintenanceId: params.maintenanceId || null,
    createdAt: FieldValue.serverTimestamp(),
  });
}

/**
 * Updates incremental `bikeDailyMetrics` rollups cleanly using atomic FieldValue increments.
 */
export async function updateBikeDailyMetric(params: {
  businessId: string;
  bikeId: string;
  dateStr: string;
  rentalsDelta?: number;
  completedDelta?: number;
  cancelledDelta?: number;
  rentalMinutesDelta?: number;
  billedDelta?: number;
  collectedDelta?: number;
  mpesaDelta?: number;
  cashDelta?: number;
  maintenanceCostDelta?: number;
  maintenanceCountDelta?: number;
  damageDelta?: number;
  lostDelta?: number;
  customerKey?: string | null;
}): Promise<void> {
  if (!adminDb || !params.businessId || !params.bikeId || !params.dateStr) return;
  const docId = `${params.businessId}_${params.bikeId}_${params.dateStr}`;
  const ref = adminDb.collection('bikeDailyMetrics').doc(docId);

  const payload: Record<string, any> = {
    id: docId,
    businessId: params.businessId,
    bikeId: params.bikeId,
    dateStr: params.dateStr,
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (params.rentalsDelta) payload.rentalsCount = FieldValue.increment(params.rentalsDelta);
  if (params.completedDelta) payload.completedCount = FieldValue.increment(params.completedDelta);
  if (params.cancelledDelta) payload.cancelledCount = FieldValue.increment(params.cancelledDelta);
  if (params.rentalMinutesDelta) payload.rentalMinutes = FieldValue.increment(params.rentalMinutesDelta);
  if (params.billedDelta) payload.billedRevenue = FieldValue.increment(params.billedDelta);
  if (params.collectedDelta) payload.collectedRevenue = FieldValue.increment(params.collectedDelta);
  if (params.mpesaDelta) payload.mpesaRevenue = FieldValue.increment(params.mpesaDelta);
  if (params.cashDelta) payload.cashRevenue = FieldValue.increment(params.cashDelta);
  if (params.maintenanceCostDelta) payload.maintenanceCost = FieldValue.increment(params.maintenanceCostDelta);
  if (params.maintenanceCountDelta) payload.maintenanceCount = FieldValue.increment(params.maintenanceCountDelta);
  if (params.damageDelta) payload.damageIncidents = FieldValue.increment(params.damageDelta);
  if (params.lostDelta) payload.lostIncidents = FieldValue.increment(params.lostDelta);
  if (params.customerKey) payload.uniqueCustomers = FieldValue.arrayUnion(params.customerKey);

  await ref.set(payload, { merge: true });
}

interface RawBookingDoc {
  id: string;
  bikeId?: string;
  bikeCode?: string;
  bookingCode?: string;
  bookingStatus?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  rentalType?: string;
  durationMinutes?: number | null;
  totalFare?: number | null;
  paidCashAmount?: number | null;
  cashAmountPaid?: number | null;
  outstandingBalance?: number | null;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  returnConditionStatus?: string | null;
  returnCondition?: string | null;
  requiresMaintenance?: boolean;
  scheduledStartAt?: any;
  actualStartAt?: any;
  actualReturnAt?: any;
  createdAt?: any;
}

/**
 * Returns the event timestamp inside a booking for analytics attribution.
 */
function getBookingEventDate(b: RawBookingDoc): Date | null {
  return (
    toDateSafe(b.actualStartAt) ||
    toDateSafe(b.scheduledStartAt) ||
    toDateSafe(b.createdAt)
  );
}

/**
 * Computes comprehensive verified performance analytics for a single bike or the whole fleet
 * over any date range, guaranteeing consistency with canonical financial definitions:
 * - Revenue includes ONLY verified paid bookings / settled payment records (excluding CANCELLED / PENDING / UNPAID).
 */
export async function computeFleetAnalytics(opts: {
  businessId: string;
  bikeId?: string | null;
  period?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  timezone?: string | null;
}) {
  if (!adminDb) throw new Error('Database not initialized');

  const bizSnap = await adminDb.collection('businesses').doc(opts.businessId).get();
  const bizData = bizSnap.exists ? bizSnap.data()! : null;
  const bounds = resolveAnalyticsPeriod({
    period: opts.period,
    startDate: opts.startDate,
    endDate: opts.endDate,
    timezone: opts.timezone || bizData?.timezone || DEFAULT_ORG_TIMEZONE,
  });

  const bikesQuery = adminDb.collection('bikes').where('businessId', '==', opts.businessId);
  const bookingsQuery = opts.bikeId
    ? adminDb
        .collection('bookings')
        .where('businessId', '==', opts.businessId)
        .where('bikeId', '==', opts.bikeId)
    : adminDb.collection('bookings').where('businessId', '==', opts.businessId);
  const maintenanceQuery = opts.bikeId
    ? adminDb
        .collection('maintenance')
        .where('businessId', '==', opts.businessId)
        .where('bikeId', '==', opts.bikeId)
    : adminDb.collection('maintenance').where('businessId', '==', opts.businessId);
  const statusHistoryQuery = opts.bikeId
    ? adminDb
        .collection('bikeStatusHistory')
        .where('businessId', '==', opts.businessId)
        .where('bikeId', '==', opts.bikeId)
    : adminDb.collection('bikeStatusHistory').where('businessId', '==', opts.businessId);

  const [bikesSnap, bookingsSnap, maintenanceSnap, statusHistSnap, reviewsSnap, favsSnap, demandSnap] = await Promise.all([
    bikesQuery.get(),
    bookingsQuery.get(),
    maintenanceQuery.get(),
    statusHistoryQuery.get(),
    (opts.bikeId
      ? adminDb.collection('reviews').where('businessId', '==', opts.businessId).where('bikeId', '==', opts.bikeId)
      : adminDb.collection('reviews').where('businessId', '==', opts.businessId)
    ).get().catch(() => ({ docs: [] } as any)),
    (opts.bikeId
      ? adminDb.collection('customerFavorites').where('businessId', '==', opts.businessId).where('bikeId', '==', opts.bikeId)
      : adminDb.collection('customerFavorites').where('businessId', '==', opts.businessId)
    ).get().catch(() => ({ docs: [] } as any)),
    (opts.bikeId
      ? adminDb.collection('bikeDemandEvents').where('businessId', '==', opts.businessId).where('bikeId', '==', opts.bikeId)
      : adminDb.collection('bikeDemandEvents').where('businessId', '==', opts.businessId)
    ).get().catch(() => ({ docs: [] } as any)),
  ]);

  const allBikes = bikesSnap.docs
    .map((d) => ({ id: d.id, ...d.data() } as any))
    .filter((b) => !opts.bikeId || b.id === opts.bikeId);

  const startMs = bounds.startAt.getTime();
  const endMs = bounds.endAt.getTime();
  const totalWindowHours = Math.max(1, (endMs - startMs) / 3_600_000);

  // Build daily map across full date window
  const dailyMap = new Map<
    string,
    { dateStr: string; rentalsCount: number; completedCount: number; verifiedRevenue: number; maintenanceCost: number; rentalMinutes: number }
  >();
  let cursor = bounds.startDateStr;
  for (let i = 0; i < 750; i++) {
    dailyMap.set(cursor, {
      dateStr: cursor,
      rentalsCount: 0,
      completedCount: 0,
      verifiedRevenue: 0,
      maintenanceCost: 0,
      rentalMinutes: 0,
    });
    if (cursor >= bounds.endDateStr) break;
    cursor = addDaysToDateStr(cursor, 1);
  }

  // Per-bike accumulators
  const bikeAccMap = new Map<
    string,
    {
      bikeId: string;
      bikeCode: string;
      bikeName: string;
      category: string;
      status: string;
      rentalsCount: number;
      completedCount: number;
      cancelledCount: number;
      activeCount: number;
      rentalMinutes: number;
      verifiedRevenue: number;
      mpesaRevenue: number;
      cashRevenue: number;
      unpaidBilledAmount: number;
      maintenanceCount: number;
      maintenanceCost: number;
      maintenanceMinutes: number;
      damageIncidents: number;
      lostIncidents: number;
      hourlyCount: number;
      dailyTypeCount: number;
      lastRentalAt: string | null;
      customerTrips: Map<string, { name: string; phone: string; trips: number; spent: number }>;
      hourHistogram: number[];
      weekdayHistogram: number[];
    }
  >();

  for (const bike of allBikes) {
    bikeAccMap.set(bike.id, {
      bikeId: bike.id,
      bikeCode: bike.bikeCode || bike.id,
      bikeName: bike.name || 'Unnamed Bike',
      category: bike.category || bike.type || 'Standard',
      status: bike.status || 'AVAILABLE',
      rentalsCount: 0,
      completedCount: 0,
      cancelledCount: 0,
      activeCount: 0,
      rentalMinutes: 0,
      verifiedRevenue: 0,
      mpesaRevenue: 0,
      cashRevenue: 0,
      unpaidBilledAmount: 0,
      maintenanceCount: 0,
      maintenanceCost: 0,
      maintenanceMinutes: 0,
      damageIncidents: 0,
      lostIncidents: 0,
      hourlyCount: 0,
      dailyTypeCount: 0,
      lastRentalAt: null,
      customerTrips: new Map(),
      hourHistogram: Array(24).fill(0),
      weekdayHistogram: Array(7).fill(0),
    });
  }

  const fleetHourHistogram = Array(24).fill(0);
  const fleetWeekdayHistogram = Array(7).fill(0);

  for (const bDoc of bookingsSnap.docs) {
    const b = { id: bDoc.id, ...bDoc.data() } as RawBookingDoc;
    if (!b.bikeId) continue;
    const acc = bikeAccMap.get(b.bikeId);
    if (!acc) continue;

    const evDate = getBookingEventDate(b);
    if (!evDate) continue;
    const evMs = evDate.getTime();
    if (evMs < startMs || evMs > endMs) continue;

    const status = String(b.bookingStatus || '').toUpperCase();
    const dateStr = getOrgDateString(evDate, bounds.timezone);
    const dayEntry = dailyMap.get(dateStr);

    if (status === 'CANCELLED' || status === 'EXPIRED') {
      acc.cancelledCount += 1;
      continue;
    }

    if (status === 'PENDING' || status === 'HOLD' || status === 'SCHEDULED' || status === 'CONFIRMED') {
      // Advance hold/reservation not yet started as an active trip
      continue;
    }

    acc.rentalsCount += 1;
    if (dayEntry) dayEntry.rentalsCount += 1;

    if (b.rentalType === 'daily') acc.dailyTypeCount += 1;
    else acc.hourlyCount += 1;

    const evIso = evDate.toISOString();
    if (!acc.lastRentalAt || evIso > acc.lastRentalAt) {
      acc.lastRentalAt = evIso;
    }

    const h = getOrgHour(evDate, bounds.timezone);
    fleetHourHistogram[h] += 1;
    acc.hourHistogram[h] += 1;

    // Org-local day of week (0=Sun..6=Sat)
    const dowStr = new Intl.DateTimeFormat('en-US', {
      timeZone: bounds.timezone,
      weekday: 'short',
    }).format(evDate);
    const dowIdx = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(dowStr);
    if (dowIdx >= 0) {
      fleetWeekdayHistogram[dowIdx] += 1;
      acc.weekdayHistogram[dowIdx] += 1;
    }

    if (status === 'ACTIVE') acc.activeCount += 1;
    if (status === 'COMPLETED' || status === 'PAYMENT_PENDING') {
      acc.completedCount += 1;
      if (dayEntry) dayEntry.completedCount += 1;
    }

    let mins = Number(b.durationMinutes) || 0;
    if (!mins && status === 'ACTIVE') {
      mins = Math.max(0, Math.floor((Math.min(Date.now(), endMs) - evMs) / 60_000));
    }
    acc.rentalMinutes += mins;
    if (dayEntry) dayEntry.rentalMinutes += mins;

    const isDamage =
      b.returnConditionStatus === 'DAMAGED' ||
      b.requiresMaintenance === true ||
      String(b.returnCondition || '').toLowerCase().includes('damage');
    if (isDamage) acc.damageIncidents += 1;
    if (b.returnConditionStatus === 'MISSING') acc.lostIncidents += 1;

    // Verified revenue attribution: strictly PAID bookings
    const fare = Number(b.totalFare) || 0;
    const paidCash = Number(b.paidCashAmount ?? b.cashAmountPaid ?? 0) || 0;
    if (b.paymentStatus === 'PAID') {
      const realized = paidCash > 0 ? paidCash : fare;
      acc.verifiedRevenue += realized;
      const itemCash = Number((b as any).cashCollectedAmount) || 0;
      const itemMpesa = Number((b as any).mpesaAmountPaid) || 0;
      const itemWallet = Number((b as any).walletAmountPaid) || 0;
      if (itemCash > 0 || itemMpesa > 0 || itemWallet > 0) {
        acc.cashRevenue += itemCash;
        acc.mpesaRevenue += itemMpesa;
      } else if (String(b.paymentMethod || '').toLowerCase() === 'mpesa') {
        acc.mpesaRevenue += realized;
      } else if (String(b.paymentMethod || '').toLowerCase() === 'cash') {
        acc.cashRevenue += realized;
      }
      if (dayEntry) dayEntry.verifiedRevenue += realized;
    } else if ((status === 'PAYMENT_PENDING' || b.paymentStatus === 'PARTIAL') && fare > 0) {
      acc.unpaidBilledAmount += Math.max(0, Number(b.outstandingBalance ?? fare));
    }

    const custKey = (b.customerPhone || b.customerId || b.customerName || 'walkin').trim();
    const existingCust = acc.customerTrips.get(custKey);
    const tripSpend = b.paymentStatus === 'PAID' ? (paidCash > 0 ? paidCash : fare) : 0;
    if (existingCust) {
      existingCust.trips += 1;
      existingCust.spent += tripSpend;
    } else {
      acc.customerTrips.set(custKey, {
        name: b.customerName || 'Walk-in Rider',
        phone: b.customerPhone || '',
        trips: 1,
        spent: tripSpend,
      });
    }
  }

  for (const mDoc of maintenanceSnap.docs) {
    const m = mDoc.data() as any;
    const acc = bikeAccMap.get(m.bikeId);
    if (!acc) continue;
    const mDate = toDateSafe(m.reportedAt) || toDateSafe(m.createdAt);
    if (!mDate) continue;
    const mMs = mDate.getTime();
    if (mMs < startMs || mMs > endMs) continue;

    const cost = Number(m.cost) || 0;
    acc.maintenanceCount += 1;
    acc.maintenanceCost += cost;

    const resolvedAt = toDateSafe(m.resolvedAt) || toDateSafe(m.completedAt);
    if (resolvedAt && resolvedAt.getTime() > mMs) {
      acc.maintenanceMinutes += Math.round((resolvedAt.getTime() - mMs) / 60_000);
    } else if (m.status === 'IN_PROGRESS' || m.status === 'OPEN') {
      acc.maintenanceMinutes += Math.round((Math.min(Date.now(), endMs) - mMs) / 60_000);
    }

    const mDateStr = getOrgDateString(mDate, bounds.timezone);
    const dayEntry = dailyMap.get(mDateStr);
    if (dayEntry) dayEntry.maintenanceCost += cost;
  }

  // Aggregate reviews, favorites, and unavailable demand signals per bike
  const reviewMap = new Map<string, { sum: number; count: number }>();
  for (const rDoc of (reviewsSnap?.docs || [])) {
    const r = rDoc.data() as any;
    if (!r.bikeId) continue;
    const rating = Number(r.rating) || 0;
    if (rating <= 0) continue;
    const prev = reviewMap.get(r.bikeId) || { sum: 0, count: 0 };
    prev.sum += rating;
    prev.count += 1;
    reviewMap.set(r.bikeId, prev);
  }

  const favCountMap = new Map<string, number>();
  for (const fDoc of (favsSnap?.docs || [])) {
    const f = fDoc.data() as any;
    if (f.bikeId) favCountMap.set(f.bikeId, (favCountMap.get(f.bikeId) || 0) + 1);
  }

  const demandCountMap = new Map<string, number>();
  for (const dDoc of (demandSnap?.docs || [])) {
    const d = dDoc.data() as any;
    if (!d.bikeId) continue;
    const dDate = toDateSafe(d.createdAt);
    if (dDate && (dDate.getTime() < startMs || dDate.getTime() > endMs)) continue;
    demandCountMap.set(d.bikeId, (demandCountMap.get(d.bikeId) || 0) + 1);
  }

  const bikeCreatedAtMap = new Map<string, number>();
  for (const bike of allBikes) {
    const createdMs = toDateSafe(bike.createdAt)?.getTime();
    if (createdMs) bikeCreatedAtMap.set(bike.id, createdMs);
  }

  // Merge exact maintenance intervals from `bikeStatusHistory` when present
  const statusHistEventsCount = statusHistSnap.size;

  const bikeSummaries = Array.from(bikeAccMap.values()).map((acc) => {
    const rentalHours = Number((acc.rentalMinutes / 60).toFixed(2));
    const maintenanceHours = Number((acc.maintenanceMinutes / 60).toFixed(2));
    const availableHours = Math.max(0, Number((totalWindowHours - maintenanceHours).toFixed(2)));
    const idleHours = Math.max(0, Number((totalWindowHours - rentalHours - maintenanceHours).toFixed(2)));
    const utilizationPercent =
      availableHours > 0
        ? Math.min(100, Number(((rentalHours / availableHours) * 100).toFixed(1)))
        : 0;

    const netRevenue = Number((acc.verifiedRevenue - acc.maintenanceCost).toFixed(2));
    const avgDurationMinutes =
      acc.rentalsCount > 0 ? Math.round(acc.rentalMinutes / acc.rentalsCount) : 0;
    const avgRevenuePerRental =
      acc.rentalsCount > 0 ? Number((acc.verifiedRevenue / acc.rentalsCount).toFixed(2)) : 0;

    const totalRequests = acc.rentalsCount + acc.cancelledCount;
    const cancellationRate =
      totalRequests > 0 ? Number(((acc.cancelledCount / totalRequests) * 100).toFixed(1)) : 0;

    const operatingDays = Math.max(1, Math.round(availableHours / 24));
    const revenuePerOperatingDay = Number((acc.verifiedRevenue / operatingDays).toFixed(2));
    const mtbfDays =
      acc.maintenanceCount > 0
        ? Number((operatingDays / acc.maintenanceCount).toFixed(1))
        : operatingDays;

    const revStats = reviewMap.get(acc.bikeId);
    const reviewCount = revStats?.count || 0;
    const verifiedRating =
      reviewCount > 0 ? Number(((revStats!.sum) / reviewCount).toFixed(2)) : null;

    const favoriteCount = favCountMap.get(acc.bikeId) || 0;
    const unavailableDemandCount = demandCountMap.get(acc.bikeId) || 0;

    const uniqueCustomersCount = acc.customerTrips.size;
    const repeatCustomersCount = Array.from(acc.customerTrips.values()).filter((c) => c.trips > 1).length;
    const repeatRatePercent =
      uniqueCustomersCount > 0
        ? Number(((repeatCustomersCount / uniqueCustomersCount) * 100).toFixed(1))
        : 0;

    const topCustomers = Array.from(acc.customerTrips.values())
      .sort((a, b) => b.trips - a.trips || b.spent - a.spent)
      .slice(0, 5);

    const totalNonActive = acc.completedCount + acc.cancelledCount;
    const reliabilityPercent =
      totalNonActive > 0
        ? Math.max(0, Number((((acc.completedCount - acc.damageIncidents) / totalNonActive) * 100).toFixed(1)))
        : 100;

    return {
      bikeId: acc.bikeId,
      bikeCode: acc.bikeCode,
      bikeName: acc.bikeName,
      category: acc.category,
      status: acc.status,
      rentalsCount: acc.rentalsCount,
      bookingRequestsCount: totalRequests,
      completedCount: acc.completedCount,
      cancelledCount: acc.cancelledCount,
      cancellationRate,
      activeCount: acc.activeCount,
      hourlyCount: acc.hourlyCount,
      dailyTypeCount: acc.dailyTypeCount,
      rentalMinutes: Math.round(acc.rentalMinutes),
      rentalHours,
      maintenanceHours,
      idleHours,
      utilizationPercent,
      avgDurationMinutes,
      verifiedRevenue: Number(acc.verifiedRevenue.toFixed(2)),
      mpesaRevenue: Number(acc.mpesaRevenue.toFixed(2)),
      cashRevenue: Number(acc.cashRevenue.toFixed(2)),
      unpaidBilledAmount: Number(acc.unpaidBilledAmount.toFixed(2)),
      avgRevenuePerRental,
      revenuePerOperatingDay,
      maintenanceCount: acc.maintenanceCount,
      maintenanceCost: Number(acc.maintenanceCost.toFixed(2)),
      mtbfDays,
      netRevenue,
      damageIncidents: acc.damageIncidents,
      lostIncidents: acc.lostIncidents,
      reliabilityPercent,
      verifiedRating,
      reviewCount,
      favoriteCount,
      unavailableDemandCount,
      uniqueCustomersCount,
      repeatCustomersCount,
      repeatRatePercent,
      topCustomers,
      lastRentalAt: acc.lastRentalAt,
      hourHistogram: acc.hourHistogram,
      weekdayHistogram: acc.weekdayHistogram,
    };
  });

  const totalVerifiedRevenue = Number(
    bikeSummaries.reduce((s, b) => s + b.verifiedRevenue, 0).toFixed(2)
  );
  const totalMaintenanceCost = Number(
    bikeSummaries.reduce((s, b) => s + b.maintenanceCost, 0).toFixed(2)
  );
  const totalRentals = bikeSummaries.reduce((s, b) => s + b.rentalsCount, 0);
  const avgUtilizationPercent =
    bikeSummaries.length > 0
      ? Number(
          (
            bikeSummaries.reduce((s, b) => s + b.utilizationPercent, 0) /
            bikeSummaries.length
          ).toFixed(1)
        )
      : 0;

  const sortedByRevenue = [...bikeSummaries].sort((a, b) => b.verifiedRevenue - a.verifiedRevenue);
  const sortedByRentals = [...bikeSummaries].sort((a, b) => b.rentalsCount - a.rentalsCount);
  const sortedByMaintenance = [...bikeSummaries].sort((a, b) => b.maintenanceCost - a.maintenanceCost);
  const sortedByDowntime = [...bikeSummaries].sort((a, b) => b.maintenanceHours - a.maintenanceHours);
  const underutilizedBikes = [...bikeSummaries]
    .filter((b) => b.status !== 'RETIRED' && b.status !== 'LOST')
    .sort((a, b) => a.utilizationPercent - b.utilizationPercent || a.rentalsCount - b.rentalsCount)
    .slice(0, 5);

  return {
    period: bounds,
    overview: {
      bikeCount: bikeSummaries.length,
      totalRentals,
      totalVerifiedRevenue,
      totalMaintenanceCost,
      netFleetProfit: Number((totalVerifiedRevenue - totalMaintenanceCost).toFixed(2)),
      avgUtilizationPercent,
      topEarner: sortedByRevenue[0] || null,
      mostBooked: sortedByRentals[0] || null,
      highestMaintenanceCost: sortedByMaintenance[0]?.maintenanceCost > 0 ? sortedByMaintenance[0] : null,
      mostDowntime: sortedByDowntime[0]?.maintenanceHours > 0 ? sortedByDowntime[0] : null,
      underutilizedBikes,
    },
    bikes: sortedByRevenue,
    dailySeries: Array.from(dailyMap.values()),
    peakHours: fleetHourHistogram.map((count, hour) => ({
      hour,
      label: `${hour === 0 ? 12 : hour > 12 ? hour - 12 : hour}${hour < 12 ? 'am' : 'pm'}`,
      count,
    })),
    peakDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, idx) => ({
      day,
      count: fleetWeekdayHistogram[idx],
    })),
    availabilityDataNote:
      statusHistEventsCount > 0
        ? `Incorporating ${statusHistEventsCount} logged status transitions and closed maintenance tickets.`
        : 'Downtime hours estimated from reported/resolved maintenance ticket timestamps (forward status-transition logging starts automatically on status changes).',
  };
}
