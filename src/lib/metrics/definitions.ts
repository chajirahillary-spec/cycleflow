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

/**
 * Normalizes maintenance ticket costs across manual maintenance logs (`totalCost`)
 * and return-created tickets (`cost`).
 */
export function getMaintenanceTicketCost(m: Record<string, any>): number {
  const raw = m.totalCost ?? m.cost ?? ((Number(m.laborCost) || 0) + (Number(m.partsCost) || 0));
  return Math.max(0, Number(raw) || 0);
}

/**
 * Normalizes reported timestamp across manual (`dateReported`) and auto-created (`reportedAt`) tickets.
 */
export function getMaintenanceTicketDate(m: Record<string, any>): Date | null {
  const raw = m.dateReported ?? m.reportedAt ?? m.createdAt;
  if (!raw) return null;
  if (typeof raw?.toDate === 'function') return raw.toDate();
  if (typeof raw?.seconds === 'number') return new Date(raw.seconds * 1000);
  const parsed = new Date(raw);
  return isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Checks whether a returned booking qualifies as a clean bike return (no damage or loss).
 */
export function isBookingCleanReturn(b: Record<string, any>): boolean {
  const status = String(b.bookingStatus || '').toUpperCase();
  if (status !== 'COMPLETED' && status !== 'PAYMENT_PENDING') return false;
  const rcs = String(b.returnConditionStatus || '').toUpperCase();
  if (rcs === 'DAMAGED' || rcs === 'MISSING') return false;
  if (b.requiresMaintenance === true && rcs === 'INSPECTION') return false;
  const cond = String(b.returnCondition || '').toLowerCase();
  if (cond.includes('damage') || cond.includes('broken')) return false;
  return true;
}
