/**
 * Authoritative client-and-server-safe Loyalty Points formula engine.
 * Zero Firebase / Admin SDK dependencies so UI and backend share identical arithmetic.
 */

export const MAX_RIDE_POINTS = 60;
export const HOURLY_POINTS_RATE = 10;
export const DAILY_RIDE_POINTS = 60;
export const DEFAULT_KES_PER_POINT = 0.5; // 100 points = KES 50 (2 points = KES 1)
export const DEFAULT_MIN_POINTS_TO_REDEEM = 2;

export interface LoyaltyConversionConfig {
  /** Monetary value (KES) of 1 loyalty point (e.g. 0.5 => 100 pts = KES 50; 0.1 => 100 pts = KES 10). */
  kesPerPoint: number;
  /** Minimum integer points needed per redemption (defaults to points for KES 1). */
  minPointsToRedeem?: number;
}

export interface LivePointsProgress {
  pointsEarned: number;
  estimatedPoints: number;
  pointsPerMinute: number;
  minutesCompleted: number;
  minutesRemaining: number;
  minutesToNextMilestone: number;
  percentProgress: number;
  nextMilestonePoints: number;
  isDaily: boolean;
  isCapped: boolean;
  label: string;
  completedHours: number;
}

export function resolveEffectiveKesPerPoint(
  explicitKesPerPoint?: number | null
): number {
  const n = Number(explicitKesPerPoint);
  if (Number.isFinite(n) && n > 0 && n <= 100) {
    return Number(n.toFixed(6));
  }
  return DEFAULT_KES_PER_POINT;
}

/**
 * Compute authoritative earned points for a completed & PAID ride.
 */
export function computeRidePoints(params: {
  durationMinutes: number;
  isDaily?: boolean;
  rentalType?: string;
  hourlyRatePoints?: number;
  dailyRatePoints?: number;
  amountPaid?: number | null;
  totalFare?: number | null;
  hourlyRate?: number | null;
}): number {
  const hasExplicitPaid = params.amountPaid !== undefined || params.totalFare !== undefined;
  const effectivePaid = Number(params.amountPaid ?? params.totalFare ?? 0);
  if (hasExplicitPaid && effectivePaid <= 5) return 0;

  const isDailyRide = params.isDaily ?? params.rentalType === 'daily';
  if (isDailyRide) {
    return Math.min(MAX_RIDE_POINTS, Math.max(0, Math.round(params.dailyRatePoints ?? DAILY_RIDE_POINTS)));
  }

  const mins = Math.max(0, Math.round(params.durationMinutes || 0));
  if (mins < 5) return 0;

  let effectiveMins = mins;
  if (hasExplicitPaid) {
    const rate = Math.max(20, Number(params.hourlyRate) || 50);
    const maxPaidMins = Math.round((effectivePaid / rate) * 60) + 15;
    effectiveMins = Math.min(mins, Math.max(5, maxPaidMins));
  }

  const hourlyPts = params.hourlyRatePoints ?? HOURLY_POINTS_RATE;
  const earned = Math.round((effectiveMins / 60) * hourlyPts);
  return Math.min(MAX_RIDE_POINTS, Math.max(1, earned));
}

export function calculateLivePoints(
  elapsedMinutes: number,
  isDaily: boolean,
  hourlyPtsRate: number = HOURLY_POINTS_RATE
): LivePointsProgress {
  if (isDaily) {
    return {
      pointsEarned: DAILY_RIDE_POINTS,
      estimatedPoints: DAILY_RIDE_POINTS,
      pointsPerMinute: 0,
      minutesCompleted: Math.max(0, Math.round(elapsedMinutes)),
      minutesRemaining: 0,
      minutesToNextMilestone: 0,
      percentProgress: 100,
      nextMilestonePoints: DAILY_RIDE_POINTS,
      isDaily: true,
      isCapped: true,
      label: `${DAILY_RIDE_POINTS} pts (Daily Flat Bonus)`,
      completedHours: 1,
    };
  }

  const safeMins = Math.max(0, Math.round(elapsedMinutes));
  const completedHours = Math.floor(safeMins / 60);
  const minsIntoCurrentHour = safeMins % 60;
  const percentProgress = safeMins === 0 ? 0 : Math.min(100, Math.round((minsIntoCurrentHour / 60) * 100));
  const minutesRemaining = safeMins > 0 && minsIntoCurrentHour === 0 ? 0 : 60 - minsIntoCurrentHour;

  const pointsEarned = Math.min(
    MAX_RIDE_POINTS,
    safeMins < 5 ? 0 : Math.max(1, Math.round((safeMins / 60) * hourlyPtsRate))
  );
  const isCapped = pointsEarned >= MAX_RIDE_POINTS;

  const nextMilestonePoints = Math.min(
    MAX_RIDE_POINTS,
    Math.round((completedHours + 1) * hourlyPtsRate)
  );

  return {
    pointsEarned,
    estimatedPoints: pointsEarned,
    pointsPerMinute: Number((hourlyPtsRate / 60).toFixed(3)),
    minutesCompleted: safeMins,
    minutesRemaining,
    minutesToNextMilestone: minutesRemaining,
    percentProgress,
    nextMilestonePoints,
    isDaily: false,
    isCapped,
    label: isCapped
      ? `${MAX_RIDE_POINTS} pts (Max Cap Reached)`
      : safeMins < 5
      ? '0 pts (< 5 min grace)'
      : `${pointsEarned} pts (${safeMins} mins)`,
    completedHours,
  };
}

/**
 * Convert loyalty points to KES monetary value using configured rate (default KES 0.50 / pt).
 */
export function pointsToKES(
  points: number,
  kesPerPoint: number = DEFAULT_KES_PER_POINT
): number {
  const rate = resolveEffectiveKesPerPoint(kesPerPoint);
  const pts = Math.max(0, Number(points) || 0);
  return Number((pts * rate).toFixed(2));
}

export function calcCustomerPnL(totalSpentKES: number, redeemedPointsCost: number): {
  revenueKES: number;
  costKES: number;
  netKES: number;
  isProfit: boolean;
} {
  const netKES = Number((totalSpentKES - redeemedPointsCost).toFixed(2));
  return {
    revenueKES: totalSpentKES,
    costKES: redeemedPointsCost,
    netKES,
    isProfit: netKES >= 0,
  };
}

export interface LoyaltyRewardRule {
  id?: string;
  name: string;
  pointsRequired: number;
  rewardType: string;
  value: number;
  enabled?: boolean;
  description?: string;
}

export interface LoyaltyRedemptionResult {
  canRedeem: boolean;
  minPointsRequired: number;
  pointsShortfall: number;
  /** Maximum whole-KES value of customer's available loyalty balance at the org's rate. */
  maxDiscountKES: number;
  /** Actual KES discount applied for this checkout allocation (integer KES). */
  discountToApply: number;
  pointsToUse: number;
  pointsToRedeem: number;
  cashRemaining: number;
  is100PercentCovered: boolean;
  isFullyCovered: boolean;
  kesPerPoint: number;
  pointsPerKes: number;
  ruleLabel: string;
  ruleSummary: string;
  appliedRewardLabel: string;
  rewardLabel: string;
  freeHoursApplied: number;
}

/**
 * Authoritative proportional loyalty redemption calculator.
 *
 * Uses integer-safe arithmetic with the configured `kesPerPoint` rate
 * (default `0.5`, i.e., 100 pts = KES 50 -> 2 pts = KES 1) so:
 * - A 2-minute KES 2 ride deducts 4 points (at KES 0.50/pt) or 20 points (at KES 0.10/pt), NEVER 100 points.
 * - Insufficient balances allocate the maximum redeemable integer KES, leaving the remainder for Cash/M-Pesa/Wallet.
 * - Partial allocations via `requestedDiscountKes` or `requestedPoints` deduct strictly the exact points needed.
 * - Never exceeds `availablePoints`, never deducts more points than covered KES, and never leaves a negative balance.
 */
export function calculateLoyaltyRedemption(params: {
  availablePoints: number;
  totalFare: number;
  baseRentalFare?: number | null;
  durationMinutes?: number | null;
  rentalType?: string | null;
  hourlyRate?: number | null;
  rewards?: LoyaltyRewardRule[] | null;
  kesPerPoint?: number | null;
  minPointsToRedeem?: number | null;
  requestedDiscountKes?: number | null;
  requestedPoints?: number | null;
  redeemActive?: boolean;
}): LoyaltyRedemptionResult {
  const pts = Math.max(0, Math.floor(Number(params.availablePoints) || 0));
  const fare = Math.max(0, Math.floor(Number(params.totalFare) || 0));
  const kesPerPoint = resolveEffectiveKesPerPoint(params.kesPerPoint);
  const pointsPerKes = Number((1 / kesPerPoint).toFixed(4));
  const redeemActive = params.redeemActive !== false;

  // Determine whole points needed to redeem at least KES 1 (never < 1 pt)
  const minForOneKes = Math.max(1, Math.ceil(1 / kesPerPoint - 1e-9));
  const minPointsRequired =
    params.minPointsToRedeem !== undefined &&
    params.minPointsToRedeem !== null &&
    Number(params.minPointsToRedeem) > 0
      ? Math.max(1, Math.floor(Number(params.minPointsToRedeem)))
      : minForOneKes;

  // Max integer KES guaranteed covered by availablePoints without rounding upward
  const maxBalanceWholeKes = Math.floor(pts * kesPerPoint + 1e-9);
  const maxDiscountKES = maxBalanceWholeKes;
  const canRedeem = pts >= minPointsRequired && maxBalanceWholeKes >= 1;
  const pointsShortfall = canRedeem ? 0 : Math.max(0, minPointsRequired - pts);

  const sample100Kes = Number((100 * kesPerPoint).toFixed(2));
  const ruleLabel = `100 pts = KES ${sample100Kes} (${
    Number.isInteger(pointsPerKes) ? `${pointsPerKes} pts = KES 1` : `1 pt = KES ${kesPerPoint}`
  })`;

  if (!canRedeem || fare <= 0) {
    return {
      canRedeem: pts >= minPointsRequired && maxBalanceWholeKes >= 1,
      minPointsRequired,
      pointsShortfall,
      maxDiscountKES,
      discountToApply: 0,
      pointsToUse: 0,
      pointsToRedeem: 0,
      cashRemaining: fare,
      is100PercentCovered: false,
      isFullyCovered: false,
      kesPerPoint,
      pointsPerKes,
      ruleLabel,
      ruleSummary: ruleLabel,
      appliedRewardLabel: ruleLabel,
      rewardLabel: ruleLabel,
      freeHoursApplied: 0,
    };
  }

  // Max integer KES redeemable toward this booking
  const maxApplicableKes = Math.min(fare, maxBalanceWholeKes);

  // Determine caller's target integer KES allocation (partial or full eligible)
  let targetKes = maxApplicableKes;
  if (
    params.requestedDiscountKes !== undefined &&
    params.requestedDiscountKes !== null &&
    Number.isFinite(Number(params.requestedDiscountKes))
  ) {
    targetKes = Math.min(
      maxApplicableKes,
      Math.max(0, Math.floor(Number(params.requestedDiscountKes)))
    );
  } else if (
    params.requestedPoints !== undefined &&
    params.requestedPoints !== null &&
    Number.isFinite(Number(params.requestedPoints))
  ) {
    const reqPts = Math.min(pts, Math.max(0, Math.floor(Number(params.requestedPoints))));
    const kesFromReqPts = Math.floor(reqPts * kesPerPoint + 1e-9);
    targetKes = Math.min(maxApplicableKes, kesFromReqPts);
  }

  // Exact integer points required for `targetKes` without overcharging.
  // Use Math.floor(targetKes / kesPerPoint + 1e-9) — if exact (e.g. targetKes=2, rate=0.5 -> 4.000000001 -> 4),
  // if non-exact rational (e.g. targetKes=2, rate=0.3 -> 6.666 -> 6 pts covering KES 1.80 -> round discount down to whole KES 1 or exact value).
  let discountApplied = targetKes;
  let pointsNeeded = Math.floor(discountApplied / kesPerPoint + 1e-9);

  // Guard: verify pointsNeeded * kesPerPoint actually equals or covers whole KES without exceeding target
  while (discountApplied > 0 && pointsNeeded * kesPerPoint + 1e-9 < discountApplied) {
    // Only adjust if pointsNeeded+1 <= pts AND exact coverage needs integer KES aligned with rate step
    if (
      Math.abs((pointsNeeded + 1) * kesPerPoint - discountApplied) < 1e-6 &&
      pointsNeeded + 1 <= pts
    ) {
      pointsNeeded = pointsNeeded + 1;
      break;
    }
    discountApplied -= 1;
    pointsNeeded = Math.floor(discountApplied / kesPerPoint + 1e-9);
  }

  pointsNeeded = Math.min(pts, Math.max(0, pointsNeeded));
  if (pointsNeeded < minPointsRequired && discountApplied > 0) {
    discountApplied = 0;
    pointsNeeded = 0;
  }

  const finalDiscount = redeemActive ? discountApplied : 0;
  const finalPoints = redeemActive && finalDiscount > 0 ? pointsNeeded : 0;
  const cashRemaining = Math.max(0, fare - finalDiscount);
  const is100PercentCovered = redeemActive && cashRemaining === 0 && finalDiscount > 0;
  const effectiveHourlyRate = Math.max(50, Number(params.hourlyRate) || 50);
  const appliedRewardLabel = `${finalPoints} pts (-KES ${finalDiscount.toLocaleString()})`;

  return {
    canRedeem: true,
    minPointsRequired,
    pointsShortfall: 0,
    maxDiscountKES,
    discountToApply: finalDiscount,
    pointsToUse: finalPoints,
    pointsToRedeem: finalPoints,
    cashRemaining,
    is100PercentCovered,
    isFullyCovered: is100PercentCovered,
    kesPerPoint,
    pointsPerKes,
    ruleLabel,
    ruleSummary: ruleLabel,
    appliedRewardLabel,
    rewardLabel: appliedRewardLabel,
    freeHoursApplied: Number((finalDiscount / effectiveHourlyRate).toFixed(2)),
  };
}

export interface SplitAllocationInput {
  outstandingKes: number;
  walletKes?: number;
  loyaltyKes?: number;
  loyaltyPoints?: number;
  cashKes?: number;
  mpesaKes?: number;
  walletAvailableKes?: number;
  loyaltyAvailablePoints?: number;
  kesPerPoint?: number;
  minPointsToRedeem?: number;
  hourlyRate?: number;
  durationMinutes?: number | null;
  rentalType?: string;
}

export interface ValidatedSplitAllocation {
  ok: true;
  outstandingTargetKes: number;
  walletKes: number;
  loyaltyAppliedKes: number;
  loyaltyPointsUsed: number;
  cashKes: number;
  mpesaKes: number;
  synchronousCashAndWalletKes: number;
  totalAllocatedKes: number;
  hasMultipleMethods: boolean;
  allocations: Array<{
    method: 'wallet' | 'loyalty' | 'cash' | 'mpesa';
    amount: number;
    pointsUsed?: number;
    status: 'COMMITTED' | 'PENDING_STK';
  }>;
}

export interface InvalidSplitAllocation {
  ok: false;
  code: string;
  error: string;
}

export function validateSplitAllocation(
  input: SplitAllocationInput
): ValidatedSplitAllocation | InvalidSplitAllocation {
  const outstandingTargetKes = Math.max(0, Math.round(Number(input.outstandingKes) || 0));
  if (outstandingTargetKes <= 0) {
    return {
      ok: false,
      code: 'NOTHING_DUE',
      error: 'No outstanding balance remains on this rental.',
    };
  }

  const fields = [
    { name: 'Digital Wallet', val: input.walletKes ?? 0 },
    { name: 'Loyalty Points', val: input.loyaltyKes ?? 0 },
    { name: 'Cash', val: input.cashKes ?? 0 },
    { name: 'M-Pesa', val: input.mpesaKes ?? 0 },
  ];

  for (const f of fields) {
    if (typeof f.val !== 'number' || !Number.isFinite(f.val) || f.val < 0 || !Number.isInteger(f.val)) {
      return {
        ok: false,
        code: 'INVALID_ALLOCATION_AMOUNT',
        error: `${f.name} amount must be a whole non-negative KES integer.`,
      };
    }
  }

  const walletKes = Math.trunc(input.walletKes ?? 0);
  const requestedLoyaltyKes = Math.trunc(input.loyaltyKes ?? 0);
  const requestedLoyaltyPoints =
    input.loyaltyPoints !== undefined ? Math.max(0, Math.floor(Number(input.loyaltyPoints) || 0)) : 0;
  const cashKes = Math.trunc(input.cashKes ?? 0);
  const mpesaKes = Math.trunc(input.mpesaKes ?? 0);

  if (mpesaKes > 0 && mpesaKes < 1) {
    return {
      ok: false,
      code: 'MPESA_MIN_AMOUNT',
      error: 'M-Pesa STK Push amount must be at least KES 1.',
    };
  }

  const walletAvailFloor = Math.max(0, Math.floor(Number(input.walletAvailableKes) || 0));
  if (walletKes > walletAvailFloor) {
    return {
      ok: false,
      code: 'INSUFFICIENT_WALLET_BALANCE',
      error: `Digital Wallet allocation (KES ${walletKes}) exceeds available wallet balance (KES ${walletAvailFloor}).`,
    };
  }

  let loyaltyAppliedKes = 0;
  let loyaltyPointsUsed = 0;
  if (requestedLoyaltyKes > 0 || requestedLoyaltyPoints > 0) {
    const rate =
      typeof input.kesPerPoint === 'number' && Number.isFinite(input.kesPerPoint) && input.kesPerPoint > 0
        ? input.kesPerPoint
        : DEFAULT_KES_PER_POINT;
    const availPts = Math.max(0, Math.floor(Number(input.loyaltyAvailablePoints) || 0));

    const calc = calculateLoyaltyRedemption({
      availablePoints: availPts,
      totalFare: outstandingTargetKes,
      baseRentalFare: outstandingTargetKes,
      durationMinutes: input.durationMinutes,
      rentalType: input.rentalType,
      hourlyRate: input.hourlyRate || 50,
      kesPerPoint: rate,
      minPointsToRedeem: input.minPointsToRedeem ?? 1,
      requestedPoints: requestedLoyaltyPoints > 0 ? requestedLoyaltyPoints : undefined,
      requestedDiscountKes: requestedLoyaltyPoints > 0 ? undefined : requestedLoyaltyKes,
      redeemActive: true,
    });

    if (!calc.canRedeem || calc.pointsToRedeem <= 0 || calc.discountToApply <= 0) {
      return {
        ok: false,
        code: 'INSUFFICIENT_LOYALTY_POINTS',
        error: 'Insufficient loyalty points for the requested discount.',
      };
    }

    if (requestedLoyaltyKes > 0 && calc.discountToApply !== requestedLoyaltyKes) {
      return {
        ok: false,
        code: 'LOYALTY_ALLOCATION_EXCEEDS_BALANCE',
        error: `Requested loyalty discount (KES ${requestedLoyaltyKes}) exceeds redeemable value (KES ${calc.discountToApply} / ${calc.pointsToRedeem} pts).`,
      };
    }

    loyaltyAppliedKes = Math.min(outstandingTargetKes, Math.round(calc.discountToApply));
    loyaltyPointsUsed = Math.min(availPts, calc.pointsToRedeem);
  }

  const totalAllocatedKes = walletKes + loyaltyAppliedKes + cashKes + mpesaKes;
  if (totalAllocatedKes <= 0) {
    return {
      ok: false,
      code: 'EMPTY_ALLOCATION',
      error: 'Allocate at least one payment method to proceed.',
    };
  }

  if (totalAllocatedKes > outstandingTargetKes) {
    return {
      ok: false,
      code: 'OVER_ALLOCATED',
      error: `Allocated total (KES ${totalAllocatedKes}) exceeds remaining due (KES ${outstandingTargetKes}). Reduce one or more amounts.`,
    };
  }

  if (totalAllocatedKes < outstandingTargetKes) {
    return {
      ok: false,
      code: 'UNDER_ALLOCATED',
      error: `Remaining balance KES ${outstandingTargetKes - totalAllocatedKes} must be allocated before confirming checkout.`,
    };
  }

  const allocations: ValidatedSplitAllocation['allocations'] = [];
  if (walletKes > 0) allocations.push({ method: 'wallet', amount: walletKes, status: 'COMMITTED' });
  if (loyaltyAppliedKes > 0) {
    allocations.push({
      method: 'loyalty',
      amount: loyaltyAppliedKes,
      pointsUsed: loyaltyPointsUsed,
      status: 'COMMITTED',
    });
  }
  if (cashKes > 0) allocations.push({ method: 'cash', amount: cashKes, status: 'COMMITTED' });
  if (mpesaKes > 0) allocations.push({ method: 'mpesa', amount: mpesaKes, status: 'PENDING_STK' });

  return {
    ok: true,
    outstandingTargetKes,
    walletKes,
    loyaltyAppliedKes,
    loyaltyPointsUsed,
    cashKes,
    mpesaKes,
    synchronousCashAndWalletKes: walletKes + cashKes,
    totalAllocatedKes,
    hasMultipleMethods: allocations.length > 1,
    allocations,
  };
}
