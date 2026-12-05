import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { computeCanonicalBookingBalances } from '@/lib/payments/settleBooking';
import { calculateTier } from '@/lib/loyaltyEngine';
import { readWalletInTxOrDefault, walletDocRef } from '@/lib/wallet/accounts';
import { accountCodeFor, commitLedgerAndJournalInTx, prepareLedgerPostingInTx } from '@/lib/wallet/ledger';
import { buildPostingReference, minorToKes, parseKesToMinor } from '@/lib/wallet/money';
import { walletPaymentsCollectionRef } from '@/lib/wallet/payments';
import type { WalletPayment } from '@/lib/wallet/types';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/payments/[id]/refund
 * Idempotently reverses a completed monetary payment (partial or full refund):
 * - Marks payment as REFUNDED or PARTIAL_REFUND
 * - Updates linked receipt document status (REFUNDED on full refund) and logs a reversal entry
 * - Adjusts booking paidCashAmount / outstandingBalance / paymentStatus
 * - Decrements customer.totalSpent (and stats.totalPaidAmount)
 * - Writes proportional loyaltyTransactions REFUND_REVERSAL if EARN points were awarded
 * - Writes immutable auditLogs entry
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'payment-refund' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { id: paymentId } = await ctx.params;
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'RECORD_PAYMENT',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const { businessId: callerBusinessId, uid, email, isPlatformAdmin } = authContext!;
    const body = await req.json().catch(() => ({}));
    const rawAmount = body?.amount !== undefined && body?.amount !== null ? Number(body.amount) : null;
    const reason = typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim() : 'Staff processed refund';
    const idempotencyKey =
      typeof body?.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim()
        : null;

    const paymentRef = adminDb.collection('payments').doc(paymentId);
    const prePaySnap = await paymentRef.get();
    if (!prePaySnap.exists) {
      return NextResponse.json({ error: 'Payment record not found' }, { status: 404 });
    }

    const prePay = prePaySnap.data()!;
    const businessId = prePay.businessId || callerBusinessId;
    if (!isPlatformAdmin && businessId !== callerBusinessId) {
      return NextResponse.json({ error: 'Forbidden: Tenant mismatch' }, { status: 403 });
    }

    const prevRefundedPre = Number(prePay.refundedAmount) || 0;
    const refundKey = idempotencyKey
      ? createHash('sha1').update(`${paymentId}:${idempotencyKey}`).digest('hex')
      : createHash('sha1').update(`${paymentId}:refund_step:${prevRefundedPre}:${rawAmount ?? 'full'}`).digest('hex');
    const refundLedgerId = `refund_${refundKey}`;

    const result = await adminDb.runTransaction(async (tx) => {
      const refundMarkerRef = adminDb!.collection('auditLogs').doc(refundLedgerId);
      const earnRef = prePay.bookingId
        ? adminDb!.collection('loyaltyTransactions').doc(`earn_booking_${prePay.bookingId}`)
        : null;
      const bookingRef = prePay.bookingId ? adminDb!.collection('bookings').doc(prePay.bookingId) : null;
      const receiptRef = prePay.receiptId ? adminDb!.collection('receipts').doc(prePay.receiptId) : null;
      const custRef = prePay.customerId ? adminDb!.collection('customers').doc(prePay.customerId) : null;

      // Only reverse into Digital Wallet when THIS payment record itself included a wallet settlement
      const hasWalletAllocation =
        prePay.method === 'wallet' ||
        Number(prePay.walletAmount) > 0;
      const wpByPayQuery =
        prePay.bookingId
          ? walletPaymentsCollectionRef(businessId).where('paymentRecordId', '==', paymentId).limit(1)
          : null;
      const wpPreSnap = wpByPayQuery ? await tx.get(wpByPayQuery) : null;
      const wpDoc = wpPreSnap && !wpPreSnap.empty ? (wpPreSnap.docs[0].data() as WalletPayment) : null;
      const wpRef = wpPreSnap && !wpPreSnap.empty ? wpPreSnap.docs[0].ref : null;
      const isWalletEligibleRefund = Boolean(wpDoc) || prePay.method === 'wallet';
      const maxWalletRefundableKes = wpDoc
        ? minorToKes(Number(wpDoc.amountMinor) || 0)
        : Number(prePay.walletAmount ?? (prePay.method === 'wallet' ? prePay.amount : 0)) || 0;
      const targetWalletId =
        isWalletEligibleRefund && maxWalletRefundableKes > 0
          ? wpDoc?.walletId || (prePay.customerId ? String(prePay.customerId) : '')
          : '';
      const wRef = targetWalletId ? walletDocRef(businessId, targetWalletId) : null;
      const walletPostingRef = targetWalletId ? buildPostingReference('reversal', `${paymentId}:${refundKey}`) : '';

      const [paySnap, refundMarkerSnap, bookingSnap, receiptSnap, custSnap, earnSnap, wSnap, preparedWalletRev] =
        await Promise.all([
          tx.get(paymentRef),
          tx.get(refundMarkerRef),
          bookingRef ? tx.get(bookingRef) : Promise.resolve(null),
          receiptRef ? tx.get(receiptRef) : Promise.resolve(null),
          custRef ? tx.get(custRef) : Promise.resolve(null),
          earnRef ? tx.get(earnRef) : Promise.resolve(null),
          wRef ? tx.get(wRef) : Promise.resolve(null),
          walletPostingRef ? prepareLedgerPostingInTx(tx, businessId, walletPostingRef) : Promise.resolve(null),
        ]);

      if (!paySnap.exists) throw new Error('Payment record not found');
      const pay = paySnap.data()!;

      if (refundMarkerSnap.exists) {
        return {
          duplicate: true,
          refundAmount: Number(refundMarkerSnap.data()?.details?.refundAmount) || 0,
          pointsReversed: Number(refundMarkerSnap.data()?.details?.pointsReversed) || 0,
          status: pay.status,
        };
      }

      const originalCash = Number(pay.cashAmount ?? pay.amount) || 0;
      const alreadyRefunded = Number(pay.refundedAmount) || 0;
      const maxRefundable = Math.max(0, Number((originalCash - alreadyRefunded).toFixed(2)));
      if (maxRefundable <= 0 || pay.status === 'refunded') {
        throw new Error('This payment has already been fully refunded.');
      }

      const refundAmount = rawAmount !== null && !isNaN(rawAmount) ? Number(rawAmount.toFixed(2)) : maxRefundable;
      if (refundAmount <= 0 || refundAmount > maxRefundable) {
        throw new Error(`Refund amount must be between KES 0.01 and KES ${maxRefundable.toFixed(2)}.`);
      }

      const newRefundedTotal = Number((alreadyRefunded + refundAmount).toFixed(2));
      const isFullPaymentRefund = newRefundedTotal >= originalCash - 0.01;
      const newPayStatus = isFullPaymentRefund ? 'refunded' : 'PARTIAL_REFUND';

      tx.update(paymentRef, {
        status: newPayStatus,
        refundedAmount: newRefundedTotal,
        refundReason: reason,
        refundedBy: uid,
        refundedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (receiptSnap?.exists && receiptRef) {
        tx.update(receiptRef, {
          status: isFullPaymentRefund ? 'REFUNDED' : 'ISSUED',
          refundedAmount: newRefundedTotal,
          refundReason: reason,
          refundedBy: uid,
          refundedAt: FieldValue.serverTimestamp(),
        });
      }

      let pointsReversed = 0;
      if (bookingSnap?.exists && bookingRef) {
        const booking = bookingSnap.data()!;
        const bal = computeCanonicalBookingBalances(booking);
        const updatedCashPaid = Math.max(0, Number((bal.existingCashPaid - refundAmount).toFixed(2)));
        const updatedOutstanding = Math.max(0, Number((bal.netCollectibleAmount - updatedCashPaid).toFixed(2)));
        const updatedPaymentStatus =
          updatedCashPaid <= 0 && newRefundedTotal >= originalCash - 0.01 && bal.existingLoyaltyDiscount === 0
            ? 'REFUNDED'
            : updatedOutstanding <= 0.5
            ? 'PAID'
            : updatedCashPaid > 0
            ? 'PARTIAL'
            : 'PENDING';

        tx.update(bookingRef, {
          paidCashAmount: updatedCashPaid,
          cashAmountPaid: updatedCashPaid,
          outstandingBalance: updatedOutstanding,
          amountPaid: Number((updatedCashPaid + bal.existingLoyaltyDiscount).toFixed(2)),
          paymentStatus: updatedPaymentStatus,
          ...(isFullPaymentRefund && updatedCashPaid === 0 ? { refundedAt: FieldValue.serverTimestamp() } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });

        // Compute proportional loyalty reversal if earn points were previously awarded on this booking
        const earnedPts =
          (earnSnap?.exists ? Number(earnSnap.data()?.points) || 0 : 0) ||
          Number(booking.loyaltyPointsEarned) ||
          0;
        if (earnedPts > 0 && originalCash > 0) {
          const proportion = Math.min(1, refundAmount / Math.max(originalCash, bal.netCollectibleAmount || originalCash));
          pointsReversed = Math.min(earnedPts, Math.max(1, Math.round(earnedPts * proportion)));
        }
      }

      if (custSnap?.exists && custRef) {
        const cust = custSnap.data()!;
        const currentSpent = Number(cust.totalSpent) || 0;
        const newSpent = Math.max(0, Number((currentSpent - refundAmount).toFixed(2)));
        const currentPts = Number(cust.loyaltyPoints) || 0;
        const currentLifetime = Number(cust.lifetimePoints) || currentPts;
        const newPts = Math.max(0, currentPts - pointsReversed);
        const newLifetime = Math.max(0, currentLifetime - pointsReversed);

        tx.update(custRef, {
          totalSpent: newSpent,
          'stats.totalPaidAmount': newSpent,
          loyaltyPoints: newPts,
          lifetimePoints: newLifetime,
          membershipTier: calculateTier(newLifetime),
          'stats.availablePoints': newPts,
          updatedAt: FieldValue.serverTimestamp(),
        });

        if (pointsReversed > 0) {
          const revLedgerRef = adminDb!.collection('loyaltyTransactions').doc(`rev_${refundLedgerId}`);
          tx.set(revLedgerRef, {
            id: revLedgerRef.id,
            businessId,
            customerId: custRef.id,
            customerName: pay.customerName || cust.name || 'Customer',
            customerPhone: pay.customerPhone || cust.phone || '',
            type: 'REFUND_REVERSAL',
            points: -pointsReversed,
            source: 'payment_refund_reversal',
            rideId: pay.bookingId || null,
            bookingId: pay.bookingId || null,
            bookingCode: pay.bookingCode || null,
            paymentId,
            idempotencyKey: revLedgerRef.id,
            description: `Reversed ${pointsReversed} pts due to KES ${refundAmount} refund on ${pay.receiptNumber || paymentId}`,
            balanceBefore: currentPts,
            balanceAfter: newPts,
            createdBy: email || uid,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      }

      // Atomic Digital Wallet Reversal Credit ONLY up to the wallet portion paid on this payment
      let walletCreditedKes = 0;
      const walletRefundCap = Math.max(0, Number(Math.min(refundAmount, maxWalletRefundableKes).toFixed(2)));
      if (isWalletEligibleRefund && walletRefundCap > 0 && targetWalletId && wRef && wSnap && preparedWalletRev && walletPostingRef) {
        const refundMinor = parseKesToMinor(walletRefundCap);
        const { exists: walletExists, account: walletAccount } = readWalletInTxOrDefault(wSnap, {
          businessId,
          customerId: targetWalletId,
          userId: wpDoc?.userId || null,
          customerName: pay.customerName || 'Customer',
          customerPhone: pay.customerPhone || '',
          canonicalPhone: '',
        });
        const revRes = commitLedgerAndJournalInTx(tx, {
          businessId,
          wallet: walletAccount,
          walletExists,
          walletRef: wRef,
          customerRef: custSnap?.exists ? custRef : null,
          customerExists: Boolean(custSnap?.exists),
          prepared: preparedWalletRev,
          type: 'REVERSAL_CREDIT',
          direction: 'CREDIT',
          amountMinor: refundMinor,
          sourceType: 'REVERSAL',
          sourceId: paymentId,
          postingReference: walletPostingRef,
          originalJournalId: wpDoc?.journalId || null,
          journalLines: [
            {
              accountType: 'RENTAL_SERVICE_REVENUE',
              accountCode: accountCodeFor(businessId, 'RENTAL_SERVICE_REVENUE'),
              direction: 'DEBIT',
              amountMinor: refundMinor,
            },
            {
              accountType: 'CUSTOMER_PREPAID_LIABILITY',
              accountCode: accountCodeFor(businessId, 'CUSTOMER_PREPAID_LIABILITY'),
              direction: 'CREDIT',
              amountMinor: refundMinor,
            },
          ],
          relatedBookingId: pay.bookingId || null,
          relatedBookingCode: pay.bookingCode || null,
          description: `Wallet refund reversal for ${pay.receiptNumber || paymentId}: ${reason}`,
          actorUid: uid,
          actorType: 'staff',
        });
        if (wpRef && isFullPaymentRefund) {
          tx.update(wpRef, { status: 'REVERSED', updatedAt: FieldValue.serverTimestamp() });
        }
        walletCreditedKes = minorToKes(refundMinor);
        void revRes;
      }

      tx.set(refundMarkerRef, {
        id: refundMarkerRef.id,
        businessId,
        action: 'PAYMENT_REFUND',
        entityType: 'payment',
        entityId: paymentId,
        performedByUid: uid,
        performedByEmail: email || 'staff',
        details: {
          paymentId,
          bookingId: pay.bookingId || null,
          receiptId: pay.receiptId || null,
          receiptNumber: pay.receiptNumber || null,
          refundAmount,
          walletCreditedKes,
          newPayStatus,
          pointsReversed,
          reason,
        },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        duplicate: false,
        refundAmount,
        walletCreditedKes,
        pointsReversed,
        status: newPayStatus,
      };
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: unknown) {
    console.error('Payment refund error:', error instanceof Error ? error.message : error);
    const msg = error instanceof Error && (
      error.message.includes('already been fully refunded') ||
      error.message.includes('Refund amount must be')
    )
      ? error.message
      : 'Refund could not be completed. Verify payment status before retrying.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
