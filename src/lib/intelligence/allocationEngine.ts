import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';
import type {
  BikeClassificationRule,
  CustomerBikePreferences,
  CustomerReliabilityProfile,
  IntelligencePolicyConfig,
  ReliabilityTier,
} from '@/lib/types';
import { getIntelligencePolicy } from './policy';
import { getOrComputeCustomerReliability } from './reliabilityEngine';
import { evaluateRuleForCustomer, TIER_RANK } from './allocationPure';

export { evaluateRuleForCustomer };

export interface BikeEligibilityEvaluation {
  bikeId: string;
  bikeCode: string;
  bikeName: string;
  bikeClass: string;
  bikeClassLabel: string;
  decision:
    | 'ELIGIBLE'
    | 'PRIORITY_MATCH'
    | 'WARNING_UNDER_REVIEW'
    | 'RESTRICTED_BLOCKED';
  allowedWithoutOverride: boolean;
  requiresAdminOverride: boolean;
  reason: string;
}

export interface AllocationEvaluationResult {
  customerFound: boolean;
  customerId: string | null;
  customerName: string | null;
  reliability: {
    tier: ReliabilityTier;
    score: number;
    completedRentals: number;
    cleanReturnsCount: number;
    confirmedIncidentCount: number;
    unresolvedIncidentCount: number;
    outstandingDamageBalance: number;
    scoreBreakdown: Array<{ label: string; delta: number; detail: string }>;
  };
  preferences: Partial<CustomerBikePreferences> | null;
  evaluations: BikeEligibilityEvaluation[];
  recommendedBikes: Array<{
    bikeId: string;
    bikeCode: string;
    bikeName: string;
    category: string;
    performanceClass: string;
    matchReason: string;
    score: number;
  }>;
  overallDecision: BikeEligibilityEvaluation['decision'];
  warnings: string[];
}

export async function evaluateCustomerBikeAllocation(params: {
  businessId: string;
  customerId?: string | null;
  customerPhone?: string | null;
  bikeIds: string[];
}): Promise<AllocationEvaluationResult> {
  if (!adminDb) throw new Error('Database not initialized');
  const { businessId, bikeIds } = params;

  let resolvedCustomerId = params.customerId || null;
  let customerName: string | null = null;

  if (!resolvedCustomerId && params.customerPhone) {
    const keys = generatePhoneLookupKeys(params.customerPhone).slice(0, 10);
    if (keys.length > 0) {
      const cSnap = await adminDb
        .collection('customers')
        .where('businessId', '==', businessId)
        .where('phone', 'in', keys)
        .limit(1)
        .get();
      if (!cSnap.empty) {
        resolvedCustomerId = cSnap.docs[0].id;
        customerName = cSnap.docs[0].data()?.name || null;
      }
    }
  } else if (resolvedCustomerId) {
    const cDoc = await adminDb.collection('customers').doc(resolvedCustomerId).get();
    if (cDoc.exists && cDoc.data()?.businessId === businessId) {
      customerName = cDoc.data()?.name || null;
    } else {
      resolvedCustomerId = null;
    }
  }

  const [policy, reliabilityProfile, prefSnap, allBikesSnap] = await Promise.all([
    getIntelligencePolicy(businessId),
    resolvedCustomerId ? getOrComputeCustomerReliability(businessId, resolvedCustomerId) : Promise.resolve(null),
    resolvedCustomerId
      ? adminDb.collection('customerBikePreferences').doc(`${businessId}_${resolvedCustomerId}`).get()
      : Promise.resolve(null),
    adminDb.collection('bikes').where('businessId', '==', businessId).get(),
  ]);

  const tier: ReliabilityTier = reliabilityProfile?.tier || 'Good';
  const score = reliabilityProfile?.score ?? policy.scoring.baselineScore;
  const cleanReturnsCount = reliabilityProfile?.cleanReturnsCount ?? 0;
  const outstandingDamageBalance = reliabilityProfile?.outstandingDamageBalance ?? 0;

  const classMap = new Map(policy.classifications.map((c) => [c.id, c]));
  const defaultRule = classMap.get('standard') || policy.classifications[0];

  const bikesById = new Map(allBikesSnap.docs.map((d) => [d.id, { id: d.id, ...d.data() } as any]));
  const evaluations: BikeEligibilityEvaluation[] = [];
  const warnings: string[] = [];

  for (const bId of bikeIds) {
    const bike = bikesById.get(bId);
    if (!bike) continue;
    const classId = String(bike.performanceClass || 'standard');
    const rule = classMap.get(classId) || defaultRule;
    const res = evaluateRuleForCustomer({
      rule,
      policy,
      tier,
      cleanReturnsCount,
      outstandingDamageBalance,
    });
    evaluations.push({
      bikeId: bike.id,
      bikeCode: bike.bikeCode || bike.id,
      bikeName: bike.name || 'Bike',
      bikeClass: rule.id,
      bikeClassLabel: rule.label,
      ...res,
    });
    if (res.decision !== 'ELIGIBLE' && res.decision !== 'PRIORITY_MATCH') {
      warnings.push(`${bike.bikeCode}: ${res.reason}`);
    }
  }

  let overallDecision: BikeEligibilityEvaluation['decision'] = 'ELIGIBLE';
  if (evaluations.some((e) => e.decision === 'RESTRICTED_BLOCKED')) {
    overallDecision = 'RESTRICTED_BLOCKED';
  } else if (evaluations.some((e) => e.decision === 'WARNING_UNDER_REVIEW')) {
    overallDecision = 'WARNING_UNDER_REVIEW';
  } else if (evaluations.some((e) => e.decision === 'PRIORITY_MATCH')) {
    overallDecision = 'PRIORITY_MATCH';
  }

  // Recommend available + eligible bikes matching preferences
  const prefData = prefSnap?.exists ? (prefSnap.data() as CustomerBikePreferences) : null;
  const favSet = new Set(prefData?.favoriteBikeIds || []);
  const rentalsByBike = new Map((prefData?.bikeBreakdown || []).map((x) => [x.bikeId, x.rentalsCount]));

  const recommendedBikes = Array.from(bikesById.values())
    .filter((b) => String(b.status || '').toUpperCase() === 'AVAILABLE')
    .map((b) => {
      const rule = classMap.get(String(b.performanceClass || 'standard')) || defaultRule;
      const evalRes = evaluateRuleForCustomer({
        rule,
        policy,
        tier,
        cleanReturnsCount,
        outstandingDamageBalance,
      });
      if (!evalRes.allowedWithoutOverride) return null;

      let recScore = 10;
      const reasons: string[] = [];
      if (favSet.has(b.id)) {
        recScore += 35;
        reasons.push('Favorited');
      }
      const prevCount = rentalsByBike.get(b.id) || 0;
      if (prevCount >= 2) {
        recScore += Math.min(30, prevCount * 8);
        reasons.push(`Rented ${prevCount}x previously`);
      } else if (prevCount === 1) {
        recScore += 8;
      }
      if (prefData?.topCategory && b.category === prefData.topCategory) {
        recScore += 15;
        reasons.push(`Preferred ${b.category}`);
      }
      if (evalRes.decision === 'PRIORITY_MATCH') {
        recScore += 10;
        reasons.push('Priority tier match');
      }
      if (reasons.length === 0) reasons.push(`${rule.label} available now`);

      return {
        bikeId: b.id,
        bikeCode: b.bikeCode || b.id,
        bikeName: b.name || 'Bike',
        category: b.category || 'Standard',
        performanceClass: rule.label,
        matchReason: reasons.join(' · '),
        score: recScore,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  return {
    customerFound: Boolean(resolvedCustomerId),
    customerId: resolvedCustomerId,
    customerName: reliabilityProfile?.customerName || customerName,
    reliability: {
      tier,
      score,
      completedRentals: reliabilityProfile?.completedRentals ?? 0,
      cleanReturnsCount,
      confirmedIncidentCount: reliabilityProfile?.confirmedIncidentCount ?? 0,
      unresolvedIncidentCount: reliabilityProfile?.unresolvedIncidentCount ?? 0,
      outstandingDamageBalance,
      scoreBreakdown: reliabilityProfile?.scoreBreakdown || [],
    },
    preferences: prefData,
    evaluations,
    recommendedBikes,
    overallDecision,
    warnings,
  };
}

export async function recordBikeAllocationDecision(params: {
  businessId: string;
  bookingId?: string | null;
  groupCheckoutId?: string | null;
  customerId: string;
  customerName?: string | null;
  bikeId: string;
  bikeCode: string;
  evaluation: BikeEligibilityEvaluation;
  reliabilityTier: ReliabilityTier;
  reliabilityScore: number;
  wasOverridden: boolean;
  overrideReason?: string | null;
  performedByUid: string;
}): Promise<string> {
  if (!adminDb) return '';
  const ref = adminDb.collection('bikeAllocationHistory').doc();
  const batch = adminDb.batch();
  batch.set(ref, {
    id: ref.id,
    businessId: params.businessId,
    bookingId: params.bookingId || null,
    groupCheckoutId: params.groupCheckoutId || null,
    customerId: params.customerId,
    customerName: params.customerName || null,
    bikeId: params.bikeId,
    bikeCode: params.bikeCode,
    bikeClass: params.evaluation.bikeClass,
    reliabilityTier: params.reliabilityTier,
    reliabilityScore: params.reliabilityScore,
    eligibilityDecision: params.wasOverridden
      ? 'ADMIN_OVERRIDE_APPROVED'
      : params.evaluation.decision,
    recommendationGenerated: params.evaluation.reason,
    finalDecision: params.wasOverridden ? 'OVERRIDDEN' : 'ALLOCATED',
    wasOverridden: params.wasOverridden,
    overrideReason: params.overrideReason || null,
    performedByUid: params.performedByUid,
    createdAt: FieldValue.serverTimestamp(),
  });

  if (params.bookingId) {
    batch.update(adminDb.collection('bookings').doc(params.bookingId), {
      allocationDecisionId: ref.id,
    });
  }
  await batch.commit();
  return ref.id;
}
