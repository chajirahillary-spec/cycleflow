/**
 * CycleFlow Loyalty Points Live Meter
 *
 * Pure client-safe helper — no Firebase, no async.
 * Mirrors the fare engine so points update second-by-second
 * alongside the live fare meter.
 *
 * Business rules (unified with loyaltyEngine):
 *   - Daily ride  -> 60 pts flat, awarded once ride is paid
 *   - Hourly ride -> Pro-rata per minute: Math.round((effectiveMins / 60) * hourlyRatePoints)
 *                    Minimum 5 minutes and (> KES 5 if paid amount provided) -> min 1 pt
 *                    Capped at MAX_RIDE_POINTS (60 pts) and paid duration (+15 min buffer)
 */

export interface LivePointsResult {
  /** Points that will be awarded when this ride is settled */
  pointsEarned: number;
  /** Elapsed minutes until the next point milestone (null if already maxed) */
  minutesToNextMilestone: number | null;
  /** Human-readable label for the meter */
  label: string;
  /** Whether the points are at the cap (60) */
  isCapped: boolean;
  /** How many full hours have been completed */
  completedHours: number;
}

/**
 * Maximum points earnable per ride (daily flat or hourly cap).
 * Represents 6 hrs x 10 pts/hr = 60 pts = KES 300 daily rate equivalence.
 */
export const MAX_RIDE_POINTS = 60;

/** Points awarded per completed rental hour (hourly rides) */
export const HOURLY_POINTS_RATE = 10;

/** Points awarded for any full-day ride (flat, regardless of actual hours) */
export const DAILY_RIDE_POINTS = 60;

export interface RidePointsFormulaParams {
  durationMinutes: number;
  rentalType?: string;
  isDaily?: boolean;
  hourlyRatePoints?: number;
  dailyRatePoints?: number;
  amountPaid?: number | null;
  totalFare?: number | null;
  hourlyRate?: number | null;
}

/**
 * Single authoritative pure formula for ride loyalty points across UI live meters and server engine.
 */
export function computeRidePoints(params: RidePointsFormulaParams): number {
  const { durationMinutes, rentalType, isDaily, amountPaid, totalFare, hourlyRate } = params;
  const isDailyRental = isDaily === true || rentalType === 'daily';

  const effectivePaid = amountPaid ?? totalFare;
  if (effectivePaid !== undefined && effectivePaid !== null && effectivePaid <= 5) {
    return 0;
  }

  const dailyPoints = params.dailyRatePoints ?? DAILY_RIDE_POINTS;
  if (isDailyRental) {
    return dailyPoints;
  }

  const mins = Math.max(0, Math.round(durationMinutes || 0));
  if (mins < 5) return 0;

  let effectiveMins = mins;
  const rate = hourlyRate || 50;
  if (effectivePaid && effectivePaid > 0 && rate > 0) {
    const maxPaidMins = Math.round((effectivePaid / rate) * 60) + 15;
    if (mins > maxPaidMins) {
      effectiveMins = maxPaidMins;
    }
  }

  const hourlyPts = params.hourlyRatePoints ?? HOURLY_POINTS_RATE;
  const rawPoints = Math.round((effectiveMins / 60) * hourlyPts);
  const awarded = Math.max(1, rawPoints);

  return Math.min(MAX_RIDE_POINTS, awarded);
}

/**
 * Calculate live loyalty points preview for a ride in progress using the exact same pro-rata
 * formula as `calculateRideLoyaltyPoints` in `loyaltyEngine.ts`.
 *
 * @param elapsedMinutes  - Total elapsed ride minutes (real-time, from server-authoritative start)
 * @param isDaily         - Whether this is a daily flat-rate booking
 * @param hourlyPtsRate   - Admin-configured points per hour (default: 10)
 */
export function calculateLivePoints(
  elapsedMinutes: number,
  isDaily: boolean,
  hourlyPtsRate: number = HOURLY_POINTS_RATE
): LivePointsResult {
  if (isDaily) {
    return {
      pointsEarned: DAILY_RIDE_POINTS,
      minutesToNextMilestone: null,
      label: `${DAILY_RIDE_POINTS} pts — awarded once ride is paid`,
      isCapped: true,
      completedHours: 0,
    };
  }

  const mins = Math.max(0, Math.floor(elapsedMinutes));
  const completedHours = Math.floor(mins / 60);
  const pointsEarned = computeRidePoints({
    durationMinutes: mins,
    isDaily: false,
    hourlyRatePoints: hourlyPtsRate,
  });
  const isCapped = pointsEarned >= MAX_RIDE_POINTS;

  let minutesToNextMilestone: number | null = null;
  if (!isCapped && hourlyPtsRate > 0) {
    if (mins < 5) {
      minutesToNextMilestone = 5 - mins;
    } else {
      const minsPerPt = 60 / hourlyPtsRate;
      const nextTargetPts = pointsEarned + 1;
      const nextThresholdMins = Math.ceil(((nextTargetPts - 0.5) / hourlyPtsRate) * 60);
      minutesToNextMilestone = Math.max(1, Math.min(Math.ceil(minsPerPt), nextThresholdMins - mins));
    }
  }

  let label: string;
  if (mins < 5) {
    label = `0 pts — first point in ${5 - mins} min`;
  } else if (isCapped) {
    label = `${pointsEarned} pts — max reached`;
  } else {
    label = `${pointsEarned} pts — next +1 pt in ${minutesToNextMilestone} min (paid on checkout)`;
  }

  return {
    pointsEarned,
    minutesToNextMilestone,
    label,
    isCapped,
    completedHours,
  };
}

/**
 * Convert loyalty points to their KES monetary liability.
 * 100 pts = 1 free hour = KES 50 cost to platform.
 * ∴ 1 pt = KES 0.50
 */
export function pointsToKES(points: number): number {
  return Number((points * 0.5).toFixed(2));
}

/**
 * Calculate platform P&L for a single customer.
 */
export function calcCustomerPnL(totalSpentKES: number, redeemedPointsCost: number): {
  revenueKES: number;
  costKES: number;
  netKES: number;
  isProfit: boolean;
} {
  const netKES = totalSpentKES - redeemedPointsCost;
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
  maxDiscountKES: number;
  discountToApply: number;
  pointsToUse: number;
  pointsToRedeem: number;
  cashRemaining: number;
  is100PercentCovered: boolean;
  isFullyCovered: boolean;
  ruleLabel: string;
  ruleSummary: string;
  appliedRewardLabel: string;
  rewardLabel: string;
  freeHoursApplied: number;
}

/**
 * Computes loyalty redemption points and KES discount based on the admin's configured
 * reward rules (e.g. 100 pts = 1 Hour Free Ride, 150 pts = 50% Off Full-Day Pass).
 *
 * Ensures that redeeming 1 Free Hour (100 pts by default, or whatever the admin configured)
 * covers a full 1-hour ride (100% free up to 60 mins), 200 pts covers a 2-hour ride, and so on.
 */
export function calculateLoyaltyRedemption(params: {
  availablePoints: number;
  totalFare: number;
  baseRentalFare?: number | null;
  durationMinutes?: number | null;
  rentalType?: string | null;
  hourlyRate?: number | null;
  rewards?: LoyaltyRewardRule[] | null;
  redeemActive?: boolean;
}): LoyaltyRedemptionResult {
  const pts = Math.max(0, Math.floor(Number(params.availablePoints) || 0));
  const fare = Math.max(0, Number(params.totalFare) || 0);
  const baseFare =
    params.baseRentalFare !== undefined && params.baseRentalFare !== null
      ? Math.min(fare, Math.max(0, Number(params.baseRentalFare)))
      : fare;
  const extrasFare = Math.max(0, Number((fare - baseFare).toFixed(2)));
  const isDaily = params.rentalType === 'daily';
  const effectiveHourlyRate = Math.max(50, Number(params.hourlyRate) || 50);
  const redeemActive = params.redeemActive !== false;

  const activeRewards = Array.isArray(params.rewards)
    ? params.rewards.filter((r) => r && r.enabled !== false)
    : [];

  const freeHourRule = activeRewards.find((r) => r.rewardType === 'FREE_HOUR') || {
    name: '1 Hour Free Ride',
    pointsRequired: 100,
    rewardType: 'FREE_HOUR',
    value: 1,
    enabled: true,
  };

  const discountRule = activeRewards.find((r) => r.rewardType === 'DISCOUNT') || {
    name: 'Full Day Pass 50% Off',
    pointsRequired: 150,
    rewardType: 'DISCOUNT',
    value: 50,
    enabled: true,
  };

  const ptsPerFreeHourBlock = Math.max(1, Number(freeHourRule.pointsRequired) || 100);
  const hoursPerBlock = Math.max(1, Number(freeHourRule.value) || 1);
  const minsPerBlock = hoursPerBlock * 60;

  // Special handling for Full-Day Pass when customer qualifies for the admin's Daily Pass Discount rule
  if (isDaily && discountRule && discountRule.enabled !== false) {
    const dailyPtsReq = Math.max(1, Number(discountRule.pointsRequired) || 150);
    const pctOff = Math.min(100, Math.max(1, Number(discountRule.value) || 50));
    if (pts >= dailyPtsReq) {
      const discountPerDailyBlock = Math.round((baseFare * pctOff) / 100);
      const maxDailyBlocks = Math.floor(pts / dailyPtsReq);
      let bestBlocks = 1;
      let bestDiscount = Math.min(fare, discountPerDailyBlock);

      for (let b = 1; b <= maxDailyBlocks; b++) {
        const d = Math.min(fare, b * discountPerDailyBlock);
        if (d > bestDiscount) {
          bestDiscount = d;
          bestBlocks = b;
        }
        if (d >= fare) break;
      }

      const maxDiscountKES = Math.min(fare, maxDailyBlocks * discountPerDailyBlock);
      const discountToApply = redeemActive ? bestDiscount : 0;
      const pointsToUse = redeemActive && bestDiscount > 0 ? bestBlocks * dailyPtsReq : 0;
      const cashRemaining = Math.max(0, Number((fare - discountToApply).toFixed(2)));
      const is100PercentCovered = redeemActive && cashRemaining === 0 && discountToApply > 0;
      const ruleLabel = `${dailyPtsReq} pts = ${discountRule.name || `${pctOff}% Off Daily Pass`}`;
      const appliedRewardLabel =
        bestBlocks === 1
          ? `${discountRule.name} (${dailyPtsReq} pts)`
          : `${bestBlocks}× ${discountRule.name} (${bestBlocks * dailyPtsReq} pts)`;

      return {
        canRedeem: true,
        minPointsRequired: Math.min(ptsPerFreeHourBlock, dailyPtsReq),
        pointsShortfall: 0,
        maxDiscountKES,
        discountToApply,
        pointsToUse,
        pointsToRedeem: pointsToUse,
        cashRemaining,
        is100PercentCovered,
        isFullyCovered: is100PercentCovered,
        ruleLabel,
        ruleSummary: ruleLabel,
        appliedRewardLabel,
        rewardLabel: appliedRewardLabel,
        freeHoursApplied: bestBlocks * 3,
      };
    }
  }

  const maxBlocks = Math.floor(pts / ptsPerFreeHourBlock);
  const canRedeem = maxBlocks >= 1;
  const pointsShortfall = Math.max(0, ptsPerFreeHourBlock - pts);
  const ruleLabel = `${ptsPerFreeHourBlock} pts = ${
    hoursPerBlock === 1 ? '1 Hour Free Ride' : `${hoursPerBlock} Hours Free Ride`
  }`;

  if (!canRedeem || fare <= 0) {
    const theoreticalMaxDiscount = maxBlocks * effectiveHourlyRate;
    return {
      canRedeem,
      minPointsRequired: ptsPerFreeHourBlock,
      pointsShortfall,
      maxDiscountKES: theoreticalMaxDiscount,
      discountToApply: 0,
      pointsToUse: 0,
      pointsToRedeem: 0,
      cashRemaining: fare,
      is100PercentCovered: false,
      isFullyCovered: false,
      ruleLabel,
      ruleSummary: ruleLabel,
      appliedRewardLabel: ruleLabel,
      rewardLabel: ruleLabel,
      freeHoursApplied: 0,
    };
  }

  const durationMins =
    params.durationMinutes !== undefined &&
    params.durationMinutes !== null &&
    Number(params.durationMinutes) > 0
      ? Math.round(Number(params.durationMinutes))
      : null;

  // Helper: compute how much discount `b` blocks of FREE_HOUR provide on this booking
  const computeDiscountForBlocks = (b: number): number => {
    const freeMins = b * minsPerBlock;
    let baseDiscount = 0;

    if (!isDaily && durationMins !== null) {
      if (durationMins <= freeMins) {
        // Ride duration is within the redeemed free hours (e.g. <= 60 mins for 100 pts) -> 100% free bike ride!
        baseDiscount = baseFare;
      } else {
        // Ride exceeded redeemed free hours: first `freeMins` are free, charge only uncovered minutes
        const uncoveredMins = Math.max(0, durationMins - freeMins);
        const uncoveredFare =
          uncoveredMins > 0 && uncoveredMins % 60 === 0
            ? Math.min(300, (uncoveredMins / 60) * 50)
            : Math.min(300, uncoveredMins);
        baseDiscount = Math.max(b * effectiveHourlyRate, Math.max(0, baseFare - uncoveredFare));
        baseDiscount = Math.min(baseFare, baseDiscount);
      }
    } else {
      // When durationMinutes is not explicitly set (or daily fallback):
      // 1 free hour covers a 1-hour fare (up to max(60, effectiveHourlyRate) for 1st hour)
      const singleHourCap = Math.max(60, effectiveHourlyRate);
      if (baseFare <= b * singleHourCap && baseFare <= b * effectiveHourlyRate + 10) {
        baseDiscount = baseFare;
      } else {
        baseDiscount = Math.min(baseFare, b * effectiveHourlyRate);
      }
    }

    // If customer has extra blocks beyond what was needed for baseFare and there are extras (drinks/fees),
    // allow remaining blocks to offset extras at effectiveHourlyRate per block
    let totalDiscount = baseDiscount;
    if (extrasFare > 0 && baseDiscount >= baseFare) {
      const blocksNeededForBase =
        durationMins !== null
          ? Math.max(1, Math.ceil(durationMins / minsPerBlock))
          : Math.max(1, Math.ceil(baseFare / effectiveHourlyRate));
      const leftoverBlocks = Math.max(0, b - blocksNeededForBase);
      if (leftoverBlocks > 0) {
        totalDiscount += Math.min(extrasFare, leftoverBlocks * effectiveHourlyRate);
      }
    }

    return Math.min(fare, Number(totalDiscount.toFixed(2)));
  };

  // Find the smallest number of blocks `b` (1..maxBlocks) that achieves the maximum discount on `fare`
  let chosenBlocks = 1;
  let chosenDiscount = computeDiscountForBlocks(1);

  for (let b = 1; b <= maxBlocks; b++) {
    const d = computeDiscountForBlocks(b);
    if (d > chosenDiscount) {
      chosenDiscount = d;
      chosenBlocks = b;
    }
    if (d >= fare) {
      break;
    }
  }

  // Max discount value to display next to customer's total points balance
  const maxDiscountKES = Math.max(chosenDiscount, maxBlocks * effectiveHourlyRate);
  const discountToApply = redeemActive ? chosenDiscount : 0;
  const pointsToUse = redeemActive && chosenDiscount > 0 ? chosenBlocks * ptsPerFreeHourBlock : 0;
  const cashRemaining = Math.max(0, Number((fare - discountToApply).toFixed(2)));
  const freeHoursApplied = chosenBlocks * hoursPerBlock;
  const is100PercentCovered = redeemActive && cashRemaining === 0 && discountToApply > 0;
  const appliedRewardLabel =
    freeHoursApplied === 1
      ? `1 Hour Free Ride (${pointsToUse} pts)`
      : `${freeHoursApplied} Hours Free Ride (${pointsToUse} pts)`;

  return {
    canRedeem: true,
    minPointsRequired: ptsPerFreeHourBlock,
    pointsShortfall: 0,
    maxDiscountKES,
    discountToApply,
    pointsToUse,
    pointsToRedeem: pointsToUse,
    cashRemaining,
    is100PercentCovered,
    isFullyCovered: is100PercentCovered,
    ruleLabel,
    ruleSummary: ruleLabel,
    appliedRewardLabel,
    rewardLabel: appliedRewardLabel,
    freeHoursApplied,
  };
}

