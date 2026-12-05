import { adminDb } from '@/lib/firebase/admin';
import { resolveAnalyticsPeriod } from '@/lib/analytics/bikeMetrics';
import {
  getBookingPaidCashAmount,
  getMaintenanceTicketCost,
  getMaintenanceTicketDate,
} from '@/lib/metrics/definitions';
import { DEFAULT_ORG_TIMEZONE, toDateSafe } from '@/lib/orgTime';
import { getIntelligencePolicy } from './policy';

export interface IntelligenceReportResponse {
  period: ReturnType<typeof resolveAnalyticsPeriod>;
  popularity: {
    mostRented: any[];
    mostFavorited: any[];
    highestRated: any[];
    mostRequestedUnavailable: any[];
    decliningDemand: any[];
    popularityVsProfitability: any[];
  };
  reliabilityOverview: {
    totalProfiles: number;
    countsByTier: Record<'Excellent' | 'Good' | 'Under Review' | 'Restricted', number>;
    confirmedIncidentsCount: number;
    openInvestigationsCount: number;
    disputedCount: number;
    recentIncidents: any[];
    recentAllocations: any[];
  };
  customerBehaviour: {
    totalActiveCustomers: number;
    repeatRatePercent: number;
    avgDaysBetweenRentals: number | null;
    segmentCounts: {
      firstTime: number;
      returning: number;
      regular: number;
      frequent: number;
      highValue: number;
      inactive: number;
      groupRideEnthusiasts: number;
      unresolvedIncidents: number;
    };
    customers: any[];
  };
  preferencesSummary: {
    topCategories: Array<{ category: string; count: number }>;
    topFavoritedBikes: any[];
  };
  operationalAlerts: Array<{
    id: string;
    severity: 'HIGH' | 'MEDIUM' | 'INFO';
    category: 'BIKE_DAMAGE' | 'HIGH_MAINTENANCE' | 'UNRESOLVED_INCIDENT' | 'PREMIUM_INSPECTION' | 'DECLINING_DEMAND' | 'BOTTLENECK_DEMAND';
    title: string;
    message: string;
    entityId: string;
    entityCode?: string | null;
  }>;
}

export async function computeIntelligenceDashboard(opts: {
  businessId: string;
  period?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}): Promise<IntelligenceReportResponse> {
  if (!adminDb) throw new Error('Database not initialized');
  const { businessId } = opts;

  const bizSnap = await adminDb.collection('businesses').doc(businessId).get();
  const tz = bizSnap.data()?.timezone || DEFAULT_ORG_TIMEZONE;
  const policy = await getIntelligencePolicy(businessId);
  const bounds = resolveAnalyticsPeriod({
    period: opts.period || '30d',
    startDate: opts.startDate,
    endDate: opts.endDate,
    timezone: tz,
  });

  const startMs = bounds.startAt.getTime();
  const endMs = bounds.endAt.getTime();
  const periodLenMs = Math.max(86_400_000, endMs - startMs);
  const priorStartMs = startMs - periodLenMs;

  const [
    bikesSnap,
    bookingsSnap,
    maintenanceSnap,
    customersSnap,
    profilesSnap,
    incidentsSnap,
    prefsSnap,
    demandSnap,
    allocSnap,
    groupMembersSnap,
  ] = await Promise.all([
    adminDb.collection('bikes').where('businessId', '==', businessId).get(),
    adminDb.collection('bookings').where('businessId', '==', businessId).get(),
    adminDb.collection('maintenance').where('businessId', '==', businessId).get(),
    adminDb.collection('customers').where('businessId', '==', businessId).get(),
    adminDb.collection('customerReliabilityProfiles').where('businessId', '==', businessId).get(),
    adminDb.collection('damageIncidents').where('businessId', '==', businessId).get(),
    adminDb.collection('customerBikePreferences').where('businessId', '==', businessId).get(),
    adminDb.collection('bikeDemandEvents').where('businessId', '==', businessId).get(),
    adminDb
      .collection('bikeAllocationHistory')
      .where('businessId', '==', businessId)
      .orderBy('createdAt', 'desc')
      .limit(50)
      .get(),
    adminDb.collection('groupRideMembers').where('businessId', '==', businessId).get(),
  ]);

  const bikesMap = new Map(bikesSnap.docs.map((d) => [d.id, { id: d.id, ...d.data() } as any]));
  const profilesByCust = new Map(profilesSnap.docs.map((d) => [d.data()?.customerId, d.data()]));
  const prefsByCust = new Map(prefsSnap.docs.map((d) => [d.data()?.customerId, d.data()]));

  // Count community group ride participations per phone
  const groupRidesByPhone = new Map<string, number>();
  for (const gm of groupMembersSnap.docs) {
    const d = gm.data();
    if (d.status === 'LEFT') continue;
    const phone = String(d.customerPhone || '').trim();
    if (phone) groupRidesByPhone.set(phone, (groupRidesByPhone.get(phone) || 0) + 1);
  }

  // Per-bike accumulators in period + prior period
  const bikeStats = new Map<
    string,
    {
      bikeId: string;
      bikeCode: string;
      bikeName: string;
      category: string;
      performanceClass: string;
      status: string;
      periodRentals: number;
      priorRentals: number;
      periodRequests: number;
      periodCancelled: number;
      verifiedRevenue: number;
      maintenanceCost: number;
      maintenanceCount: number;
      favoriteCount: number;
      reviewCount: number;
      ratingAverage: number | null;
      bayesianScore: number;
      unavailableDemandCount: number;
      damageIncidentsRecent: number;
      uniqueCustomers: Set<string>;
      repeatCustomers: Map<string, number>;
    }
  >();

  for (const [id, bk] of bikesMap.entries()) {
    const v = Number(bk.reviewCount) || 0;
    const rawR = v > 0 && typeof bk.ratingAverage === 'number' ? bk.ratingAverage : null;
    const bayes = v > 0 && rawR !== null ? Number((((v * rawR) + 3 * 4.5) / (v + 3)).toFixed(2)) : 0;
    bikeStats.set(id, {
      bikeId: id,
      bikeCode: bk.bikeCode || id,
      bikeName: bk.name || 'Bike',
      category: bk.category || 'Standard',
      performanceClass: bk.performanceClass || 'standard',
      status: bk.status || 'AVAILABLE',
      periodRentals: 0,
      priorRentals: 0,
      periodRequests: 0,
      periodCancelled: 0,
      verifiedRevenue: 0,
      maintenanceCost: 0,
      maintenanceCount: 0,
      favoriteCount: Number(bk.favoriteCount) || 0,
      reviewCount: v,
      ratingAverage: rawR,
      bayesianScore: bayes,
      unavailableDemandCount: 0,
      damageIncidentsRecent: 0,
      uniqueCustomers: new Set(),
      repeatCustomers: new Map(),
    });
  }

  // Per-customer period & lifetime verified tracking
  const custAcc = new Map<
    string,
    {
      customerId: string;
      name: string;
      phone: string;
      verifiedPaidTrips: number;
      verifiedPaidSpend: number;
      lastPaidRideMs: number;
      rideTimestamps: number[];
      groupRides: number;
    }
  >();

  for (const cDoc of customersSnap.docs) {
    const c = cDoc.data();
    if (c.status === 'ARCHIVED') continue;
    custAcc.set(cDoc.id, {
      customerId: cDoc.id,
      name: c.name || 'Customer',
      phone: c.phone || '',
      verifiedPaidTrips: 0,
      verifiedPaidSpend: 0,
      lastPaidRideMs: 0,
      rideTimestamps: [],
      groupRides: groupRidesByPhone.get(String(c.phone || '').trim()) || 0,
    });
  }

  const categoryDemandMap = new Map<string, number>();

  for (const bDoc of bookingsSnap.docs) {
    const b = bDoc.data();
    const dt = toDateSafe(b.actualStartAt) || toDateSafe(b.scheduledStartAt) || toDateSafe(b.createdAt);
    if (!dt) continue;
    const ms = dt.getTime();
    const status = String(b.bookingStatus || '').toUpperCase();
    const bkStat = b.bikeId ? bikeStats.get(b.bikeId) : null;

    // Booking lifecycle counters (period)
    if (bkStat && ms >= startMs && ms <= endMs) {
      bkStat.periodRequests += 1;
      if (status === 'CANCELLED') bkStat.periodCancelled += 1;
      if (status === 'ACTIVE' || status === 'COMPLETED' || status === 'PAYMENT_PENDING') {
        bkStat.periodRentals += 1;
        categoryDemandMap.set(bkStat.category, (categoryDemandMap.get(bkStat.category) || 0) + 1);
        const ck = b.customerId || b.customerPhone || '';
        if (ck) {
          bkStat.uniqueCustomers.add(ck);
          bkStat.repeatCustomers.set(ck, (bkStat.repeatCustomers.get(ck) || 0) + 1);
        }
        if (b.paymentStatus === 'PAID') {
          bkStat.verifiedRevenue += getBookingPaidCashAmount(b);
        }
      }
    } else if (bkStat && ms >= priorStartMs && ms < startMs) {
      if (status === 'ACTIVE' || status === 'COMPLETED' || status === 'PAYMENT_PENDING') {
        bkStat.priorRentals += 1;
      }
    }

    // Customer verified behaviour (all-time for retention + period spend)
    if (b.customerId && custAcc.has(b.customerId)) {
      const ca = custAcc.get(b.customerId)!;
      if (status === 'COMPLETED' || status === 'PAYMENT_PENDING' || status === 'ACTIVE') {
        ca.rideTimestamps.push(ms);
        if (ms > ca.lastPaidRideMs) ca.lastPaidRideMs = ms;
        if (b.paymentStatus === 'PAID') {
          ca.verifiedPaidTrips += 1;
          if (ms >= startMs && ms <= endMs) {
            ca.verifiedPaidSpend += getBookingPaidCashAmount(b);
          }
        }
      }
      if (b.isGroupBooking) ca.groupRides += 1;
    }
  }

  for (const mDoc of maintenanceSnap.docs) {
    const m = mDoc.data();
    const mDate = getMaintenanceTicketDate(m);
    if (!mDate) continue;
    const ms = mDate.getTime();
    if (ms < startMs || ms > endMs) continue;
    const bkStat = m.bikeId ? bikeStats.get(m.bikeId) : null;
    if (bkStat) {
      bkStat.maintenanceCount += 1;
      bkStat.maintenanceCost += getMaintenanceTicketCost(m);
    }
  }

  for (const dDoc of demandSnap.docs) {
    const d = dDoc.data();
    const dt = toDateSafe(d.createdAt);
    if (!dt) continue;
    if (dt.getTime() >= startMs && dt.getTime() <= endMs) {
      const bkStat = d.bikeId ? bikeStats.get(d.bikeId) : null;
      if (bkStat) bkStat.unavailableDemandCount += 1;
    }
  }

  const nowMs = Date.now();
  const damageWindowCutoff = nowMs - policy.alerts.repeatedDamageWindowDays * 86_400_000;
  let confirmedIncidentsCount = 0;
  let openInvestigationsCount = 0;
  let disputedCount = 0;
  const recentIncidents: any[] = [];

  for (const incDoc of incidentsSnap.docs) {
    const inc = incDoc.data();
    const occDate = toDateSafe(inc.occurredAt) || toDateSafe(inc.createdAt);
    const occMs = occDate ? occDate.getTime() : 0;

    if (inc.status === 'CONFIRMED') confirmedIncidentsCount += 1;
    if (inc.status === 'REPORTED' || inc.status === 'UNDER_INVESTIGATION') openInvestigationsCount += 1;
    if (inc.status === 'DISPUTED') disputedCount += 1;

    if (occMs >= damageWindowCutoff && inc.status !== 'NOT_ATTRIBUTABLE') {
      const bkStat = inc.bikeId ? bikeStats.get(inc.bikeId) : null;
      if (bkStat) bkStat.damageIncidentsRecent += 1;
    }

    recentIncidents.push({
      ...inc,
      id: incDoc.id,
      occurredAt: occDate ? occDate.toISOString() : null,
    });
  }

  recentIncidents.sort((a, b) => (b.occurredAt || '').localeCompare(a.occurredAt || ''));

  const bikeRows = Array.from(bikeStats.values()).map((s) => {
    const repeatRidersCount = Array.from(s.repeatCustomers.values()).filter((c) => c > 1).length;
    const repeatRatePercent =
      s.uniqueCustomers.size > 0
        ? Number(((repeatRidersCount / s.uniqueCustomers.size) * 100).toFixed(1))
        : 0;
    const demandDeltaPercent =
      s.priorRentals > 0
        ? Number((((s.periodRentals - s.priorRentals) / s.priorRentals) * 100).toFixed(1))
        : 0;
    return {
      bikeId: s.bikeId,
      bikeCode: s.bikeCode,
      bikeName: s.bikeName,
      category: s.category,
      performanceClass: s.performanceClass,
      status: s.status,
      periodRentals: s.periodRentals,
      priorRentals: s.priorRentals,
      demandDeltaPercent,
      periodRequests: s.periodRequests,
      periodCancelled: s.periodCancelled,
      verifiedRevenue: Number(s.verifiedRevenue.toFixed(2)),
      maintenanceCost: Number(s.maintenanceCost.toFixed(2)),
      netProfit: Number((s.verifiedRevenue - s.maintenanceCost).toFixed(2)),
      maintenanceCount: s.maintenanceCount,
      favoriteCount: s.favoriteCount,
      reviewCount: s.reviewCount,
      ratingAverage: s.ratingAverage,
      bayesianScore: s.bayesianScore,
      unavailableDemandCount: s.unavailableDemandCount,
      damageIncidentsRecent: s.damageIncidentsRecent,
      uniqueCustomersCount: s.uniqueCustomers.size,
      repeatRatePercent,
    };
  });

  // Customer segmentation & retention
  const countsByTier: Record<'Excellent' | 'Good' | 'Under Review' | 'Restricted', number> = {
    Excellent: 0,
    Good: 0,
    'Under Review': 0,
    Restricted: 0,
  };
  for (const p of profilesByCust.values()) {
    const t = p.tier as keyof typeof countsByTier;
    if (countsByTier[t] !== undefined) countsByTier[t] += 1;
  }

  const thirtyDaysAgoMs = nowMs - 30 * 86_400_000;
  const positiveSpends = Array.from(custAcc.values())
    .map((c) => c.verifiedPaidSpend)
    .filter((v) => v > 0)
    .sort((a, b) => b - a);
  const highValueThreshold =
    positiveSpends.length > 0
      ? positiveSpends[Math.max(0, Math.floor(positiveSpends.length * 0.2) - 1)]
      : Infinity;

  const segmentCounts = {
    firstTime: 0,
    returning: 0,
    regular: 0,
    frequent: 0,
    highValue: 0,
    inactive: 0,
    groupRideEnthusiasts: 0,
    unresolvedIncidents: 0,
  };

  let totalGapDaysSum = 0;
  let totalGapCount = 0;
  let repeatCustomersGlobal = 0;

  const customerRows = Array.from(custAcc.values()).map((c) => {
    const profile = profilesByCust.get(c.customerId);
    const pref = prefsByCust.get(c.customerId);
    const sortedTs = [...c.rideTimestamps].sort((a, b) => a - b);
    if (sortedTs.length >= 2) {
      repeatCustomersGlobal += 1;
      for (let i = 1; i < sortedTs.length; i++) {
        totalGapDaysSum += (sortedTs[i] - sortedTs[i - 1]) / 86_400_000;
        totalGapCount += 1;
      }
    }

    const totalTrips = sortedTs.length;
    if (totalTrips === 1) segmentCounts.firstTime += 1;
    else if (totalTrips >= 2 && totalTrips <= 4) segmentCounts.returning += 1;
    else if (totalTrips >= 5 && totalTrips <= 9) segmentCounts.regular += 1;
    else if (totalTrips >= 10) segmentCounts.frequent += 1;

    const isHighValue = c.verifiedPaidSpend > 0 && c.verifiedPaidSpend >= highValueThreshold;
    if (isHighValue) segmentCounts.highValue += 1;

    const isInactive = totalTrips > 0 && c.lastPaidRideMs < thirtyDaysAgoMs;
    if (isInactive) segmentCounts.inactive += 1;
    if (c.groupRides >= 2) segmentCounts.groupRideEnthusiasts += 1;
    const hasUnresolved = (profile?.unresolvedIncidentCount || 0) > 0 || (profile?.underInvestigationCount || 0) > 0;
    if (hasUnresolved) segmentCounts.unresolvedIncidents += 1;

    return {
      customerId: c.customerId,
      name: c.name,
      phone: c.phone,
      completedTrips: totalTrips,
      verifiedSpendInPeriod: Number(c.verifiedPaidSpend.toFixed(2)),
      lastRideAt: c.lastPaidRideMs ? new Date(c.lastPaidRideMs).toISOString() : null,
      isInactive,
      isHighValue,
      groupRides: c.groupRides,
      reliabilityTier: profile?.tier || 'Good',
      reliabilityScore: profile?.score ?? policy.scoring.baselineScore,
      unresolvedIncidents: profile?.unresolvedIncidentCount || 0,
      topBikeCode: pref?.topBikeCode || null,
      topCategory: pref?.topCategory || null,
    };
  });

  // Rule-based operational alerts
  const operationalAlerts: IntelligenceReportResponse['operationalAlerts'] = [];
  for (const bk of bikeRows) {
    if (bk.damageIncidentsRecent >= policy.alerts.repeatedDamageThreshold) {
      operationalAlerts.push({
        id: `alert_dmg_${bk.bikeId}`,
        severity: 'HIGH',
        category: 'BIKE_DAMAGE',
        title: `Repeated Damage on ${bk.bikeCode}`,
        message: `${bk.damageIncidentsRecent} damage incidents reported within ${policy.alerts.repeatedDamageWindowDays} days.`,
        entityId: bk.bikeId,
        entityCode: bk.bikeCode,
      });
    }
    if (
      bk.verifiedRevenue > 0 &&
      bk.maintenanceCost / bk.verifiedRevenue > policy.alerts.highMaintenanceCostRatio
    ) {
      operationalAlerts.push({
        id: `alert_maint_${bk.bikeId}`,
        severity: 'MEDIUM',
        category: 'HIGH_MAINTENANCE',
        title: `High Maintenance Ratio: ${bk.bikeCode}`,
        message: `Maintenance (KES ${bk.maintenanceCost.toLocaleString()}) exceeds ${Math.round(policy.alerts.highMaintenanceCostRatio * 100)}% of period revenue.`,
        entityId: bk.bikeId,
        entityCode: bk.bikeCode,
      });
    }
    if (bk.priorRentals >= 3 && bk.demandDeltaPercent <= -policy.alerts.decliningDemandDropPercent) {
      operationalAlerts.push({
        id: `alert_dec_${bk.bikeId}`,
        severity: 'INFO',
        category: 'DECLINING_DEMAND',
        title: `Declining Demand: ${bk.bikeCode}`,
        message: `Trips dropped ${Math.abs(bk.demandDeltaPercent)}% vs prior period (${bk.priorRentals} → ${bk.periodRentals}).`,
        entityId: bk.bikeId,
        entityCode: bk.bikeCode,
      });
    }
    if (bk.unavailableDemandCount >= policy.alerts.highDemandUnavailableThreshold) {
      operationalAlerts.push({
        id: `alert_bot_${bk.bikeId}`,
        severity: 'INFO',
        category: 'BOTTLENECK_DEMAND',
        title: `High Unavailable Demand: ${bk.bikeCode}`,
        message: `Requested ${bk.unavailableDemandCount}x while unavailable/rented.`,
        entityId: bk.bikeId,
        entityCode: bk.bikeCode,
      });
    }
  }

  for (const inc of recentIncidents) {
    if (inc.status === 'CONFIRMED' && (inc.assessedRepairCost || 0) > (inc.settledAmount || 0)) {
      operationalAlerts.push({
        id: `alert_inc_${inc.id}`,
        severity: 'HIGH',
        category: 'UNRESOLVED_INCIDENT',
        title: `Unresolved Customer Incident: ${inc.customerName || inc.bikeCode}`,
        message: `${inc.category} on ${inc.bikeCode} has an unpaid/unresolved balance.`,
        entityId: inc.id,
        entityCode: inc.bikeCode,
      });
    }
  }

  return {
    period: bounds,
    popularity: {
      mostRented: [...bikeRows].sort((a, b) => b.periodRentals - a.periodRentals).slice(0, 10),
      mostFavorited: [...bikeRows].filter((b) => b.favoriteCount > 0).sort((a, b) => b.favoriteCount - a.favoriteCount).slice(0, 10),
      highestRated: [...bikeRows].filter((b) => b.reviewCount > 0).sort((a, b) => b.bayesianScore - a.bayesianScore).slice(0, 10),
      mostRequestedUnavailable: [...bikeRows].filter((b) => b.unavailableDemandCount > 0).sort((a, b) => b.unavailableDemandCount - a.unavailableDemandCount).slice(0, 10),
      decliningDemand: [...bikeRows].filter((b) => b.priorRentals >= 2 && b.demandDeltaPercent < 0).sort((a, b) => a.demandDeltaPercent - b.demandDeltaPercent).slice(0, 10),
      popularityVsProfitability: [...bikeRows].sort((a, b) => b.periodRentals - a.periodRentals || b.netProfit - a.netProfit),
    },
    reliabilityOverview: {
      totalProfiles: profilesByCust.size,
      countsByTier,
      confirmedIncidentsCount,
      openInvestigationsCount,
      disputedCount,
      recentIncidents: recentIncidents.slice(0, 25),
      recentAllocations: allocSnap.docs.map((d) => ({
        ...d.data(),
        id: d.id,
        createdAt: d.data()?.createdAt?.toDate?.()?.toISOString?.() || null,
      })),
    },
    customerBehaviour: {
      totalActiveCustomers: customerRows.length,
      repeatRatePercent:
        customerRows.length > 0
          ? Number(((repeatCustomersGlobal / customerRows.length) * 100).toFixed(1))
          : 0,
      avgDaysBetweenRentals:
        totalGapCount > 0 ? Number((totalGapDaysSum / totalGapCount).toFixed(1)) : null,
      segmentCounts,
      customers: customerRows.sort((a, b) => b.verifiedSpendInPeriod - a.verifiedSpendInPeriod),
    },
    preferencesSummary: {
      topCategories: Array.from(categoryDemandMap.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
      topFavoritedBikes: [...bikeRows].filter((b) => b.favoriteCount > 0).sort((a, b) => b.favoriteCount - a.favoriteCount).slice(0, 6),
    },
    operationalAlerts: operationalAlerts.slice(0, 20),
  };
}
