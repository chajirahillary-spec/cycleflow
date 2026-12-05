import type {
  BikeClassificationRule,
  IntelligencePolicyConfig,
  ReliabilityTier,
} from '@/lib/types';

export const TIER_RANK: Record<ReliabilityTier, number> = {
  Restricted: 1,
  'Under Review': 2,
  Good: 3,
  Excellent: 4,
};

export type AllocationDecisionType =
  | 'ELIGIBLE'
  | 'PRIORITY_MATCH'
  | 'WARNING_UNDER_REVIEW'
  | 'RESTRICTED_BLOCKED';

export function evaluateRuleForCustomer(params: {
  rule: BikeClassificationRule;
  policy: IntelligencePolicyConfig;
  tier: ReliabilityTier;
  cleanReturnsCount: number;
  outstandingDamageBalance: number;
}): {
  decision: AllocationDecisionType;
  allowedWithoutOverride: boolean;
  requiresAdminOverride: boolean;
  reason: string;
} {
  const { rule, policy, tier, cleanReturnsCount, outstandingDamageBalance } = params;
  const minRank = TIER_RANK[rule.minReliabilityTier] ?? 3;
  const custRank = TIER_RANK[tier] ?? 3;

  if (
    tier === 'Restricted' &&
    policy.scoring.restrictedBlocksStandardWithDebt &&
    outstandingDamageBalance > 0
  ) {
    return {
      decision: 'RESTRICTED_BLOCKED',
      allowedWithoutOverride: false,
      requiresAdminOverride: true,
      reason: `Customer has KES ${outstandingDamageBalance.toLocaleString()} unsettled damage obligation.`,
    };
  }

  if (tier === 'Under Review') {
    const blockedByRule =
      !rule.allowUnderReview || (rule.id === 'premium' && policy.scoring.underReviewBlocksPremium);
    if (blockedByRule) {
      return {
        decision: 'RESTRICTED_BLOCKED',
        allowedWithoutOverride: false,
        requiresAdminOverride: true,
        reason: `${rule.label} bike requires review while customer has an open damage investigation.`,
      };
    }
    return {
      decision: 'WARNING_UNDER_REVIEW',
      allowedWithoutOverride: true,
      requiresAdminOverride: false,
      reason: 'Customer has an incident under investigation; proceed with caution.',
    };
  }

  if (custRank < minRank) {
    return {
      decision: 'RESTRICTED_BLOCKED',
      allowedWithoutOverride: false,
      requiresAdminOverride: !rule.allowStaffOverride,
      reason: `${rule.label} requires "${rule.minReliabilityTier}" reliability (customer is currently "${tier}").`,
    };
  }

  if (rule.requireMinCleanRides > 0 && cleanReturnsCount < rule.requireMinCleanRides) {
    return {
      decision: 'RESTRICTED_BLOCKED',
      allowedWithoutOverride: false,
      requiresAdminOverride: !rule.allowStaffOverride,
      reason: `${rule.label} requires at least ${rule.requireMinCleanRides} clean return(s) first (customer has ${cleanReturnsCount}).`,
    };
  }

  if (tier === 'Excellent' && rule.priorityForExcellent) {
    return {
      decision: 'PRIORITY_MATCH',
      allowedWithoutOverride: true,
      requiresAdminOverride: false,
      reason: `Excellent rider priority match for ${rule.label} bike.`,
    };
  }

  return {
    decision: 'ELIGIBLE',
    allowedWithoutOverride: true,
    requiresAdminOverride: false,
    reason: `Eligible for ${rule.label} bike.`,
  };
}
