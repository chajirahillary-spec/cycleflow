import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { getLoyaltyConfig } from '@/lib/loyaltyEngine';
import { calculateLoyaltyRedemption } from '@/lib/loyaltyMeter';
import {
  ConflictSettlementError,
  commitBookingSettlementInTx,
  computeCanonicalBookingBalances,
  prepareBookingSettlementInTx,
} from '@/lib/payments/settleBooking';
import { isSameCanonicalPhone } from '@/lib/phoneUtils';
import { evaluateWalletGate, getOrgWalletConfigBundle } from './config';
import { readWalletInTxOrDefault, walletDocRef } from './accounts';
import {
  InsufficientWalletBalanceError,
  accountCodeFor,
  commitLedgerAndJournalInTx,
  prepareLedgerPostingInTx,
} from './ledger';
import {
  SUPPORTED_WALLET_CURRENCY,
  buildIdempotencyLockId,
  buildPostingReference,
  minorToKes,
  parseKesToMinor,
} from './money';
import type { WalletPayment } from './types';

export function walletPaymentsCollectionRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('walletPayments');
}

export interface SettleBookingWithWalletInput {
  businessId: string;
  bookingId: string;
  walletId: string;
  customerId: string;
  uid: string;
  customerPhone: string;
  actorType: 'customer' | 'staff';
  actorLabel: string;
  idempotencyKey: string;
  redeemLoyalty?: boolean;
  pointsToRedeem?: number;
  loyaltyDiscountAmount?: number;
}

export type SettleBookingWithWalletResult =
  | {
      ok: true;
      duplicate: boolean;
      paymentId: string;
      walletPaymentId: string;
      ledgerEntryId: string;
      journalId: string;
      receiptId: string;
      receiptNumber: string;
      amountMinor: number;
      amountKes: number;
      newWalletBalanceMinor: number;
      newWalletBalanceKes: number;
      pointsEarned: number;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
      availableMinor?: number;
      requiredMinor?: number;
      shortfallMinor?: number;
    };

/**
 * Atomically settles an eligible individual bicycle rental using organization-specific wallet credit.
 * Enforces:
 * - Authoritative server fare from booking (never client-supplied amounts)
 * - GroupRide exclusion in v1
 * - All-or-nothing balance sufficiency (no partial wallet deduction)
 * - Protection against M-Pesa / cash / duplicate settlement race conditions
 * - Single Firestore transaction across walletLedger, financialJournals, wallets, bookings, payments, receipts, customers
 */
export async function settleBookingWithWallet(
  input: SettleBookingWithWalletInput
): Promise<SettleBookingWithWalletResult> {
  if (!adminDb) {
    return { ok: false, status: 500, code: 'DB_UNAVAILABLE', error: 'Database not initialized.' };
  }
  const db = adminDb;

  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 8) {
    return { ok: false, status: 400, code: 'INVALID_IDEMPOTENCY_KEY', error: 'Missing idempotencyKey (min 8 chars).' };
  }

  const [bundle, loyaltyCfg] = await Promise.all([
    getOrgWalletConfigBundle(input.businessId),
    getLoyaltyConfig(input.businessId).catch(() => ({
      rules: [],
      rewards: [],
      conversion: { kesPerPoint: 0.5, minPointsToRedeem: 2 },
    })),
  ]);

  if (!bundle.businessExists) {
    return { ok: false, status: 404, code: 'ORG_NOT_FOUND', error: 'Organization not found.' };
  }

  const bookingRef = db.collection('bookings').doc(input.bookingId);
  const preBookingSnap = await bookingRef.get();
  if (!preBookingSnap.exists) {
    return { ok: false, status: 404, code: 'BOOKING_NOT_FOUND', error: 'Booking not found.' };
  }
  const preBooking = preBookingSnap.data()!;
  if (preBooking.businessId !== input.businessId) {
    return { ok: false, status: 403, code: 'TENANT_MISMATCH', error: 'Booking does not belong to this organization.' };
  }
  if (preBooking.isGroupBooking || preBooking.groupCheckoutId) {
    return {
      ok: false,
      status: 409,
      code: 'GROUP_CHECKOUT_NOT_SUPPORTED',
      error: 'Wallet payments are not supported for Group Check-Out rentals yet. Please pay via M-Pesa or Cash.',
    };
  }

  // Verify customer ownership of this booking when initiated by customer
  if (input.actorType === 'customer') {
    const ownsByCustomerId = preBooking.customerId && preBooking.customerId === input.customerId;
    const ownsByUserId = preBooking.userId && preBooking.userId === input.uid;
    const ownsByPhone =
      preBooking.customerPhone &&
      input.customerPhone &&
      isSameCanonicalPhone(preBooking.customerPhone, input.customerPhone);
    if (!ownsByCustomerId && !ownsByUserId && !ownsByPhone) {
      return { ok: false, status: 403, code: 'FORBIDDEN_BOOKING', error: 'You do not own this rental booking.' };
    }
  }

  const lockId = buildIdempotencyLockId('rental_pay', input.businessId, `${input.bookingId}:${input.idempotencyKey}`);
  const lockRef = db.collection('walletIdempotencyLocks').doc(lockId);
  const wRef = walletDocRef(input.businessId, input.walletId);
  const walletPaymentRef = walletPaymentsCollectionRef(input.businessId).doc();
  const postingReference = buildPostingReference('rental', `${input.bookingId}:${walletPaymentRef.id}`);

  try {
    return await db.runTransaction<SettleBookingWithWalletResult>(async (t) => {
      const mpesaPendingRef = preBooking.mpesaPendingCheckoutId
        ? db.collection('mpesaTransactions').doc(String(preBooking.mpesaPendingCheckoutId))
        : null;

      const [lockSnap, bSnap, wSnap, mpesaPendingSnap, customerState, prepared] = await Promise.all([
        t.get(lockRef),
        t.get(bookingRef),
        t.get(wRef),
        mpesaPendingRef ? t.get(mpesaPendingRef) : Promise.resolve(null),
        prepareBookingSettlementInTx(
          t,
          input.businessId,
          input.bookingId,
          preBooking.customerId || input.customerId,
          preBooking.customerPhone || input.customerPhone,
          bundle.codePrefix
        ),
        prepareLedgerPostingInTx(t, input.businessId, postingReference),
      ]);

      // 1. Idempotent replay check
      if (lockSnap.exists && lockSnap.data()?.walletPaymentId) {
        const existingWpRef = walletPaymentsCollectionRef(input.businessId).doc(
          String(lockSnap.data()!.walletPaymentId)
        );
        const existingWpSnap = await t.get(existingWpRef);
        const existingW = wSnap.exists ? wSnap.data() : null;
        if (existingWpSnap.exists) {
          const wp = existingWpSnap.data() as WalletPayment;
          const balMinor = Number(existingW?.availableBalanceMinor) || 0;
          return {
            ok: true,
            duplicate: true,
            paymentId: wp.paymentRecordId,
            walletPaymentId: wp.paymentId,
            ledgerEntryId: wp.ledgerEntryId,
            journalId: wp.journalId,
            receiptId: wp.receiptId,
            receiptNumber: wp.receiptNumber,
            amountMinor: wp.amountMinor,
            amountKes: minorToKes(wp.amountMinor),
            newWalletBalanceMinor: balMinor,
            newWalletBalanceKes: minorToKes(balMinor),
            pointsEarned: 0,
          };
        }
      }

      if (!bSnap.exists) {
        return { ok: false, status: 404, code: 'BOOKING_NOT_FOUND', error: 'Booking not found.' };
      }
      const booking = bSnap.data()!;
      if (booking.businessId !== input.businessId) {
        return { ok: false, status: 403, code: 'TENANT_MISMATCH', error: 'Organization mismatch.' };
      }
      if (booking.isGroupBooking || booking.groupCheckoutId) {
        return {
          ok: false,
          status: 409,
          code: 'GROUP_CHECKOUT_NOT_SUPPORTED',
          error: 'Wallet payments are not supported for Group Check-Out rentals yet.',
        };
      }
      if (booking.paymentStatus === 'PAID') {
        return { ok: false, status: 409, code: 'ALREADY_PAID', error: 'This rental has already been settled.' };
      }
      if (booking.bookingStatus !== 'PAYMENT_PENDING' && booking.bookingStatus !== 'COMPLETED') {
        return {
          ok: false,
          status: 409,
          code: 'BOOKING_NOT_PAYABLE',
          error: 'Wallet payment is only available after the bicycle is returned and the final fare is calculated.',
        };
      }

      // Guard against live in-flight M-Pesa STK prompt or existing partial/mixed settlement race
      if (mpesaPendingSnap?.exists && mpesaPendingSnap.data()?.status === 'PENDING') {
        const createdMs = (mpesaPendingSnap.data()?.createdAt as Timestamp | undefined)?.toMillis?.() ?? 0;
        if (Date.now() - createdMs < 5 * 60_000) {
          return {
            ok: false,
            status: 409,
            code: 'MPESA_PROMPT_IN_FLIGHT',
            error:
              'An M-Pesa payment prompt is still active for this rental. Wait for it to resolve before settling with Digital Wallet.',
          };
        }
      }

      const { exists: walletExists, account: wallet } = readWalletInTxOrDefault(wSnap, {
        businessId: input.businessId,
        customerId: input.customerId,
        userId: input.uid,
        customerName: booking.customerName || 'Customer',
        customerPhone: input.customerPhone || booking.customerPhone || '',
        canonicalPhone: '',
      });

      const gate = evaluateWalletGate({
        operation: 'SPEND',
        platformConfig: bundle.platformConfig,
        businessStatus: bundle.businessStatus,
        walletEntitled: bundle.walletEntitled,
        walletEntitlementStatus: bundle.walletEntitlement.status,
        orgSettings: bundle.orgSettings,
        walletStatus: wallet.status,
      });
      if (!gate.allowed) {
        return { ok: false, status: 403, code: gate.reason, error: gate.message || 'Wallet spending is unavailable.' };
      }

      // Enforce all-or-nothing single-method settlement (prevent mixing Wallet with Cash/M-Pesa/Loyalty)
      const bal = computeCanonicalBookingBalances(booking);
      const existingContribs = Array.isArray(booking.paymentContributions) ? booking.paymentContributions : [];
      if (bal.existingCashPaid > 0 || bal.existingLoyaltyDiscount > 0 || existingContribs.length > 0) {
        return {
          ok: false,
          status: 409,
          code: 'CONFLICT_EXISTING_PAYMENT',
          error:
            'This rental already has Cash, M-Pesa, or Loyalty point payments recorded. Digital Wallet checkout is all-or-nothing.',
        };
      }

      if (input.actorType === 'staff' && input.redeemLoyalty) {
        return {
          ok: false,
          status: 409,
          code: 'CONFLICT_MIXED_LOYALTY',
          error: 'Digital Wallet checkout cannot be combined with Loyalty point redemption in staff checkout.',
        };
      }

      let pointsToApply = 0;
      let discountToApply = 0;
      if (
        input.redeemLoyalty &&
        (input.pointsToRedeem || 0) > 0 &&
        customerState.custSnap?.exists
      ) {
        const availPts = Number(customerState.custSnap.data()?.loyaltyPoints) || 0;
        const ruleCalc = calculateLoyaltyRedemption({
          availablePoints: Math.min(availPts, Math.floor(Number(input.pointsToRedeem) || 0)),
          totalFare: bal.outstandingBalance,
          baseRentalFare: booking.baseRentalFare ?? bal.outstandingBalance,
          durationMinutes: booking.durationMinutes,
          rentalType: booking.rentalType,
          hourlyRate: booking.hourlyRate || 50,
          rewards: loyaltyCfg.rewards || [],
          kesPerPoint: loyaltyCfg.conversion?.kesPerPoint ?? 0.5,
          minPointsToRedeem: loyaltyCfg.conversion?.minPointsToRedeem ?? 2,
          requestedPoints: Math.floor(Number(input.pointsToRedeem) || 0) || undefined,
          redeemActive: true,
        });
        if (ruleCalc.canRedeem && ruleCalc.pointsToRedeem > 0 && ruleCalc.discountToApply > 0) {
          pointsToApply = ruleCalc.pointsToRedeem;
          discountToApply = Math.min(ruleCalc.discountToApply, bal.outstandingBalance);
        }
      }

      const cashDueKes = Number(Math.max(0, bal.outstandingBalance - discountToApply).toFixed(2));
      if (cashDueKes <= 0) {
        return {
          ok: false,
          status: 400,
          code: 'ZERO_BALANCE_DUE',
          error: 'Remaining cash balance is KES 0. Complete with PedalPoints instead.',
        };
      }

      const amountMinor = parseKesToMinor(cashDueKes);
      const availableMinor = Number(wallet.availableBalanceMinor) || 0;
      if (availableMinor < amountMinor) {
        const shortfallMinor = amountMinor - availableMinor;
        return {
          ok: false,
          status: 409,
          code: 'INSUFFICIENT_WALLET_BALANCE',
          error: `Insufficient wallet balance. You need KES ${minorToKes(shortfallMinor).toLocaleString()} more to pay for this rental.`,
          availableMinor,
          requiredMinor: amountMinor,
          shortfallMinor,
        };
      }

      // 2. Atomic Financial Ledger + Balanced Journal Write (DEBIT Liability, CREDIT Rental Revenue)
      const ledgerRes = commitLedgerAndJournalInTx(t, {
        businessId: input.businessId,
        wallet,
        walletExists,
        walletRef: wRef,
        customerRef: null, // settleBooking will update customer spend/rentals/points cleanly; we sync walletBalance separately
        customerExists: false,
        prepared,
        type: 'RENTAL_DEBIT',
        direction: 'DEBIT',
        amountMinor,
        sourceType: 'RENTAL_PAYMENT',
        sourceId: walletPaymentRef.id,
        postingReference,
        journalLines: [
          {
            accountType: 'CUSTOMER_PREPAID_LIABILITY',
            accountCode: accountCodeFor(input.businessId, 'CUSTOMER_PREPAID_LIABILITY'),
            direction: 'DEBIT',
            amountMinor,
          },
          {
            accountType: 'RENTAL_SERVICE_REVENUE',
            accountCode: accountCodeFor(input.businessId, 'RENTAL_SERVICE_REVENUE'),
            direction: 'CREDIT',
            amountMinor,
          },
        ],
        relatedBookingId: input.bookingId,
        relatedBookingCode: booking.bookingCode || null,
        description: `Rental payment for #${booking.bookingCode || input.bookingId}`,
        actorUid: input.uid,
        actorType: input.actorType,
      });

      // 3. Settle Booking, Payment, Official Receipt (`RCP-...`), & Loyalty via Canonical Settler
      const settlementRes = commitBookingSettlementInTx(t, {
        businessId: input.businessId,
        bookingId: input.bookingId,
        bookingRef,
        booking,
        customerState,
        amountReceived: minorToKes(amountMinor),
        paymentMethod: 'wallet',
        redeemLoyalty: pointsToApply > 0,
        pointsToRedeem: pointsToApply,
        loyaltyDiscountAmount: discountToApply,
        loyaltyRewards: loyaltyCfg.rewards || [],
        loyaltyRules: loyaltyCfg.rules || [],
        recordedBy: input.actorLabel,
        notes: `Digital Wallet settlement (${walletPaymentRef.id})`,
        idempotencyKey: `wallet_${walletPaymentRef.id}`,
        bookingExtraUpdates: {
          walletPaymentId: walletPaymentRef.id,
          walletLedgerEntryId: ledgerRes.ledgerEntryId,
          mpesaPendingCheckoutId: null,
        },
      });

      // Sync customer.walletBalance projection safely (settleBooking updated other customer fields)
      if (customerState.custSnap?.exists && customerState.customerRef) {
        t.update(customerState.customerRef, {
          walletBalance: minorToKes(ledgerRes.balanceAfterMinor),
        });
      }

      // 4. Write Wallet Payment Record + Idempotency Lock
      const wpDoc: Omit<WalletPayment, 'createdAt' | 'postedAt'> = {
        paymentId: walletPaymentRef.id,
        businessId: input.businessId,
        walletId: input.walletId,
        customerId: input.customerId,
        userId: wallet.userId || input.uid,
        bookingId: input.bookingId,
        bookingCode: String(booking.bookingCode || input.bookingId),
        amountMinor,
        loyaltyDiscountMinor: discountToApply > 0 ? Math.round(discountToApply * 100) : 0,
        currency: SUPPORTED_WALLET_CURRENCY,
        paymentMethod: settlementRes.paymentMethod === 'mixed' ? 'mixed' : 'wallet',
        status: 'POSTED',
        idempotencyKey: input.idempotencyKey.trim(),
        ledgerEntryId: ledgerRes.ledgerEntryId,
        journalId: ledgerRes.journalId,
        paymentRecordId: settlementRes.paymentId,
        receiptId: settlementRes.receiptId,
        receiptNumber: settlementRes.receiptNumber,
        initiatedBy: input.actorLabel,
      };
      t.set(walletPaymentRef, {
        ...wpDoc,
        createdAt: FieldValue.serverTimestamp(),
        postedAt: FieldValue.serverTimestamp(),
      });

      t.set(lockRef, {
        lockId,
        scope: 'rental_pay',
        businessId: input.businessId,
        bookingId: input.bookingId,
        walletPaymentId: walletPaymentRef.id,
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        ok: true,
        duplicate: false,
        paymentId: settlementRes.paymentId,
        walletPaymentId: walletPaymentRef.id,
        ledgerEntryId: ledgerRes.ledgerEntryId,
        journalId: ledgerRes.journalId,
        receiptId: settlementRes.receiptId,
        receiptNumber: settlementRes.receiptNumber,
        amountMinor,
        amountKes: minorToKes(amountMinor),
        newWalletBalanceMinor: ledgerRes.balanceAfterMinor,
        newWalletBalanceKes: minorToKes(ledgerRes.balanceAfterMinor),
        pointsEarned: settlementRes.pointsEarned,
      };
    });
  } catch (err: unknown) {
    if (err instanceof InsufficientWalletBalanceError) {
      return {
        ok: false,
        status: 409,
        code: 'INSUFFICIENT_WALLET_BALANCE',
        error: err.message,
        availableMinor: err.availableMinor,
        requiredMinor: err.requiredMinor,
        shortfallMinor: err.shortfallMinor,
      };
    }
    if (err instanceof ConflictSettlementError) {
      return { ok: false, status: 409, code: 'CONFLICT_SETTLEMENT', error: err.message };
    }
    console.error('[WalletPayment] Settlement failed:', err instanceof Error ? err.message : err);
    return {
      ok: false,
      status: 500,
      code: 'WALLET_PAYMENT_FAILED',
      error: 'Wallet settlement could not be completed due to a server error. Verify transaction status before retrying.',
    };
  }
}
