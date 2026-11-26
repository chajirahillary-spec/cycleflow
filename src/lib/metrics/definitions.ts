/**
 * Shared Canonical Operational & Financial Metric Definitions.
 *
 * Pure helpers used consistently across Customer Portal, Staff Dashboard,
 * Customer Directory, Analytics, Reports, Loyalty Financials, and Reconciliation.
 */

export function getBookingGrossFare(b: Record<string, any>): number {
  return Number(b.grossFare ?? b.totalFare ?? b.amountExpected ?? 0) || 0;
}

export function getBookingLoyaltyDiscount(b: Record<string, any>): number {
  return Math.max(0, Number(b.loyaltyDiscountAmount) || 0);
}

export function getBookingNetCollectible(b: Record<string, any>): number {
  return Math.max(0, Number((getBookingGrossFare(b) - getBookingLoyaltyDiscount(b)).toFixed(2)));
}

/**
 * Verified monetary cash/M-Pesa/card paid toward a booking.
 * Never counts loyalty point discounts or unpaid booking fares.
 */
export function getBookingPaidCashAmount(b: Record<string, any>): number {
  if (b.paidCashAmount !== undefined && b.paidCashAmount !== null) {
    return Math.max(0, Number(b.paidCashAmount) || 0);
  }
  if (b.cashAmountPaid !== undefined && b.cashAmountPaid !== null) {
    return Math.max(0, Number(b.cashAmountPaid) || 0);
  }
  if (b.paymentStatus === 'PAID') {
    const legacyPaid = b.amountPaid !== undefined && b.amountPaid !== null ? Number(b.amountPaid) : getBookingGrossFare(b);
    return Math.max(0, Number((legacyPaid - getBookingLoyaltyDiscount(b)).toFixed(2)));
  }
  if (Number(b.amountPaid) > 0) {
    return Math.max(0, Number(((Number(b.amountPaid) || 0) - getBookingLoyaltyDiscount(b)).toFixed(2)));
  }
  return 0;
}

/**
 * Unpaid receivable owed on a booking. Returns 0 for CANCELLED (free swap) or EXPIRED.
 */
export function getBookingOutstandingBalance(b: Record<string, any>): number {
  const status = String(b.bookingStatus || '').toUpperCase();
  if (status === 'EXPIRED') return 0;
  if (status === 'CANCELLED' && b.cancellationType !== 'partial_swap') return 0;
  if (b.paymentStatus === 'PAID' || b.paymentStatus === 'REFUNDED') return 0;

  const net = getBookingNetCollectible(b);
  const cashPaid = getBookingPaidCashAmount(b);
  return Math.max(0, Number((net - cashPaid).toFixed(2)));
}

export function isBookingVerifiedPaid(b: Record<string, any>): boolean {
  return b.paymentStatus === 'PAID';
}

export function getPaymentNetCashCollected(p: Record<string, any>): number {
  const status = String(p.status || '').toUpperCase();
  if (status === 'FAILED' || status === 'PENDING' || status === 'REFUNDED') return 0;
  const gross = Number(p.cashAmount ?? p.amount ?? 0) || 0;
  const refunded = Number(p.refundedAmount) || 0;
  return Math.max(0, Number((gross - refunded).toFixed(2)));
}

export function isPosSaleDoubleCountedWithBookingDrinks(sale: Record<string, any>): boolean {
  if (!sale) return false;
  if (sale.drinksIncludedInPosSale === true) return true;
  if (sale.linkedBookingId && sale.saleType === 'drink') return true;
  return false;
}

export type LoyaltyTierName = 'Bronze' | 'Silver' | 'Gold' | 'Platinum';

export function getCanonicalTier(lifetimePoints: number): LoyaltyTierName {
  const pts = Math.max(0, Number(lifetimePoints) || 0);
  if (pts >= 500) return 'Platinum';
  if (pts >= 250) return 'Gold';
  if (pts >= 100) return 'Silver';
  return 'Bronze';
}
