import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { BikeClassificationRule, IntelligencePolicyConfig } from '../types';

export const DEFAULT_BIKE_CLASSIFICATIONS: BikeClassificationRule[] = [
  {
    id: 'standard',
    label: 'Standard',
    description: 'General fleet bikes suitable for all eligible riders.',
    minReliabilityTier: 'Restricted',
    allowUnderReview: true,
    requireMinCleanRides: 0,
    priorityForExcellent: false,
    allowStaffOverride: true,
    color: 'slate',
  },
  {
    id: 'high_performing',
    label: 'High Performing',
    description: 'Top-performing, responsive bikes favored by repeat riders.',
    minReliabilityTier: 'Good',
    allowUnderReview: true,
    requireMinCleanRides: 0,
    priorityForExcellent: true,
    allowStaffOverride: false,
    color: 'blue',
  },
  {
    id: 'premium',
    label: 'Premium',
    description: 'High-value, flagship bikes protected by reliability eligibility rules.',
    minReliabilityTier: 'Good',
    allowUnderReview: true,
    requireMinCleanRides: 0,
    priorityForExcellent: true,
    allowStaffOverride: false,
    color: 'emerald',
  },
  {
    id: 'special_category',
    label: 'Special Category',
    description: 'Specialty, tandem, electric, or event bikes requiring clean care history.',
    minReliabilityTier: 'Excellent',
    allowUnderReview: false,
    requireMinCleanRides: 3,
    priorityForExcellent: true,
    allowStaffOverride: false,
    color: 'amber',
  },
];

export const DEFAULT_INTELLIGENCE_POLICY: IntelligencePolicyConfig = {
  classifications: DEFAULT_BIKE_CLASSIFICATIONS,
  scoring: {
    baselineScore: 85,
    cleanRideBonus: 0.5,
    maxCleanRideBonus: 15,
    excellentMinScore: 90,
    excellentMinCleanRides: 3,
    restrictedMaxScore: 50,
    restrictedMaxRecentSignificant: 2,
    recentWindowDays: 180,
    underReviewBlocksPremium: false,
    restrictedBlocksStandardWithDebt: false,
  },
  alerts: {
    repeatedDamageWindowDays: 30,
    repeatedDamageThreshold: 2,
    highMaintenanceCostRatio: 0.4,
    premiumInspectionIntervalTrips: 25,
    premiumInspectionIntervalDays: 30,
    decliningDemandDropPercent: 30,
    highDemandUnavailableThreshold: 3,
  },
};

export function mergeIntelligencePolicy(
  raw?: Partial<IntelligencePolicyConfig> | null
): IntelligencePolicyConfig {
  const rawClassifications = Array.isArray(raw?.classifications) && raw.classifications.length > 0
    ? raw.classifications
    : DEFAULT_BIKE_CLASSIFICATIONS;

  return {
    classifications: rawClassifications.map((c) => ({
      id: String(c.id || 'standard').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_'),
      label: String(c.label || 'Standard').trim(),
      description: c.description || '',
      minReliabilityTier: c.minReliabilityTier || 'Good',
      allowUnderReview: c.allowUnderReview !== false,
      requireMinCleanRides: Math.max(0, Number(c.requireMinCleanRides) || 0),
      priorityForExcellent: Boolean(c.priorityForExcellent),
      allowStaffOverride: Boolean(c.allowStaffOverride),
      color: c.color || 'slate',
    })),
    scoring: {
      ...DEFAULT_INTELLIGENCE_POLICY.scoring,
      ...(raw?.scoring || {}),
    },
    alerts: {
      ...DEFAULT_INTELLIGENCE_POLICY.alerts,
      ...(raw?.alerts || {}),
    },
    updatedBy: raw?.updatedBy || null,
    updatedAt: raw?.updatedAt || null,
  };
}

export async function getIntelligencePolicy(businessId: string): Promise<IntelligencePolicyConfig> {
  if (!adminDb || !businessId) return DEFAULT_INTELLIGENCE_POLICY;
  const snap = await adminDb
    .collection('businesses')
    .doc(businessId)
    .collection('settings')
    .doc('intelligencePolicy')
    .get();
  if (!snap.exists) return DEFAULT_INTELLIGENCE_POLICY;
  return mergeIntelligencePolicy(snap.data() as Partial<IntelligencePolicyConfig>);
}

export async function saveIntelligencePolicy(
  businessId: string,
  patch: Partial<IntelligencePolicyConfig>,
  uid: string,
  email?: string | null
): Promise<IntelligencePolicyConfig> {
  if (!adminDb) throw new Error('Database not initialized');
  const existing = await getIntelligencePolicy(businessId);
  const merged = mergeIntelligencePolicy({
    classifications: patch.classifications ?? existing.classifications,
    scoring: { ...existing.scoring, ...(patch.scoring || {}) },
    alerts: { ...existing.alerts, ...(patch.alerts || {}) },
    updatedBy: uid,
  });

  const policyRef = adminDb
    .collection('businesses')
    .doc(businessId)
    .collection('settings')
    .doc('intelligencePolicy');

  const auditRef = adminDb.collection('auditLogs').doc();
  const batch = adminDb.batch();
  batch.set(policyRef, {
    ...merged,
    updatedBy: uid,
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.set(auditRef, {
    id: auditRef.id,
    businessId,
    action: 'INTELLIGENCE_POLICY_UPDATED',
    performedByUid: uid,
    performedByEmail: email || 'owner@cycleflow.com',
    entityId: businessId,
    details: { classificationCount: merged.classifications.length, scoring: merged.scoring },
    timestamp: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return merged;
}
