import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { calculateLoyaltyRedemption, pointsToKES, validateSplitAllocation } from '../../src/lib/loyaltyMeter.ts';
import { extractAllBookingReceiptRefs } from '../../src/lib/mpesa/receipt.ts';

describe('Proportional Loyalty Point Redemption Accuracy (Part 2)', () => {
  it('deducts exactly 4 pts (not 100 pts) for a KES 2 ride at default 0.5 KES/pt rate', () => {
    const res = calculateLoyaltyRedemption({
      availablePoints: 120,
      totalFare: 2,
      kesPerPoint: 0.5,
      redeemActive: true,
    });
    assert.equal(res.canRedeem, true);
    assert.equal(res.pointsToRedeem, 4);
    assert.equal(res.discountToApply, 2);
    assert.equal(res.cashRemaining, 0);
    assert.equal(res.isFullyCovered, true);
    assert.equal(res.kesPerPoint, 0.5);
  });

  it('respects custom org conversion rates (e.g. 0.1 KES/pt)', () => {
    const res = calculateLoyaltyRedemption({
      availablePoints: 100,
      totalFare: 2,
      kesPerPoint: 0.1,
      redeemActive: true,
    });
    assert.equal(res.canRedeem, true);
    assert.equal(res.pointsToRedeem, 20);
    assert.equal(res.discountToApply, 2);
    assert.equal(res.cashRemaining, 0);
    assert.equal(pointsToKES(100, 0.1), 10);
  });

  it('supports partial redemption when customer points cover less than full fare', () => {
    const res = calculateLoyaltyRedemption({
      availablePoints: 10,
      totalFare: 20,
      kesPerPoint: 0.5,
      redeemActive: true,
    });
    assert.equal(res.canRedeem, true);
    assert.equal(res.pointsToRedeem, 10);
    assert.equal(res.discountToApply, 5);
    assert.equal(res.cashRemaining, 15);
    assert.equal(res.isFullyCovered, false);
  });
});

describe('Split-Payment Allocation Math & Validation (Part 1)', () => {
  it('allows Wallet (partial KES 100) + Cash + Loyalty + M-Pesa split totaling exact due', () => {
    const res = validateSplitAllocation({
      outstandingKes: 200,
      walletKes: 100,
      loyaltyKes: 25,
      cashKes: 40,
      mpesaKes: 35,
      walletAvailableKes: 100,
      loyaltyAvailablePoints: 100,
      kesPerPoint: 0.5,
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.walletKes, 100);
      assert.equal(res.loyaltyAppliedKes, 25);
      assert.equal(res.loyaltyPointsUsed, 50);
      assert.equal(res.cashKes, 40);
      assert.equal(res.mpesaKes, 35);
      assert.equal(res.synchronousCashAndWalletKes, 140);
      assert.equal(res.totalAllocatedKes, 200);
      assert.equal(res.hasMultipleMethods, true);
    }
  });

  it('rejects wallet over-allocation, loyalty excess, fractional numbers, under-allocation, and over-allocation', () => {
    const overWallet = validateSplitAllocation({
      outstandingKes: 200,
      walletKes: 150,
      cashKes: 50,
      walletAvailableKes: 100,
    });
    assert.equal(overWallet.ok, false);
    if (!overWallet.ok) assert.equal(overWallet.code, 'INSUFFICIENT_WALLET_BALANCE');

    const overTotal = validateSplitAllocation({
      outstandingKes: 200,
      cashKes: 150,
      mpesaKes: 100,
    });
    assert.equal(overTotal.ok, false);
    if (!overTotal.ok) assert.equal(overTotal.code, 'OVER_ALLOCATED');

    const underTotal = validateSplitAllocation({
      outstandingKes: 200,
      walletKes: 100,
      walletAvailableKes: 100,
    });
    assert.equal(underTotal.ok, false);
    if (!underTotal.ok) assert.equal(underTotal.code, 'UNDER_ALLOCATED');

    const floatCash = validateSplitAllocation({
      outstandingKes: 50,
      cashKes: 50.5,
    });
    assert.equal(floatCash.ok, false);
    if (!floatCash.ok) assert.equal(floatCash.code, 'INVALID_ALLOCATION_AMOUNT');

    const overLoyalty = validateSplitAllocation({
      outstandingKes: 200,
      loyaltyKes: 60,
      cashKes: 140,
      loyaltyAvailablePoints: 100,
      kesPerPoint: 0.5,
    });
    assert.equal(overLoyalty.ok, false);
  });

  it('extracts ALL receipts across split Wallet + M-Pesa and Cash + M-Pesa contributions without hiding earlier receipts', () => {
    const res = extractAllBookingReceiptRefs({
      bookingCode: 'BK-5501',
      paymentStatus: 'PAID',
      paymentMethod: 'mixed',
      latestReceiptNumber: 'RCP-UNI-202612-000011',
      mpesaReceiptNumber: 'UA28K7XYZ1',
      paymentContributions: [
        {
          method: 'wallet',
          amount: 100,
          officialReceiptNumber: 'RCP-UNI-202612-000010',
          reference: 'RCP-UNI-202612-000010',
        },
        {
          method: 'mpesa',
          amount: 50,
          officialReceiptNumber: 'RCP-UNI-202612-000011',
          mpesaReceiptNumber: 'UA28K7XYZ1',
          reference: 'UA28K7XYZ1',
        },
      ],
    });
    assert.equal(res.hasMultiple, true);
    assert.equal(res.hasPendingMpesa, false);
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].kind, 'wallet');
    assert.equal(res.items[0].code, 'RCP-UNI-202612-000010');
    assert.equal(res.items[1].kind, 'mpesa');
    assert.equal(res.items[1].code, 'UA28K7XYZ1');
    assert.equal(res.items[1].secondaryOfficialCode, 'RCP-UNI-202612-000011');
  });

  it('retains existing synchronous split receipt alongside pending M-Pesa leg while code is syncing', () => {
    const res = extractAllBookingReceiptRefs({
      bookingCode: 'BK-5502',
      paymentStatus: 'PAID',
      paymentMethod: 'mixed',
      mpesaReceiptPending: true,
      mpesaCheckoutRequestId: 'ws_CO_999',
      paymentContributions: [
        {
          method: 'cash',
          amount: 80,
          officialReceiptNumber: 'RCP-UNI-202612-000020',
          reference: 'RCP-UNI-202612-000020',
        },
        {
          method: 'mpesa',
          amount: 120,
          officialReceiptNumber: 'RCP-UNI-202612-000021',
          mpesaReceiptNumber: null,
          reference: 'RCP-UNI-202612-000021',
        },
      ],
    });
    assert.equal(res.hasMultiple, true);
    assert.equal(res.hasPendingMpesa, true);
    assert.equal(res.items.some((i) => i.kind === 'cash' && i.code === 'RCP-UNI-202612-000020'), true);
    assert.equal(res.items.some((i) => i.kind === 'official' && i.code === 'RCP-UNI-202612-000021'), true);
    assert.equal(res.items.some((i) => i.kind === 'pending_mpesa'), true);
  });
});
