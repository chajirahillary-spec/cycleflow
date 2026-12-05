/**
 * CycleFlow Tiered Rental Fare Calculator
 *
 * Pricing model (Bookings module only):
 *   - Daily rental         → KES 300 flat (any duration)
 *   - Full hours rewarded  → 1hr (60m)  = KES 50
 *                            2hrs (120m) = KES 100
 *                            3hrs (180m) = KES 150
 *                            4hrs (240m) = KES 200
 *                            5hrs (300m) = KES 250
 *                            6hrs (360m) = KES 300
 *   - Non-full hours       → KES 1 per minute:
 *                            20 min  = KES 20
 *                            40 min  = KES 40
 *                            70 min  = KES 70
 *                            80 min  = KES 80
 *                            100 min = KES 100
 *                            140 min = KES 140
 *                            (capped at KES 300 daily rate maximum)
 */
export function calculateFare(
  start: Date,
  end: Date,
  isDaily: boolean = false,
  _hourlyRate?: number        // retained for call-site compatibility; not used
) {
  const diffMs = Math.max(0, end.getTime() - start.getTime());
  const durationMinutes = diffMs / 60000;

  // Daily bookings: KES 300 flat regardless of actual duration
  if (isDaily) {
    return {
      durationMinutes: Number(durationMinutes.toFixed(2)),
      billableHours: Number((durationMinutes / 60).toFixed(4)),
      totalFare: 300,
      rentalType: 'daily' as const,
      pricingTier: 'Daily flat rate (KES 300)',
    };
  }

  if (diffMs <= 0) {
    return {
      durationMinutes: 0,
      billableHours: 0,
      totalFare: 0,
      rentalType: 'hourly' as const,
      pricingTier: 'No duration',
    };
  }

  // Enforce full-minute billing (no charge for incomplete partial minutes)
  const mins = Math.floor(durationMinutes);
  if (mins <= 0) {
    return {
      durationMinutes: Number(durationMinutes.toFixed(2)),
      billableHours: 0,
      totalFare: 0,
      rentalType: 'hourly' as const,
      pricingTier: 'Under 1 full minute (KES 0)',
    };
  }

  let totalFare: number;
  let pricingTier: string;

  // Full hours are rewarded with flat discounted rate: 1hr=50, 2hr=100, 3hr=150, 4hr=200, 5hr=250, 6hr=300
  if (mins > 0 && mins % 60 === 0) {
    const hours = mins / 60;
    totalFare = Math.min(300, hours * 50);
    pricingTier = `Full ${hours}hr reward (KES ${totalFare})`;
  } else {
    // Non-full hours: KES 1 per minute (capped at 300 max)
    totalFare = Math.min(300, mins);
    pricingTier = `Per-minute (${mins} min = KES ${totalFare})`;
  }

  return {
    durationMinutes: Number(durationMinutes.toFixed(2)),
    billableHours: Number((mins / 60).toFixed(4)),
    totalFare,
    rentalType: 'hourly' as const,
    pricingTier,
  };
}

/**
 * Lightweight client-side helper — same formula, no Date objects.
 * Used in the Return modal live estimate banner.
 */
export function calculateFareFromMinutes(
  durationMinutes: number,
  isDaily: boolean = false
): { totalFare: number; pricingTier: string } {
  if (isDaily) return { totalFare: 300, pricingTier: 'Daily flat rate (KES 300)' };
  if (durationMinutes <= 0) return { totalFare: 0, pricingTier: 'No duration' };

  const mins = Math.floor(durationMinutes);
  if (mins <= 0) return { totalFare: 0, pricingTier: 'Under 1 full minute' };
  if (mins > 0 && mins % 60 === 0) {
    const hours = mins / 60;
    const fare = Math.min(300, hours * 50);
    return { totalFare: fare, pricingTier: `Full ${hours}hr reward — KES ${fare}` };
  } else {
    const fare = Math.min(300, mins);
    return { totalFare: fare, pricingTier: `${mins} mins = KES ${fare}` };
  }
}
