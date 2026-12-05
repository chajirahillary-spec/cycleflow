import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import type {
  DamageAttribution,
  DamageIncident,
  DamageIncidentStatus,
  DamageSeverity,
} from '@/lib/types';

export const DAMAGE_CATEGORIES = [
  'Flat Tire / Puncture',
  'Brake / Gear / Chain Issue',
  'Wheel / Rim Damage',
  'Frame / Fork Damage',
  'Saddle / Handlebar / Pedal Damage',
  'Missing Accessory',
  'Normal Wear & Tear',
  'Pre-Existing Condition',
  'Mechanical Failure',
  'Other',
] as const;

export const ALLOWED_INCIDENT_STATUSES: DamageIncidentStatus[] = [
  'REPORTED',
  'UNDER_INVESTIGATION',
  'CONFIRMED',
  'NOT_ATTRIBUTABLE',
  'DISPUTED',
  'RESOLVED',
  'CLOSED',
];

export const ALLOWED_DAMAGE_SEVERITIES: DamageSeverity[] = [
  'NON_CUSTOMER',
  'MINOR_ACCIDENTAL',
  'SIGNIFICANT',
  'SEVERE',
];

export const ALLOWED_ATTRIBUTIONS: DamageAttribution[] = [
  'PENDING',
  'CUSTOMER_ATTRIBUTABLE',
  'NORMAL_WEAR',
  'PRE_EXISTING',
  'MECHANICAL_FAILURE',
];

/**
 * Creates a structured `damageIncidents` report.
 * Initial status is `REPORTED` or `UNDER_INVESTIGATION` (never `CONFIRMED` on creation
 * unless explicitly confirmed by an authorized manager), ensuring unverified reports
 * never penalize customer reliability.
 */
export async function createDamageIncidentRecord(params: {
  businessId: string;
  bikeId: string;
  bikeCode: string;
  bikeName?: string | null;
  bookingId: string;
  bookingCode?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  inspectionId?: string | null;
  maintenanceId?: string | null;
  category: string;
  severity?: DamageSeverity;
  preCheckoutCondition?: string | null;
  conditionAtReturn: string;
  description: string;
  evidencePhotoUrls?: string[];
  preExistingSuspected?: boolean;
  customerRelatedSuspected?: boolean;
  assessedRepairCost?: number;
  reportedByUid: string;
  reportedByName?: string | null;
  occurredAt?: Date | null;
}): Promise<string> {
  if (!adminDb) throw new Error('Database not initialized');

  const ref = adminDb.collection('damageIncidents').doc();
  const cleanCategory = String(params.category || 'Other').trim() || 'Other';
  const isPreExisting = Boolean(params.preExistingSuspected) || cleanCategory === 'Pre-Existing Condition';
  const isNormalWear = cleanCategory === 'Normal Wear & Tear';
  const isMechanical = cleanCategory === 'Mechanical Failure';

  const severity: DamageSeverity =
    isPreExisting || isNormalWear || isMechanical
      ? 'NON_CUSTOMER'
      : ALLOWED_DAMAGE_SEVERITIES.includes(params.severity as DamageSeverity)
      ? (params.severity as DamageSeverity)
      : 'MINOR_ACCIDENTAL';

  const attribution: DamageAttribution = isPreExisting
    ? 'PRE_EXISTING'
    : isNormalWear
    ? 'NORMAL_WEAR'
    : isMechanical
    ? 'MECHANICAL_FAILURE'
    : 'PENDING';

  const status: DamageIncidentStatus =
    isPreExisting || isNormalWear || isMechanical
      ? 'NOT_ATTRIBUTABLE'
      : params.customerRelatedSuspected
      ? 'UNDER_INVESTIGATION'
      : 'REPORTED';

  const batch = adminDb.batch();
  batch.set(ref, {
    id: ref.id,
    businessId: params.businessId,
    bikeId: params.bikeId,
    bikeCode: params.bikeCode,
    bikeName: params.bikeName || null,
    bookingId: params.bookingId,
    bookingCode: params.bookingCode || null,
    customerId: params.customerId || null,
    customerName: params.customerName || null,
    customerPhone: params.customerPhone || null,
    inspectionId: params.inspectionId || null,
    maintenanceId: params.maintenanceId || null,
    category: cleanCategory,
    severity,
    attribution,
    status,
    preCheckoutCondition: params.preCheckoutCondition || null,
    conditionAtReturn: params.conditionAtReturn || 'Requires inspection',
    description: String(params.description || '').trim().slice(0, 1000),
    evidencePhotoUrls: Array.isArray(params.evidencePhotoUrls)
      ? params.evidencePhotoUrls.filter((u) => typeof u === 'string' && u.trim()).slice(0, 8)
      : [],
    preExistingSuspected: isPreExisting,
    customerRelatedSuspected: Boolean(params.customerRelatedSuspected && !isPreExisting && !isNormalWear && !isMechanical),
    assessedRepairCost: Math.max(0, Number(params.assessedRepairCost) || 0),
    settledAmount: 0,
    reportedByUid: params.reportedByUid,
    reportedByName: params.reportedByName || null,
    reviewedByUid: null,
    reviewedAt: null,
    resolutionNote: null,
    disputeNote: null,
    disputedAt: null,
    occurredAt: params.occurredAt ? Timestamp.fromDate(params.occurredAt) : FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  if (params.bookingId) {
    batch.update(adminDb.collection('bookings').doc(params.bookingId), {
      damageIncidentId: ref.id,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  const auditRef = adminDb.collection('auditLogs').doc();
  batch.set(auditRef, {
    id: auditRef.id,
    businessId: params.businessId,
    action: 'DAMAGE_INCIDENT_CREATED',
    performedByUid: params.reportedByUid,
    performedByEmail: params.reportedByName || 'operator@cycleflow.com',
    entityId: ref.id,
    details: {
      bookingId: params.bookingId,
      bikeCode: params.bikeCode,
      customerId: params.customerId || null,
      category: cleanCategory,
      severity,
      status,
    },
    timestamp: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();
  return ref.id;
}

export function isIncidentAffectingScore(inc: Partial<DamageIncident>): boolean {
  if (!inc) return false;
  if (inc.attribution !== 'CUSTOMER_ATTRIBUTABLE') return false;
  if (inc.severity === 'NON_CUSTOMER') return false;
  return (
    inc.status === 'CONFIRMED' ||
    inc.status === 'DISPUTED' ||
    inc.status === 'RESOLVED' ||
    inc.status === 'CLOSED'
  );
}
