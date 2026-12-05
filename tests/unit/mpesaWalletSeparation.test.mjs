import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  assertClientDidNotInjectCheckoutTarget,
  assertClientDidNotInjectWalletTarget,
  classifyBookingMpesaPurpose,
  resolveMpesaTransactionPurpose,
  validateWalletDepositBinding,
} from '../../src/lib/mpesa/paymentSeparationPure.ts';

import {
  buildPostingReference,
  buildReceiptClaimId,
  parseKesToMinor,
} from '../../src/lib/wallet/money.ts';

/**
 * In-memory simulator modeling Cycleflow's server-side STK initiation and callback router
 * (applyStkResult + handleWalletDepositStkOutcome + postVerifiedDepositToLedger)
 * using the exact production purpose-resolution & binding guards.
 */
function createPaymentIsolationHarness() {
  const wallets = new Map(); // walletId -> { balanceMinor }
  const bookings = new Map(); // bookingId -> { businessId, status, bookingStatus, totalFare, paymentStatus, amountPaid, receiptNumber }
  const deposits = new Map(); // depositId -> deposit record
  const mpesaTransactions = new Map(); // checkoutRequestId -> tx record
  const receiptClaims = new Map(); // receiptClaimId -> { checkoutRequestId, purpose, targetId }
  const walletLedger = []; // immutable ledger entries
  const orphanLogs = []; // unmatched / blocked logs
  const exceptions = []; // walletExceptions

  function ensureWallet(walletId, initialBalanceKes = 0) {
    if (!wallets.has(walletId)) {
      wallets.set(walletId, { balanceMinor: parseKesToMinor(initialBalanceKes || 1) - (initialBalanceKes === 0 ? 100 : 0) });
    }
    return wallets.get(walletId);
  }

  function setWalletBalance(walletId, kes) {
    wallets.set(walletId, { balanceMinor: Math.round(kes * 100) });
  }

  function getWalletBalanceKes(walletId) {
    return (wallets.get(walletId)?.balanceMinor ?? 0) / 100;
  }

  function seedBooking({ bookingId, businessId, bookingStatus, totalFare, customerId }) {
    bookings.set(bookingId, {
      bookingId,
      businessId,
      bookingStatus,
      totalFare,
      customerId,
      paymentStatus: 'PENDING',
      amountPaid: 0,
      receiptNumber: null,
    });
  }

  function initiateBookingOrRentalStk({ checkoutRequestId, merchantRequestId, businessId, bookingId, phone, shortCode = '174379', partyB = '174379' }) {
    const b = bookings.get(bookingId);
    if (!b || b.businessId !== businessId) throw new Error('Booking not found');
    const paymentPurpose = classifyBookingMpesaPurpose(b.bookingStatus);
    mpesaTransactions.set(checkoutRequestId, {
      id: checkoutRequestId,
      checkoutRequestId,
      merchantRequestId,
      businessId,
      paymentPurpose,
      targetType: 'booking',
      bookingId,
      customerId: b.customerId,
      phone,
      amount: b.totalFare,
      shortCode,
      partyB,
      status: 'PENDING',
      mpesaReceiptNumber: null,
    });
    return paymentPurpose;
  }

  function initiateWalletDepositStk({
    depositId,
    checkoutRequestId,
    merchantRequestId,
    businessId,
    walletId,
    customerId,
    phone,
    amountKes,
    shortCode = '174379',
    partyB = '174379',
    configVersion = 'v1',
  }) {
    const amountMinor = parseKesToMinor(amountKes);
    const dep = {
      depositId,
      paymentPurpose: 'WALLET_DEPOSIT',
      businessId,
      walletId,
      customerId,
      phoneNumber: phone,
      amountMinor,
      merchantConfigurationVersion: configVersion,
      merchantConfigSnapshot: { shortCode, partyB },
      checkoutRequestId,
      merchantRequestId,
      mpesaReceiptNumber: null,
      paymentStatus: 'PENDING',
      verificationStatus: 'UNVERIFIED',
      postingStatus: 'NOT_POSTED',
    };
    deposits.set(depositId, dep);
    mpesaTransactions.set(checkoutRequestId, {
      id: checkoutRequestId,
      checkoutRequestId,
      merchantRequestId,
      businessId,
      paymentPurpose: 'WALLET_DEPOSIT',
      targetType: 'wallet_deposit',
      walletDepositId: depositId,
      walletId,
      customerId,
      phone,
      amount: amountKes,
      amountMinor,
      shortCode,
      partyB,
      merchantConfigurationVersion: configVersion,
      status: 'PENDING',
      mpesaReceiptNumber: null,
    });
  }

  function handleCallback({
    checkoutRequestId,
    merchantRequestId,
    resultCode,
    receiptNumber,
    paidAmountKes,
    paidPhone,
  }) {
    const tx = mpesaTransactions.get(checkoutRequestId);
    if (!tx) {
      orphanLogs.push({
        kind: 'orphan',
        purpose: 'UNMATCHED_ORPHAN',
        creditedToWallet: false,
        checkoutRequestId,
        merchantRequestId,
        resultCode,
        receiptNumber,
        paidAmountKes,
        paidPhone,
      });
      return 'not_found';
    }

    const resolved = resolveMpesaTransactionPurpose(tx);
    if (!resolved.ok) {
      orphanLogs.push({
        kind: 'ambiguous_purpose',
        creditedToWallet: false,
        checkoutRequestId,
        code: resolved.code,
        reason: resolved.reason,
      });
      return 'failed_recorded';
    }

    // Strict purpose branch separation
    if (resolved.purpose === 'WALLET_DEPOSIT') {
      if (tx.status === 'SUCCESS' && deposits.get(tx.walletDepositId)?.postingStatus === 'POSTED') {
        return 'already_final';
      }
      if (resultCode !== 0) {
        tx.status = 'FAILED';
        deposits.get(tx.walletDepositId).paymentStatus = 'FAILED';
        return 'failed_recorded';
      }

      const dep = deposits.get(tx.walletDepositId);
      const paidMinor = paidAmountKes !== undefined && paidAmountKes !== null ? Math.round(paidAmountKes * 100) : null;
      const binding = validateWalletDepositBinding({
        checkoutRequestId,
        incomingMerchantRequestId: merchantRequestId,
        tx,
        deposit: dep,
        paidAmountMinor: paidMinor,
      });
      if (!binding.ok) {
        dep.verificationStatus = 'MISMATCH';
        dep.postingStatus = 'EXCEPTION';
        exceptions.push({
          category: binding.category,
          depositId: dep.depositId,
          checkoutRequestId,
          reason: binding.reason,
        });
        return 'duplicate_payment';
      }

      // Cross-purpose receipt uniqueness check across mpesaTransactions + walletReceiptClaims
      for (const [otherCheckout, otherTx] of mpesaTransactions.entries()) {
        if (otherCheckout !== checkoutRequestId && otherTx.mpesaReceiptNumber === receiptNumber) {
          dep.verificationStatus = 'DUPLICATE_RECEIPT';
          dep.postingStatus = 'EXCEPTION';
          exceptions.push({
            category: 'CROSS_PURPOSE_RECEIPT_REUSE',
            depositId: dep.depositId,
            checkoutRequestId,
            receiptNumber,
          });
          return 'duplicate_payment';
        }
      }

      const claimId = buildReceiptClaimId(dep.merchantConfigSnapshot.shortCode, receiptNumber);
      if (receiptClaims.has(claimId) && receiptClaims.get(claimId).depositId !== dep.depositId) {
        dep.verificationStatus = 'DUPLICATE_RECEIPT';
        dep.postingStatus = 'EXCEPTION';
        exceptions.push({ category: 'DUPLICATE_MPESA_RECEIPT', depositId: dep.depositId, receiptNumber });
        return 'duplicate_payment';
      }

      receiptClaims.set(claimId, { depositId: dep.depositId, checkoutRequestId, purpose: 'WALLET_DEPOSIT' });
      tx.status = 'SUCCESS';
      tx.mpesaReceiptNumber = receiptNumber;
      dep.paymentStatus = 'SUCCEEDED';
      dep.verificationStatus = 'VERIFIED';
      dep.postingStatus = 'POSTED';
      dep.mpesaReceiptNumber = receiptNumber;

      const cur = wallets.get(dep.walletId)?.balanceMinor ?? 0;
      const next = cur + dep.amountMinor;
      wallets.set(dep.walletId, { balanceMinor: next });
      walletLedger.push({
        postingReference: buildPostingReference('deposit', dep.depositId),
        walletId: dep.walletId,
        type: 'DEPOSIT_CREDIT',
        amountMinor: dep.amountMinor,
      });
      return 'paid';
    }

    // Non-wallet path (BOOKING_PAYMENT | RENTAL_PAYMENT | GROUP_RIDE_PAYMENT | POS_PAYMENT)
    if (tx.paymentPurpose === 'WALLET_DEPOSIT' || tx.targetType === 'wallet_deposit' || tx.walletDepositId) {
      throw new Error('INVARIANT_BREACH: Wallet tx reached booking branch');
    }
    if (tx.status === 'SUCCESS') {
      return 'already_final';
    }
    if (merchantRequestId && tx.merchantRequestId && merchantRequestId !== tx.merchantRequestId) {
      tx.needsReview = true;
      tx.reviewReason = 'MerchantRequestID mismatch';
      return 'duplicate_payment';
    }
    for (const [otherCheckout, otherTx] of mpesaTransactions.entries()) {
      if (otherCheckout !== checkoutRequestId && otherTx.mpesaReceiptNumber === receiptNumber) {
        tx.needsReview = true;
        tx.reviewReason = 'Receipt reuse conflict';
        return 'duplicate_payment';
      }
    }
    if (resultCode !== 0) {
      tx.status = 'FAILED';
      return 'failed_recorded';
    }

    const paid = Number(paidAmountKes ?? tx.amount);
    if (paid < tx.amount) {
      tx.needsReview = true;
    }

    const booking = bookings.get(tx.bookingId);
    if (!booking || booking.paymentStatus === 'PAID') {
      tx.status = 'SUCCESS';
      tx.needsReview = true;
      return 'duplicate_payment';
    }

    tx.status = 'SUCCESS';
    tx.mpesaReceiptNumber = receiptNumber;
    booking.amountPaid = paid;
    if (booking.amountPaid >= booking.totalFare) {
      booking.paymentStatus = 'PAID';
    }
    booking.receiptNumber = receiptNumber;
    return 'paid';
  }

  return {
    setWalletBalance,
    getWalletBalanceKes,
    seedBooking,
    initiateBookingOrRentalStk,
    initiateWalletDepositStk,
    handleCallback,
    bookings,
    deposits,
    mpesaTransactions,
    walletLedger,
    orphanLogs,
    exceptions,
  };
}

describe('Strict M-Pesa Payment Purpose Separation (Requirements A–G)', () => {
  it('enforces explicit server-side purpose classification and rejects client purpose injection', () => {
    assert.equal(classifyBookingMpesaPurpose('CONFIRMED'), 'BOOKING_PAYMENT');
    assert.equal(classifyBookingMpesaPurpose('PENDING'), 'BOOKING_PAYMENT');
    assert.equal(classifyBookingMpesaPurpose('ACTIVE'), 'RENTAL_PAYMENT');
    assert.equal(classifyBookingMpesaPurpose('PAYMENT_PENDING'), 'RENTAL_PAYMENT');

    assert.ok(assertClientDidNotInjectWalletTarget({ bookingId: 'b1', paymentPurpose: 'WALLET_DEPOSIT' }));
    assert.ok(assertClientDidNotInjectWalletTarget({ bookingId: 'b1', walletDepositId: 'dep_1' }));
    assert.equal(assertClientDidNotInjectWalletTarget({ bookingId: 'b1', phone: '0712345678' }), null);

    assert.ok(assertClientDidNotInjectCheckoutTarget({ amountKes: 500, bookingId: 'b1' }));
    assert.equal(assertClientDidNotInjectCheckoutTarget({ amountKes: 500, phone: '0712345678' }), null);

    // Ambiguous / cross-linked records MUST fail resolution
    const crossLinked = resolveMpesaTransactionPurpose({
      paymentPurpose: 'WALLET_DEPOSIT',
      targetType: 'wallet_deposit',
      walletDepositId: 'dep_1',
      walletId: 'cust_1',
      customerId: 'cust_1',
      businessId: 'biz_1',
      bookingId: 'book_1', // illegal cross-link!
    });
    assert.equal(crossLinked.ok, false);
    assert.equal(crossLinked.code, 'AMBIGUOUS_PURPOSE');

    const incompleteWallet = resolveMpesaTransactionPurpose({
      targetType: 'wallet_deposit',
      businessId: 'biz_1',
    });
    assert.equal(incompleteWallet.ok, false);
    assert.equal(incompleteWallet.code, 'INVALID_WALLET_TARGET');
  });

  it('Scenario F1 & F2: Normal M-Pesa booking payment settles booking WITHOUT altering zero or funded wallet', () => {
    const h = createPaymentIsolationHarness();
    h.seedBooking({
      bookingId: 'bk_500',
      businessId: 'egerton',
      bookingStatus: 'CONFIRMED',
      totalFare: 500,
      customerId: 'cust_alice',
    });
    h.setWalletBalance('cust_alice', 1000);

    const purpose = h.initiateBookingOrRentalStk({
      checkoutRequestId: 'ws_CO_BK_500',
      merchantRequestId: 'MR_BK_500',
      businessId: 'egerton',
      bookingId: 'bk_500',
      phone: '254712345678',
    });
    assert.equal(purpose, 'BOOKING_PAYMENT');

    const out = h.handleCallback({
      checkoutRequestId: 'ws_CO_BK_500',
      merchantRequestId: 'MR_BK_500',
      resultCode: 0,
      receiptNumber: 'UBC1234567',
      paidAmountKes: 500,
      paidPhone: '254712345678',
    });

    assert.equal(out, 'paid');
    assert.equal(h.bookings.get('bk_500').paymentStatus, 'PAID');
    assert.equal(h.getWalletBalanceKes('cust_alice'), 1000); // Unchanged!
    assert.equal(h.walletLedger.length, 0);
  });

  it('Scenario F3: Explicit WALLET_DEPOSIT credits wallet by exact verified amount', () => {
    const h = createPaymentIsolationHarness();
    h.setWalletBalance('cust_bob', 250);

    h.initiateWalletDepositStk({
      depositId: 'dep_500',
      checkoutRequestId: 'ws_CO_DEP_500',
      merchantRequestId: 'MR_DEP_500',
      businessId: 'egerton',
      walletId: 'cust_bob',
      customerId: 'cust_bob',
      phone: '254722111222',
      amountKes: 500,
    });

    const out = h.handleCallback({
      checkoutRequestId: 'ws_CO_DEP_500',
      merchantRequestId: 'MR_DEP_500',
      resultCode: 0,
      receiptNumber: 'UWD9876543',
      paidAmountKes: 500,
      paidPhone: '254722111222',
    });

    assert.equal(out, 'paid');
    assert.equal(h.getWalletBalanceKes('cust_bob'), 750);
    assert.equal(h.deposits.get('dep_500').postingStatus, 'POSTED');
    assert.equal(h.walletLedger.length, 1);
  });

  it('Scenario F4: Ordinary rental payment (PAYMENT_PENDING / ACTIVE) settles rental without generating wallet credit', () => {
    const h = createPaymentIsolationHarness();
    h.seedBooking({
      bookingId: 'rnt_350',
      businessId: 'egerton',
      bookingStatus: 'PAYMENT_PENDING',
      totalFare: 350,
      customerId: 'cust_alice',
    });
    h.setWalletBalance('cust_alice', 0);

    const purpose = h.initiateBookingOrRentalStk({
      checkoutRequestId: 'ws_CO_RNT_350',
      merchantRequestId: 'MR_RNT_350',
      businessId: 'egerton',
      bookingId: 'rnt_350',
      phone: '254712345678',
    });
    assert.equal(purpose, 'RENTAL_PAYMENT');

    const out = h.handleCallback({
      checkoutRequestId: 'ws_CO_RNT_350',
      merchantRequestId: 'MR_RNT_350',
      resultCode: 0,
      receiptNumber: 'URT5556667',
      paidAmountKes: 350,
      paidPhone: '254712345678',
    });

    assert.equal(out, 'paid');
    assert.equal(h.bookings.get('rnt_350').paymentStatus, 'PAID');
    assert.equal(h.getWalletBalanceKes('cust_alice'), 0);
    assert.equal(h.walletLedger.length, 0);
  });

  it('Scenario F5: Duplicate callbacks for booking, rental, or wallet deposit are idempotent', () => {
    const h = createPaymentIsolationHarness();
    h.setWalletBalance('cust_alice', 0);
    h.initiateWalletDepositStk({
      depositId: 'dep_dup',
      checkoutRequestId: 'ws_CO_DUP_1',
      merchantRequestId: 'MR_DUP_1',
      businessId: 'egerton',
      walletId: 'cust_alice',
      customerId: 'cust_alice',
      phone: '254712345678',
      amountKes: 500,
    });

    assert.equal(
      h.handleCallback({
        checkoutRequestId: 'ws_CO_DUP_1',
        merchantRequestId: 'MR_DUP_1',
        resultCode: 0,
        receiptNumber: 'UDUP111222',
        paidAmountKes: 500,
        paidPhone: '254712345678',
      }),
      'paid'
    );
    assert.equal(
      h.handleCallback({
        checkoutRequestId: 'ws_CO_DUP_1',
        merchantRequestId: 'MR_DUP_1',
        resultCode: 0,
        receiptNumber: 'UDUP111222',
        paidAmountKes: 500,
        paidPhone: '254712345678',
      }),
      'already_final'
    );
    assert.equal(h.getWalletBalanceKes('cust_alice'), 500);
    assert.equal(h.walletLedger.length, 1);
  });

  it('Scenario F6 & F7: Concurrent pending booking & pending wallet deposit NEVER cross-credit each other', () => {
    const h = createPaymentIsolationHarness();
    h.setWalletBalance('cust_same', 100);
    h.seedBooking({
      bookingId: 'bk_same',
      businessId: 'egerton',
      bookingStatus: 'PAYMENT_PENDING',
      totalFare: 500,
      customerId: 'cust_same',
    });

    // Customer has BOTH a pending booking M-Pesa prompt AND a pending wallet deposit M-Pesa prompt of the SAME KES 500 amount and phone
    h.initiateBookingOrRentalStk({
      checkoutRequestId: 'ws_CO_BK_SAME',
      merchantRequestId: 'MR_BK_SAME',
      businessId: 'egerton',
      bookingId: 'bk_same',
      phone: '254712345678',
    });
    h.initiateWalletDepositStk({
      depositId: 'dep_same',
      checkoutRequestId: 'ws_CO_DEP_SAME',
      merchantRequestId: 'MR_DEP_SAME',
      businessId: 'egerton',
      walletId: 'cust_same',
      customerId: 'cust_same',
      phone: '254712345678',
      amountKes: 500,
    });

    // Scenario F6: Booking callback arrives first -> ONLY booking paid; deposit remains PENDING/NOT_POSTED; wallet remains 100
    assert.equal(
      h.handleCallback({
        checkoutRequestId: 'ws_CO_BK_SAME',
        merchantRequestId: 'MR_BK_SAME',
        resultCode: 0,
        receiptNumber: 'UBK0000001',
        paidAmountKes: 500,
        paidPhone: '254712345678',
      }),
      'paid'
    );
    assert.equal(h.bookings.get('bk_same').paymentStatus, 'PAID');
    assert.equal(h.deposits.get('dep_same').postingStatus, 'NOT_POSTED');
    assert.equal(h.getWalletBalanceKes('cust_same'), 100);

    // Reuse guard: trying to claim the booking's receipt (UBK0000001) on the deposit MUST be blocked!
    assert.equal(
      h.handleCallback({
        checkoutRequestId: 'ws_CO_DEP_SAME',
        merchantRequestId: 'MR_DEP_SAME',
        resultCode: 0,
        receiptNumber: 'UBK0000001',
        paidAmountKes: 500,
        paidPhone: '254712345678',
      }),
      'duplicate_payment'
    );
    assert.equal(h.getWalletBalanceKes('cust_same'), 100);

    // Scenario F7 (reverse order on fresh pair): Deposit callback arrives while booking still pending -> ONLY deposit credited
    h.seedBooking({
      bookingId: 'bk_pending_2',
      businessId: 'egerton',
      bookingStatus: 'CONFIRMED',
      totalFare: 500,
      customerId: 'cust_same',
    });
    h.initiateBookingOrRentalStk({
      checkoutRequestId: 'ws_CO_BK_PEND2',
      merchantRequestId: 'MR_BK_PEND2',
      businessId: 'egerton',
      bookingId: 'bk_pending_2',
      phone: '254712345678',
    });
    h.initiateWalletDepositStk({
      depositId: 'dep_fresh_2',
      checkoutRequestId: 'ws_CO_DEP_FRESH2',
      merchantRequestId: 'MR_DEP_FRESH2',
      businessId: 'egerton',
      walletId: 'cust_same',
      customerId: 'cust_same',
      phone: '254712345678',
      amountKes: 500,
    });

    assert.equal(
      h.handleCallback({
        checkoutRequestId: 'ws_CO_DEP_FRESH2',
        merchantRequestId: 'MR_DEP_FRESH2',
        resultCode: 0,
        receiptNumber: 'UWD0000002',
        paidAmountKes: 500,
        paidPhone: '254712345678',
      }),
      'paid'
    );
    assert.equal(h.getWalletBalanceKes('cust_same'), 600);
    assert.equal(h.bookings.get('bk_pending_2').paymentStatus, 'PENDING');
  });

  it('Scenario F8: Orphan successful callback enters reconciliation log and NEVER credits any wallet', () => {
    const h = createPaymentIsolationHarness();
    h.setWalletBalance('cust_alice', 1000);
    h.initiateWalletDepositStk({
      depositId: 'dep_pending',
      checkoutRequestId: 'ws_CO_KNOWN_PENDING',
      merchantRequestId: 'MR_KNOWN',
      businessId: 'egerton',
      walletId: 'cust_alice',
      customerId: 'cust_alice',
      phone: '254712345678',
      amountKes: 500,
    });

    // Unmatched successful callback arrives for the exact same phone & KES 500 amount, but unknown CheckoutRequestID
    const out = h.handleCallback({
      checkoutRequestId: 'ws_CO_UNKNOWN_ORPHAN',
      merchantRequestId: 'MR_ORPHAN',
      resultCode: 0,
      receiptNumber: 'UORPHAN999',
      paidAmountKes: 500,
      paidPhone: '254712345678',
    });

    assert.equal(out, 'not_found');
    assert.equal(h.getWalletBalanceKes('cust_alice'), 1000);
    assert.equal(h.deposits.get('dep_pending').postingStatus, 'NOT_POSTED');
    assert.equal(h.orphanLogs.length, 1);
    assert.equal(h.orphanLogs[0].purpose, 'UNMATCHED_ORPHAN');
    assert.equal(h.orphanLogs[0].creditedToWallet, false);
  });

  it('Scenario F9 & F10: Mismatched org, merchant, MerchantRequestID, or amount is quarantined cleanly', () => {
    const h = createPaymentIsolationHarness();
    h.setWalletBalance('cust_alice', 500);
    h.initiateWalletDepositStk({
      depositId: 'dep_sec',
      checkoutRequestId: 'ws_CO_SEC',
      merchantRequestId: 'MR_SEC_EXPECTED',
      businessId: 'egerton',
      walletId: 'cust_alice',
      customerId: 'cust_alice',
      phone: '254712345678',
      amountKes: 500,
      shortCode: '174379',
      partyB: '174379',
    });

    // Forged/mismatched MerchantRequestID
    assert.equal(
      h.handleCallback({
        checkoutRequestId: 'ws_CO_SEC',
        merchantRequestId: 'MR_WRONG_REQ',
        resultCode: 0,
        receiptNumber: 'USEC00001',
        paidAmountKes: 500,
        paidPhone: '254712345678',
      }),
      'duplicate_payment'
    );
    assert.equal(h.getWalletBalanceKes('cust_alice'), 500);
    assert.equal(h.deposits.get('dep_sec').postingStatus, 'EXCEPTION');

    // Cross-org binding validation rejects wrong org or wrong Till/PartyB directly
    const badOrgBinding = validateWalletDepositBinding({
      checkoutRequestId: 'ws_CO_B2',
      incomingMerchantRequestId: 'MR_2',
      tx: {
        paymentPurpose: 'WALLET_DEPOSIT',
        targetType: 'wallet_deposit',
        walletDepositId: 'dep_b2',
        walletId: 'cust_alice',
        customerId: 'cust_alice',
        businessId: 'other_org',
        shortCode: '999999',
        partyB: '999999',
      },
      deposit: {
        depositId: 'dep_b2',
        businessId: 'egerton',
        walletId: 'cust_alice',
        customerId: 'cust_alice',
        checkoutRequestId: 'ws_CO_B2',
        merchantRequestId: 'MR_2',
        merchantConfigurationVersion: 'v1',
        merchantConfigSnapshot: { shortCode: '174379', partyB: '174379' },
        amountMinor: 50_000,
      },
      paidAmountMinor: 50_000,
    });
    assert.equal(badOrgBinding.ok, false);
    assert.equal(badOrgBinding.category, 'CALLBACK_BINDING_MISMATCH');

    const badAmountBinding = validateWalletDepositBinding({
      checkoutRequestId: 'ws_CO_B3',
      incomingMerchantRequestId: 'MR_3',
      tx: {
        paymentPurpose: 'WALLET_DEPOSIT',
        targetType: 'wallet_deposit',
        walletDepositId: 'dep_b3',
        walletId: 'cust_alice',
        customerId: 'cust_alice',
        businessId: 'egerton',
        shortCode: '174379',
        partyB: '174379',
      },
      deposit: {
        depositId: 'dep_b3',
        businessId: 'egerton',
        walletId: 'cust_alice',
        customerId: 'cust_alice',
        checkoutRequestId: 'ws_CO_B3',
        merchantRequestId: 'MR_3',
        merchantConfigurationVersion: 'v1',
        merchantConfigSnapshot: { shortCode: '174379', partyB: '174379' },
        amountMinor: 50_000,
      },
      paidAmountMinor: 25_000, // Mismatch!
    });
    assert.equal(badAmountBinding.ok, false);
    assert.equal(badAmountBinding.category, 'AMOUNT_MISMATCH');
  });
});
