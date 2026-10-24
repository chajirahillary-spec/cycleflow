/**
 * Cycleflow Group Rides Utilities
 * Egerton / Njoro reference coordinates, Haversine formula, and loyalty points calculator.
 */

export const EGERTON_COORDINATES = {
  latitude: -0.3698,
  longitude: 35.9323,
  name: 'Egerton University Main Campus, Njoro',
};

/**
 * Calculates Great-Circle distance between two coordinates in kilometers using Haversine formula.
 */
export function calculateDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (lat1 === lat2 && lon1 === lon2) return 0;
  const R = 6371; // Earth's radius in kilometers
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const d = R * c;
  return Math.round(d * 10) / 10;
}

/**
 * Calculates loyalty points for completing a group ride.
 * Base reward: 10 points
 * Distance bonus:
 *   < 15 km: +2 pts
 *   15 - 30 km: +5 pts
 *   > 30 km: +8 pts
 * Organizer bonus: +5 pts
 */
export function calculateGroupRidePoints(
  distanceKm: number,
  isOrganizer: boolean = false
): {
  basePoints: number;
  distanceBonus: number;
  organizerBonus: number;
  totalPoints: number;
} {
  const basePoints = 10;
  let distanceBonus = 2;
  if (distanceKm > 30) {
    distanceBonus = 8;
  } else if (distanceKm >= 15) {
    distanceBonus = 5;
  }
  const organizerBonus = isOrganizer ? 5 : 0;
  const totalPoints = basePoints + distanceBonus + organizerBonus;

  return {
    basePoints,
    distanceBonus,
    organizerBonus,
    totalPoints,
  };
}
