/**
 * Group Check-Out — shared constants & helpers (safe for both client and server).
 *
 * A group check-out registers ONE person (the group leader) who is solely liable for every bike
 * that leaves under the group. Group members are never verified individually, so the station
 * holds collateral and only releases it once every bike is back with the leader present.
 */

export const GROUP_RISK_VERSION = 1;
export const DEFAULT_GROUP_MAX_BIKES = 10;
export const HARD_MAX_GROUP_BIKES = 30;
export const DEFAULT_MIN_COLLATERAL_ITEMS = 1;

/** How long a "leader is present" confirmation stays valid for returning bikes (minutes). */
export const LEADER_PRESENT_WINDOW_MINUTES = 30;

export const GROUP_ID_TYPES = ['National ID', 'Passport', 'Student ID', 'Driving Licence', 'Other'] as const;

export const GROUP_RISK_STATEMENT =
  'Group members are NOT individually identified. Anyone can claim to be part of this group, so the leader is ' +
  'solely responsible and liable for every bike dispatched under it. Collateral stays at the station until ' +
  'ALL bikes are returned with the leader present and payment is settled.';

export interface GroupCheckoutConfig {
  maxBikes: number;
  minCollateralItems: number;
}

/** True when the Super-Admin has enabled Group Check-Out for this organization document. */
export function isGroupCheckoutEnabled(biz: any): boolean {
  return Boolean(biz?.groupCheckoutEnabled || biz?.settings?.modules?.groupCheckout);
}

/** Reads the owner-tunable limits, falling back to safe defaults. */
export function resolveGroupCheckoutConfig(biz: any): GroupCheckoutConfig {
  const raw = biz?.settings?.groupCheckout || {};
  const maxBikesRaw = Math.floor(Number(raw.maxBikes));
  const minItemsRaw = Math.floor(Number(raw.minCollateralItems));
  return {
    maxBikes: Number.isFinite(maxBikesRaw)
      ? Math.min(HARD_MAX_GROUP_BIKES, Math.max(2, maxBikesRaw))
      : DEFAULT_GROUP_MAX_BIKES,
    minCollateralItems: Number.isFinite(minItemsRaw)
      ? Math.min(5, Math.max(1, minItemsRaw))
      : DEFAULT_MIN_COLLATERAL_ITEMS,
  };
}

/** Advisory (never blocking) guideline: one extra collateral item per ~3 bikes. */
export function suggestedCollateralItems(bikeCount: number, minItems: number): number {
  return Math.max(minItems, Math.ceil(bikeCount / 3));
}
