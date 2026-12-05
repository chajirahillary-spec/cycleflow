import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeKenyanPhone,
  toCanonicalPhone,
  isSameCanonicalPhone,
} from '../../src/lib/phoneUtils.ts';

import {
  computeRidePoints,
  calculateLivePoints,
  calculateLoyaltyRedemption,
  DAILY_RIDE_POINTS,
  MAX_RIDE_POINTS,
} from '../../src/lib/loyaltyMeter.ts';

import {
  formatReceiptNumber,
  formatWalletReceiptNumber,
  isWalletReceiptRef,
  getEatYearMonth,
} from '../../src/lib/receipts/format.ts';

import {
  getBookingGrossFare,
  getBookingLoyaltyDiscount,
  getBookingNetCollectible,
  getBookingPaidCashAmount,
  getBookingOutstandingBalance,
  getPaymentNetCashCollected,
  isPosSaleDoubleCountedWithBookingDrinks,
  getCanonicalTier,
} from '../../src/lib/metrics/definitions.ts';

import { calculateFare } from '../../src/lib/pricing.ts';

describe('Canonical Phone Identity & Matching', () => {
  it('canonicalizes Kenyan formats to unified digitsOnly representation', () => {
    assert.equal(toCanonicalPhone('0724 776 462'), '254724776462');
    assert.equal(toCanonicalPhone('+254724776462'), '254724776462');
    assert.equal(toCanonicalPhone('254724776462'), '254724776462');
    assert.equal(toCanonicalPhone('724776462'), '254724776462');
    assert.equal(toCanonicalPhone('0112345678'), '254112345678');
  });

  it('matches equivalent phone strings and rejects distinct phones', () => {
    assert.equal(isSameCanonicalPhone('+254712345678', '0712 345 678'), true);
    assert.equal(isSameCanonicalPhone('712345678', '254712345678'), true);
    assert.equal(isSameCanonicalPhone('0712345678', '0712345679'), false);
    assert.equal(isSameCanonicalPhone('', '0712345678'), false);
    assert.equal(normalizeKenyanPhone('0712345678').local, '0712345678');
  });
});

describe('Pricing & Loyalty Formula Parity', () => {
  it('enforces CycleFlow fare rules cleanly', () => {
    const start = new Date('2026-11-26T09:00:00Z');
    const thirtyMins = new Date(start.getTime() + 30 * 60_000);
    const sixtyMins = new Date(start.getTime() + 60 * 60_000);
    const eightHours = new Date(start.getTime() + 480 * 60_000);

    assert.equal(calculateFare(start, thirtyMins, false).totalFare, 30);
    assert.equal(calculateFare(start, sixtyMins, false).totalFare, 50);
    assert.equal(calculateFare(start, eightHours, false).totalFare, 300);
    assert.equal(calculateFare(start, thirtyMins, true).totalFare, 300);
  });

  it('matches calculateLivePoints and computeRidePoints identically across durations', () => {
    for (const mins of [0, 3, 5, 15, 30, 45, 60, 90, 120, 240, 360, 500]) {
      const live = calculateLivePoints(mins, false, 10);
      const server = computeRidePoints({
        durationMinutes: mins,
        isDaily: false,
        hourlyRatePoints: 10,
      });
      assert.equal(live.pointsEarned, server, `Mismatch at ${mins} mins`);
    }

    assert.equal(calculateLivePoints(20, true).pointsEarned, DAILY_RIDE_POINTS);
    assert.equal(computeRidePoints({ durationMinutes: 20, isDaily: true }), DAILY_RIDE_POINTS);
    assert.equal(computeRidePoints({ durationMinutes: 4, isDaily: false }), 0);
    assert.equal(computeRidePoints({ durationMinutes: 500, isDaily: false }), MAX_RIDE_POINTS);
  });

  it('caps points on unpaid or zero-fare rides and prevents forgotten-return inflation', () => {
    assert.equal(computeRidePoints({ durationMinutes: 60, isDaily: false, amountPaid: 0 }), 0);
    assert.equal(computeRidePoints({ durationMinutes: 60, isDaily: false, amountPaid: 5 }), 0);
    // 1 hour paid (KES 50) returned 6 hours later -> capped at maxPaidMins (60 + 15 = 75 mins -> 13 pts)
    assert.equal(
      computeRidePoints({ durationMinutes: 360, isDaily: false, amountPaid: 50, hourlyRate: 50 }),
      13
    );
  });

  it('computes loyalty redemption strictly without double-crediting', () => {
    const res = calculateLoyaltyRedemption({
      availablePoints: 120,
      totalFare: 50,
      durationMinutes: 60,
      rentalType: 'hourly',
      hourlyRate: 50,
    });
    assert.equal(res.canRedeem, true);
    assert.equal(res.pointsToRedeem, 100);
    assert.equal(res.discountToApply, 50);
    assert.equal(res.cashRemaining, 0);
  });
});

describe('Canonical Receipt Numbering (`RCP-{PREFIX}-{YYYYMM}-{SEQ:06d}`)', () => {
  it('formats sequential receipts deterministically in EAT timezone', () => {
    assert.equal(formatReceiptNumber('sp', '202611', 1), 'RCP-SP-202611-000001');
    assert.equal(formatReceiptNumber(' cc-ke ', '2026-11', 428), 'RCP-CCKE-202611-000428');
    assert.equal(formatWalletReceiptNumber('sp', '202611', 1), 'WLT-SP-202611-000001');
    assert.equal(isWalletReceiptRef('WLT-SP-202611-000001'), true);
    assert.equal(isWalletReceiptRef('RCP-SP-202611-000001'), false);
    // 2026-11-30 22:00 UTC is 2026-12-01 01:00 EAT
    assert.equal(getEatYearMonth(new Date('2026-11-30T22:00:00Z')), '202612');
  });
});

describe('Canonical Financial Metric Definitions', () => {
  it('isolates verified paid cash from unpaid fares and loyalty discounts', () => {
    const unpaidCompleted = {
      bookingStatus: 'PAYMENT_PENDING',
      paymentStatus: 'PENDING',
      totalFare: 150,
      amountPaid: 0,
    };
    assert.equal(getBookingPaidCashAmount(unpaidCompleted), 0);
    assert.equal(getBookingOutstandingBalance(unpaidCompleted), 150);

    const mixedPaid = {
      bookingStatus: 'COMPLETED',
      paymentStatus: 'PAID',
      totalFare: 150,
      loyaltyDiscountAmount: 50,
      paidCashAmount: 100,
      amountPaid: 150, // legacy combined field
    };
    assert.equal(getBookingGrossFare(mixedPaid), 150);
    assert.equal(getBookingLoyaltyDiscount(mixedPaid), 50);
    assert.equal(getBookingNetCollectible(mixedPaid), 100);
    assert.equal(getBookingPaidCashAmount(mixedPaid), 100);
    assert.equal(getBookingOutstandingBalance(mixedPaid), 0);
  });

  it('computes net collected cash on payments including partial/full refunds', () => {
    assert.equal(getPaymentNetCashCollected({ status: 'COMPLETED', cashAmount: 200 }), 200);
    assert.equal(getPaymentNetCashCollected({ status: 'PARTIAL_REFUND', cashAmount: 200, refundedAmount: 50 }), 150);
    assert.equal(getPaymentNetCashCollected({ status: 'refunded', cashAmount: 200, refundedAmount: 200 }), 0);
    assert.equal(getPaymentNetCashCollected({ status: 'FAILED', amount: 200 }), 0);
  });

  it('flags booking-linked POS drink records to eliminate double counting', () => {
    assert.equal(
      isPosSaleDoubleCountedWithBookingDrinks({ saleType: 'drink', linkedBookingId: 'bk_1' }),
      true
    );
    assert.equal(
      isPosSaleDoubleCountedWithBookingDrinks({ saleType: 'spare_part', drinksIncludedInPosSale: false }),
      false
    );
  });

  it('uses unified point-based customer loyalty tiers', () => {
    assert.equal(getCanonicalTier(0), 'Bronze');
    assert.equal(getCanonicalTier(99), 'Bronze');
    assert.equal(getCanonicalTier(100), 'Silver');
    assert.equal(getCanonicalTier(250), 'Gold');
    assert.equal(getCanonicalTier(500), 'Platinum');
  });
});
