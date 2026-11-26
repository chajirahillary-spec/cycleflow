import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { calculateRideLoyaltyPoints, calculateTier, getLoyaltyConfig } from '@/lib/loyaltyEngine';
import { calculateGroupRidePoints } from '@/lib/groupRides';
import { normalizeKenyanPhone, generatePhoneLookupKeys } from '@/lib/phoneUtils';
import { getBookingPaidCashAmount } from '@/lib/metrics/definitions';

export interface RecalculationOptions {
  businessId?: string; // Tenant businessId or 'ALL'
  isPlatformAdmin?: boolean;
  targetCustomerId?: string;
  targetPhone?: string;
  dryRun?: boolean;
  adminEmail?: string;
}

export interface CustomerRecalcBreakdown {
  customerId: string;
  customerName: string;
  customerPhone: string;
  businessId: string;
  oldLoyaltyPoints: number;
  newLoyaltyPoints: number;
  oldLifetimePoints: number;
  newLifetimePoints: number;
  oldTier: string;
  newTier: string;
  qualifyingRidesCount: number;
  ridePoints: number;
  groupRidesCount: number;
  groupRidePoints: number;
  redeemedPoints: number;
  penaltyPoints: number;
  totalSpent: number;
  totalMinutesRidden: number;
  pointDiff: number;
  status: 'UPDATED' | 'UNCHANGED' | 'DRY_RUN' | 'ERROR';
  error?: string;
}

export interface RecalculationSummary {
  success: boolean;
  scannedCustomers: number;
  updatedCustomers: number;
  unchangedCustomers: number;
  totalQualifyingBookings: number;
  totalGroupRidesAwarded: number;
  totalCirculatingBefore: number;
  totalCirculatingAfter: number;
  totalLifetimeBefore: number;
  totalLifetimeAfter: number;
  dryRun: boolean;
  customers: CustomerRecalcBreakdown[];
}

/**
 * Authoritative recalculation engine for customer loyalty points.
 * Analyzes:
 *  1. Completed rides from bookings collection (enforcing paid-time capping & qualifying ride thresholds)
 *  2. Completed group rides & official participations from groupRides / groupRideMembers
 *  3. Verified redemptions and penalties from loyaltyTransactions
 * 
 * Safely updates customer profiles and maintains an accurate audit trail.
 */
export async function recalculatePlatformLoyaltyPoints(
  options: RecalculationOptions
): Promise<RecalculationSummary> {
  if (!adminDb) {
    throw new Error('Database not initialized');
  }

  const {
    businessId,
    isPlatformAdmin,
    targetCustomerId,
    targetPhone,
    dryRun = false,
    adminEmail = 'system',
  } = options;

  const isScopeAll = businessId === 'ALL' || (!businessId && isPlatformAdmin);

  // ── Step 1: Fetch target customers ──────────────────────────────────────────
  let customerDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];

  if (targetCustomerId) {
    const docSnap = await adminDb.collection('customers').doc(targetCustomerId).get();
    if (
      docSnap.exists &&
      (isScopeAll || !businessId || docSnap.data()?.businessId === businessId)
    ) {
      customerDocs = [docSnap as FirebaseFirestore.QueryDocumentSnapshot];
    }
  } else if (targetPhone) {
    const phoneKeys = generatePhoneLookupKeys(targetPhone).slice(0, 30);
    if (phoneKeys.length > 0) {
      let customersQuery: FirebaseFirestore.Query = adminDb
        .collection('customers')
        .where('phone', 'in', phoneKeys);
      if (!isScopeAll && businessId) {
        customersQuery = customersQuery.where('businessId', '==', businessId);
      }
      const customersSnap = await customersQuery.get();
      customerDocs = customersSnap.docs;
    }
  } else {
    let customersQuery: FirebaseFirestore.Query = adminDb.collection('customers');
    if (!isScopeAll && businessId) {
      customersQuery = customersQuery.where('businessId', '==', businessId);
    }
    const customersSnap = await customersQuery.get();
    customerDocs = customersSnap.docs;
  }

  if (customerDocs.length === 0) {
    return {
      success: true,
      scannedCustomers: 0,
      updatedCustomers: 0,
      unchangedCustomers: 0,
      totalQualifyingBookings: 0,
      totalGroupRidesAwarded: 0,
      totalCirculatingBefore: 0,
      totalCirculatingAfter: 0,
      totalLifetimeBefore: 0,
      totalLifetimeAfter: 0,
      dryRun,
      customers: [],
    };
  }

  // ── Step 2: Index customers for high-performance matching ───────────────────
  interface IndexedCustomer {
    docId: string;
    ref: FirebaseFirestore.DocumentReference;
    businessId: string;
    name: string;
    phone: string;
    nationalPhone: string;
    phoneKeys: Set<string>;
    data: FirebaseFirestore.DocumentData;
  }

  const customerMapById = new Map<string, IndexedCustomer>();
  const customerMapByNationalPhone = new Map<string, IndexedCustomer>();
  const customerMapByLookupKey = new Map<string, IndexedCustomer>();

  for (const doc of customerDocs) {
    const data = doc.data();
    const phone = (data.phone || '').trim();
    const norm = normalizeKenyanPhone(phone);
    const lookupKeys = new Set(generatePhoneLookupKeys(phone));

    const indexed: IndexedCustomer = {
      docId: doc.id,
      ref: doc.ref,
      businessId: data.businessId || businessId || '',
      name: data.name || 'Customer',
      phone,
      nationalPhone: norm.nationalDigits,
      phoneKeys: lookupKeys,
      data,
    };

    customerMapById.set(doc.id, indexed);
    if (norm.nationalDigits) {
      customerMapByNationalPhone.set(norm.nationalDigits, indexed);
    }
    for (const k of lookupKeys) {
      customerMapByLookupKey.set(k.toLowerCase().replace(/\s+/g, ''), indexed);
    }
  }

  const singleCustomer =
    customerDocs.length === 1 ? Array.from(customerMapById.values())[0] : null;
  const singlePhoneKeys = singleCustomer
    ? Array.from(singleCustomer.phoneKeys).slice(0, 30)
    : [];

  // Matcher helper function
  const matchCustomer = (customerId?: string | null, phone?: string | null): IndexedCustomer | null => {
    if (customerId && customerMapById.has(customerId)) {
      return customerMapById.get(customerId)!;
    }
    if (phone) {
      const clean = phone.toLowerCase().replace(/\s+/g, '');
      if (customerMapByLookupKey.has(clean)) {
        return customerMapByLookupKey.get(clean)!;
      }
      const norm = normalizeKenyanPhone(phone);
      if (norm.nationalDigits && customerMapByNationalPhone.has(norm.nationalDigits)) {
        return customerMapByNationalPhone.get(norm.nationalDigits)!;
      }
    }
    return null;
  };

  // ── Step 3: Fetch loyalty configuration per business ────────────────────────
  const configCache: Record<string, { hourlyPts: number; dailyPts: number }> = {};
  const getBizConfig = async (bId: string) => {
    if (!bId) return { hourlyPts: 10, dailyPts: 60 };
    if (configCache[bId]) return configCache[bId];
    try {
      const config = await getLoyaltyConfig(bId);
      const hr = config.rules.find((r) => r.type === 'HOURLY_RIDE');
      const dy = config.rules.find((r) => r.type === 'FULL_DAY_RIDE');
      configCache[bId] = {
        hourlyPts: hr?.points ?? 10,
        dailyPts: dy?.points ?? 60,
      };
    } catch {
      configCache[bId] = { hourlyPts: 10, dailyPts: 60 };
    }
    return configCache[bId];
  };

  // ── Step 4: Accumulator state per customer ───────────────────────────────────
  interface CustomerAcc {
    qualifyingRidesCount: number;
    ridePoints: number;
    groupRidesCount: number;
    groupRidePoints: number;
    bonusAndAdjustmentPoints: number;
    redeemedPoints: number;
    penaltyPoints: number;
    totalSpent: number;
    totalMinutesRidden: number;
    bookingsToUpdate: Array<{ ref: FirebaseFirestore.DocumentReference; points: number; customerId: string }>;
  }

  const customerStats = new Map<string, CustomerAcc>();
  for (const docId of customerMapById.keys()) {
    customerStats.set(docId, {
      qualifyingRidesCount: 0,
      ridePoints: 0,
      groupRidesCount: 0,
      groupRidePoints: 0,
      bonusAndAdjustmentPoints: 0,
      redeemedPoints: 0,
      penaltyPoints: 0,
      totalSpent: 0,
      totalMinutesRidden: 0,
      bookingsToUpdate: [],
    });
  }

  // ── Step 5: Scan completed bookings ──────────────────────────────────────────
  let bookingDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];

  if (singleCustomer) {
    let byIdQ: FirebaseFirestore.Query = adminDb
      .collection('bookings')
      .where('bookingStatus', '==', 'COMPLETED')
      .where('customerId', '==', singleCustomer.docId);
    if (!isScopeAll && businessId) {
      byIdQ = byIdQ.where('businessId', '==', businessId);
    }

    const queries: Promise<FirebaseFirestore.QuerySnapshot>[] = [byIdQ.get()];
    if (singlePhoneKeys.length > 0) {
      let byPhoneQ: FirebaseFirestore.Query = adminDb
        .collection('bookings')
        .where('bookingStatus', '==', 'COMPLETED')
        .where('customerPhone', 'in', singlePhoneKeys);
      if (!isScopeAll && businessId) {
        byPhoneQ = byPhoneQ.where('businessId', '==', businessId);
      }
      queries.push(byPhoneQ.get());
    }

    const snaps = await Promise.all(queries);
    const seenIds = new Set<string>();
    for (const snap of snaps) {
      for (const d of snap.docs) {
        if (!seenIds.has(d.id)) {
          seenIds.add(d.id);
          bookingDocs.push(d);
        }
      }
    }
  } else {
    let bookingsQuery: FirebaseFirestore.Query = adminDb
      .collection('bookings')
      .where('bookingStatus', '==', 'COMPLETED');

    if (!isScopeAll && businessId) {
      bookingsQuery = bookingsQuery.where('businessId', '==', businessId);
    }

    const bookingsSnap = await bookingsQuery.get();
    bookingDocs = bookingsSnap.docs;
  }

  let totalQualifyingBookings = 0;

  for (const bDoc of bookingDocs) {
    const b = bDoc.data();
    const matched = matchCustomer(b.customerId, b.customerPhone);
    if (!matched) continue;

    const acc = customerStats.get(matched.docId);
    if (!acc) continue;

    const isPaid = b.paymentStatus === 'PAID';

    // Calculate duration in minutes
    let durationMinutes = b.durationMinutes;
    if (typeof durationMinutes !== 'number' || isNaN(durationMinutes) || durationMinutes <= 0) {
      const start = b.actualStartAt?.toDate?.() || b.scheduledStartAt?.toDate?.() || (b.createdAt?.toDate?.() ?? null);
      const end = b.actualReturnAt?.toDate?.() || b.completedAt?.toDate?.() || null;
      if (start && end) {
        durationMinutes = Math.max(0, (end.getTime() - start.getTime()) / 60000);
      } else {
        durationMinutes = 0;
      }
    }

    const roundedMins = Math.round(durationMinutes);
    const isDaily = b.rentalType === 'daily' || b.isDaily === true;
    const rules = await getBizConfig(b.businessId || matched.businessId);
    const paidCash = isPaid ? getBookingPaidCashAmount(b) : 0;

    // Only PAID rides earn loyalty points or contribute to verified spend
    const pointsDue = !isPaid
      ? 0
      : b.isGroupBooking
      ? 0
      : calculateRideLoyaltyPoints({
          durationMinutes: roundedMins,
          rentalType: b.rentalType,
          isDaily,
          hourlyRatePoints: rules.hourlyPts,
          dailyRatePoints: rules.dailyPts,
          amountPaid: paidCash + (Number(b.loyaltyDiscountAmount) || 0),
          totalFare: b.totalFare,
          hourlyRate: b.hourlyRate,
        });

    if (isPaid) {
      acc.totalSpent = Number((acc.totalSpent + paidCash).toFixed(2));
      acc.totalMinutesRidden += roundedMins;
    }

    if (pointsDue > 0) {
      acc.qualifyingRidesCount++;
      acc.ridePoints += pointsDue;
      totalQualifyingBookings++;

      if (b.loyaltyPointsEarned !== pointsDue || b.customerId !== matched.docId) {
        acc.bookingsToUpdate.push({
          ref: bDoc.ref,
          points: pointsDue,
          customerId: matched.docId,
        });
      }
    } else if (isPaid && paidCash > 0) {
      acc.qualifyingRidesCount++;
    } else if (!isPaid && b.loyaltyPointsEarned && b.loyaltyPointsEarned > 0) {
      // Clear premature points on unpaid bookings
      acc.bookingsToUpdate.push({
        ref: bDoc.ref,
        points: 0,
        customerId: matched.docId,
      });
    }
  }

  // ── Step 6: Scan completed group rides and participations ─────────────────────
  let groupRidesAwardedCount = 0;
  try {
    const groupRideById = new Map<string, FirebaseFirestore.DocumentData>();
    let memberDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];

    if (singleCustomer) {
      if (singlePhoneKeys.length > 0) {
        let membersQuery: FirebaseFirestore.Query = adminDb
          .collection('groupRideMembers')
          .where('customerPhone', 'in', singlePhoneKeys);
        if (!isScopeAll && businessId) {
          membersQuery = membersQuery.where('businessId', '==', businessId);
        }
        const membersSnap = await membersQuery.get();
        memberDocs = membersSnap.docs;
      }

      const referencedRideIds = Array.from(
        new Set(
          memberDocs
            .map((d) => d.data().groupRideId as string)
            .filter(Boolean)
        )
      );

      if (referencedRideIds.length > 0) {
        const rideRefs = referencedRideIds.map((id) => adminDb!.collection('groupRides').doc(id));
        const rideSnaps = await adminDb.getAll(...rideRefs);
        for (const grDoc of rideSnaps) {
          if (grDoc.exists && grDoc.data()?.status === 'COMPLETED') {
            groupRideById.set(grDoc.id, grDoc.data()!);
          }
        }
      }
    } else {
      let groupRidesQuery: FirebaseFirestore.Query = adminDb
        .collection('groupRides')
        .where('status', '==', 'COMPLETED');

      if (!isScopeAll && businessId) {
        groupRidesQuery = groupRidesQuery.where('businessId', '==', businessId);
      }

      const groupRidesSnap = await groupRidesQuery.get();
      for (const grDoc of groupRidesSnap.docs) {
        groupRideById.set(grDoc.id, grDoc.data());
      }

      let membersQuery: FirebaseFirestore.Query = adminDb.collection('groupRideMembers');
      if (!isScopeAll && businessId) {
        membersQuery = membersQuery.where('businessId', '==', businessId);
      }

      const membersSnap = await membersQuery.get();
      memberDocs = membersSnap.docs;
    }

    for (const mDoc of memberDocs) {
      const m = mDoc.data();
      if (m.status === 'LEFT' || m.status === 'REMOVED') continue;

      const ride = groupRideById.get(m.groupRideId);
      if (!ride) continue; // Only count completed group rides

      const matched = matchCustomer(m.customerId, m.customerPhone);
      if (!matched) continue;

      const acc = customerStats.get(matched.docId);
      if (!acc) continue;

      // Calculate or read points
      let pts = Number(m.pointsAwarded);
      if (!pts || isNaN(pts) || pts <= 0) {
        const isOrganizer = m.role === 'ORGANIZER' || ride.organizerPhone === m.customerPhone;
        const calc = calculateGroupRidePoints(ride.distanceKm || 0, isOrganizer);
        pts = calc.totalPoints || 10;
      }

      acc.groupRidesCount++;
      acc.groupRidePoints += pts;
      groupRidesAwardedCount++;
    }
  } catch (groupRideErr) {
    console.warn('Group rides scan warning (proceeding without group rides if collection absent):', groupRideErr);
  }

  // ── Step 7: Scan ALL loyaltyTransactions (REDEEM, PENALTY, BONUS, MANUAL_ADJUSTMENT, REFUND_REVERSAL, etc.) ─
  try {
    let txDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];

    if (singleCustomer) {
      let byIdTxQ: FirebaseFirestore.Query = adminDb
        .collection('loyaltyTransactions')
        .where('customerId', '==', singleCustomer.docId);
      if (!isScopeAll && businessId) {
        byIdTxQ = byIdTxQ.where('businessId', '==', businessId);
      }

      const txQueries: Promise<FirebaseFirestore.QuerySnapshot>[] = [byIdTxQ.get()];
      if (singlePhoneKeys.length > 0) {
        let byPhoneTxQ: FirebaseFirestore.Query = adminDb
          .collection('loyaltyTransactions')
          .where('customerPhone', 'in', singlePhoneKeys);
        if (!isScopeAll && businessId) {
          byPhoneTxQ = byPhoneTxQ.where('businessId', '==', businessId);
        }
        txQueries.push(byPhoneTxQ.get());
      }

      const txSnaps = await Promise.all(txQueries);
      const seenTxIds = new Set<string>();
      for (const s of txSnaps) {
        for (const d of s.docs) {
          if (!seenTxIds.has(d.id)) {
            seenTxIds.add(d.id);
            txDocs.push(d);
          }
        }
      }
    } else {
      let txQuery: FirebaseFirestore.Query = adminDb.collection('loyaltyTransactions');

      if (!isScopeAll && businessId) {
        txQuery = txQuery.where('businessId', '==', businessId);
      }

      const txSnap = await txQuery.get();
      txDocs = txSnap.docs;
    }

    for (const txDoc of txDocs) {
      const tx = txDoc.data();
      const matched = matchCustomer(tx.customerId, tx.customerPhone);
      if (!matched) continue;

      const acc = customerStats.get(matched.docId);
      if (!acc) continue;

      const txType = String(tx.type || '').toUpperCase();
      const rawPts = Number(tx.points) || 0;
      const absPts = Math.abs(rawPts);

      if (txType === 'REDEEM' || txType === 'REWARD') {
        acc.redeemedPoints += absPts;
      } else if (
        txType === 'PENALTY' ||
        txType === 'EXPIRATION' ||
        txType === 'REFUND' ||
        txType === 'REFUND_REVERSAL'
      ) {
        acc.penaltyPoints += absPts;
      } else if (txType === 'BONUS' || txType === 'MANUAL_ADJUSTMENT' || txType === 'ADJUSTMENT') {
        // Preserve manual adjustments, promos, and historical audit credits without wiping them!
        // Skip system recalculation self-logs (`Platform Audit Recalculation`) so we don't compound diffs.
        const desc = String(tx.description || '');
        if (!desc.startsWith('Platform Audit Recalculation:')) {
          acc.bonusAndAdjustmentPoints += rawPts;
        }
      }
    }
  } catch (txErr) {
    console.warn('Loyalty transactions redemptions scan warning:', txErr);
  }

  // ── Step 8: Compute final balances and prepare batched updates ────────────────
  const breakdown: CustomerRecalcBreakdown[] = [];
  let updatedCount = 0;
  let unchangedCount = 0;
  let totalCirculatingBefore = 0;
  let totalCirculatingAfter = 0;
  let totalLifetimeBefore = 0;
  let totalLifetimeAfter = 0;

  // Collect batched operations
  const pendingCustomerUpdates: Array<{
    ref: FirebaseFirestore.DocumentReference;
    updateData: Record<string, any>;
    auditLedger?: Record<string, any>;
  }> = [];

  const pendingBookingUpdates: Array<{
    ref: FirebaseFirestore.DocumentReference;
    updateData: Record<string, any>;
  }> = [];

  for (const [docId, cust] of customerMapById.entries()) {
    const acc = customerStats.get(docId)!;
    const oldLoyaltyPoints = Number(cust.data.loyaltyPoints) || 0;
    const oldLifetimePoints = Number(cust.data.lifetimePoints) || oldLoyaltyPoints;
    const oldTier = cust.data.membershipTier || 'Bronze';

    totalCirculatingBefore += oldLoyaltyPoints;
    totalLifetimeBefore += oldLifetimePoints;

    // Authoritative lifetime = paid rides + group rides + positive bonuses/manual adjustments
    const newLifetimePoints = Math.max(
      0,
      acc.ridePoints + acc.groupRidePoints + Math.max(0, acc.bonusAndAdjustmentPoints)
    );
    // Usable balance = rides + group rides + net bonuses/adjustments - redemptions - penalties/reversals (floored at 0)
    const newLoyaltyPoints = Math.max(
      0,
      acc.ridePoints + acc.groupRidePoints + acc.bonusAndAdjustmentPoints - acc.redeemedPoints - acc.penaltyPoints
    );
    const newTier = calculateTier(newLifetimePoints);

    totalCirculatingAfter += newLoyaltyPoints;
    totalLifetimeAfter += newLifetimePoints;

    const pointDiff = newLoyaltyPoints - oldLoyaltyPoints;
    const lifetimeDiff = newLifetimePoints - oldLifetimePoints;
    const rentalsChanged = (Number(cust.data.totalRentals) || 0) !== acc.qualifyingRidesCount;

    const hasChanged = pointDiff !== 0 || lifetimeDiff !== 0 || rentalsChanged;

    if (hasChanged) {
      updatedCount++;
    } else {
      unchangedCount++;
    }

    const item: CustomerRecalcBreakdown = {
      customerId: docId,
      customerName: cust.name,
      customerPhone: cust.phone,
      businessId: cust.businessId,
      oldLoyaltyPoints,
      newLoyaltyPoints,
      oldLifetimePoints,
      newLifetimePoints,
      oldTier,
      newTier,
      qualifyingRidesCount: acc.qualifyingRidesCount,
      ridePoints: acc.ridePoints,
      groupRidesCount: acc.groupRidesCount,
      groupRidePoints: acc.groupRidePoints,
      redeemedPoints: acc.redeemedPoints,
      penaltyPoints: acc.penaltyPoints,
      totalSpent: acc.totalSpent,
      totalMinutesRidden: acc.totalMinutesRidden,
      pointDiff,
      status: dryRun ? 'DRY_RUN' : hasChanged ? 'UPDATED' : 'UNCHANGED',
    };

    breakdown.push(item);

    if (!dryRun) {
      if (hasChanged) {
        const updateData: Record<string, any> = {
          loyaltyPoints: newLoyaltyPoints,
          lifetimePoints: newLifetimePoints,
          membershipTier: newTier,
          totalRentals: acc.qualifyingRidesCount,
          totalSpent: acc.totalSpent,
          totalMinutesRidden: acc.totalMinutesRidden,
          lastLoyaltyRecalculatedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };

        let auditLedger: Record<string, any> | undefined = undefined;
        if (pointDiff !== 0) {
          const ledgerRef = adminDb.collection('loyaltyTransactions').doc();
          auditLedger = {
            ref: ledgerRef,
            data: {
              id: ledgerRef.id,
              businessId: cust.businessId,
              customerId: docId,
              customerName: cust.name,
              customerPhone: cust.phone,
              type: 'MANUAL_ADJUSTMENT',
              points: pointDiff,
              description: `Platform Audit Recalculation: Synced ${acc.qualifyingRidesCount} completed rides (${acc.ridePoints} pts) & ${acc.groupRidesCount} group rides (${acc.groupRidePoints} pts).`,
              balanceBefore: oldLoyaltyPoints,
              balanceAfter: newLoyaltyPoints,
              adminEmail,
              createdAt: FieldValue.serverTimestamp(),
            },
          };
        }

        pendingCustomerUpdates.push({
          ref: cust.ref,
          updateData,
          auditLedger,
        });
      }

      // Collect booking updates
      for (const bu of acc.bookingsToUpdate) {
        pendingBookingUpdates.push({
          ref: bu.ref,
          updateData: {
            loyaltyPointsEarned: bu.points,
            customerId: bu.customerId,
            updatedAt: FieldValue.serverTimestamp(),
          },
        });
      }
    }
  }

  // ── Step 9: Execute batched writes (chunked by 400 to respect 500 limit) ──────
  if (!dryRun) {
    const allOperations: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];

    for (const cu of pendingCustomerUpdates) {
      allOperations.push((b) => b.update(cu.ref, cu.updateData));
      if (cu.auditLedger) {
        allOperations.push((b) => b.set(cu.auditLedger!.ref, cu.auditLedger!.data));
      }
    }

    for (const bu of pendingBookingUpdates) {
      allOperations.push((b) => b.update(bu.ref, bu.updateData));
    }

    const CHUNK_SIZE = 400;
    for (let i = 0; i < allOperations.length; i += CHUNK_SIZE) {
      const chunk = allOperations.slice(i, i + CHUNK_SIZE);
      const batch = adminDb.batch();
      for (const op of chunk) {
        op(batch);
      }
      await batch.commit();
    }
  }

  return {
    success: true,
    scannedCustomers: customerDocs.length,
    updatedCustomers: updatedCount,
    unchangedCustomers: unchangedCount,
    totalQualifyingBookings,
    totalGroupRidesAwarded: groupRidesAwardedCount,
    totalCirculatingBefore,
    totalCirculatingAfter,
    totalLifetimeBefore,
    totalLifetimeAfter,
    dryRun,
    customers: breakdown,
  };
}
