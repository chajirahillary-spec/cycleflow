import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import {
  computeRidePoints,
  DEFAULT_KES_PER_POINT,
  DEFAULT_MIN_POINTS_TO_REDEEM,
  resolveEffectiveKesPerPoint,
  MAX_RIDE_POINTS,
  DAILY_RIDE_POINTS,
  HOURLY_POINTS_RATE,
} from './loyaltyMeter';

export { MAX_RIDE_POINTS, DAILY_RIDE_POINTS, HOURLY_POINTS_RATE };
export const POINTS_PER_MINUTE = HOURLY_POINTS_RATE / 60; // 10 / 60 = 1/6

/**
 * Calculates loyalty points earned for a completed and paid ride.
 * Delegates directly to `computeRidePoints` in `loyaltyMeter.ts` so client preview
 * and server awarding are 100% consistent.
 */
export function calculateRideLoyaltyPoints(params: {
  durationMinutes: number;
  rentalType?: string;
  isDaily?: boolean;
  hourlyRatePoints?: number;
  dailyRatePoints?: number;
  amountPaid?: number | null;
  totalFare?: number | null;
  hourlyRate?: number | null;
}): number {
  return computeRidePoints(params);
}

export interface LoyaltyRule {
  id: string;
  businessId: string;
  type: string;
  name: string;
  points: number;
  enabled: boolean;
  description: string;
}

export interface LoyaltyReward {
  id: string;
  businessId: string;
  name: string;
  pointsRequired: number;
  rewardType: 'FREE_HOUR' | 'DISCOUNT' | 'RIDE_FOR_SOMEONE_ELSE' | 'PROMOTIONAL_REWARD';
  value: number;
  enabled: boolean;
  description?: string;
}

export interface LoyaltyPenaltyRule {
  id: string;
  businessId: string;
  type: string;
  name: string;
  points: number; // e.g. -5
  enabled: boolean;
  description: string;
}

export const DEFAULT_LOYALTY_RULES: Array<Omit<LoyaltyRule, 'id' | 'businessId'>> = [
  {
    type: 'HOURLY_RIDE',
    name: 'Completed Rental Hour',
    points: 10,
    enabled: true,
    description: 'Earn 10 points for every completed and paid rental hour.',
  },
  {
    type: 'FULL_DAY_RIDE',
    name: 'Full Day Rental',
    points: 60,
    enabled: true,
    description: 'Earn 60 points flat for completing a full-day bicycle rental pass (covers 6 hours).',
  },
  {
    type: 'GROUP_RIDE_COMPLETION',
    name: 'Group Ride Completion',
    points: 10,
    enabled: true,
    description: 'Earn 10 base community points upon finishing an official group ride.',
  },
  {
    type: 'GROUP_RIDE_DISTANCE_BONUS',
    name: 'Group Ride Long Distance',
    points: 5,
    enabled: true,
    description: 'Bonus 5 points for completing group rides over 20 kilometers.',
  },
  {
    type: 'GROUP_RIDE_ORGANIZER_BONUS',
    name: 'Ride Organizer Bonus',
    points: 15,
    enabled: true,
    description: 'Earn 15 bonus points for organizing and safely leading a group ride.',
  },
];

export const DEFAULT_LOYALTY_REWARDS: Array<Omit<LoyaltyReward, 'id' | 'businessId'>> = [
  {
    name: '1 Hour Free Ride',
    pointsRequired: 100,
    rewardType: 'FREE_HOUR',
    value: 1,
    enabled: true,
    description: 'Redeem 100 points for a completely free 1-hour bicycle rental session (requires 10 completed qualifying rides).',
  },
  {
    name: 'Full Day Pass 50% Off',
    pointsRequired: 150,
    rewardType: 'DISCOUNT',
    value: 50,
    enabled: true,
    description: 'Get 50% off any standard full-day bicycle rental.',
  },
  {
    name: 'Gift a 1-Hour Ride to a Friend',
    pointsRequired: 120,
    rewardType: 'RIDE_FOR_SOMEONE_ELSE',
    value: 1,
    enabled: true,
    description: 'Transfer a 1-hour free rental pass directly to a classmate or friend.',
  },
];

export const DEFAULT_LOYALTY_PENALTIES: Array<Omit<LoyaltyPenaltyRule, 'id' | 'businessId'>> = [
  {
    type: 'FLAT_TIRE',
    name: 'Flat Tire / Tube Damage',
    points: -5,
    enabled: true,
    description: 'Deduction for verified bike return with flat tire or punctured tube.',
  },
  {
    type: 'LATE_RETURN',
    name: 'Overdue Return (>30m late)',
    points: -5,
    enabled: true,
    description: 'Deduction for returning the bicycle significantly past scheduled hold without notice.',
  },
  {
    type: 'MINOR_DAMAGE',
    name: 'Minor Component Damage',
    points: -10,
    enabled: true,
    description: 'Deduction for damaged pedals, bent kickstand, or missing reflector.',
  },
  {
    type: 'NEGLIGENCE_DAMAGE',
    name: 'Negligence / Serious Damage',
    points: -20,
    enabled: true,
    description: 'Deduction for severe damage resulting from reckless operation or accidents.',
  },
];

export function calculateTier(lifetimePoints: number): 'Bronze' | 'Silver' | 'Gold' | 'Platinum' {
  if (lifetimePoints >= 500) return 'Platinum';
  if (lifetimePoints >= 250) return 'Gold';
  if (lifetimePoints >= 100) return 'Silver';
  return 'Bronze';
}

export interface LoyaltyConversionSettings {
  kesPerPoint: number;
  minPointsToRedeem: number;
}

const LOYALTY_CONFIG_TTL_MS = 5 * 60 * 1000; // 5-minute TTL

interface CachedLoyaltyConfig {
  data: {
    rules: LoyaltyRule[];
    rewards: LoyaltyReward[];
    penalties: LoyaltyPenaltyRule[];
    conversion: LoyaltyConversionSettings;
  };
  expiresAt: number;
}

const loyaltyConfigCache = new Map<string, CachedLoyaltyConfig>();

/**
 * Invalidate the in-memory loyalty config cache for a business (or all businesses).
 */
export function invalidateLoyaltyConfigCache(businessId?: string): void {
  if (businessId) {
    loyaltyConfigCache.delete(businessId);
  } else {
    loyaltyConfigCache.clear();
  }
}

/**
 * Load or initialize Firestore-driven loyalty configuration for a tenant.
 * Uses a 5-minute in-memory TTL cache per businessId.
 */
export async function getLoyaltyConfig(
  businessId: string,
  forceRefresh: boolean = false
): Promise<{
  rules: LoyaltyRule[];
  rewards: LoyaltyReward[];
  penalties: LoyaltyPenaltyRule[];
  conversion: LoyaltyConversionSettings;
}> {
  if (!adminDb) throw new Error('Database not initialized');

  const now = Date.now();
  if (!forceRefresh) {
    const cached = loyaltyConfigCache.get(businessId);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }
  }

  const [bizSnap, rulesSnap, rewardsSnap, penaltiesSnap] = await Promise.all([
    adminDb.collection('businesses').doc(businessId).get(),
    adminDb.collection('businesses').doc(businessId).collection('loyaltyRules').get(),
    adminDb.collection('businesses').doc(businessId).collection('loyaltyRewards').get(),
    adminDb.collection('businesses').doc(businessId).collection('loyaltyPenalties').get(),
  ]);

  const bizSettingsLoyalty = bizSnap.exists
    ? (bizSnap.data()?.settings?.loyalty as { kesPerPoint?: number; minPointsToRedeem?: number } | undefined)
    : undefined;

  let rules: LoyaltyRule[] = rulesSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as LoyaltyRule));
  let rewards: LoyaltyReward[] = rewardsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as LoyaltyReward));
  let penalties: LoyaltyPenaltyRule[] = penaltiesSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() } as LoyaltyPenaltyRule));

  // If rules not yet seeded in Firestore subcollection, seed defaults
  if (rules.length === 0) {
    const batch = adminDb.batch();
    for (const r of DEFAULT_LOYALTY_RULES) {
      const ref = adminDb.collection('businesses').doc(businessId).collection('loyaltyRules').doc(r.type);
      batch.set(ref, { ...r, businessId });
      rules.push({ id: r.type, ...r, businessId });
    }
    await batch.commit().catch(() => {});
  }

  // If rewards not yet seeded, seed defaults
  if (rewards.length === 0) {
    const batch = adminDb.batch();
    for (let i = 0; i < DEFAULT_LOYALTY_REWARDS.length; i++) {
      const rw = DEFAULT_LOYALTY_REWARDS[i];
      const ref = adminDb.collection('businesses').doc(businessId).collection('loyaltyRewards').doc(`reward_${i + 1}`);
      batch.set(ref, { ...rw, businessId });
      rewards.push({ id: `reward_${i + 1}`, ...rw, businessId });
    }
    await batch.commit().catch(() => {});
  }

  // If penalties not yet seeded, seed defaults
  if (penalties.length === 0) {
    const batch = adminDb.batch();
    for (const p of DEFAULT_LOYALTY_PENALTIES) {
      const ref = adminDb.collection('businesses').doc(businessId).collection('loyaltyPenalties').doc(p.type);
      batch.set(ref, { ...p, businessId });
      penalties.push({ id: p.type, ...p, businessId });
    }
    await batch.commit().catch(() => {});
  }

  const effectiveRate = resolveEffectiveKesPerPoint(
    bizSettingsLoyalty?.kesPerPoint ?? DEFAULT_KES_PER_POINT
  );
  const conversion: LoyaltyConversionSettings = {
    kesPerPoint: effectiveRate,
    minPointsToRedeem:
      bizSettingsLoyalty?.minPointsToRedeem && Number(bizSettingsLoyalty.minPointsToRedeem) >= 1
        ? Math.floor(Number(bizSettingsLoyalty.minPointsToRedeem))
        : Math.max(
            DEFAULT_MIN_POINTS_TO_REDEEM,
            Math.ceil(1 / effectiveRate - 1e-9)
          ),
  };

  const data = {
    rules: rules.filter((r) => r.enabled !== false),
    rewards: rewards.filter((r) => r.enabled !== false),
    penalties: penalties.filter((p) => p.enabled !== false),
    conversion,
  };

  loyaltyConfigCache.set(businessId, {
    data,
    expiresAt: Date.now() + LOYALTY_CONFIG_TTL_MS,
  });

  return data;
}

/**
 * Apply a verified penalty with non-negative balance policy (Section 65 & 69).
 * Usable balance cannot drop below 0: usableBalance = Math.max(0, currentBalance + penaltyPoints)
 * Ledger transaction logs the exact deduction.
 */
export async function applyVerifiedPenalty(params: {
  businessId: string;
  customerId: string;
  customerPhone: string;
  penaltyType: string;
  reason?: string;
  rideId?: string;
  bikeId?: string;
  bikeCode?: string;
  createdBy?: string;
}): Promise<{ success: boolean; pointsDeducted: number; newBalance: number }> {
  if (!adminDb) throw new Error('Database not initialized');

  const { businessId, customerId, customerPhone, penaltyType, reason, rideId, bikeId, bikeCode, createdBy } = params;

  const { penalties } = await getLoyaltyConfig(businessId);
  const penaltyRule = penalties.find((p) => p.type === penaltyType) || {
    type: penaltyType,
    name: 'Verified Damage Penalty',
    points: -5,
  };

  const deduction = Math.abs(penaltyRule.points) * -1; // ensure negative

  const custRef = adminDb.collection('customers').doc(customerId);
  const txRef = adminDb.collection('loyaltyTransactions').doc();

  return await adminDb.runTransaction(async (t) => {
    const custSnap = await t.get(custRef);
    if (!custSnap.exists) throw new Error('Customer profile not found');
    const custData = custSnap.data()!;

    const currentBalance = custData.loyaltyPoints || 0;
    // Section 69: Negative balance policy - balance cannot fall below 0
    const newBalance = Math.max(0, currentBalance + deduction);

    // Write transaction ledger entry (Section 61 & 68)
    t.set(txRef, {
      id: txRef.id,
      businessId,
      customerId,
      customerPhone,
      type: 'PENALTY',
      penaltyType,
      points: deduction,
      description: reason || penaltyRule.name || 'Verified penalty deduction',
      rideId: rideId || null,
      bikeId: bikeId || null,
      bikeCode: bikeCode || null,
      balanceBefore: currentBalance,
      balanceAfter: newBalance,
      createdBy: createdBy || 'attendant',
      createdAt: FieldValue.serverTimestamp(),
    });

    // Update customer record
    t.update(custRef, {
      loyaltyPoints: newBalance,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      success: true,
      pointsDeducted: deduction,
      newBalance,
    };
  });
}
