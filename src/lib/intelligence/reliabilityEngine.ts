import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { isBookingCleanReturn } from '@/lib/metrics/definitions';
import { toDateSafe } from '@/lib/orgTime';
import type {
  CustomerReliabilityProfile,
  DamageIncident,
  ReliabilityTier,
} from '@/lib/types';
import { getIntelligencePolicy } from './policy';
import {
  computeReliabilityAssessment,
  type ReliabilityIncidentInput,
} from './reliabilityPure';

export function getReliabilityDocId(businessId: string, customerId: string): string {
  return `${businessId}_${customerId}`;
}

/**
 * Recomputes a single customer's organization-specific bike-care reliability profile
 * directly from their canonical `bookings` and `damageIncidents` ledgers.
 */
export async function recalculateCustomerReliability(
  businessId: string,
  customerId: string
): Promise<CustomerReliabilityProfile | null> {
  if (!adminDb || !businessId || !customerId) return null;

  const docId = getReliabilityDocId(businessId, customerId);
  const profileRef = adminDb.collection('customerReliabilityProfiles').doc(docId);

  const [custSnap, bookingsSnap, incidentsSnap, existingProfileSnap, policy] =
    await Promise.all([
      adminDb.collection('customers').doc(customerId).get(),
      adminDb
        .collection('bookings')
        .where('businessId', '==', businessId)
        .where('customerId', '==', customerId)
        .get(),
      adminDb
        .collection('damageIncidents')
        .where('businessId', '==', businessId)
        .where('customerId', '==', customerId)
        .get(),
      profileRef.get(),
      getIntelligencePolicy(businessId),
    ]);

  if (!custSnap.exists && bookingsSnap.empty && incidentsSnap.empty) {
    return null;
  }

  const custData = custSnap.exists ? custSnap.data()! : null;
  if (custData && custData.businessId && custData.businessId !== businessId) {
    return null;
  }

  // Fallback count of clean returns vs damage from canonical completed/returned bookings
  let completedRentals = 0;
  let cleanReturnsCount = 0;
  for (const bDoc of bookingsSnap.docs) {
    const b = bDoc.data();
    const status = String(b.bookingStatus || '').toUpperCase();
    if (status === 'COMPLETED' || status === 'PAYMENT_PENDING') {
      completedRentals += 1;
      if (isBookingCleanReturn(b)) {
        cleanReturnsCount += 1;
      }
    }
  }

  let lastIncidentDate: Date | null = null;
  const incidents: ReliabilityIncidentInput[] = incidentsSnap.docs.map((d) => {
    const inc = d.data() as DamageIncident;
    const occDate = toDateSafe(inc.occurredAt) || toDateSafe(inc.createdAt) || new Date();
    if (!lastIncidentDate || occDate.getTime() > lastIncidentDate.getTime()) {
      lastIncidentDate = occDate;
    }
    return {
      id: d.id,
      category: inc.category || 'Other',
      severity: inc.severity || 'MINOR_ACCIDENTAL',
      attribution: inc.attribution || 'PENDING',
      status: inc.status || 'REPORTED',
      assessedRepairCost: Number(inc.assessedRepairCost) || 0,
      settledAmount: Number(inc.settledAmount) || 0,
      occurredAtMs: occDate.getTime(),
    };
  });

  // Respect active manual admin override unless expired
  const existingProfile = existingProfileSnap.exists ? existingProfileSnap.data() : null;
  let activeOverride = existingProfile?.manualOverride || null;
  if (activeOverride?.expiresAt) {
    const expDate = toDateSafe(activeOverride.expiresAt);
    if (expDate && expDate.getTime() <= Date.now()) {
      activeOverride = null;
    }
  }

  const computed = computeReliabilityAssessment({
    completedRentals,
    cleanReturnsCount,
    incidents,
    scoring: policy.scoring,
    manualOverrideTier: activeOverride?.tier || null,
    manualOverrideReason: activeOverride?.reason || null,
  });

  const payload = {
    id: docId,
    businessId,
    customerId,
    customerName: custData?.name || 'Customer',
    customerPhone: custData?.phone || '',
    ...computed,
    manualOverride: activeOverride || null,
    lastIncidentAt: lastIncidentDate ? Timestamp.fromDate(lastIncidentDate) : null,
    lastCalculatedAt: FieldValue.serverTimestamp(),
  };

  await profileRef.set(payload, { merge: true });
  return payload as unknown as CustomerReliabilityProfile;
}

/**
 * Fetches existing `customerReliabilityProfiles` doc or calculates it on first read.
 */
export async function getOrComputeCustomerReliability(
  businessId: string,
  customerId: string
): Promise<CustomerReliabilityProfile | null> {
  if (!adminDb || !businessId || !customerId) return null;
  const docId = getReliabilityDocId(businessId, customerId);
  const snap = await adminDb.collection('customerReliabilityProfiles').doc(docId).get();
  if (snap.exists) {
    const data = snap.data() as CustomerReliabilityProfile;
    if (data.manualOverride?.expiresAt) {
      const exp = toDateSafe(data.manualOverride.expiresAt);
      if (exp && exp.getTime() <= Date.now()) {
        return recalculateCustomerReliability(businessId, customerId);
      }
    }
    return data;
  }
  return recalculateCustomerReliability(businessId, customerId);
}

/**
 * Sets or clears an authorized administrator manual override on a customer's reliability tier.
 */
export async function setCustomerReliabilityOverride(params: {
  businessId: string;
  customerId: string;
  tier: ReliabilityTier | null;
  reason: string;
  expiresAt?: string | null;
  byUid: string;
  byEmail?: string | null;
}): Promise<CustomerReliabilityProfile | null> {
  if (!adminDb) throw new Error('Database not initialized');
  const { businessId, customerId, tier, reason, expiresAt, byUid, byEmail } = params;
  const docId = getReliabilityDocId(businessId, customerId);
  const profileRef = adminDb.collection('customerReliabilityProfiles').doc(docId);

  const overridePayload = tier
    ? {
        tier,
        reason: String(reason || '').trim().slice(0, 400),
        byUid,
        expiresAt: expiresAt ? Timestamp.fromDate(new Date(expiresAt)) : null,
        updatedAt: new Date().toISOString(),
      }
    : null;

  await profileRef.set(
    {
      id: docId,
      businessId,
      customerId,
      manualOverride: overridePayload,
    },
    { merge: true }
  );

  const auditRef = adminDb.collection('auditLogs').doc();
  await auditRef.set({
    id: auditRef.id,
    businessId,
    action: 'RELIABILITY_OVERRIDE',
    performedByUid: byUid,
    performedByEmail: byEmail || 'admin@cycleflow.com',
    entityId: customerId,
    details: { tier: tier || 'CLEARED', reason, expiresAt: expiresAt || null },
    timestamp: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
  });

  return recalculateCustomerReliability(businessId, customerId);
}
