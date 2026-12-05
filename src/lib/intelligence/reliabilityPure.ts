import type {
  DamageIncident,
  IntelligencePolicyConfig,
  ReliabilityTier,
  ScoreBreakdownItem,
} from '../types';

export interface ReliabilityIncidentInput {
  id: string;
  category: string;
  severity: DamageIncident['severity'];
  attribution: DamageIncident['attribution'];
  status: DamageIncident['status'];
  assessedRepairCost: number;
  settledAmount: number;
  occurredAtMs: number;
}

export interface ComputedReliabilityResult {
  score: number;
  tier: ReliabilityTier;
  completedRentals: number;
  cleanReturnsCount: number;
  goodReturnRatePercent: number;
  reportedDamageCount: number;
  confirmedIncidentCount: number;
  unresolvedIncidentCount: number;
  underInvestigationCount: number;
  disputedCount: number;
  resolvedIncidentCount: number;
  outstandingDamageBalance: number;
  scoreBreakdown: ScoreBreakdownItem[];
}

export const DEFAULT_SCORING_RULES: IntelligencePolicyConfig['scoring'] = {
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
};

function getRecencyMultiplier(daysAgo: number, resolved: boolean): number {
  if (daysAgo <= 90) return 1.0;
  if (daysAgo <= 180) return 0.65;
  if (daysAgo <= 365) return 0.35;
  return resolved ? 0.15 : 0.5;
}

function getBaseSeverityPenalty(severity: DamageIncident['severity'], resolved: boolean): number {
  if (severity === 'SEVERE') return resolved ? 20 : 35;
  if (severity === 'SIGNIFICANT') return resolved ? 10 : 18;
  if (severity === 'MINOR_ACCIDENTAL') return resolved ? 3 : 6;
  return 0;
}

/**
 * Computes an explainable 0–100 bike-care reliability score & tier.
 *
 * Rules enforced:
 * - Only incidents with `attribution === 'CUSTOMER_ATTRIBUTABLE'` and verified status
 *   (`CONFIRMED | DISPUTED | RESOLVED | CLOSED`) incur deductions.
 * - Normal wear-and-tear, pre-existing damage, mechanical failures, and unverified
 *   (`REPORTED | UNDER_INVESTIGATION | NOT_ATTRIBUTABLE`) reports incur ZERO point penalties.
 */
export function computeReliabilityAssessment(params: {
  completedRentals: number;
  cleanReturnsCount: number;
  incidents: ReliabilityIncidentInput[];
  scoring?: Partial<IntelligencePolicyConfig['scoring']>;
  nowMs?: number;
  manualOverrideTier?: ReliabilityTier | null;
  manualOverrideReason?: string | null;
}): ComputedReliabilityResult {
  const cfg = { ...DEFAULT_SCORING_RULES, ...(params.scoring || {}) };
  const nowMs = params.nowMs ?? Date.now();
  const completedRentals = Math.max(0, Math.floor(params.completedRentals || 0));
  const cleanReturnsCount = Math.min(completedRentals, Math.max(0, Math.floor(params.cleanReturnsCount || 0)));

  const goodReturnRatePercent =
    completedRentals > 0
      ? Number(((cleanReturnsCount / completedRentals) * 100).toFixed(1))
      : 100;

  const breakdown: ScoreBreakdownItem[] = [
    {
      label: 'Baseline Score',
      delta: cfg.baselineScore,
      detail: 'Neutral starting reliability baseline for every rider.',
    },
  ];

  const cleanBonus = Math.min(
    cfg.maxCleanRideBonus,
    Number((cleanReturnsCount * cfg.cleanRideBonus).toFixed(2))
  );
  if (cleanBonus > 0) {
    breakdown.push({
      label: 'Clean Returns Momentum',
      delta: cleanBonus,
      detail: `${cleanReturnsCount} clean rental return(s) × +${cfg.cleanRideBonus} (cap +${cfg.maxCleanRideBonus}).`,
    });
  }

  let reportedDamageCount = 0;
  let confirmedIncidentCount = 0;
  let unresolvedIncidentCount = 0;
  let underInvestigationCount = 0;
  let disputedCount = 0;
  let resolvedIncidentCount = 0;
  let outstandingDamageBalance = 0;
  let recentSignificantCount = 0;
  let hasUnresolvedSevere = false;
  let totalDeduction = 0;

  const recentCutoffMs = nowMs - cfg.recentWindowDays * 86_400_000;

  for (const inc of params.incidents) {
    if (inc.status === 'REPORTED' || inc.status === 'UNDER_INVESTIGATION') {
      reportedDamageCount += 1;
      if (inc.status === 'UNDER_INVESTIGATION') underInvestigationCount += 1;
      continue; // Never penalize unverified incidents
    }

    if (inc.status === 'NOT_ATTRIBUTABLE' || inc.attribution !== 'CUSTOMER_ATTRIBUTABLE' || inc.severity === 'NON_CUSTOMER') {
      continue; // Zero penalty for wear-and-tear, pre-existing, or mechanical issues
    }

    reportedDamageCount += 1;
    confirmedIncidentCount += 1;
    if (inc.status === 'DISPUTED') disputedCount += 1;

    const isResolved = inc.status === 'RESOLVED' || inc.status === 'CLOSED';
    const balance = Math.max(0, Number(((inc.assessedRepairCost || 0) - (inc.settledAmount || 0)).toFixed(2)));
    if (balance > 0 && inc.status !== 'CLOSED' && inc.status !== 'DISPUTED') {
      outstandingDamageBalance += balance;
    }

    if (isResolved && balance <= 0) {
      resolvedIncidentCount += 1;
    } else if (inc.status === 'DISPUTED') {
      unresolvedIncidentCount += 1;
    } else {
      unresolvedIncidentCount += 1;
      if (inc.severity === 'SEVERE') hasUnresolvedSevere = true;
    }

    if (inc.occurredAtMs >= recentCutoffMs && (inc.severity === 'SIGNIFICANT' || inc.severity === 'SEVERE')) {
      recentSignificantCount += 1;
    }

    const daysAgo = Math.max(0, (nowMs - (inc.occurredAtMs || nowMs)) / 86_400_000);
    const basePenalty = getBaseSeverityPenalty(inc.severity, isResolved && balance <= 0);
    const mult = getRecencyMultiplier(daysAgo, isResolved && balance <= 0);
    const penalty = Number((basePenalty * mult).toFixed(2));
    totalDeduction += penalty;

    if (penalty > 0) {
      breakdown.push({
        label: `Confirmed ${inc.severity.replace(/_/g, ' ').toLowerCase()}`,
        delta: -penalty,
        detail: `${inc.category} (${Math.round(daysAgo)}d ago${isResolved && balance <= 0 ? ', resolved' : ', active'})`,
      });
    }
  }

  const rawScore = cfg.baselineScore + cleanBonus - totalDeduction;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  let tier: ReliabilityTier = 'Good';

  if (
    outstandingDamageBalance > 0 ||
    hasUnresolvedSevere ||
    recentSignificantCount >= cfg.restrictedMaxRecentSignificant ||
    score < cfg.restrictedMaxScore
  ) {
    tier = 'Restricted';
  } else if (underInvestigationCount > 0 || disputedCount > 0) {
    tier = 'Under Review';
  } else if (
    score >= cfg.excellentMinScore &&
    cleanReturnsCount >= cfg.excellentMinCleanRides &&
    unresolvedIncidentCount === 0 &&
    !params.incidents.some(
      (i) =>
        i.attribution === 'CUSTOMER_ATTRIBUTABLE' &&
        i.severity !== 'NON_CUSTOMER' &&
        (i.status === 'CONFIRMED' || i.status === 'DISPUTED' || i.status === 'RESOLVED' || i.status === 'CLOSED') &&
        i.occurredAtMs >= recentCutoffMs
    )
  ) {
    tier = 'Excellent';
  }

  if (params.manualOverrideTier) {
    tier = params.manualOverrideTier;
    breakdown.push({
      label: `Admin Manual Override → ${params.manualOverrideTier}`,
      delta: 0,
      detail: params.manualOverrideReason || 'Manually adjusted by authorized administrator.',
    });
  }

  return {
    score,
    tier,
    completedRentals,
    cleanReturnsCount,
    goodReturnRatePercent,
    reportedDamageCount,
    confirmedIncidentCount,
    unresolvedIncidentCount,
    underInvestigationCount,
    disputedCount,
    resolvedIncidentCount,
    outstandingDamageBalance: Number(outstandingDamageBalance.toFixed(2)),
    scoreBreakdown: breakdown,
  };
}
