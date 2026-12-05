import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { getLoyaltyConfig } from '@/lib/loyaltyEngine';
import { lookupCustomerByPhone } from '@/lib/customerResolver';
import {
  ConflictSettlementError,
  commitBookingSettlementInTx,
  computeCanonicalBookingBalances,
  prepareBookingSettlementInTx,
} from '@/lib/payments/settleBooking';
import { evaluateWalletGate, getOrgWalletConfigBundle } from '@/lib/wallet/config';
import { readWalletInTxOrDefault, walletDocRef } from '@/lib/wallet/accounts';
import {
  InsufficientWalletBalanceError,
  accountCodeFor,
  commitLedgerAndJournalInTx,
  prepareLedgerPostingInTx,
} from '@/lib/wallet/ledger';
import {
  SUPPORTED_WALLET_CURRENCY,
  buildIdempotencyLockId,
  buildPostingReference,
  minorToKes,
  parseKesToMinor,
} from '@/lib/wallet/money';
import { walletPaymentsCollectionRef } from '@/lib/wallet/payments';
import type { WalletPayment } from '@/lib/wallet/types';
import { resolveMpesaConfig, MpesaConfigError } from '@/lib/mpesa/config';
import { DarajaError, initiateStkPush } from '@/lib/mpesa/daraja';
import { classifyBookingMpesaPurpose } from '@/lib/mpesa/paymentSeparationPure';
import { normalizeKenyanPhone } from '@/lib/mpesa/phone';
import { MPESA_TX_COLLECTION, isSamePhone } from '@/lib/mpesa/settlement';
import { validateSplitAllocation } from '@/lib/loyaltyMeter';

export interface SplitCheckoutInput {
  businessId: string;
  bookingId: string;
  uid: string;
  email: string | null;
  actorLabel: string;
  idempotencyKey: string;
  walletKes?: number;
  loyaltyKes?: number;
  loyaltyPoints?: number;
  cashKes?: number;
  mpesaKes?: number;
  mpesaPhone?: string;
  payerName?: string;
}

export type SplitCheckoutResult =
  | {
      ok: true;
      duplicate: boolean;
      fullyPaid: boolean;
      partialCommitted: boolean;
      paymentId: string | null;
      walletPaymentId: string | null;
      receiptId: string | null;
      receiptNumber: string | null;
      walletKes: number;
      loyaltyAppliedKes: number;
      loyaltyPointsUsed: number;
      cashKes: number;
      mpesaKes: number;
      outstandingBalance: number;
      newWalletBalanceKes: number | null;
      pointsEarned: number;
      stkInitiated: boolean;
      checkoutRequestId: string | null;
      stkPhone: string | null;
      stkMessage: string | null;
      stkError: string | null;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
    };

export async function executeSplitCheckout(input: SplitCheckoutInput): Promise<SplitCheckoutResult> {
  if (!adminDb) {
    return { ok: false, status: 500, code: 'DB_UNAVAILABLE', error: 'Database not initialized.' };
  }
  const db = adminDb;

  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 8) {
    return { ok: false, status: 400, code: 'INVALID_IDEMPOTENCY_KEY', error: 'A valid idempotencyKey is required.' };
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
      error: 'Split checkout applies to individual rentals; use Group Check-Out controls for group obligations.',
    };
  }

  // Resolve canonical customer within this organization
  let customerId = typeof preBooking.customerId === 'string' ? preBooking.customerId.trim() : '';
  let customerPhone = String(preBooking.customerPhone || '');
  if (customerId) {
    const cSnap = await db.collection('customers').doc(customerId).get();
    if (!cSnap.exists || cSnap.data()?.businessId !== input.businessId || cSnap.data()?.status === 'ARCHIVED') {
      customerId = '';
    } else {
      customerPhone = String(cSnap.data()!.phone || customerPhone);
    }
  }
  if (!customerId && customerPhone) {
    const lookup = await lookupCustomerByPhone(input.businessId, customerPhone);
    if (lookup.primaryDoc?.exists) {
      customerId = lookup.primaryDoc.id;
      customerPhone = String(lookup.primaryDoc.data()?.phone || customerPhone);
    }
  }

  const [bundle, loyaltyCfg, bizSnap] = await Promise.all([
    getOrgWalletConfigBundle(input.businessId),
    getLoyaltyConfig(input.businessId).catch(() => ({
      rules: [],
      rewards: [],
      conversion: { kesPerPoint: 0.5, minPointsToRedeem: 2 },
    })),
    db.collection('businesses').doc(input.businessId).get(),
  ]);

  if (!bundle.businessExists || !bizSnap.exists) {
    return { ok: false, status: 404, code: 'ORG_NOT_FOUND', error: 'Organization not found.' };
  }

  const bizData = bizSnap.data()!;
  const businessSlug = String(bizData.slug || input.businessId);
  const requestingMpesa = Math.trunc(Number(input.mpesaKes) || 0) > 0;
  let normalizedMpesaPhone = '';
  if (requestingMpesa) {
    const phoneCheck = normalizeKenyanPhone(input.mpesaPhone || customerPhone);
    if (!phoneCheck.isValid) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_MPESA_PHONE',
        error: 'Provide a valid Kenyan phone number (07XX or 01XX) for M-Pesa STK Push.',
      };
    }
    normalizedMpesaPhone = phoneCheck.digitsOnly;
  }

  const lockId = buildIdempotencyLockId('split_pay', input.businessId, `${input.bookingId}:${input.idempotencyKey.trim()}`);
  const lockRef = db.collection('checkoutIdempotencyLocks').doc(lockId);

  const walletRequested = Math.trunc(Number(input.walletKes) || 0) > 0;
  if (walletRequested && !customerId) {
    return {
      ok: false,
      status: 409,
      code: 'CUSTOMER_UNRESOLVED',
      error: 'A registered customer wallet is required to use Digital Wallet balance.',
    };
  }

  const wRef = walletRequested ? walletDocRef(input.businessId, customerId) : null;
  const walletPaymentRef = walletRequested ? walletPaymentsCollectionRef(input.businessId).doc() : null;
  const postingReference = walletPaymentRef
    ? buildPostingReference('rental', `${input.bookingId}:${walletPaymentRef.id}`)
    : '';

  type TxOutcome =
    | { ok: false; status: number; code: string; error: string }
    | {
        ok: true;
        duplicate: boolean;
        fullyPaid: boolean;
        paymentId: string | null;
        walletPaymentId: string | null;
        receiptId: string | null;
        receiptNumber: string | null;
        walletKes: number;
        loyaltyAppliedKes: number;
        loyaltyPointsUsed: number;
        cashKes: number;
        mpesaKes: number;
        outstandingBalance: number;
        newWalletBalanceKes: number | null;
        pointsEarned: number;
        bookingCode: string;
        bookingStatus: string;
        customerId: string | null;
        customerName: string;
        customerPhone: string;
        existingCheckoutRequestId: string | null;
      };

  let txOutcome: TxOutcome;
  try {
    txOutcome = await db.runTransaction<TxOutcome>(async (t) => {
      const mpesaPendingRef = preBooking.mpesaPendingCheckoutId
        ? db.collection(MPESA_TX_COLLECTION).doc(String(preBooking.mpesaPendingCheckoutId))
        : null;

      const [lockSnap, bSnap, mpesaPendingSnap, customerState, wSnap, prepared] = await Promise.all([
        t.get(lockRef),
        t.get(bookingRef),
        mpesaPendingRef ? t.get(mpesaPendingRef) : Promise.resolve(null),
        prepareBookingSettlementInTx(
          t,
          input.businessId,
          input.bookingId,
          preBooking.customerId || customerId,
          preBooking.customerPhone || customerPhone,
          bundle.codePrefix
        ),
        wRef ? t.get(wRef) : Promise.resolve(null),
        postingReference ? prepareLedgerPostingInTx(t, input.businessId, postingReference) : Promise.resolve(null),
      ]);

      if (lockSnap.exists) {
        const lk = lockSnap.data()!;
        const freshB = bSnap.exists ? bSnap.data()! : preBooking;
        return {
          ok: true,
          duplicate: true,
          fullyPaid: freshB.paymentStatus === 'PAID',
          paymentId: (lk.paymentId as string) || null,
          walletPaymentId: (lk.walletPaymentId as string) || null,
          receiptId: (lk.receiptId as string) || null,
          receiptNumber: (lk.receiptNumber as string) || null,
          walletKes: Number(lk.walletKes) || 0,
          loyaltyAppliedKes: Number(lk.loyaltyAppliedKes) || 0,
          loyaltyPointsUsed: Number(lk.loyaltyPointsUsed) || 0,
          cashKes: Number(lk.cashKes) || 0,
          mpesaKes: Number(lk.mpesaKes) || 0,
          outstandingBalance: Number(freshB.outstandingBalance) || 0,
          newWalletBalanceKes: lk.newWalletBalanceKes ?? null,
          pointsEarned: 0,
          bookingCode: String(freshB.bookingCode || input.bookingId),
          bookingStatus: String(freshB.bookingStatus || 'PAYMENT_PENDING'),
          customerId: customerState.customerRef?.id || freshB.customerId || null,
          customerName: String(freshB.customerName || 'Customer'),
          customerPhone: String(freshB.customerPhone || customerPhone),
          existingCheckoutRequestId: (lk.checkoutRequestId as string) || null,
        };
      }

      if (!bSnap.exists) {
        return { ok: false, status: 404, code: 'BOOKING_NOT_FOUND', error: 'Booking not found.' };
      }
      const booking = bSnap.data()!;
      if (booking.businessId !== input.businessId) {
        return { ok: false, status: 403, code: 'TENANT_MISMATCH', error: 'Organization mismatch.' };
      }
      if (booking.paymentStatus === 'PAID') {
        return { ok: false, status: 409, code: 'ALREADY_PAID', error: 'This rental has already been settled.' };
      }
      if (booking.bookingStatus !== 'PAYMENT_PENDING' && booking.bookingStatus !== 'COMPLETED') {
        return {
          ok: false,
          status: 409,
          code: 'BOOKING_NOT_PAYABLE',
          error: 'Split checkout is available once the bicycle is returned and the fare is finalized.',
        };
      }

      if (mpesaPendingSnap?.exists && mpesaPendingSnap.data()?.status === 'PENDING') {
        const createdMs = (mpesaPendingSnap.data()?.createdAt as Timestamp | undefined)?.toMillis?.() ?? 0;
        if (Date.now() - createdMs < 75_000) {
          return {
            ok: false,
            status: 409,
            code: 'MPESA_PROMPT_IN_FLIGHT',
            error: 'An M-Pesa payment prompt is still active for this rental. Wait for it to finish before modifying payment allocations.',
          };
        }
      }

      let walletAccount: ReturnType<typeof readWalletInTxOrDefault>['account'] | null = null;
      let walletExists = false;
      let walletAvailableKes = 0;

      if (walletRequested && wSnap) {
        const readW = readWalletInTxOrDefault(wSnap, {
          businessId: input.businessId,
          customerId,
          userId: customerState.custSnap?.data()?.userId || null,
          customerName: booking.customerName || 'Customer',
          customerPhone: customerPhone || booking.customerPhone || '',
          canonicalPhone: '',
        });
        walletAccount = readW.account;
        walletExists = readW.exists;
        walletAvailableKes = minorToKes(Number(walletAccount.availableBalanceMinor) || 0);

        const gate = evaluateWalletGate({
          operation: 'SPEND',
          platformConfig: bundle.platformConfig,
          businessStatus: bundle.businessStatus,
          walletEntitled: bundle.walletEntitled,
          walletEntitlementStatus: bundle.walletEntitlement.status,
          orgSettings: bundle.orgSettings,
          walletStatus: walletAccount.status,
        });
        if (!gate.allowed) {
          return { ok: false, status: 403, code: gate.reason, error: gate.message || 'Wallet spending is unavailable.' };
        }
      }

      const bal = computeCanonicalBookingBalances(booking);
      const availPts = Math.max(0, Number(customerState.custSnap?.data()?.loyaltyPoints) || 0);
      const checked = validateSplitAllocation({
        outstandingKes: bal.outstandingBalance,
        walletKes: input.walletKes,
        loyaltyKes: input.loyaltyKes,
        loyaltyPoints: input.loyaltyPoints,
        cashKes: input.cashKes,
        mpesaKes: input.mpesaKes,
        walletAvailableKes,
        loyaltyAvailablePoints: availPts,
        kesPerPoint: loyaltyCfg.conversion?.kesPerPoint ?? 0.5,
        minPointsToRedeem: loyaltyCfg.conversion?.minPointsToRedeem ?? 2,
        hourlyRate: booking.hourlyRate || 50,
        durationMinutes: booking.durationMinutes,
        rentalType: booking.rentalType,
      });

      if (!checked.ok) {
        return { ok: false, status: 400, code: checked.code, error: checked.error };
      }

      let walletLedgerEntryId: string | null = null;
      let walletJournalId: string | null = null;
      let newWalletBalanceKes: number | null = null;

      if (checked.walletKes > 0 && walletAccount && wRef && walletPaymentRef && prepared) {
        const walletAmountMinor = parseKesToMinor(checked.walletKes);
        const ledgerRes = commitLedgerAndJournalInTx(t, {
          businessId: input.businessId,
          wallet: walletAccount,
          walletExists,
          walletRef: wRef,
          customerRef: null,
          customerExists: false,
          prepared,
          type: 'RENTAL_DEBIT',
          direction: 'DEBIT',
          amountMinor: walletAmountMinor,
          sourceType: 'RENTAL_PAYMENT',
          sourceId: walletPaymentRef.id,
          postingReference,
          journalLines: [
            {
              accountType: 'CUSTOMER_PREPAID_LIABILITY',
              accountCode: accountCodeFor(input.businessId, 'CUSTOMER_PREPAID_LIABILITY'),
              direction: 'DEBIT',
              amountMinor: walletAmountMinor,
            },
            {
              accountType: 'RENTAL_SERVICE_REVENUE',
              accountCode: accountCodeFor(input.businessId, 'RENTAL_SERVICE_REVENUE'),
              direction: 'CREDIT',
              amountMinor: walletAmountMinor,
            },
          ],
          relatedBookingId: input.bookingId,
          relatedBookingCode: booking.bookingCode || null,
          description: checked.hasMultipleMethods
            ? `Split checkout Digital Wallet portion for #${booking.bookingCode || input.bookingId}`
            : `Rental payment for #${booking.bookingCode || input.bookingId}`,
          actorUid: input.uid,
          actorType: 'staff',
        });
        walletLedgerEntryId = ledgerRes.ledgerEntryId;
        walletJournalId = ledgerRes.journalId;
        newWalletBalanceKes = minorToKes(ledgerRes.balanceAfterMinor);
      }

      const hasSynchronousSettlement =
        checked.synchronousCashAndWalletKes > 0 || checked.loyaltyAppliedKes > 0;

      let settlementRes: ReturnType<typeof commitBookingSettlementInTx> | null = null;
      if (hasSynchronousSettlement) {
        const primaryMethod = checked.hasMultipleMethods
          ? 'mixed'
          : checked.walletKes > 0
          ? 'wallet'
          : checked.cashKes > 0
          ? 'cash'
          : 'loyalty_points';

        const contribEntries: Array<Record<string, unknown>> = [];
        const existingContribs = Array.isArray(booking.paymentContributions) ? booking.paymentContributions : [];
        if (checked.walletKes > 0 && walletPaymentRef) {
          contribEntries.push({
            id: `split_wlt_${walletPaymentRef.id}`,
            method: 'wallet',
            amount: checked.walletKes,
            payerName: String(booking.customerName || 'Customer'),
            payerPhoneMasked: customerPhone ? `${customerPhone.slice(0, 4)}••••${customerPhone.slice(-3)}` : '',
            isThirdParty: false,
            reference: walletPaymentRef.id,
            recordedAt: new Date().toISOString(),
          });
        }
        if (checked.cashKes > 0) {
          contribEntries.push({
            id: `split_cash_${lockId.slice(0, 12)}`,
            method: 'cash',
            amount: checked.cashKes,
            payerName: input.payerName || String(booking.customerName || 'Customer'),
            payerPhoneMasked: customerPhone ? `${customerPhone.slice(0, 4)}••••${customerPhone.slice(-3)}` : '',
            isThirdParty: false,
            reference: 'CASH',
            recordedAt: new Date().toISOString(),
          });
        }

        const noteParts: string[] = [];
        if (checked.walletKes > 0) noteParts.push(`Wallet KES ${checked.walletKes}`);
        if (checked.loyaltyAppliedKes > 0) {
          noteParts.push(`Loyalty ${checked.loyaltyPointsUsed} pts (KES ${checked.loyaltyAppliedKes})`);
        }
        if (checked.cashKes > 0) noteParts.push(`Cash KES ${checked.cashKes}`);
        if (checked.mpesaKes > 0) noteParts.push(`Pending M-Pesa KES ${checked.mpesaKes}`);

        settlementRes = commitBookingSettlementInTx(t, {
          businessId: input.businessId,
          bookingId: input.bookingId,
          bookingRef,
          booking,
          customerState,
          amountReceived: checked.synchronousCashAndWalletKes,
          paymentMethod: primaryMethod,
          redeemLoyalty: checked.loyaltyAppliedKes > 0,
          pointsToRedeem: checked.loyaltyPointsUsed,
          loyaltyDiscountAmount: checked.loyaltyAppliedKes,
          loyaltyRewards: loyaltyCfg.rewards || [],
          loyaltyRules: loyaltyCfg.rules || [],
          recordedBy: input.actorLabel,
          notes: `Split checkout: ${noteParts.join(' + ')}`,
          idempotencyKey: `split_${input.idempotencyKey.trim()}`,
          walletAmountDelta: checked.walletKes,
          cashAmountDelta: checked.cashKes,
          mpesaAmountDelta: 0,
          paymentAllocations: checked.allocations,
          bookingExtraUpdates: {
            ...(walletPaymentRef ? { walletPaymentId: walletPaymentRef.id, walletLedgerEntryId } : {}),
            mpesaPendingCheckoutId: checked.mpesaKes > 0 ? booking.mpesaPendingCheckoutId || null : null,
            checkoutStatus: checked.mpesaKes > 0 ? 'PENDING_MPESA' : 'PAID',
          },
          buildExtraBookingUpdates: (issued) => {
            const stampedContribs = contribEntries.map((entry) => ({
              ...entry,
              officialReceiptNumber: issued.receiptNumber,
              receiptNumber: issued.receiptNumber,
              reference: issued.receiptNumber,
            }));
            return stampedContribs.length > 0
              ? {
                  paymentContributions: FieldValue.arrayUnion(...stampedContribs),
                  paymentContributionCount: existingContribs.length + stampedContribs.length,
                }
              : {};
          },
        });

        if (checked.walletKes > 0 && newWalletBalanceKes !== null && customerState.custSnap?.exists && customerState.customerRef) {
          t.update(customerState.customerRef, {
            walletBalance: newWalletBalanceKes,
          });
        }

        if (checked.walletKes > 0 && walletPaymentRef && walletLedgerEntryId && walletJournalId) {
          const wpDoc: Omit<WalletPayment, 'createdAt' | 'postedAt'> = {
            paymentId: walletPaymentRef.id,
            businessId: input.businessId,
            walletId: customerId,
            customerId,
            userId: walletAccount?.userId || input.uid,
            bookingId: input.bookingId,
            bookingCode: String(booking.bookingCode || input.bookingId),
            amountMinor: parseKesToMinor(checked.walletKes),
            loyaltyDiscountMinor:
              checked.loyaltyAppliedKes > 0 ? Math.round(checked.loyaltyAppliedKes * 100) : 0,
            currency: SUPPORTED_WALLET_CURRENCY,
            paymentMethod: settlementRes.paymentMethod === 'mixed' ? 'mixed' : 'wallet',
            status: 'POSTED',
            idempotencyKey: `split_${input.idempotencyKey.trim()}`,
            ledgerEntryId: walletLedgerEntryId,
            journalId: walletJournalId,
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
        }
      }

      t.set(lockRef, {
        lockId,
        scope: 'split_pay',
        businessId: input.businessId,
        bookingId: input.bookingId,
        paymentId: settlementRes?.paymentId || null,
        walletPaymentId: walletPaymentRef?.id || null,
        receiptId: settlementRes?.receiptId || null,
        receiptNumber: settlementRes?.receiptNumber || null,
        walletKes: checked.walletKes,
        loyaltyAppliedKes: checked.loyaltyAppliedKes,
        loyaltyPointsUsed: checked.loyaltyPointsUsed,
        cashKes: checked.cashKes,
        mpesaKes: checked.mpesaKes,
        newWalletBalanceKes,
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        ok: true,
        duplicate: false,
        fullyPaid: settlementRes?.fullyPaid ?? false,
        paymentId: settlementRes?.paymentId || null,
        walletPaymentId: walletPaymentRef?.id || null,
        receiptId: settlementRes?.receiptId || null,
        receiptNumber: settlementRes?.receiptNumber || null,
        walletKes: checked.walletKes,
        loyaltyAppliedKes: checked.loyaltyAppliedKes,
        loyaltyPointsUsed: checked.loyaltyPointsUsed,
        cashKes: checked.cashKes,
        mpesaKes: checked.mpesaKes,
        outstandingBalance: settlementRes ? settlementRes.outstandingBalance : checked.mpesaKes,
        newWalletBalanceKes,
        pointsEarned: settlementRes?.pointsEarned ?? 0,
        bookingCode: String(booking.bookingCode || input.bookingId),
        bookingStatus: String(booking.bookingStatus || 'PAYMENT_PENDING'),
        customerId: customerState.customerRef?.id || booking.customerId || null,
        customerName: String(booking.customerName || 'Customer'),
        customerPhone: String(booking.customerPhone || customerPhone),
        existingCheckoutRequestId: null,
      };
    });
  } catch (err: unknown) {
    if (err instanceof InsufficientWalletBalanceError || err instanceof ConflictSettlementError) {
      return { ok: false, status: 409, code: 'CONFLICT_SETTLEMENT', error: err.message };
    }
    console.error('[SplitCheckout] Transaction failed:', err);
    return {
      ok: false,
      status: 500,
      code: 'SPLIT_CHECKOUT_FAILED',
      error: 'Split checkout failed safely. No partial financial changes were saved.',
    };
  }

  if (!txOutcome.ok) return txOutcome;

  // Replay guard: return existing STK session if lock was already created with STK
  if (txOutcome.duplicate && txOutcome.existingCheckoutRequestId) {
    return {
      ok: true,
      duplicate: true,
      fullyPaid: txOutcome.fullyPaid,
      partialCommitted: !txOutcome.fullyPaid,
      paymentId: txOutcome.paymentId,
      walletPaymentId: txOutcome.walletPaymentId,
      receiptId: txOutcome.receiptId,
      receiptNumber: txOutcome.receiptNumber,
      walletKes: txOutcome.walletKes,
      loyaltyAppliedKes: txOutcome.loyaltyAppliedKes,
      loyaltyPointsUsed: txOutcome.loyaltyPointsUsed,
      cashKes: txOutcome.cashKes,
      mpesaKes: txOutcome.mpesaKes,
      outstandingBalance: txOutcome.outstandingBalance,
      newWalletBalanceKes: txOutcome.newWalletBalanceKes,
      pointsEarned: txOutcome.pointsEarned,
      stkInitiated: true,
      checkoutRequestId: txOutcome.existingCheckoutRequestId,
      stkPhone: normalizedMpesaPhone || null,
      stkMessage: 'M-Pesa payment prompt already sent.',
      stkError: null,
    };
  }

  // Phase B: Non-blocking external Daraja STK Push ONLY for remaining mpesaKes after commit
  if (txOutcome.mpesaKes > 0 && !txOutcome.fullyPaid) {
    try {
      const cfg = await resolveMpesaConfig(input.businessId, businessSlug);
      if (!cfg) {
        return {
          ok: true,
          duplicate: txOutcome.duplicate,
          fullyPaid: false,
          partialCommitted: txOutcome.walletKes > 0 || txOutcome.cashKes > 0 || txOutcome.loyaltyAppliedKes > 0,
          paymentId: txOutcome.paymentId,
          walletPaymentId: txOutcome.walletPaymentId,
          receiptId: txOutcome.receiptId,
          receiptNumber: txOutcome.receiptNumber,
          walletKes: txOutcome.walletKes,
          loyaltyAppliedKes: txOutcome.loyaltyAppliedKes,
          loyaltyPointsUsed: txOutcome.loyaltyPointsUsed,
          cashKes: txOutcome.cashKes,
          mpesaKes: txOutcome.mpesaKes,
          outstandingBalance: txOutcome.outstandingBalance,
          newWalletBalanceKes: txOutcome.newWalletBalanceKes,
          pointsEarned: txOutcome.pointsEarned,
          stkInitiated: false,
          checkoutRequestId: null,
          stkPhone: normalizedMpesaPhone,
          stkMessage: null,
          stkError: 'M-Pesa Daraja is not configured for this organization. Retry STK or collect remaining Cash.',
        };
      }

      const stk = await initiateStkPush(cfg, {
        amount: txOutcome.mpesaKes,
        phone: normalizedMpesaPhone,
        accountReference: cfg.accountReference || txOutcome.bookingCode,
        description: `Ride ${txOutcome.bookingCode}`,
      });

      const txRef = db.collection(MPESA_TX_COLLECTION).doc(stk.CheckoutRequestID);
      await db.runTransaction(async (t) => {
        const existingTx = await t.get(txRef);
        if (!existingTx.exists) {
          t.set(txRef, {
            id: stk.CheckoutRequestID,
            checkoutRequestId: stk.CheckoutRequestID,
            merchantRequestId: stk.MerchantRequestID,
            businessId: input.businessId,
            businessSlug,
            paymentPurpose: classifyBookingMpesaPurpose(txOutcome.bookingStatus),
            targetType: 'booking',
            bookingId: input.bookingId,
            bookingCode: txOutcome.bookingCode,
            customerId: txOutcome.customerId,
            customerName: txOutcome.customerName,
            payerName: input.payerName || null,
            isThirdParty:
              !!txOutcome.customerPhone && !isSamePhone(normalizedMpesaPhone, txOutcome.customerPhone),
            initiatedBy: input.uid,
            phone: normalizedMpesaPhone,
            amount: txOutcome.mpesaKes,
            isSplitMpesaLeg: true,
            environment: cfg.environment,
            shortCode: cfg.shortCode,
            partyB: cfg.partyB,
            transactionType: cfg.transactionType,
            configSource: cfg.source,
            status: 'PENDING',
            customerMessage: stk.CustomerMessage || null,
            queryCount: 0,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        t.update(bookingRef, {
          mpesaPendingCheckoutId: stk.CheckoutRequestID,
          checkoutStatus: 'PENDING_MPESA',
          updatedAt: FieldValue.serverTimestamp(),
        });
        t.set(lockRef, { checkoutRequestId: stk.CheckoutRequestID }, { merge: true });
      });

      return {
        ok: true,
        duplicate: txOutcome.duplicate,
        fullyPaid: false,
        partialCommitted: txOutcome.walletKes > 0 || txOutcome.cashKes > 0 || txOutcome.loyaltyAppliedKes > 0,
        paymentId: txOutcome.paymentId,
        walletPaymentId: txOutcome.walletPaymentId,
        receiptId: txOutcome.receiptId,
        receiptNumber: txOutcome.receiptNumber,
        walletKes: txOutcome.walletKes,
        loyaltyAppliedKes: txOutcome.loyaltyAppliedKes,
        loyaltyPointsUsed: txOutcome.loyaltyPointsUsed,
        cashKes: txOutcome.cashKes,
        mpesaKes: txOutcome.mpesaKes,
        outstandingBalance: txOutcome.outstandingBalance,
        newWalletBalanceKes: txOutcome.newWalletBalanceKes,
        pointsEarned: txOutcome.pointsEarned,
        stkInitiated: true,
        checkoutRequestId: stk.CheckoutRequestID,
        stkPhone: normalizedMpesaPhone,
        stkMessage: stk.CustomerMessage || `M-Pesa prompt for KES ${txOutcome.mpesaKes} sent.`,
        stkError: null,
      };
    } catch (stkErr: unknown) {
      const msg =
        stkErr instanceof DarajaError || stkErr instanceof MpesaConfigError
          ? stkErr.message
          : 'Could not reach M-Pesa to send the STK prompt.';
      return {
        ok: true,
        duplicate: txOutcome.duplicate,
        fullyPaid: false,
        partialCommitted: txOutcome.walletKes > 0 || txOutcome.cashKes > 0 || txOutcome.loyaltyAppliedKes > 0,
        paymentId: txOutcome.paymentId,
        walletPaymentId: txOutcome.walletPaymentId,
        receiptId: txOutcome.receiptId,
        receiptNumber: txOutcome.receiptNumber,
        walletKes: txOutcome.walletKes,
        loyaltyAppliedKes: txOutcome.loyaltyAppliedKes,
        loyaltyPointsUsed: txOutcome.loyaltyPointsUsed,
        cashKes: txOutcome.cashKes,
        mpesaKes: txOutcome.mpesaKes,
        outstandingBalance: txOutcome.outstandingBalance,
        newWalletBalanceKes: txOutcome.newWalletBalanceKes,
        pointsEarned: txOutcome.pointsEarned,
        stkInitiated: false,
        checkoutRequestId: null,
        stkPhone: normalizedMpesaPhone,
        stkMessage: null,
        stkError: msg,
      };
    }
  }

  return {
    ok: true,
    duplicate: txOutcome.duplicate,
    fullyPaid: txOutcome.fullyPaid,
    partialCommitted: !txOutcome.fullyPaid,
    paymentId: txOutcome.paymentId,
    walletPaymentId: txOutcome.walletPaymentId,
    receiptId: txOutcome.receiptId,
    receiptNumber: txOutcome.receiptNumber,
    walletKes: txOutcome.walletKes,
    loyaltyAppliedKes: txOutcome.loyaltyAppliedKes,
    loyaltyPointsUsed: txOutcome.loyaltyPointsUsed,
    cashKes: txOutcome.cashKes,
    mpesaKes: txOutcome.mpesaKes,
    outstandingBalance: txOutcome.outstandingBalance,
    newWalletBalanceKes: txOutcome.newWalletBalanceKes,
    pointsEarned: txOutcome.pointsEarned,
    stkInitiated: false,
    checkoutRequestId: null,
    stkPhone: null,
    stkMessage: null,
    stkError: null,
  };
}
