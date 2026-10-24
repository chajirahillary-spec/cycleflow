import { adminDb } from '@/lib/firebase/admin';
import { Bike, BikeStatus } from '@/lib/types';
import { FeaturedFleetConfig, BikeSpecField } from './types';
import { getKenyaDateString } from '@/lib/kenyaTime';

export interface RankedBikeItem {
  id: string;
  bikeCode: string;
  name: string;
  category: string;
  type: string;
  brand: string | null;
  color: string;
  imageUrl: string;
  hourlyRate: number;
  dailyRate: number;
  location: string;
  condition: string;
  status: BikeStatus;
  availability: 'AVAILABLE' | 'RESERVED' | 'RENTED' | 'MAINTENANCE';
  totalRentals: number;
  recentCompletedRentals: number;
  ratingAverage: number;
  reviewCount: number;
  dampedRating: number;
  performanceScore: number;
  rankingExplanation: string;
  isPopular: boolean;
  popularityBadge?: string;
  specifications: {
    gears?: string | null;
    suspension?: string | null;
    wheelSize?: string | null;
    frameMaterial?: string | null;
    brakeType?: string | null;
  };
}

export interface FeaturedFleetResult {
  config: FeaturedFleetConfig;
  bikes: RankedBikeItem[];
  ineligibleWarnings: string[];
  totalEligibleCount: number;
  selectionStrategy: 'automatic' | 'manual' | 'hybrid';
  generatedAt: string;
}

// In-memory cache for high-traffic homepage rendering
interface CacheEntry {
  data: FeaturedFleetResult;
  timestamp: number;
}
const fleetCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Flush cache for an organization or entirely
 */
export function invalidateFeaturedFleetCache(orgId?: string) {
  if (orgId) {
    for (const key of fleetCache.keys()) {
      if (key.startsWith(`${orgId}:`)) {
        fleetCache.delete(key);
      }
    }
  } else {
    fleetCache.clear();
  }
}

/**
 * Fetches eligible bikes for an organization from the authoritative Firestore fleet.
 * Eligibility rules:
 * 1. Must belong to the organization (businessId == orgId).
 * 2. Exclude permanently retired bikes (status == 'RETIRED').
 * 3. Exclude operational downtime bikes (status in ['MAINTENANCE', 'DAMAGED', 'LOST']).
 * 4. Must possess a valid image URL.
 */
export async function fetchEligibleBikes(orgId: string): Promise<Bike[]> {
  if (!adminDb) return [];

  // Query bikes for this business
  const bikesSnap = await adminDb
    .collection('bikes')
    .where('businessId', '==', orgId)
    .get();

  if (bikesSnap.empty) return [];

  const eligible: Bike[] = [];
  for (const doc of bikesSnap.docs) {
    const data = doc.data() as Bike;
    const bike: Bike = {
      ...data,
      id: doc.id,
    };

    // Filter out ineligible statuses
    if (['RETIRED', 'MAINTENANCE', 'DAMAGED', 'LOST'].includes(bike.status)) {
      continue;
    }

    // Require valid image
    if (!bike.imageUrl || !bike.imageUrl.trim()) {
      continue;
    }

    eligible.push(bike);
  }

  return eligible;
}

/**
 * Retrieves recent completed rentals within a defined recency window (default: 30 days).
 * Critical integrity constraints:
 * - Distinguishes COMPLETED rentals from active, pending, confirmed, scheduled, cancelled, or expired bookings.
 * - Does not count booking requests or cancellations.
 */
export async function fetchRecentCompletedRentals(
  orgId: string,
  daysWindow: number = 30
): Promise<Map<string, number>> {
  const rentalCounts = new Map<string, number>();
  if (!adminDb) return rentalCounts;

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - daysWindow);

  try {
    const completedSnap = await adminDb
      .collection('bookings')
      .where('businessId', '==', orgId)
      .where('bookingStatus', '==', 'COMPLETED')
      .get();

    for (const doc of completedSnap.docs) {
      const b = doc.data();
      if (!b.bikeId) continue;

      // Check recency timestamp
      const timestamp = b.actualReturnAt || b.actualStartAt || b.createdAt;
      if (!timestamp) continue;

      const dateObj = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
      if (dateObj >= cutoffDate) {
        const current = rentalCounts.get(b.bikeId) || 0;
        rentalCounts.set(b.bikeId, current + 1);
      }
    }
  } catch (err) {
    console.error('[FeaturedFleetService] Failed to fetch recent completed bookings:', err);
  }

  return rentalCounts;
}

/**
 * Ranks eligible bikes using transparent, verifiable performance signals:
 * 1. Recent completed rentals in recency window (weighted 3.0x for trending popularity).
 * 2. Lifetime completed rentals (weighted 1.0x for proven reliability).
 * 3. Confidence-adjusted Bayesian rating:
 *    R_adj = ((R * v) + (R_prior * m)) / (v + m)
 *    where v = reviewCount, m = 3 (minimum review threshold), R_prior = 4.5.
 *    This prevents a 1-review 5.0-star bike from dominating a 45-review 4.9-star bike.
 * 4. Composite Performance Score:
 *    Score = (recentCompletedRentals * 3.0) + (lifetimeRentals * 1.0) + (dampedRating * 2.0).
 * 5. Tie-breaker: Highest totalRentals, then highest ratingAverage, then newest createdAt.
 */
export function rankBikes(
  bikes: Bike[],
  recentCounts: Map<string, number>,
  activeBookingStatusMap: Map<string, 'RENTED' | 'RESERVED'> = new Map()
): RankedBikeItem[] {
  const PRIOR_RATING = 4.5;
  const MIN_REVIEW_THRESHOLD = 3;

  const ranked: RankedBikeItem[] = bikes.map((bike) => {
    const lifetimeRentals = typeof bike.totalRentals === 'number' ? Math.max(0, bike.totalRentals) : 0;
    const recentRentals = recentCounts.get(bike.id) || 0;
    const reviewCount = typeof bike.reviewCount === 'number' ? Math.max(0, bike.reviewCount) : 0;
    const rawRating = typeof bike.ratingAverage === 'number' && bike.ratingAverage > 0 ? bike.ratingAverage : 4.5;

    // Damped Bayesian Rating
    const dampedRating =
      (rawRating * reviewCount + PRIOR_RATING * MIN_REVIEW_THRESHOLD) /
      (reviewCount + MIN_REVIEW_THRESHOLD);

    // Composite Performance Score
    const performanceScore = Number(
      (recentRentals * 3.0 + lifetimeRentals * 1.0 + dampedRating * 2.0).toFixed(2)
    );

    // Truthful availability determination (Popularity != Availability)
    let availability: 'AVAILABLE' | 'RESERVED' | 'RENTED' | 'MAINTENANCE' = 'AVAILABLE';
    const activeLock = activeBookingStatusMap.get(bike.id);

    if (activeLock === 'RENTED' || bike.status === 'RENTED') {
      availability = 'RENTED';
    } else if (activeLock === 'RESERVED' || bike.status === 'RESERVED' || bike.status === 'GROUP_RIDE_RESERVED') {
      availability = 'RESERVED';
    } else {
      availability = 'AVAILABLE';
    }

    // Popularity indicators backed by real data
    const isPopular = lifetimeRentals >= 5 || recentRentals >= 2;
    let popularityBadge: string | undefined;
    if (recentRentals >= 3) {
      popularityBadge = 'Trending Cruiser';
    } else if (lifetimeRentals >= 10 && rawRating >= 4.7) {
      popularityBadge = 'All-Time Favorite';
    } else if (isPopular) {
      popularityBadge = 'Community Choice';
    }

    const rankingExplanation =
      `Score ${performanceScore.toFixed(1)}: ${recentRentals} recent rentals (30d), ` +
      `${lifetimeRentals} lifetime rides, ${rawRating.toFixed(1)} rating (${reviewCount} reviews).`;

    return {
      id: bike.id,
      bikeCode: bike.bikeCode || 'CF-BIKE',
      name: bike.name,
      category: bike.category || 'Highland Cruiser',
      type: bike.type || 'Standard',
      brand: bike.brand || null,
      color: bike.color || '',
      imageUrl: bike.imageUrl,
      hourlyRate: bike.hourlyRate || 50,
      dailyRate: bike.dailyRate || 300,
      location: bike.location || 'Main Station',
      condition: bike.condition || 'Excellent',
      status: bike.status,
      availability,
      totalRentals: lifetimeRentals,
      recentCompletedRentals: recentRentals,
      ratingAverage: rawRating,
      reviewCount,
      dampedRating,
      performanceScore,
      rankingExplanation,
      isPopular,
      popularityBadge,
      specifications: {
        gears: bike.specifications?.gears || null,
        suspension: bike.specifications?.suspension || null,
        wheelSize: bike.specifications?.wheelSize || null,
        frameMaterial: bike.specifications?.frameMaterial || null,
        brakeType: bike.specifications?.brakeType || null,
      },
    };
  });

  // Sort by performanceScore desc, tie-break by totalRentals desc, ratingAverage desc
  ranked.sort((a, b) => {
    if (b.performanceScore !== a.performanceScore) {
      return b.performanceScore - a.performanceScore;
    }
    if (b.totalRentals !== a.totalRentals) {
      return b.totalRentals - a.totalRentals;
    }
    return b.ratingAverage - a.ratingAverage;
  });

  return ranked;
}

/**
 * Main service method to retrieve featured fleet for public website or CMS preview.
 */
export async function getFeaturedFleetBikes(
  orgId: string,
  customConfig?: Partial<FeaturedFleetConfig>,
  skipCache: boolean = false
): Promise<FeaturedFleetResult> {
  const configKey = `${orgId}:${JSON.stringify(customConfig || {})}`;

  // Check cache
  if (!skipCache) {
    const cached = fleetCache.get(configKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }
  }

  // Fallback default configuration
  const config: FeaturedFleetConfig = {
    enabled: true,
    heading: 'Top-Performing Campus & Trail Fleet',
    badge: 'Ranked by Real Cruiser Popularity',
    description:
      'Explore the most-rented, highest-rated cruisers across Kilimo Hall and Gate A stations. Verified by genuine rider mileage and community reviews.',
    selectionStrategy: 'automatic',
    displayCount: 3,
    manualBikeIds: [],
    visibleSpecs: ['gears', 'suspension', 'wheelSize', 'brakeType', 'rate', 'status'],
    cardCtaText: 'Rent This Bike',
    cardCtaTarget: 'details',
    layoutVariant: 'grid',
    imageAspectRatio: 'standard',
    ...customConfig,
  };

  const [eligibleBikes, recentCounts, activeBookingsSnap] = await Promise.all([
    fetchEligibleBikes(orgId),
    fetchRecentCompletedRentals(orgId, 30),
    adminDb
      ? adminDb
          .collection('bookings')
          .where('businessId', '==', orgId)
          .where('bookingStatus', 'in', ['ACTIVE', 'CONFIRMED', 'SCHEDULED', 'PENDING'])
          .get()
      : Promise.resolve({ docs: [] }),
  ]);

  // Build active lock map
  const activeBookingStatusMap = new Map<string, 'RENTED' | 'RESERVED'>();
  const todayDateStr = getKenyaDateString();

  for (const doc of (activeBookingsSnap as any).docs || []) {
    const b = doc.data();
    if (!b.bikeId) continue;
    if (b.bookingStatus === 'ACTIVE') {
      activeBookingStatusMap.set(b.bikeId, 'RENTED');
    } else if (['PENDING', 'CONFIRMED', 'SCHEDULED'].includes(b.bookingStatus)) {
      const scheduledDate = b.scheduledDate || (b.scheduledStartAt ? getKenyaDateString(b.scheduledStartAt.toDate()) : null);
      if (scheduledDate === todayDateStr) {
        if (activeBookingStatusMap.get(b.bikeId) !== 'RENTED') {
          activeBookingStatusMap.set(b.bikeId, 'RESERVED');
        }
      }
    }
  }

  // Rank all eligible bikes
  const allRanked = rankBikes(eligibleBikes, recentCounts, activeBookingStatusMap);
  const eligibleMap = new Map<string, RankedBikeItem>(allRanked.map((b) => [b.id, b]));

  let selectedBikes: RankedBikeItem[] = [];
  const ineligibleWarnings: string[] = [];

  const maxDisplay = Math.max(1, Math.min(config.displayCount || 3, 12));

  if (config.selectionStrategy === 'manual') {
    // Strictly manual curation in ordered sequence
    for (const bikeId of config.manualBikeIds || []) {
      const bike = eligibleMap.get(bikeId);
      if (bike) {
        selectedBikes.push(bike);
      } else {
        ineligibleWarnings.push(
          `A manually curated bike (ID: ${bikeId}) is no longer eligible (in maintenance, retired, or archived) and has been excluded.`
        );
      }
      if (selectedBikes.length >= maxDisplay) break;
    }
  } else if (config.selectionStrategy === 'hybrid') {
    // Manual first, fill remainder with automatic top performers
    const seenIds = new Set<string>();
    for (const bikeId of config.manualBikeIds || []) {
      const bike = eligibleMap.get(bikeId);
      if (bike) {
        selectedBikes.push(bike);
        seenIds.add(bike.id);
      } else {
        ineligibleWarnings.push(
          `A curated bike (ID: ${bikeId}) is currently unavailable and was excluded from hybrid display.`
        );
      }
      if (selectedBikes.length >= maxDisplay) break;
    }

    // Fill remaining slots
    if (selectedBikes.length < maxDisplay) {
      for (const autoBike of allRanked) {
        if (!seenIds.has(autoBike.id)) {
          selectedBikes.push(autoBike);
          seenIds.add(autoBike.id);
          if (selectedBikes.length >= maxDisplay) break;
        }
      }
    }
  } else {
    // Automatic selection
    selectedBikes = allRanked.slice(0, maxDisplay);
  }

  const result: FeaturedFleetResult = {
    config,
    bikes: selectedBikes,
    ineligibleWarnings,
    totalEligibleCount: allRanked.length,
    selectionStrategy: config.selectionStrategy,
    generatedAt: new Date().toISOString(),
  };

  // Cache result
  fleetCache.set(configKey, {
    data: result,
    timestamp: Date.now(),
  });

  return result;
}
