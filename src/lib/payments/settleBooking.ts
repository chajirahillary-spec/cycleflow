import { createHash } from 'crypto';
import { DocumentReference, DocumentSnapshot, FieldValue, Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { calculateRideLoyaltyPoints, calculateTier, getLoyaltyConfig } from '@/lib/loyaltyEngine';
import { calculateLoyaltyRedemption, DEFAULT_KES_PER_POINT } from '@/lib/loyaltyMeter';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';
import { isRealMpesaReceipt, sanitizeMpesaReceipt } from '@/lib/mpesa/receipt';
import {
  ReceiptCounterState,
  commitReceiptIssueInTx,
  prepareReceiptCounterInTx,
} from '@/lib/receipts/issueReceipt';

export class ConflictSettlementError extends Error {
  status = 409;
}

export interface SettlementCustomerState {
  customerRef: DocumentReference | null;
  custSnap: DocumentSnapshot | null;
  duplicateDocs: DocumentSnapshot[];
  earnLedgerRef: DocumentReference;
  earnLedgerExists: boolean;
  receiptCounter: ReceiptCounterState;
  loyaltyKesPerPoint?: number;
  loyaltyMinPoints?: number;
}

export interface BookingSettlementTxParams {
  businessId: string;
  bookingId: string;
  bookingRef: DocumentReference;
  booking: FirebaseFirestore.DocumentData;
  customerState: SettlementCustomerState;
  /** Override gross fare when settling synchronously during return-bike / add-drinks / cancel-swap */
  grossFareOverride?: number;
  /** Override rental duration (minutes) when settling during return */
  durationMinutesOverride?: number;
  /** Monetary amount received for this settlement call (KES). Defaults to remaining net collectible due. */
  amountReceived?: number | null;
  /** Requested payment method: 'cash' | 'mpesa' | 'card' | 'loyalty_points' | 'mixed' | 'other' */
  paymentMethod?: string;
  /** Validated Safaricom M-Pesa receipt code (for manual or STK M-Pesa) */
  mpesaReceiptNumber?: string | null;
  mpesaCheckoutRequestId?: string | null;
  /** Optional customer loyalty redemption during settlement */
  redeemLoyalty?: boolean;
  pointsToRedeem?: number;
  loyaltyDiscountAmount?: number;
  loyaltyRewards?: any[];
  loyaltyRules?: any[];
  /** Audit actor & notes */
  recordedBy: string;
  notes?: string;
  /** Optional deterministic idempotency key for payment + receipt doc IDs */
  idempotencyKey?: string;
  /** True for add-drinks/incremental charge where booking may be partially settled or newly added to */
  isIncrementalCharge?: boolean;
  /** Override whether rentalStatsCounted should bump totalRentals on completion */
  skipRentalCountIncrement?: boolean;
  /** Optional extra fields to merge onto booking update (e.g. return fields) */
  bookingExtraUpdates?: Record<string, any>;
  /** Optional builder receiving the newly minted sequential receipt before writing the booking update */
  buildExtraBookingUpdates?: (issuedReceipt: { receiptId: string; receiptNumber: string }) => Record<string, unknown>;
  /** Itemized split breakdown for mixed/split settlements */
  walletAmountDelta?: number;
  cashAmountDelta?: number;
  mpesaAmountDelta?: number;
  paymentAllocations?: Array<{ method: string; amount: number; reference?: string | null; status?: string }>;
}

export interface BookingSettlementResult {
  paymentId: string;
  receiptId: string;
  receiptNumber: string;
  cashCollected: number;
  loyaltyDiscountApplied: number;
  pointsRedeemed: number;
  pointsEarned: number;
  newCashPaid: number;
  netCollectibleAmount: number;
  outstandingBalance: number;
  fullyPaid: boolean;
  paymentMethod: string;
  mpesaReceiptNumber: string | null;
  totalRentalsIncremented: boolean;
}

/**
 * Pure helper to compute authoritative booking financial summary from stored fields.
 */
export function computeCanonicalBookingBalances(booking: FirebaseFirestore.DocumentData, grossOverride?: number) {
  const grossFare = Number(
    grossOverride !== undefined ? grossOverride : (booking.totalFare ?? booking.amountExpected ?? 0)
  ) || 0;
  const existingLoyaltyDiscount = Number(booking.loyaltyDiscountAmount) || 0;
  const existingCashPaid =
    booking.paidCashAmount !== undefined && booking.paidCashAmount !== null
      ? Number(booking.paidCashAmount) || 0
      : booking.cashAmountPaid !== undefined && booking.cashAmountPaid !== null
      ? Number(booking.cashAmountPaid) || 0
      : Math.max(0, (Number(booking.amountPaid) || 0) - existingLoyaltyDiscount);

  const netCollectibleAmount = Math.max(0, Number((grossFare - existingLoyaltyDiscount).toFixed(2)));
  const outstandingBalance = Math.max(0, Number((netCollectibleAmount - existingCashPaid).toFixed(2)));
  return {
    grossFare,
    existingLoyaltyDiscount,
    existingCashPaid,
    netCollectibleAmount,
    outstandingBalance,
  };
}

/**
 * Phase 1 (READ-ONLY) for booking settlement inside a Firestore transaction.
 * Call BEFORE any transaction writes.
 */
export async function prepareBookingSettlementInTx(
  transaction: Transaction,
  businessId: string,
  bookingId: string,
  bookingCustomerId?: string | null,
  bookingCustomerPhone?: string | null,
  codePrefixHint?: string | null
): Promise<SettlementCustomerState> {
  if (!adminDb) throw new Error('Database not initialized');

  const customersCol = adminDb.collection('customers');
  const directRef = bookingCustomerId ? customersCol.doc(bookingCustomerId) : null;
  const phoneKeys = bookingCustomerPhone ? generatePhoneLookupKeys(bookingCustomerPhone).slice(0, 30) : [];
  const phoneQ =
    phoneKeys.length > 0
      ? customersCol.where('businessId', '==', businessId).where('phone', 'in', phoneKeys).limit(10)
      : null;

  const earnLedgerRef = adminDb.collection('loyaltyTransactions').doc(`earn_booking_${bookingId}`);

  const [directSnap, phoneSnap, earnSnap, receiptCounter, loyaltyCfg] = await Promise.all([
    directRef ? transaction.get(directRef) : Promise.resolve(null),
    phoneQ ? transaction.get(phoneQ) : Promise.resolve(null),
    transaction.get(earnLedgerRef),
    prepareReceiptCounterInTx(transaction, businessId, codePrefixHint),
    getLoyaltyConfig(businessId).catch(() => null),
  ]);

  const candidates: DocumentSnapshot[] = [];
  if (directSnap && directSnap.exists && directSnap.data()?.status !== 'ARCHIVED') {
    candidates.push(directSnap);
  }
  if (phoneSnap && !phoneSnap.empty) {
    for (const d of phoneSnap.docs) {
      if (d.data()?.status !== 'ARCHIVED' && !candidates.some((c) => c.id === d.id)) {
        candidates.push(d);
      }
    }
  }

  let customerRef: DocumentReference | null = null;
  let custSnap: DocumentSnapshot | null = null;
  let duplicateDocs: DocumentSnapshot[] = [];

  if (candidates.length > 0) {
    candidates.sort((a, b) => {
      const ptsDiff = (Number(b.data()?.loyaltyPoints) || 0) - (Number(a.data()?.loyaltyPoints) || 0);
      if (ptsDiff !== 0) return ptsDiff;
      return (Number(b.data()?.totalRentals) || 0) - (Number(a.data()?.totalRentals) || 0);
    });
    custSnap = candidates[0];
    customerRef = custSnap.ref;
    duplicateDocs = candidates.slice(1);
  }

  return {
    customerRef,
    custSnap,
    duplicateDocs,
    earnLedgerRef,
    earnLedgerExists: earnSnap.exists,
    receiptCounter,
    loyaltyKesPerPoint: loyaltyCfg?.conversion?.kesPerPoint ?? DEFAULT_KES_PER_POINT,
    loyaltyMinPoints: loyaltyCfg?.conversion?.minPointsToRedeem,
  };
}

/**
 * Phase 2 (WRITES ONLY) of unified booking payment settlement inside a Firestore transaction.
 * Enforces:
 * - Strict 409 guard against double-settling an already PAID booking
 * - Strict separation of `paidCashAmount` vs `loyaltyDiscountAmount`
 * - Canonical `receipts/{id}` issuance (`RCP-{PREFIX}-{YYYYMM}-{SEQ:06d}`)
 * - One-time `customer.totalSpent` and `customer.totalRentals` update
 * - Deterministic idempotent loyalty EARN (`earn_booking_${bookingId}`) ONLY when PAID
 */
export function commitBookingSettlementInTx(
  transaction: Transaction,
  params: BookingSettlementTxParams
): BookingSettlementResult {
  if (!adminDb) throw new Error('Database not initialized');

  const {
    businessId,
    bookingId,
    bookingRef,
    booking,
    customerState,
    grossFareOverride,
    durationMinutesOverride,
    amountReceived,
    paymentMethod = 'cash',
    mpesaReceiptNumber,
    mpesaCheckoutRequestId,
    redeemLoyalty = false,
    pointsToRedeem = 0,
    loyaltyDiscountAmount = 0,
    loyaltyRewards = [],
    loyaltyRules = [],
    recordedBy,
    notes,
    idempotencyKey,
    isIncrementalCharge = false,
    skipRentalCountIncrement = false,
    bookingExtraUpdates = {},
    buildExtraBookingUpdates,
    walletAmountDelta,
    cashAmountDelta,
    mpesaAmountDelta,
    paymentAllocations,
  } = params;

  if (!isIncrementalCharge && booking.paymentStatus === 'PAID') {
    throw new ConflictSettlementError('Booking is already marked as PAID. Duplicate settlement blocked.');
  }
  if (booking.bookingStatus === 'EXPIRED' || (booking.bookingStatus === 'CANCELLED' && booking.cancellationType !== 'partial_swap' && !grossFareOverride)) {
    throw new ConflictSettlementError(`Cannot settle payment for booking with status '${booking.bookingStatus}'.`);
  }

  const bal = computeCanonicalBookingBalances(booking, grossFareOverride);
  const grossFare = bal.grossFare;

  // 1. Optional Loyalty Redemption
  let pointsDeducted = 0;
  let newDiscountDelta = 0;
  const { customerRef, custSnap, duplicateDocs } = customerState;

  const currentPoints = Math.max(
    custSnap?.exists ? Number(custSnap.data()?.loyaltyPoints) || 0 : 0,
    ...duplicateDocs.map((d) => Number(d.data()?.loyaltyPoints) || 0)
  );
  const currentLifetime = Math.max(
    currentPoints,
    custSnap?.exists ? Number(custSnap.data()?.lifetimePoints) || 0 : 0,
    ...duplicateDocs.map((d) => Number(d.data()?.lifetimePoints) || 0)
  );

  const effectiveKesPerPoint = customerState.loyaltyKesPerPoint ?? DEFAULT_KES_PER_POINT;

  if (redeemLoyalty && custSnap?.exists && bal.outstandingBalance > 0) {
    const requestedDiscountKes =
      loyaltyDiscountAmount && Number(loyaltyDiscountAmount) > 0
        ? Math.floor(Number(loyaltyDiscountAmount))
        : undefined;
    const ruleCalc = calculateLoyaltyRedemption({
      availablePoints: currentPoints,
      totalFare: bal.outstandingBalance,
      baseRentalFare: booking.baseRentalFare ?? bal.outstandingBalance,
      durationMinutes: durationMinutesOverride ?? booking.durationMinutes,
      rentalType: booking.rentalType,
      hourlyRate: booking.hourlyRate || 50,
      rewards: loyaltyRewards,
      kesPerPoint: effectiveKesPerPoint,
      minPointsToRedeem: customerState.loyaltyMinPoints,
      requestedPoints: pointsToRedeem > 0 ? Math.floor(pointsToRedeem) : undefined,
      requestedDiscountKes: pointsToRedeem > 0 ? undefined : requestedDiscountKes,
      redeemActive: true,
    });
    if (ruleCalc.canRedeem && ruleCalc.pointsToRedeem > 0 && ruleCalc.discountToApply > 0) {
      pointsDeducted = Math.min(ruleCalc.pointsToRedeem, currentPoints);
      newDiscountDelta = Math.min(ruleCalc.discountToApply, bal.outstandingBalance);
    }
  }

  const totalDiscountRecorded = Number((bal.existingLoyaltyDiscount + newDiscountDelta).toFixed(2));
  const netCollectibleAmount = Math.max(0, Number((grossFare - totalDiscountRecorded).toFixed(2)));
  const cashRemainingBeforeThis = Math.max(0, Number((netCollectibleAmount - bal.existingCashPaid).toFixed(2)));

  let cashCollected =
    amountReceived !== undefined && amountReceived !== null && !isNaN(Number(amountReceived))
      ? Math.max(0, Number(Number(amountReceived).toFixed(2)))
      : cashRemainingBeforeThis;

  // Clamp cash collected to remaining due when caller requests loyalty_points or full payment
  if (paymentMethod === 'loyalty_points' && cashRemainingBeforeThis === 0) {
    cashCollected = 0;
  }

  const newCashPaid = Number((bal.existingCashPaid + cashCollected).toFixed(2));
  const outstandingBalance = Math.max(0, Number((netCollectibleAmount - newCashPaid).toFixed(2)));
  const fullyPaid = outstandingBalance <= 0.5; // allow 0.5 KES rounding tolerance

  // 2. Method & Safaricom M-Pesa Receipt Validation
  let finalMethod = paymentMethod;
  const walletDelta =
    walletAmountDelta !== undefined
      ? Math.max(0, Number(walletAmountDelta) || 0)
      : paymentMethod === 'wallet'
      ? cashCollected
      : 0;
  const mpesaDelta =
    mpesaAmountDelta !== undefined
      ? Math.max(0, Number(mpesaAmountDelta) || 0)
      : paymentMethod === 'mpesa'
      ? cashCollected
      : 0;
  const cashDelta =
    cashAmountDelta !== undefined
      ? Math.max(0, Number(cashAmountDelta) || 0)
      : paymentMethod === 'cash'
      ? cashCollected
      : 0;

  const activeMonetaryLegs = [walletDelta > 0, cashDelta > 0, mpesaDelta > 0].filter(Boolean).length;
  if (pointsDeducted > 0 || activeMonetaryLegs > 1) {
    finalMethod = cashCollected > 0 ? 'mixed' : 'loyalty_points';
  }
  const isMpesaCash =
    (mpesaDelta > 0 || paymentMethod === 'mpesa' || (finalMethod === 'mixed' && booking.secondaryPaymentMethod === 'mpesa')) &&
    cashCollected > 0;

  const rawMpesa = typeof mpesaReceiptNumber === 'string' ? mpesaReceiptNumber.trim().toUpperCase() : '';
  if (isMpesaCash && rawMpesa && !isRealMpesaReceipt(rawMpesa, booking.bookingCode)) {
    throw new Error('Enter a valid 10-character Safaricom M-Pesa receipt code (e.g. UA28K7XYZ1).');
  }
  const validatedMpesaReceipt = isMpesaCash
    ? sanitizeMpesaReceipt(rawMpesa, booking.bookingCode) ||
      sanitizeMpesaReceipt(booking.mpesaReceiptNumber, booking.bookingCode)
    : sanitizeMpesaReceipt(booking.mpesaReceiptNumber, booking.bookingCode);

  // 3. Deterministic Payment ID & Immutable Receipt (`RCP-...`)
  const paymentDocId = idempotencyKey
    ? `pay_${createHash('sha1').update(`${businessId}:${bookingId}:${idempotencyKey}`).digest('hex')}`
    : adminDb.collection('payments').doc().id;
  const paymentRef = adminDb.collection('payments').doc(paymentDocId);

  const issuedReceipt = commitReceiptIssueInTx(
    transaction,
    customerState.receiptCounter,
    {
      businessId,
      paymentId: paymentDocId,
      bookingId,
      bookingCode: booking.bookingCode || null,
      customerId: customerRef?.id || booking.customerId || null,
      customerName: booking.customerName || 'Customer',
      customerPhone: booking.customerPhone || null,
      method: finalMethod,
      amount: cashCollected,
      discountSettled: newDiscountDelta,
      walletAmount: walletDelta,
      cashAmount: cashDelta,
      mpesaAmount: mpesaDelta,
      loyaltyDiscountAmount: newDiscountDelta,
      loyaltyPointsUsed: pointsDeducted,
      allocations: paymentAllocations,
      currency: 'KES',
      mpesaReceiptNumber: isMpesaCash ? validatedMpesaReceipt : null,
      mpesaCheckoutRequestId: mpesaCheckoutRequestId || null,
      recordedBy,
      notes: notes || null,
    },
    1
  );

  // 4. Loyalty Points Earned — ONLY when booking is fully PAID and not already awarded
  let pointsEarned = 0;
  let earnedDurationMins = 0;
  const alreadyAwardedOnBooking = Number(booking.loyaltyPointsEarned) > 0 || customerState.earnLedgerExists;

  if (fullyPaid && !booking.isGroupBooking && !alreadyAwardedOnBooking) {
    if (Number(booking.pendingGroupBonusPoints) > 0) {
      pointsEarned = Number(booking.pendingGroupBonusPoints);
    } else {
      let durationMins = durationMinutesOverride ?? booking.durationMinutes;
      if (typeof durationMins !== 'number' || isNaN(durationMins)) {
        const start = booking.actualStartAt?.toDate?.() ?? booking.scheduledStartAt?.toDate?.();
        const end = booking.actualReturnAt?.toDate?.() ?? new Date();
        durationMins = start && end ? Math.max(0, (end.getTime() - start.getTime()) / 60000) : 0;
      }
      earnedDurationMins = Math.round(durationMins);
      const isDaily = booking.rentalType === 'daily';
      const hourlyRule = loyaltyRules.find((r: any) => r.type === 'HOURLY_RIDE');
      const dailyRule = loyaltyRules.find((r: any) => r.type === 'FULL_DAY_RIDE');

      pointsEarned = calculateRideLoyaltyPoints({
        durationMinutes: earnedDurationMins,
        rentalType: booking.rentalType || (isDaily ? 'daily' : 'hourly'),
        isDaily,
        hourlyRatePoints: hourlyRule?.points,
        dailyRatePoints: dailyRule?.points,
        amountPaid: newCashPaid + totalDiscountRecorded,
        totalFare: grossFare,
        hourlyRate: booking.hourlyRate || 50,
      });
    }
  }

  // 5. Update Customer Record (spend only from verified monetary cashCollected, rentals only once)
  const effectivePostStatus = bookingExtraUpdates.bookingStatus || booking.bookingStatus;
  const isPostRideDone =
    effectivePostStatus === 'COMPLETED' ||
    effectivePostStatus === 'PAYMENT_PENDING' ||
    (effectivePostStatus === 'CANCELLED' && booking.cancellationType === 'partial_swap');
  const shouldIncrementRentals =
    !skipRentalCountIncrement &&
    fullyPaid &&
    isPostRideDone &&
    !booking.rentalStatsCounted &&
    !booking.totalRentalsIncremented;

  if (custSnap?.exists && customerRef) {
    const custData = custSnap.data()!;
    const currentRentals = Number(custData.totalRentals) || 0;
    const newTotalRentals = shouldIncrementRentals ? currentRentals + 1 : currentRentals;
    const currentTotalSpent = Number(custData.totalSpent) || 0;
    const newTotalSpent = Number((currentTotalSpent + cashCollected).toFixed(2));
    const newBalance = Math.max(0, currentPoints - pointsDeducted + pointsEarned);
    const newLifetime = currentLifetime + pointsEarned;
    const newTier = calculateTier(newLifetime);

    const redemptionCostKES = Number(newDiscountDelta.toFixed(2));
    const currentRedemptionCost = Number(custData.loyaltyRedemptionCostKES) || 0;
    const newRedemptionCost = Number((currentRedemptionCost + redemptionCostKES).toFixed(2));
    const newNetProfitKES = Number((newTotalSpent - newRedemptionCost).toFixed(2));

    const custPatch: Record<string, any> = {
      loyaltyPoints: newBalance,
      lifetimePoints: newLifetime,
      membershipTier: newTier,
      totalRentals: newTotalRentals,
      totalSpent: newTotalSpent,
      'stats.totalRentals': newTotalRentals,
      'stats.totalPaidAmount': newTotalSpent,
      'stats.availablePoints': newBalance,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (shouldIncrementRentals) {
      custPatch.lastRentalAt = FieldValue.serverTimestamp();
      if (earnedDurationMins > 0) {
        custPatch.totalMinutesRidden = (Number(custData.totalMinutesRidden) || 0) + earnedDurationMins;
      }
    }
    if (pointsDeducted > 0) {
      custPatch.loyaltyRedemptionCostKES = newRedemptionCost;
      custPatch.loyaltyNetProfitKES = newNetProfitKES;
    }
    transaction.update(customerRef, custPatch);

    for (const dupSnap of duplicateDocs) {
      transaction.update(dupSnap.ref, {
        loyaltyPoints: newBalance,
        lifetimePoints: newLifetime,
        membershipTier: newTier,
        totalRentals: newTotalRentals,
        totalSpent: newTotalSpent,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (pointsDeducted > 0) {
      const redeemDocId = `redeem_${bookingId}_${paymentDocId}`;
      const redeemRef = adminDb.collection('loyaltyTransactions').doc(redeemDocId);
      transaction.set(redeemRef, {
        id: redeemDocId,
        businessId,
        customerId: customerRef.id,
        customerName: booking.customerName || custData.name || 'Customer',
        customerPhone: booking.customerPhone || custData.phone || '',
        type: 'REDEEM',
        points: -pointsDeducted,
        monetaryEquivalentKes: newDiscountDelta,
        conversionRateKesPerPoint: effectiveKesPerPoint,
        source: 'payment_redemption',
        rideId: bookingId,
        bookingId,
        bookingCode: booking.bookingCode || null,
        paymentId: paymentDocId,
        idempotencyKey: redeemDocId,
        transactionRef: redeemDocId,
        actorEmail: recordedBy || null,
        description: `Redeemed ${pointsDeducted} pts (KES ${newDiscountDelta} discount at KES ${effectiveKesPerPoint}/pt) on booking #${booking.bookingCode || bookingId}`,
        balanceBefore: currentPoints,
        balanceAfter: currentPoints - pointsDeducted,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    if (pointsEarned > 0) {
      const isDaily = booking.rentalType === 'daily';
      transaction.set(customerState.earnLedgerRef, {
        id: customerState.earnLedgerRef.id,
        businessId,
        customerId: customerRef.id,
        customerName: booking.customerName || custData.name || 'Customer',
        customerPhone: booking.customerPhone || custData.phone || '',
        type: 'EARN',
        points: pointsEarned,
        source: isDaily ? 'completed_fullday_ride' : 'completed_hourly_ride',
        rideId: bookingId,
        bookingId,
        bookingCode: booking.bookingCode || null,
        paymentId: paymentDocId,
        idempotencyKey: `earn_booking_${bookingId}`,
        description: isDaily
          ? `Earned ${pointsEarned} pts for completed full-day ride (#${booking.bookingCode})`
          : `Earned ${pointsEarned} pts for ${earnedDurationMins} min(s) ride (#${booking.bookingCode})`,
        balanceBefore: currentPoints - pointsDeducted,
        balanceAfter: newBalance,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  } else {
    pointsEarned = 0;
  }

  // 6. Write Payment Ledger Document
  const canonicalPaymentRefCode = isMpesaCash
    ? validatedMpesaReceipt || issuedReceipt.receiptNumber
    : issuedReceipt.receiptNumber;

  transaction.set(paymentRef, {
    id: paymentDocId,
    businessId,
    bookingId,
    bookingCode: booking.bookingCode || null,
    customerId: customerRef?.id || booking.customerId || null,
    customerName: booking.customerName || 'Customer',
    customerPhone: booking.customerPhone || null,
    amount: cashCollected,
    cashAmount: cashCollected,
    walletAmount: walletDelta,
    physicalCashAmount: cashDelta,
    mpesaAmount: mpesaDelta,
    discountSettled: newDiscountDelta,
    loyaltyPointsUsed: pointsDeducted,
    ...(Array.isArray(paymentAllocations) && paymentAllocations.length > 0
      ? { allocations: paymentAllocations }
      : {}),
    currency: 'KES',
    method: finalMethod,
    ...(finalMethod === 'mixed' && paymentMethod !== 'mixed' ? { secondaryPaymentMethod: paymentMethod } : {}),
    receiptId: issuedReceipt.receiptId,
    receiptNumber: issuedReceipt.receiptNumber,
    reference: canonicalPaymentRefCode,
    transactionCode: isMpesaCash ? (validatedMpesaReceipt || null) : issuedReceipt.receiptNumber,
    ...(isMpesaCash
      ? {
          mpesaReceiptNumber: validatedMpesaReceipt || null,
          receiptPending: !validatedMpesaReceipt,
          ...(mpesaCheckoutRequestId ? { mpesaCheckoutRequestId } : {}),
        }
      : {}),
    notes:
      notes ||
      (pointsDeducted > 0
        ? `Settlement ${issuedReceipt.receiptNumber}: KES ${cashCollected} (${paymentMethod}) + ${pointsDeducted} loyalty pts (KES ${newDiscountDelta} discount)`
        : `Settlement ${issuedReceipt.receiptNumber}`),
    recordedBy,
    status: 'COMPLETED',
    timestamp: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  // 7. Update Booking Document with Strict Separation of Gross/Net/Cash/Discount & Receipt Links
  const totalPointsRedeemedRecorded = (Number(booking.loyaltyPointsRedeemed) || 0) + pointsDeducted;
  const totalWalletPaid = Number(((Number(booking.walletAmountPaid) || 0) + walletDelta).toFixed(2));
  const totalPhysicalCashPaid = Number(((Number(booking.cashCollectedAmount) || 0) + cashDelta).toFixed(2));
  const totalMpesaPaid = Number(((Number(booking.mpesaAmountPaid) || 0) + mpesaDelta).toFixed(2));
  const hasAnyPaymentYet = newCashPaid > 0 || totalDiscountRecorded > 0;
  const dynamicExtraUpdates = buildExtraBookingUpdates ? buildExtraBookingUpdates(issuedReceipt) : {};
  const bookingPatch: Record<string, any> = {
    ...bookingExtraUpdates,
    ...dynamicExtraUpdates,
    grossFare,
    totalFare: grossFare,
    netCollectibleAmount,
    paidCashAmount: newCashPaid,
    cashAmountPaid: newCashPaid,
    walletAmountPaid: totalWalletPaid,
    cashCollectedAmount: totalPhysicalCashPaid,
    mpesaAmountPaid: totalMpesaPaid,
    outstandingBalance,
    amountPaid: Number((newCashPaid + totalDiscountRecorded).toFixed(2)),
    loyaltyDiscountAmount: totalDiscountRecorded,
    ...(totalPointsRedeemedRecorded > 0 ? { loyaltyPointsRedeemed: totalPointsRedeemedRecorded } : {}),
    loyaltyPointsEarned: (Number(booking.loyaltyPointsEarned) || 0) + pointsEarned,
    paymentStatus: fullyPaid ? 'PAID' : hasAnyPaymentYet ? 'PARTIAL' : 'PENDING',
    checkoutStatus: fullyPaid ? 'PAID' : hasAnyPaymentYet ? 'PARTIALLY_PAID' : 'UNPAID',
    ...(fullyPaid && isPostRideDone ? { bookingStatus: effectivePostStatus === 'CANCELLED' ? 'CANCELLED' : 'COMPLETED' } : {}),
    paymentMethod: finalMethod,
    ...(finalMethod === 'mixed' && paymentMethod !== 'mixed' ? { secondaryPaymentMethod: paymentMethod } : {}),
    paymentReference: canonicalPaymentRefCode,
    transactionCode: isMpesaCash ? (validatedMpesaReceipt || issuedReceipt.receiptNumber) : issuedReceipt.receiptNumber,
    receiptIds: FieldValue.arrayUnion(issuedReceipt.receiptId),
    latestReceiptId: issuedReceipt.receiptId,
    latestReceiptNumber: issuedReceipt.receiptNumber,
    ...(isMpesaCash
      ? { mpesaReceiptNumber: validatedMpesaReceipt || null, mpesaReceiptPending: !validatedMpesaReceipt }
      : validatedMpesaReceipt
      ? { mpesaReceiptNumber: validatedMpesaReceipt, mpesaReceiptPending: false }
      : { mpesaReceiptPending: false }),
    ...(customerRef ? { customerId: customerRef.id } : {}),
    ...(shouldIncrementRentals ? { rentalStatsCounted: true, totalRentalsIncremented: true } : {}),
    ...(fullyPaid
      ? {
          paymentConfirmedAt: FieldValue.serverTimestamp(),
          paymentConfirmedBy: recordedBy,
        }
      : {}),
    updatedAt: FieldValue.serverTimestamp(),
  };

  transaction.update(bookingRef, bookingPatch);

  return {
    paymentId: paymentDocId,
    receiptId: issuedReceipt.receiptId,
    receiptNumber: issuedReceipt.receiptNumber,
    cashCollected,
    loyaltyDiscountApplied: newDiscountDelta,
    pointsRedeemed: pointsDeducted,
    pointsEarned,
    newCashPaid,
    netCollectibleAmount,
    outstandingBalance,
    fullyPaid,
    paymentMethod: finalMethod,
    mpesaReceiptNumber: isMpesaCash ? (validatedMpesaReceipt || null) : null,
    totalRentalsIncremented: shouldIncrementRentals,
  };
}
