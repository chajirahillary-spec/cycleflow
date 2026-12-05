/**
 * Applies an STK Push result (from the Daraja callback OR an STK Query) to Firestore — SERVER ONLY.
 *
 * Idempotent: Safaricom may deliver the callback more than once, and the status poller may
 * resolve the same transaction via STK Query. Every path runs inside a Firestore transaction
 * keyed on `mpesaTransactions/{CheckoutRequestID}`.
 *
 * PAYMENTS ARE CONTRIBUTIONS: a booking / POS sale can be settled by several payments (for example
 * a friend covering part of the fare, then the rider covering the rest, or an M-Pesa part plus a
 * cash part). Each confirmed payment is recorded as a contribution; the booking / sale only becomes
 * PAID once confirmed contributions (plus any loyalty discount) cover the total.
 *
 * On full settlement this mirrors the admin `confirm-payment` action in /api/bookings/[id]:
 * booking -> PAID/COMPLETED, loyalty points + tier, loyalty ledger entry, payments ledger entry.
 */

import { createHash } from 'crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { calculateRideLoyaltyPoints, calculateTier, getLoyaltyConfig } from '@/lib/loyaltyEngine';
import { generatePhoneLookupKeys, normalizeKenyanPhone } from '@/lib/phoneUtils';
import {
  ReceiptCounterState,
  commitReceiptIssueInTx,
  prepareReceiptCounterInTx,
} from '@/lib/receipts/issueReceipt';
import { computeGroupPaymentSummary } from '@/lib/payments/groupObligations';
import { classifyResultCode, classifyFailureCategory, friendlyResultMessage } from './daraja';
import {
  MPESA_RECEIPT_REGEX,
  isRealMpesaReceipt as isStrictMpesaReceipt,
} from './receipt';
import { handleWalletDepositStkOutcome } from '@/lib/wallet/deposits';
import { resolveMpesaTransactionPurpose } from './paymentSeparationPure';

export { MPESA_RECEIPT_REGEX };

export const MPESA_TX_COLLECTION = 'mpesaTransactions';

/** Smallest single contribution (KES) — Daraja STK Push & cash both accept from KES 1 upward. */
export const MIN_CONTRIBUTION_KES = 1;
/** Maximum confirmed contributions per booking / POS sale. */
export const MAX_CONTRIBUTIONS = 6;
/** Booking statuses that may be paid. */
export const PAYABLE_BOOKING_STATUSES = [
  'COMPLETED',
  'PAYMENT_PENDING',
  'ACTIVE',
  'CONFIRMED',
  'PENDING',
  'SCHEDULED',
];

export interface StkResultInput {
  checkoutRequestId: string;
  merchantRequestId?: string | null;
  resultCode: number;
  resultDesc: string;
  via: 'callback' | 'query';
  receiptNumber?: string | null;
  paidAmount?: number | null;
  paidPhone?: string | null;
  transactionDate?: string | null; // Daraja format YYYYMMDDHHmmss
  raw?: unknown;
}

export type ApplyOutcome =
  | 'not_found'
  | 'already_final'
  | 'receipt_backfilled'
  | 'failed_recorded'
  | 'paid'
  | 'duplicate_payment';

/** One confirmed payment toward a booking / POS sale. Stored on the parent doc for receipts. */
export interface ContributionEntry {
  id: string;
  method: 'mpesa' | 'cash';
  amount: number;
  payerName: string;
  payerPhoneMasked: string;
  isThirdParty: boolean;
  reference: string;
  officialReceiptNumber?: string;
  mpesaReceiptNumber?: string | null;
  paidAt: Timestamp;
}

/** Parses Daraja `CallbackMetadata.Item[]` into a plain object. */
export function parseCallbackMetadata(items: Array<{ Name: string; Value?: unknown }> | undefined) {
  const out: Record<string, unknown> = {};
  for (const it of items || []) out[it.Name] = it.Value;
  return {
    amount: out.Amount !== undefined ? Number(out.Amount) : null,
    receiptNumber: out.MpesaReceiptNumber ? String(out.MpesaReceiptNumber) : null,
    transactionDate: out.TransactionDate ? String(out.TransactionDate) : null,
    phone: out.PhoneNumber ? String(out.PhoneNumber) : null,
  };
}

/** Trim + upper-case a receipt code. Returns null for empty input. */
export function normalizeMpesaReceipt(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toUpperCase();
  return v ? v : null;
}

/**
 * True when `value` is a genuine Safaricom receipt and does not match an optional
 * booking/sale code or synthetic placeholder (`MP-XXXXXX`, `CONFIRMED`, `Receipt pending`, etc.).
 */
export function isRealMpesaReceipt(
  value: unknown,
  fallbackCode?: string | null
): value is string {
  if (isStrictMpesaReceipt(value, fallbackCode)) return true;
  const v = normalizeMpesaReceipt(value);
  if (!v) return false;
  // Daraja receipt codes are contiguous uppercase alphanumerics; reject spaces/hyphens (`MP-...`, `Receipt pending`, `BK-...`)
  // and synthetic status literals while still accommodating non-10-char Daraja codes if ever returned.
  if (!/^[A-Z0-9]{8,20}$/.test(v)) return false;
  if (v === 'CONFIRMED' || v === 'RECEIPTPENDING' || v === 'UNDEFINED') return false;
  if (fallbackCode) {
    const cleanFallback = fallbackCode.trim().toUpperCase().replace(/\s+/g, '');
    if (cleanFallback && v === cleanFallback) return false;
  }
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Balance helpers (shared by the STK route, the cash route and settlement)
// ─────────────────────────────────────────────────────────────────────────────

/** `0712345678` -> `0712 *** 678` (never store the full friend's number on the parent doc). */
export function maskPhone(phone: string | null | undefined): string {
  const n = normalizeKenyanPhone(phone || '');
  if (!n.isValid) return '';
  const national = `0${n.digitsOnly.slice(3)}`;
  return `${national.slice(0, 4)} *** ${national.slice(-3)}`;
}

export function isSamePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeKenyanPhone(a || '');
  const nb = normalizeKenyanPhone(b || '');
  return na.isValid && nb.isValid && na.digitsOnly === nb.digitsOnly;
}

/** Cash-equivalent balance still owed on a booking document. */
export function computeBookingBalance(b: FirebaseFirestore.DocumentData) {
  const total = Number(b.totalFare ?? b.amountExpected ?? 0) || 0;
  const loyaltyDiscount = Number(b.loyaltyDiscountAmount) || 0;
  // Prefer explicit paidCashAmount / cashAmountPaid; otherwise strip loyalty discount from amountPaid.
  const cashPaid =
    b.paidCashAmount !== undefined && b.paidCashAmount !== null
      ? Number(b.paidCashAmount) || 0
      : b.cashAmountPaid !== undefined && b.cashAmountPaid !== null
      ? Number(b.cashAmountPaid) || 0
      : Math.max(0, (Number(b.amountPaid) || 0) - loyaltyDiscount);
  const due = Math.max(0, total - loyaltyDiscount - cashPaid);
  return { total, loyaltyDiscount, cashPaid, due };
}

/** Balance still owed on a POS sale document. */
export function computePosBalance(s: FirebaseFirestore.DocumentData) {
  const total = Number(s.totalAmount) || 0;
  const cashPaid = s.paymentStatus === 'PAID' ? total : Math.max(0, Number(s.amountPaid) || 0);
  const due = Math.max(0, total - cashPaid);
  return { total, cashPaid, due };
}

/**
 * Validates a requested contribution amount against the remaining balance.
 * Returns the integer KES amount to charge, or throws a message string via the result.
 */
export function validateContributionAmount(
  requested: number | null | undefined,
  dueExact: number
): { ok: true; amount: number } | { ok: false; error: string } {
  const due = Math.ceil(dueExact);
  if (!Number.isFinite(due) || due < 1) return { ok: false, error: 'Nothing left to pay.' };
  if (requested === null || requested === undefined) return { ok: true, amount: due };
  const amount = Math.ceil(Number(requested));
  if (!Number.isFinite(amount) || amount < 1) return { ok: false, error: 'Enter a valid amount.' };
  if (amount > due) {
    return { ok: false, error: `Amount exceeds the remaining balance of KES ${due.toLocaleString()}.` };
  }
  if (amount < MIN_CONTRIBUTION_KES && amount !== due) {
    return { ok: false, error: `Minimum payment is KES ${MIN_CONTRIBUTION_KES} (unless it clears the balance).` };
  }
  return { ok: true, amount };
}

/** Looks up the rider's customer docs (outside transactions — queries are not allowed inside). */
async function resolveBookingCustomerRefs(
  db: FirebaseFirestore.Firestore,
  bookingRef: FirebaseFirestore.DocumentReference
) {
  let customerRef: FirebaseFirestore.DocumentReference | null = null;
  const extraCustomerRefs: FirebaseFirestore.DocumentReference[] = [];
  const preBooking = (await bookingRef.get()).data();
  if (preBooking?.customerId) {
    customerRef = db.collection('customers').doc(preBooking.customerId);
    if (!(await customerRef.get()).exists) customerRef = null;
  }
  if (preBooking?.customerPhone) {
    const keys = generatePhoneLookupKeys(preBooking.customerPhone).slice(0, 30);
    if (keys.length) {
      const snap = await db
        .collection('customers')
        .where('businessId', '==', preBooking.businessId)
        .where('phone', 'in', keys)
        .limit(5)
        .get();
      for (const doc of snap.docs) {
        if (!customerRef) {
          customerRef = doc.ref;
        } else if (doc.id !== customerRef.id) {
          extraCustomerRefs.push(doc.ref);
        }
      }
    }
  }
  return { customerRef, extraCustomerRefs };
}

// ─────────────────────────────────────────────────────────────────────────────
// Booking / POS contribution settlement (transaction-scoped writers)
// ─────────────────────────────────────────────────────────────────────────────

interface ContributionCommon {
  method: 'mpesa' | 'cash';
  paidAmount: number;
  resolvedRefCode: string;
  receiptNumber?: string | null;
  payerPhone: string;
  payerName?: string | null;
  /** Doc id used for the contribution entry (CheckoutRequestID for M-Pesa, ledger id for cash). */
  contributionId: string;
  checkoutRequestId?: string;
  recordedBy: string;
  paymentRef: FirebaseFirestore.DocumentReference;
}

interface BookingContributionParams extends ContributionCommon {
  db: FirebaseFirestore.Firestore;
  bookingId: string;
  bookingRef: FirebaseFirestore.DocumentReference;
  booking: FirebaseFirestore.DocumentData;
  custSnap: FirebaseFirestore.DocumentSnapshot | null;
  customerRef: FirebaseFirestore.DocumentReference | null;
  extraCustomerRefs: FirebaseFirestore.DocumentReference[];
  receiptCounter: ReceiptCounterState;
  earnLedgerRef: FirebaseFirestore.DocumentReference;
  earnLedgerExists: boolean;
  txLoyaltyPoints: number;
  txLoyaltyDiscount: number;
  loyaltyKesPerPoint?: number;
  hourlyRatePoints?: number;
  dailyRatePoints?: number;
}

interface ContributionResult {
  fullyPaid: boolean;
  newCashPaid: number;
  balanceRemaining: number;
  overpaid: number;
  contributionCount: number;
  receiptId: string;
  receiptNumber: string;
}

function buildContributionEntry(
  p: ContributionCommon,
  parentCustomerPhone: string | null | undefined,
  parentCustomerName: string,
  refOverride?: string,
  officialReceiptNumber?: string
): ContributionEntry {
  const isThirdParty = !!parentCustomerPhone && !isSamePhone(p.payerPhone, parentCustomerPhone);
  const official = officialReceiptNumber || refOverride || p.resolvedRefCode;
  return {
    id: p.contributionId,
    method: p.method,
    amount: p.paidAmount,
    payerName: (p.payerName && p.payerName.trim()) || (isThirdParty ? 'Friend' : parentCustomerName),
    payerPhoneMasked: maskPhone(p.payerPhone),
    isThirdParty,
    reference: refOverride || p.resolvedRefCode,
    ...(official ? { officialReceiptNumber: official } : {}),
    ...(p.method === 'mpesa' ? { mpesaReceiptNumber: p.receiptNumber || null } : {}),
    paidAt: Timestamp.now(),
  };
}

function summarizeMethod(
  existing: ContributionEntry[] | undefined,
  method: 'mpesa' | 'cash',
  hasLoyalty: boolean
): 'mpesa' | 'cash' | 'mixed' {
  const methods = new Set<string>((existing || []).map((c) => c.method));
  methods.add(method);
  if (hasLoyalty || methods.size > 1) return 'mixed';
  return method;
}

/** Writes one contribution into a booking. Must be called inside a transaction, after all reads. */
function writeBookingContribution(
  t: FirebaseFirestore.Transaction,
  p: BookingContributionParams
): ContributionResult {
  const { db, booking, bookingRef, bookingId, custSnap, customerRef, extraCustomerRefs } = p;

  const totalFareDue = Number(booking.totalFare ?? booking.amountExpected ?? 0);
  const existingLoyaltyDiscount = Number(booking.loyaltyDiscountAmount) || 0;
  const txLoyaltyPoints = !existingLoyaltyDiscount ? p.txLoyaltyPoints : 0;
  const txLoyaltyDiscount = !existingLoyaltyDiscount ? p.txLoyaltyDiscount : 0;
  const effectiveLoyaltyDiscount = existingLoyaltyDiscount + txLoyaltyDiscount;
  const effectiveCashDue = Math.max(0, totalFareDue - effectiveLoyaltyDiscount);

  const previousCash =
    booking.paidCashAmount !== undefined && booking.paidCashAmount !== null
      ? Number(booking.paidCashAmount) || 0
      : booking.cashAmountPaid !== undefined && booking.cashAmountPaid !== null
      ? Number(booking.cashAmountPaid) || 0
      : computeBookingBalance(booking).cashPaid;
  const newCashPaid = Number((previousCash + p.paidAmount).toFixed(2));
  const fullyPaid = newCashPaid + 0.5 >= effectiveCashDue; // tolerate rounding (STK amounts are Math.ceil'd)
  const overpaid = Math.max(0, Number((newCashPaid - effectiveCashDue).toFixed(2)));
  const outstandingBalance = Math.max(0, Number((effectiveCashDue - newCashPaid).toFixed(2)));

  // Loyalty: award once, deterministically, ONLY when the booking becomes fully PAID.
  let pointsEarned = 0;
  let earnedDurationMins = 0;
  const alreadyAwarded = Number(booking.loyaltyPointsEarned) > 0 || p.earnLedgerExists;
  if (fullyPaid && !alreadyAwarded) {
    if (Number(booking.pendingGroupBonusPoints) > 0) {
      pointsEarned = Number(booking.pendingGroupBonusPoints);
    } else if (!booking.isGroupBooking) {
      let durationMins = booking.durationMinutes;
      if (typeof durationMins !== 'number' || isNaN(durationMins)) {
        const start = booking.actualStartAt?.toDate?.() ?? booking.scheduledStartAt?.toDate?.();
        const end = booking.actualReturnAt?.toDate?.() ?? new Date();
        durationMins = start && end ? Math.max(0, (end.getTime() - start.getTime()) / 60000) : 0;
      }
      earnedDurationMins = Math.round(durationMins);
      const hourlyPts = p.hourlyRatePoints ?? 10;
      const dailyPts = p.dailyRatePoints ?? 60;
      pointsEarned = calculateRideLoyaltyPoints({
        durationMinutes: earnedDurationMins,
        rentalType: booking.rentalType,
        isDaily: booking.rentalType === 'daily',
        hourlyRatePoints: hourlyPts,
        dailyRatePoints: dailyPts,
        amountPaid: newCashPaid + effectiveLoyaltyDiscount,
        totalFare: totalFareDue,
        hourlyRate: booking.hourlyRate || 50,
      });
    }
  }

  // Issue immutable canonical receipt (`RCP-...`) inside the same transaction
  const issuedReceipt = commitReceiptIssueInTx(
    t,
    p.receiptCounter,
    {
      businessId: booking.businessId,
      paymentId: p.paymentRef.id,
      bookingId,
      bookingCode: booking.bookingCode || null,
      customerId: customerRef?.id || booking.customerId || null,
      customerName: booking.customerName || 'Customer',
      customerPhone: booking.customerPhone || null,
      method: p.method,
      amount: p.paidAmount,
      discountSettled: txLoyaltyDiscount,
      currency: 'KES',
      mpesaReceiptNumber: p.method === 'mpesa' ? (p.receiptNumber || null) : null,
      mpesaCheckoutRequestId: p.checkoutRequestId || null,
      recordedBy: p.recordedBy,
    },
    1
  );

  // ── Customer (rider) loyalty & spend writes — points & spend always reflect verified payments ──
  const effectiveKesPerPoint = p.loyaltyKesPerPoint && p.loyaltyKesPerPoint > 0 ? p.loyaltyKesPerPoint : 0.5;
  let pointsDeducted = 0;
  let appliedDiscount = 0;
  let incrementedRentals = false;
  if (custSnap?.exists && customerRef) {
    const cust = custSnap.data()!;
    const currentPoints = Number(cust.loyaltyPoints) || 0;
    const currentLifetime = Number(cust.lifetimePoints) || currentPoints;

    if (txLoyaltyPoints > 0 && currentPoints > 0) {
      pointsDeducted = Math.min(txLoyaltyPoints, currentPoints);
      appliedDiscount = Math.min(
        txLoyaltyDiscount,
        Number((pointsDeducted * effectiveKesPerPoint).toFixed(2)),
        totalFareDue
      );
    }

    const currentRentals = Number(cust.totalRentals) || 0;
    const isBookingDone = booking.bookingStatus === 'COMPLETED' || booking.bookingStatus === 'PAYMENT_PENDING';
    const alreadyCounted = Boolean(booking.rentalStatsCounted || booking.totalRentalsIncremented);
    incrementedRentals = fullyPaid && isBookingDone && !alreadyCounted;
    const newTotalRentals = incrementedRentals ? currentRentals + 1 : currentRentals;
    const currentTotalSpent = Number(cust.totalSpent) || 0;
    const newTotalSpent = Number((currentTotalSpent + p.paidAmount).toFixed(2));

    const newBalance = Math.max(0, currentPoints - pointsDeducted + pointsEarned);
    const newLifetime = currentLifetime + pointsEarned;
    const newTier = calculateTier(newLifetime);

    const redemptionCostKES = Number(appliedDiscount.toFixed(2));
    const currentRedemptionCost = Number(cust.loyaltyRedemptionCostKES) || 0;
    const newRedemptionCost = Number((currentRedemptionCost + redemptionCostKES).toFixed(2));
    const newNetProfitKES = Number((newTotalSpent - newRedemptionCost).toFixed(2));

    t.update(customerRef, {
      loyaltyPoints: newBalance,
      lifetimePoints: newLifetime,
      membershipTier: newTier,
      totalRentals: newTotalRentals,
      totalSpent: newTotalSpent,
      'stats.totalRentals': newTotalRentals,
      'stats.totalPaidAmount': newTotalSpent,
      'stats.availablePoints': newBalance,
      ...(incrementedRentals ? { lastRentalAt: FieldValue.serverTimestamp() } : {}),
      ...(pointsDeducted > 0
        ? { loyaltyRedemptionCostKES: newRedemptionCost, loyaltyNetProfitKES: newNetProfitKES }
        : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });

    for (const extraRef of extraCustomerRefs) {
      t.update(extraRef, {
        loyaltyPoints: newBalance,
        lifetimePoints: newLifetime,
        membershipTier: newTier,
        totalRentals: newTotalRentals,
        totalSpent: newTotalSpent,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    if (pointsDeducted > 0) {
      const redeemDocId = `redeem_${bookingId}_${p.paymentRef.id}`;
      const redeemLedgerRef = db.collection('loyaltyTransactions').doc(redeemDocId);
      t.set(redeemLedgerRef, {
        id: redeemDocId,
        businessId: booking.businessId,
        customerId: customerRef.id,
        customerName: booking.customerName || cust.name || 'Customer',
        customerPhone: booking.customerPhone || cust.phone || '',
        type: 'REDEEM',
        points: -pointsDeducted,
        monetaryEquivalentKes: appliedDiscount,
        conversionRateKesPerPoint: effectiveKesPerPoint,
        source: 'mpesa_payment_redemption',
        rideId: bookingId,
        bookingId,
        bookingCode: booking.bookingCode,
        paymentId: p.paymentRef.id,
        idempotencyKey: redeemDocId,
        transactionRef: redeemDocId,
        actorEmail: p.recordedBy || null,
        description: `Redeemed ${pointsDeducted} pts (KES ${appliedDiscount} discount at KES ${effectiveKesPerPoint}/pt) on M-Pesa payment #${booking.bookingCode}`,
        balanceBefore: currentPoints,
        balanceAfter: currentPoints - pointsDeducted,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    if (pointsEarned > 0) {
      const isDaily = booking.rentalType === 'daily';
      t.set(p.earnLedgerRef, {
        id: p.earnLedgerRef.id,
        businessId: booking.businessId,
        customerId: customerRef.id,
        customerName: booking.customerName || cust.name || 'Customer',
        customerPhone: booking.customerPhone || cust.phone || '',
        type: 'EARN',
        points: pointsEarned,
        source: isDaily ? 'completed_fullday_ride' : 'completed_hourly_ride',
        rideId: bookingId,
        bookingId,
        bookingCode: booking.bookingCode,
        paymentId: p.paymentRef.id,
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
    pointsEarned = 0; // No customer record to credit
  }

  const totalDiscountRecorded = existingLoyaltyDiscount + (pointsDeducted > 0 ? appliedDiscount : 0);
  const totalPointsRedeemedRecorded = (Number(booking.loyaltyPointsRedeemed) || 0) + pointsDeducted;
  const hasLoyaltyDiscount = totalDiscountRecorded > 0 || totalPointsRedeemedRecorded > 0;

  const paymentReferenceCode = p.method === 'cash' ? issuedReceipt.receiptNumber : (p.resolvedRefCode || issuedReceipt.receiptNumber);
  const entry = buildContributionEntry(
    p,
    booking.customerPhone,
    booking.customerName || 'Customer',
    paymentReferenceCode,
    issuedReceipt.receiptNumber
  );
  const existingEntries = (booking.paymentContributions || []) as ContributionEntry[];
  const contributionCount = (Number(booking.paymentContributionCount) || existingEntries.length) + 1;
  const methodSummary = summarizeMethod(existingEntries, p.method, hasLoyaltyDiscount);

  const methodLabel = p.method === 'cash' ? 'Cash' : 'M-Pesa STK Push';
  t.set(p.paymentRef, {
    id: p.paymentRef.id,
    businessId: booking.businessId,
    bookingId,
    bookingCode: booking.bookingCode || null,
    customerId: customerRef?.id || booking.customerId || null,
    customerName: booking.customerName || 'Customer',
    customerPhone: booking.customerPhone || null,
    amount: p.paidAmount,
    cashAmount: p.paidAmount,
    discountSettled: pointsDeducted > 0 ? appliedDiscount : 0,
    currency: 'KES',
    method: hasLoyaltyDiscount && contributionCount === 1 ? 'mixed' : p.method,
    receiptId: issuedReceipt.receiptId,
    receiptNumber: issuedReceipt.receiptNumber,
    reference: paymentReferenceCode,
    transactionCode: p.method === 'mpesa' ? (p.resolvedRefCode || null) : issuedReceipt.receiptNumber,
    ...(p.checkoutRequestId ? { mpesaCheckoutRequestId: p.checkoutRequestId } : {}),
    payerPhone: p.payerPhone,
    payerName: entry.payerName,
    isThirdParty: entry.isThirdParty,
    contributionIndex: contributionCount,
    contributionKind: fullyPaid ? 'final' : 'partial',
    notes: hasLoyaltyDiscount && contributionCount === 1
      ? `${methodLabel} KES ${p.paidAmount} (${issuedReceipt.receiptNumber}${p.resolvedRefCode ? ` / ${p.resolvedRefCode}` : ''}) + ${totalPointsRedeemedRecorded} PedalPoints (KES ${totalDiscountRecorded} discount)`
      : `${methodLabel} KES ${p.paidAmount} from ${entry.payerName}${entry.isThirdParty ? ' (third party)' : ''} — ${issuedReceipt.receiptNumber}${p.resolvedRefCode ? ` (${p.resolvedRefCode})` : ''}`,
    ...(p.method === 'mpesa' ? { mpesaReceiptNumber: p.receiptNumber || null, receiptPending: !p.resolvedRefCode } : {}),
    recordedBy: p.recordedBy,
    status: 'COMPLETED',
    timestamp: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  const isPostRide = booking.bookingStatus === 'COMPLETED' || booking.bookingStatus === 'PAYMENT_PENDING';
  const prevWalletPaid = Number(booking.walletAmountPaid) || 0;
  const prevCashCollected = Number(booking.cashCollectedAmount) || 0;
  const prevMpesaPaid = Number(booking.mpesaAmountPaid) || 0;
  const nextCashCollected = p.method === 'cash' ? Number((prevCashCollected + p.paidAmount).toFixed(2)) : prevCashCollected;
  const nextMpesaPaid = p.method === 'mpesa' ? Number((prevMpesaPaid + p.paidAmount).toFixed(2)) : prevMpesaPaid;
  const effectiveMethod =
    prevWalletPaid > 0 || (p.method === 'cash' && prevMpesaPaid > 0) || (p.method === 'mpesa' && prevCashCollected > 0) || hasLoyaltyDiscount
      ? 'mixed'
      : methodSummary;

  t.update(bookingRef, {
    paymentStatus: fullyPaid ? 'PAID' : previousCash > 0 || p.paidAmount > 0 ? 'PARTIAL' : 'PENDING',
    checkoutStatus: fullyPaid ? 'PAID' : 'PARTIALLY_PAID',
    ...(fullyPaid && isPostRide ? { bookingStatus: 'COMPLETED' } : {}),
    paymentMethod: effectiveMethod,
    grossFare: totalFareDue,
    netCollectibleAmount: effectiveCashDue,
    paidCashAmount: newCashPaid,
    cashAmountPaid: newCashPaid,
    cashCollectedAmount: nextCashCollected,
    mpesaAmountPaid: nextMpesaPaid,
    outstandingBalance,
    amountPaid: Number((newCashPaid + totalDiscountRecorded).toFixed(2)),
    ...(pointsDeducted > 0
      ? { loyaltyPointsRedeemed: totalPointsRedeemedRecorded, loyaltyDiscountAmount: totalDiscountRecorded }
      : {}),
    loyaltyPointsEarned: (booking.loyaltyPointsEarned || 0) + pointsEarned,
    ...(incrementedRentals ? { rentalStatsCounted: true, totalRentalsIncremented: true } : {}),
    paymentContributions: FieldValue.arrayUnion(entry),
    paymentContributionCount: contributionCount,
    receiptIds: FieldValue.arrayUnion(issuedReceipt.receiptId),
    latestReceiptId: issuedReceipt.receiptId,
    latestReceiptNumber: issuedReceipt.receiptNumber,
    paymentReference: paymentReferenceCode,
    transactionCode: p.method === 'mpesa' ? (p.resolvedRefCode || issuedReceipt.receiptNumber) : issuedReceipt.receiptNumber,
    ...(p.method === 'mpesa'
      ? {
          // Never fabricate a receipt: null + receiptPending until the real code is delivered.
          mpesaReceiptNumber: p.receiptNumber || null,
          mpesaReceiptPending: !p.receiptNumber,
          mpesaCheckoutRequestId: p.checkoutRequestId ?? null,
          mpesaPendingCheckoutId: null,
          mpesaLastResultCode: 0,
          mpesaLastFailureCategory: 'NONE',
          mpesaLastFailureMessage: null,
        }
      : {}),
    ...(fullyPaid
      ? {
          paymentConfirmedAt: FieldValue.serverTimestamp(),
          paymentConfirmedBy: p.method === 'mpesa' ? 'M-Pesa STK Push' : p.recordedBy,
        }
      : {}),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return {
    fullyPaid,
    newCashPaid,
    balanceRemaining: Math.max(0, Math.ceil(effectiveCashDue - newCashPaid)),
    overpaid,
    contributionCount,
    receiptId: issuedReceipt.receiptId,
    receiptNumber: issuedReceipt.receiptNumber,
  };
}

interface PosContributionParams extends ContributionCommon {
  businessId: string;
  posSaleRef: FirebaseFirestore.DocumentReference;
  posSaleId: string;
  posSale: FirebaseFirestore.DocumentData;
  receiptCounter: ReceiptCounterState;
}

/** Writes one contribution into a POS sale. Must be called inside a transaction, after all reads. */
function writePosContribution(
  t: FirebaseFirestore.Transaction,
  p: PosContributionParams
): ContributionResult {
  const { posSale, posSaleRef } = p;
  const bal = computePosBalance(posSale);
  const newCashPaid = Number((bal.cashPaid + p.paidAmount).toFixed(2));
  const fullyPaid = newCashPaid + 0.5 >= bal.total;
  const overpaid = Math.max(0, Number((newCashPaid - bal.total).toFixed(2)));

  const issuedReceipt = commitReceiptIssueInTx(
    t,
    p.receiptCounter,
    {
      businessId: p.businessId,
      paymentId: p.paymentRef.id,
      posSaleId: p.posSaleId,
      saleCode: posSale.saleCode || null,
      customerId: posSale.customerId || null,
      customerName: posSale.customerName || 'Walk-in Customer',
      customerPhone: posSale.customerPhone || null,
      method: p.method,
      amount: p.paidAmount,
      currency: 'KES',
      mpesaReceiptNumber: p.method === 'mpesa' ? (p.receiptNumber || null) : null,
      mpesaCheckoutRequestId: p.checkoutRequestId || null,
      recordedBy: p.recordedBy,
    },
    1
  );

  const paymentReferenceCode = p.method === 'cash' ? issuedReceipt.receiptNumber : (p.resolvedRefCode || issuedReceipt.receiptNumber);
  const entry = buildContributionEntry(p, posSale.customerPhone, posSale.customerName || 'Walk-in Customer', paymentReferenceCode);
  const existingEntries = (posSale.paymentContributions || []) as ContributionEntry[];
  const contributionCount = (Number(posSale.paymentContributionCount) || existingEntries.length) + 1;
  const methodSummary = summarizeMethod(existingEntries, p.method, false);
  const methodLabel = p.method === 'cash' ? 'Cash' : 'M-Pesa STK Push';

  t.set(p.paymentRef, {
    id: p.paymentRef.id,
    businessId: p.businessId,
    posSaleId: p.posSaleId,
    saleCode: posSale.saleCode || null,
    customerId: posSale.customerId || null,
    customerName: posSale.customerName || 'Walk-in Customer',
    customerPhone: posSale.customerPhone || null,
    amount: p.paidAmount,
    cashAmount: p.paidAmount,
    currency: 'KES',
    method: p.method,
    receiptId: issuedReceipt.receiptId,
    receiptNumber: issuedReceipt.receiptNumber,
    reference: paymentReferenceCode,
    transactionCode: p.method === 'mpesa' ? (p.resolvedRefCode || null) : issuedReceipt.receiptNumber,
    ...(p.checkoutRequestId ? { mpesaCheckoutRequestId: p.checkoutRequestId } : {}),
    payerPhone: p.payerPhone,
    payerName: entry.payerName,
    isThirdParty: entry.isThirdParty,
    contributionIndex: contributionCount,
    contributionKind: fullyPaid ? 'final' : 'partial',
    notes: `POS Sale #${posSale.saleCode || p.posSaleId} — ${methodLabel} KES ${p.paidAmount} (${issuedReceipt.receiptNumber}${p.resolvedRefCode ? ` / ${p.resolvedRefCode}` : ''})`,
    ...(p.method === 'mpesa' ? { mpesaReceiptNumber: p.receiptNumber || null, receiptPending: !p.resolvedRefCode } : {}),
    recordedBy: p.recordedBy,
    status: 'COMPLETED',
    timestamp: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  t.update(posSaleRef, {
    paymentStatus: fullyPaid ? 'PAID' : 'PENDING',
    paymentMethod: methodSummary,
    amountPaid: newCashPaid,
    paymentContributions: FieldValue.arrayUnion(entry),
    paymentContributionCount: contributionCount,
    receiptIds: FieldValue.arrayUnion(issuedReceipt.receiptId),
    latestReceiptId: issuedReceipt.receiptId,
    latestReceiptNumber: issuedReceipt.receiptNumber,
    paymentReference: paymentReferenceCode,
    transactionCode: p.method === 'mpesa' ? (p.resolvedRefCode || issuedReceipt.receiptNumber) : issuedReceipt.receiptNumber,
    ...(p.method === 'mpesa'
      ? {
          mpesaReceiptNumber: p.receiptNumber || null,
          mpesaReceiptPending: !p.receiptNumber,
          mpesaCheckoutRequestId: p.checkoutRequestId ?? null,
          mpesaPendingCheckoutId: null,
        }
      : {}),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return {
    fullyPaid,
    newCashPaid,
    balanceRemaining: Math.max(0, Math.ceil(bal.total - newCashPaid)),
    overpaid,
    contributionCount,
    receiptId: issuedReceipt.receiptId,
    receiptNumber: issuedReceipt.receiptNumber,
  };
}

/** Rewrites the `reference` of one contribution entry (used when a late callback backfills a receipt). */
function withBackfilledReference(
  entries: ContributionEntry[] | undefined,
  contributionId: string,
  reference: string
): ContributionEntry[] | null {
  if (!entries || !entries.some((e) => e.id === contributionId)) return null;
  return entries.map((e) =>
    e.id === contributionId
      ? {
          ...e,
          mpesaReceiptNumber: reference,
          reference,
        }
      : e
  );
}

interface ReceiptBackfillContext {
  db: FirebaseFirestore.Firestore;
  txRef: FirebaseFirestore.DocumentReference;
  tx: FirebaseFirestore.DocumentData;
  checkoutRequestId: string;
  receipt: string;
  bookingRef: FirebaseFirestore.DocumentReference | null;
  bookingSnap: FirebaseFirestore.DocumentSnapshot | null;
  posSaleRef: FirebaseFirestore.DocumentReference | null;
  posSaleSnap: FirebaseFirestore.DocumentSnapshot | null;
  receiptRef?: FirebaseFirestore.DocumentReference | null;
  receiptSnap?: FirebaseFirestore.DocumentSnapshot | null;
  txExtra?: Record<string, unknown>;
}

/**
 * Attaches a GENUINE receipt number everywhere the payment is recorded (transaction, booking / POS
 * sale, contribution entry and payments ledger) and clears the "receipt pending" flags.
 * Must be called inside a Firestore transaction AFTER all reads.
 */
function writeReceiptBackfill(
  t: FirebaseFirestore.Transaction,
  c: ReceiptBackfillContext & { extraPaymentRefs?: FirebaseFirestore.DocumentReference[] }
) {
  const { db, txRef, tx, checkoutRequestId, receipt } = c;
  t.update(txRef, {
    mpesaReceiptNumber: receipt,
    transactionCode: receipt,
    receiptPending: false,
    ...(c.txExtra || {}),
    updatedAt: FieldValue.serverTimestamp(),
  });

  const parents: Array<[FirebaseFirestore.DocumentReference | null, FirebaseFirestore.DocumentSnapshot | null]> = [
    [c.bookingRef, c.bookingSnap],
    [c.posSaleRef, c.posSaleSnap],
  ];
  for (const [ref, snap] of parents) {
    if (!ref || !snap?.exists) continue;
    const d = snap.data()!;
    const fallbackCode = String(d.bookingCode || d.saleCode || '');
    const patched = withBackfilledReference(d.paymentContributions, checkoutRequestId, receipt);
    const isLatest = d.mpesaCheckoutRequestId === checkoutRequestId;
    const parentMissingReal = !isRealMpesaReceipt(d.mpesaReceiptNumber, fallbackCode);
    if (patched || isLatest || parentMissingReal) {
      t.update(ref, {
        ...(isLatest || parentMissingReal
          ? {
              mpesaReceiptNumber: receipt,
              mpesaReceiptPending: false,
              paymentReference: receipt,
              transactionCode: receipt,
            }
          : {}),
        ...(patched ? { paymentContributions: patched } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  const syncedPaymentIds = new Set<string>();
  if (tx.paymentId) {
    syncedPaymentIds.add(tx.paymentId);
    t.update(db.collection('payments').doc(tx.paymentId), {
      mpesaReceiptNumber: receipt,
      reference: receipt,
      transactionCode: receipt,
      receiptPending: false,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  for (const extraPayRef of c.extraPaymentRefs || []) {
    if (syncedPaymentIds.has(extraPayRef.id)) continue;
    syncedPaymentIds.add(extraPayRef.id);
    t.update(extraPayRef, {
      mpesaReceiptNumber: receipt,
      reference: receipt,
      transactionCode: receipt,
      receiptPending: false,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  if (c.receiptRef && c.receiptSnap?.exists) {
    t.update(c.receiptRef, {
      mpesaReceiptNumber: receipt,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
}

export type BackfillReceiptResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

/**
 * Staff / reconciliation entry point: attach the real M-Pesa code (read from the customer's SMS or
 * the M-Pesa statement) to a payment that was confirmed without one. Validates the format, refuses
 * duplicates, never overwrites an already-genuine receipt, and writes an audit log.
 */
export async function backfillMpesaReceipt(input: {
  checkoutRequestId: string;
  businessId: string;
  receipt: string;
  by: string;
  byEmail?: string | null;
}): Promise<BackfillReceiptResult> {
  if (!adminDb) return { ok: false, status: 500, error: 'Database not initialized' };
  const db = adminDb;

  const receipt = normalizeMpesaReceipt(input.receipt);
  if (!receipt || !MPESA_RECEIPT_REGEX.test(receipt)) {
    return {
      ok: false,
      status: 400,
      error: 'Enter the exact 10-character M-Pesa code from the confirmation SMS (letters and digits only).',
    };
  }

  const txRef = db.collection(MPESA_TX_COLLECTION).doc(input.checkoutRequestId);
  const pre = await txRef.get();
  if (!pre.exists || pre.data()!.businessId !== input.businessId) {
    return { ok: false, status: 404, error: 'Payment not found' };
  }

  // The same receipt can never belong to two different payments.
  const dupe = await db
    .collection(MPESA_TX_COLLECTION)
    .where('mpesaReceiptNumber', '==', receipt)
    .limit(2)
    .get();
  if (dupe.docs.some((d) => d.id !== input.checkoutRequestId)) {
    return { ok: false, status: 409, error: 'That M-Pesa code is already recorded against another payment.' };
  }

  const txData = pre.data()!;
  const resolved = resolveMpesaTransactionPurpose(txData as Record<string, unknown>);
  if (!resolved.ok) {
    return { ok: false, status: 409, error: resolved.reason };
  }
  if (resolved.purpose === 'WALLET_DEPOSIT') {
    if (String(txData.status || '').toUpperCase() !== 'SUCCESS') {
      return { ok: false, status: 409, error: 'Wallet deposit M-Pesa payment has not succeeded yet.' };
    }
    const out = await handleWalletDepositStkOutcome({
      checkoutRequestId: input.checkoutRequestId,
      merchantRequestId: txData.merchantRequestId ? String(txData.merchantRequestId) : null,
      resultCode: 0,
      resultDesc: 'Receipt recovered',
      via: 'callback',
      receiptNumber: receipt,
      paidAmount: Number(txData.paidAmount ?? txData.amount) || null,
    });
    return out === 'duplicate_payment'
      ? { ok: false, status: 409, error: 'That M-Pesa code is already recorded against another deposit.' }
      : { ok: true };
  }
  // Prevent cross-purpose receipt reuse from walletDeposits onto a non-wallet transaction
  const walletDepositDupe = await db
    .collection('businesses')
    .doc(input.businessId)
    .collection('walletDeposits')
    .where('mpesaReceiptNumber', '==', receipt)
    .limit(1)
    .get();
  if (!walletDepositDupe.empty) {
    return {
      ok: false,
      status: 409,
      error: 'That M-Pesa receipt belongs to a Digital Wallet deposit and cannot be used for a booking or POS payment.',
    };
  }
  const bookingRef = txData.bookingId ? db.collection('bookings').doc(txData.bookingId) : null;
  const posSaleRef = txData.posSaleId
    ? db.collection('businesses').doc(txData.businessId).collection('pos_sales').doc(txData.posSaleId)
    : null;
  const matchedPaymentsSnap = await db
    .collection('payments')
    .where('mpesaCheckoutRequestId', '==', input.checkoutRequestId)
    .limit(10)
    .get();
  const extraPaymentRefs = matchedPaymentsSnap.docs.map((d) => d.ref);

  try {
    await db.runTransaction(async (t) => {
      const txSnap = await t.get(txRef);
      const tx = txSnap.data()!;
      const bookingSnap = bookingRef ? await t.get(bookingRef) : null;
      const posSaleSnap = posSaleRef ? await t.get(posSaleRef) : null;
      const targetReceiptId =
        typeof tx.receiptId === 'string' && tx.receiptId.trim()
          ? tx.receiptId.trim()
          : typeof tx.paymentId === 'string' && tx.paymentId.trim()
          ? `rcp_${tx.paymentId.trim()}`
          : null;
      const receiptRef = targetReceiptId ? db.collection('receipts').doc(targetReceiptId) : null;
      const receiptSnap = receiptRef ? await t.get(receiptRef) : null;

      if (tx.status !== 'SUCCESS') throw new Error('NOT_SUCCESS');
      if (isRealMpesaReceipt(tx.mpesaReceiptNumber)) throw new Error('ALREADY_REAL');

      writeReceiptBackfill(t, {
        db,
        txRef,
        tx,
        checkoutRequestId: input.checkoutRequestId,
        receipt,
        bookingRef,
        bookingSnap,
        posSaleRef,
        posSaleSnap,
        receiptRef,
        receiptSnap,
        extraPaymentRefs,
        txExtra: { receiptSource: 'manual', receiptEnteredBy: input.by, receiptEnteredAt: FieldValue.serverTimestamp() },
      });

      const auditRef = db.collection('auditLogs').doc();
      t.set(auditRef, {
        id: auditRef.id,
        businessId: input.businessId,
        action: 'MPESA_RECEIPT_ENTERED',
        performedByUid: input.by,
        performedByEmail: input.byEmail || null,
        entityId: input.checkoutRequestId,
        details: { receipt, bookingId: txData.bookingId || null, posSaleId: txData.posSaleId || null },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'NOT_SUCCESS') return { ok: false, status: 409, error: 'This M-Pesa payment was not confirmed.' };
    if (msg === 'ALREADY_REAL') return { ok: false, status: 409, error: 'This payment already has a verified M-Pesa code.' };
    console.error('[M-Pesa] Receipt backfill failed:', err);
    return { ok: false, status: 500, error: 'Could not save the M-Pesa code' };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// STK Push result handling
// ─────────────────────────────────────────────────────────────────────────────

export async function applyStkResult(input: StkResultInput): Promise<ApplyOutcome> {
  if (!adminDb) throw new Error('Database not initialized');
  const db = adminDb;
  const txRef = db.collection(MPESA_TX_COLLECTION).doc(input.checkoutRequestId);

  let preTx = await txRef.get();
  if (!preTx.exists) {
    // Guard against ultra-fast callback arriving a few milliseconds before initiateStkPush commits txRef
    await new Promise((resolve) => setTimeout(resolve, 600));
    preTx = await txRef.get();
  }
  if (!preTx.exists) {
    // Unknown CheckoutRequestID — keep the raw payload for manual reconciliation.
    // STRICT INVARIANT: Never match by phone/amount or credit any customer wallet.
    await db.collection('mpesaCallbackLogs').add({
      kind: 'orphan',
      purpose: 'UNMATCHED_ORPHAN',
      creditedToWallet: false,
      checkoutRequestId: input.checkoutRequestId,
      merchantRequestId: input.merchantRequestId ?? null,
      resultCode: input.resultCode,
      resultDesc: input.resultDesc,
      paidAmount: input.paidAmount ?? null,
      receiptNumber: input.receiptNumber ?? null,
      raw: input.raw ?? null,
      createdAt: FieldValue.serverTimestamp(),
    });
    return 'not_found';
  }

  const finalStatus = classifyResultCode(input.resultCode);
  const txData = preTx.data()!;
  const resolvedPurpose = resolveMpesaTransactionPurpose(txData as Record<string, unknown>);
  if (!resolvedPurpose.ok) {
    await db.collection('mpesaCallbackLogs').add({
      kind: 'ambiguous_purpose',
      purpose: 'INVALID_OR_AMBIGUOUS',
      creditedToWallet: false,
      checkoutRequestId: input.checkoutRequestId,
      merchantRequestId: input.merchantRequestId ?? null,
      code: resolvedPurpose.code,
      reason: resolvedPurpose.reason,
      createdAt: FieldValue.serverTimestamp(),
    });
    await txRef.update({
      needsReview: true,
      reviewReason: resolvedPurpose.reason,
      updatedAt: FieldValue.serverTimestamp(),
    }).catch(() => {});
    return 'failed_recorded';
  }
  if (resolvedPurpose.purpose === 'WALLET_DEPOSIT') {
    return await handleWalletDepositStkOutcome(input);
  }
  const posSaleId: string | null = resolvedPurpose.purpose === 'POS_PAYMENT' ? (txData.posSaleId || null) : null;
  const bookingId: string =
    resolvedPurpose.purpose === 'BOOKING_PAYMENT' ||
    resolvedPurpose.purpose === 'RENTAL_PAYMENT' ||
    resolvedPurpose.purpose === 'GROUP_RIDE_PAYMENT'
      ? (txData.bookingId || '')
      : '';
  const bookingRef = bookingId ? db.collection('bookings').doc(bookingId) : null;
  const posSaleRef =
    posSaleId && txData.businessId
      ? db.collection('businesses').doc(txData.businessId).collection('pos_sales').doc(posSaleId)
      : null;

  // Resolve the rider's customer references & loyalty config outside the transaction (queries can't run inside Admin
  // transactions as reads-with-locks); we re-read the docs inside the transaction.
  let customerRef: FirebaseFirestore.DocumentReference | null = null;
  let extraCustomerRefs: FirebaseFirestore.DocumentReference[] = [];
  let extraPaymentRefs: FirebaseFirestore.DocumentReference[] = [];
  let stkHourlyPts: number | undefined;
  let stkDailyPts: number | undefined;
  let stkKesPerPoint: number | undefined;
  let receiptReuseConflictTxId: string | null = null;
  if (finalStatus === 'SUCCESS') {
    const cleanInRcp = normalizeMpesaReceipt(input.receiptNumber);
    if (cleanInRcp && isRealMpesaReceipt(cleanInRcp)) {
      const rcpSnap = await db
        .collection(MPESA_TX_COLLECTION)
        .where('mpesaReceiptNumber', '==', cleanInRcp)
        .limit(3)
        .get();
      const other = rcpSnap.docs.find((d) => d.id !== input.checkoutRequestId);
      if (other) receiptReuseConflictTxId = other.id;
    }
    if (bookingRef) {
      const [refs, loyaltyCfg] = await Promise.all([
        resolveBookingCustomerRefs(db, bookingRef),
        getLoyaltyConfig(txData.businessId).catch(() => null),
      ]);
      customerRef = refs.customerRef;
      extraCustomerRefs = refs.extraCustomerRefs;
      stkHourlyPts = loyaltyCfg?.rules?.find((r) => r.type === 'HOURLY_RIDE')?.points;
      stkDailyPts = loyaltyCfg?.rules?.find((r) => r.type === 'FULL_DAY_RIDE')?.points;
      stkKesPerPoint = loyaltyCfg?.conversion?.kesPerPoint;
    }
    const matchedPaymentsSnap = await db
      .collection('payments')
      .where('mpesaCheckoutRequestId', '==', input.checkoutRequestId)
      .limit(10)
      .get();
    extraPaymentRefs = matchedPaymentsSnap.docs.map((d) => d.ref);
  }

  const stkEarnRef = bookingId ? db.collection('loyaltyTransactions').doc(`earn_booking_${bookingId}`) : null;
  const groupObligationId: string | null = txData.obligationId || null;
  const stkGroupId: string | null = txData.groupCheckoutId || null;
  const obRef = groupObligationId ? db.collection('paymentObligations').doc(groupObligationId) : null;
  const stkGroupRef = stkGroupId ? db.collection('groupCheckouts').doc(stkGroupId) : null;

  let groupAllObRefs: FirebaseFirestore.DocumentReference[] = [];
  let groupChildBookingRefs: FirebaseFirestore.DocumentReference[] = [];
  if (finalStatus === 'SUCCESS' && obRef && stkGroupRef) {
    const [allObsSnap, grpPre] = await Promise.all([
      db.collection('paymentObligations').where('groupCheckoutId', '==', stkGroupId).get(),
      stkGroupRef.get(),
    ]);
    groupAllObRefs = allObsSnap.docs.map((d) => d.ref);
    const bIds: string[] = Array.isArray(grpPre.data()?.bookingIds) ? grpPre.data()!.bookingIds : [];
    groupChildBookingRefs = bIds.map((id) => db.collection('bookings').doc(id));
  }

  return db.runTransaction<ApplyOutcome>(async (t) => {
    const receiptRefPreId =
      typeof txData.receiptId === 'string' && txData.receiptId.trim()
        ? txData.receiptId.trim()
        : typeof txData.paymentId === 'string' && txData.paymentId.trim()
        ? `rcp_${txData.paymentId.trim()}`
        : null;
    const receiptDocRef = receiptRefPreId ? db.collection('receipts').doc(receiptRefPreId) : null;

    // ── Reads (all reads must happen before writes) ──
    const [txSnap, bookingSnap, posSaleSnap, custSnap, stkEarnSnap, receiptCounter, obSnap, stkGroupSnap, receiptDocSnap, ...groupExtraSnaps] = await Promise.all([
      t.get(txRef),
      bookingRef && !obRef ? t.get(bookingRef) : Promise.resolve(null),
      posSaleRef ? t.get(posSaleRef) : Promise.resolve(null),
      customerRef && !obRef ? t.get(customerRef) : Promise.resolve(null),
      stkEarnRef && !obRef ? t.get(stkEarnRef) : Promise.resolve(null),
      prepareReceiptCounterInTx(t, txData.businessId),
      obRef ? t.get(obRef) : Promise.resolve(null),
      stkGroupRef ? t.get(stkGroupRef) : Promise.resolve(null),
      receiptDocRef ? t.get(receiptDocRef) : Promise.resolve(null),
      ...groupAllObRefs.map((r) => t.get(r)),
      ...groupChildBookingRefs.map((r) => t.get(r)),
    ]);
    const tx = txSnap.data()!;
    // Database-transaction-level separation invariant: non-wallet paths NEVER process WALLET_DEPOSIT
    if (
      tx.paymentPurpose === 'WALLET_DEPOSIT' ||
      tx.targetType === 'wallet_deposit' ||
      tx.walletDepositId ||
      tx.walletId
    ) {
      throw new Error('INVARIANT_BREACH: Wallet transaction reached non-wallet settlement path.');
    }
    const groupAllObSnaps = groupExtraSnaps.slice(0, groupAllObRefs.length);
    const groupChildBookingSnaps = groupExtraSnaps.slice(groupAllObRefs.length);

    const baseTxUpdate = {
      resultCode: input.resultCode,
      resultDesc: input.resultDesc,
      updatedAt: FieldValue.serverTimestamp(),
      ...(input.raw !== undefined ? { rawCallback: input.raw } : {}),
    };

    // ── Already settled as SUCCESS: backfill receipt details from a late callback / query or repair missing parent fields ──
    if (tx.status === 'SUCCESS') {
      const callbackReceipt = normalizeMpesaReceipt(input.receiptNumber);
      const existingReceipt = normalizeMpesaReceipt(tx.mpesaReceiptNumber);
      const txHasReal = isRealMpesaReceipt(existingReceipt);
      const resolvedReceipt =
        callbackReceipt && isRealMpesaReceipt(callbackReceipt)
          ? callbackReceipt
          : txHasReal
            ? existingReceipt
            : null;
      const bookingMissingReal = Boolean(
        bookingRef &&
          bookingSnap?.exists &&
          !isRealMpesaReceipt(bookingSnap.data()?.mpesaReceiptNumber, String(bookingSnap.data()?.bookingCode || ''))
      );
      const posMissingReal = Boolean(
        posSaleRef &&
          posSaleSnap?.exists &&
          !isRealMpesaReceipt(posSaleSnap.data()?.mpesaReceiptNumber, String(posSaleSnap.data()?.saleCode || ''))
      );
      if (resolvedReceipt && (!txHasReal || bookingMissingReal || posMissingReal)) {
        writeReceiptBackfill(t, {
          db,
          txRef,
          tx,
          checkoutRequestId: input.checkoutRequestId,
          receipt: resolvedReceipt,
          bookingRef,
          bookingSnap,
          posSaleRef,
          posSaleSnap,
          receiptRef: receiptDocRef,
          receiptSnap: receiptDocSnap,
          extraPaymentRefs,
          txExtra: {
            paidPhone: input.paidPhone ?? tx.paidPhone ?? null,
            transactionDate: input.transactionDate ?? tx.transactionDate ?? null,
            ...(input.raw !== undefined ? { rawCallback: input.raw } : {}),
            ...(!txHasReal ? { receiptSource: input.via } : {}),
          },
        });
        return 'receipt_backfilled';
      }
      if (input.raw !== undefined && !tx.rawCallback) {
        t.update(txRef, {
          rawCallback: input.raw,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      return 'already_final';
    }

    // ── Failure / cancel / timeout ──
    if (finalStatus !== 'SUCCESS') {
      if (tx.status !== 'PENDING') return 'already_final';
      const failureCategory = classifyFailureCategory(input.resultCode);
      const customerMsg = friendlyResultMessage(input.resultCode, input.resultDesc);
      t.update(txRef, {
        ...baseTxUpdate,
        status: finalStatus,
        failureCategory,
        customerMessage: customerMsg,
        settledVia: input.via,
        completedAt: FieldValue.serverTimestamp(),
      });
      if (bookingRef && bookingSnap?.exists && bookingSnap.data()!.mpesaPendingCheckoutId === input.checkoutRequestId) {
        t.update(bookingRef, {
          mpesaPendingCheckoutId: null,
          mpesaLastResultCode: input.resultCode,
          mpesaLastFailureCategory: failureCategory,
          mpesaLastFailureMessage: customerMsg,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      if (posSaleRef && posSaleSnap?.exists && posSaleSnap.data()!.mpesaPendingCheckoutId === input.checkoutRequestId) {
        t.update(posSaleRef, {
          mpesaPendingCheckoutId: null,
          mpesaLastResultCode: input.resultCode,
          mpesaLastFailureCategory: failureCategory,
          mpesaLastFailureMessage: customerMsg,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      if (obRef && obSnap?.exists && obSnap.data()!.mpesaPendingCheckoutId === input.checkoutRequestId) {
        t.update(obRef, {
          mpesaPendingCheckoutId: null,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      return 'failed_recorded';
    }

    // ── Success ── (note: a success can legitimately arrive after we marked TIMEOUT/FAILED;
    // money has moved, so we always settle it.)
    if (
      input.merchantRequestId &&
      tx.merchantRequestId &&
      String(input.merchantRequestId).trim() !== String(tx.merchantRequestId).trim()
    ) {
      t.update(txRef, {
        ...baseTxUpdate,
        needsReview: true,
        reviewReason: `Callback MerchantRequestID mismatch (${input.merchantRequestId} != ${tx.merchantRequestId})`,
      });
      return 'duplicate_payment';
    }
    if (receiptReuseConflictTxId) {
      t.update(txRef, {
        ...baseTxUpdate,
        mpesaReceiptNumber: normalizeMpesaReceipt(input.receiptNumber),
        needsReview: true,
        reviewReason: `M-Pesa receipt ${input.receiptNumber} already recorded against transaction ${receiptReuseConflictTxId}`,
      });
      return 'duplicate_payment';
    }
    const expectedTxAmount = Number(tx.amount) || 0;
    const hasExplicitPaidAmount =
      input.paidAmount !== undefined && input.paidAmount !== null;
    const parsedPaidAmount = hasExplicitPaidAmount ? Number(input.paidAmount) : expectedTxAmount;
    if (hasExplicitPaidAmount && (!Number.isFinite(parsedPaidAmount) || parsedPaidAmount <= 0)) {
      t.update(txRef, {
        ...baseTxUpdate,
        needsReview: true,
        reviewReason: `Invalid or non-positive callback amount (${String(input.paidAmount)})`,
      });
      return 'duplicate_payment';
    }
    const paidAmount = Number(parsedPaidAmount.toFixed(2));
    const amountMismatch =
      hasExplicitPaidAmount && paidAmount + 0.5 < expectedTxAmount;
    // NEVER invent a receipt. Only a code that Safaricom delivered (callback) or that is already stored
    // as genuine counts. The STK Query API does not return receipts, so when the status poller settles
    // first the payment is recorded with `receiptPending` and the callback / staff backfills it later.
    const incomingReceipt = normalizeMpesaReceipt(input.receiptNumber);
    const realReceipt =
      (incomingReceipt && isRealMpesaReceipt(incomingReceipt) ? incomingReceipt : null) ||
      (isRealMpesaReceipt(tx.mpesaReceiptNumber) ? normalizeMpesaReceipt(tx.mpesaReceiptNumber) : null);
    const resolvedRefCode = realReceipt || '';

    const receiptClaimRef = realReceipt
      ? db.collection('mpesaReceiptClaims').doc(realReceipt)
      : null;
    const receiptClaimSnap = receiptClaimRef ? await t.get(receiptClaimRef) : null;
    if (receiptClaimSnap?.exists) {
      const claimData = receiptClaimSnap.data()!;
      if (claimData.checkoutRequestId && claimData.checkoutRequestId !== input.checkoutRequestId) {
        t.update(txRef, {
          ...baseTxUpdate,
          mpesaReceiptNumber: realReceipt,
          needsReview: true,
          reviewReason: `M-Pesa receipt ${realReceipt} already claimed by transaction ${String(claimData.checkoutRequestId)}`,
        });
        return 'duplicate_payment';
      }
    }
    if (receiptClaimRef && !receiptClaimSnap?.exists) {
      t.set(receiptClaimRef, {
        receipt: realReceipt,
        businessId: tx.businessId,
        checkoutRequestId: input.checkoutRequestId,
        bookingId: bookingId || null,
        posSaleId: posSaleId || null,
        purpose: resolvedPurpose.purpose,
        claimedAt: FieldValue.serverTimestamp(),
      });
    }

    const successTxUpdate = {
      ...baseTxUpdate,
      status: 'SUCCESS',
      failureCategory: 'NONE',
      customerMessage: friendlyResultMessage(0),
      settledVia: input.via,
      mpesaReceiptNumber: realReceipt,
      transactionCode: realReceipt,
      receiptPending: !realReceipt,
      ...(realReceipt ? { receiptSource: input.receiptNumber ? 'callback' : 'stored' } : {}),
      paidAmount,
      paidPhone: input.paidPhone ?? tx.phone,
      transactionDate: input.transactionDate ?? null,
      ...(amountMismatch ? {
        needsReview: true,
        reviewReason: `Callback amount (${paidAmount}) was less than requested STK amount (${expectedTxAmount})`,
      } : {}),
      completedAt: FieldValue.serverTimestamp(),
    };

    const payerPhone = String(input.paidPhone ?? tx.phone ?? '');
    const paymentRef = db.collection('payments').doc();

    // ── Group Payment Obligation Path ──
    if (obRef && stkGroupRef) {
      if (!obSnap?.exists || !stkGroupSnap?.exists) {
        t.update(txRef, { ...successTxUpdate, needsReview: true, reviewReason: 'Group payment obligation no longer exists' });
        return 'duplicate_payment';
      }
      const ob = obSnap.data()!;
      const group = stkGroupSnap.data()!;
      if (ob.status === 'PAID' || Number(ob.balanceRemaining) <= 0) {
        t.update(txRef, {
          ...successTxUpdate,
          needsReview: true,
          reviewReason: 'Group payment obligation was already settled — possible double payment, consider refund.',
        });
        return 'duplicate_payment';
      }

      const allocated = Number(ob.allocatedAmount) || 0;
      const prevPaid = Number(ob.paidAmount) || 0;
      const newPaid = Number((prevPaid + paidAmount).toFixed(2));
      const newBalance = Number(Math.max(0, allocated - newPaid).toFixed(2));
      const newStatus = newBalance <= 0 ? 'PAID' : 'PARTIAL';

      const receiptResult = commitReceiptIssueInTx(
        t,
        receiptCounter,
        {
          businessId: tx.businessId,
          paymentId: paymentRef.id,
          bookingId: ob.bookingId || null,
          bookingCode: group.groupCode || null,
          customerId: ob.payerCustomerId || group.leader?.customerId || null,
          customerName: tx.payerName || ob.payerName || group.leader?.name || null,
          customerPhone: payerPhone || ob.payerPhone || null,
          method: 'mpesa',
          amount: paidAmount,
          mpesaReceiptNumber: realReceipt,
          mpesaCheckoutRequestId: input.checkoutRequestId,
          recordedBy: 'mpesa_stk_push',
          notes: `Group ${group.groupCode} (${ob.payerName})`,
        },
        1
      );

      t.set(paymentRef, {
        id: paymentRef.id,
        businessId: tx.businessId,
        groupCheckoutId: stkGroupId,
        groupCode: group.groupCode,
        obligationId: groupObligationId,
        bookingId: ob.bookingId || null,
        bookingCode: group.groupCode || null,
        customerId: ob.payerCustomerId || group.leader?.customerId || null,
        customerName: tx.payerName || ob.payerName,
        customerPhone: payerPhone,
        amount: paidAmount,
        method: 'mpesa',
        mpesaReceiptNumber: realReceipt,
        mpesaCheckoutRequestId: input.checkoutRequestId,
        receiptNumber: receiptResult.receiptNumber,
        receiptId: receiptResult.receiptId,
        recordedBy: 'mpesa_stk_push',
        status: 'COMPLETED',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      t.update(obRef, {
        paidAmount: newPaid,
        balanceRemaining: newBalance,
        status: newStatus,
        paymentMethod: 'mpesa',
        receiptNumber: receiptResult.receiptNumber,
        mpesaCheckoutRequestId: input.checkoutRequestId,
        mpesaPendingCheckoutId: null,
        ...(newStatus === 'PAID' ? { paidAt: FieldValue.serverTimestamp() } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });

      const updatedObsList = groupAllObSnaps
        .filter((s): s is FirebaseFirestore.DocumentSnapshot => Boolean(s?.exists))
        .map((s) =>
          s.id === groupObligationId
            ? { ...s.data()!, paidAmount: newPaid, balanceRemaining: newBalance, status: newStatus }
            : s.data()!
        );
      const nextSummary = computeGroupPaymentSummary(
        group.paymentMode || 'LEADER_PAYS_ALL',
        updatedObsList
      );
      t.update(stkGroupRef, {
        paymentSummary: nextSummary,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (ob.bookingId && newStatus === 'PAID') {
        const linkedSnap = groupChildBookingSnaps.find((s) => s?.id === ob.bookingId);
        if (linkedSnap?.exists) {
          const b = linkedSnap.data()!;
          if ((b.bookingStatus === 'PAYMENT_PENDING' || b.bookingStatus === 'COMPLETED') && b.paymentStatus !== 'PAID') {
            t.update(linkedSnap.ref, {
              paymentStatus: 'PAID',
              bookingStatus: 'COMPLETED',
              paymentMethod: 'mpesa',
              mpesaReceiptNumber: realReceipt,
              receiptNumber: receiptResult.receiptNumber,
              receiptId: receiptResult.receiptId,
              paidCashAmount: Number(((Number(b.paidCashAmount) || 0) + paidAmount).toFixed(2)),
              outstandingBalance: 0,
              paymentConfirmedAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
      } else if (!ob.bookingId && nextSummary.status === 'PAID') {
        for (const cSnap of groupChildBookingSnaps) {
          if (!cSnap?.exists) continue;
          const b = cSnap.data()!;
          if (b.bookingStatus === 'PAYMENT_PENDING' && b.paymentStatus !== 'PAID') {
            t.update(cSnap.ref, {
              paymentStatus: 'PAID',
              bookingStatus: 'COMPLETED',
              paymentMethod: 'mpesa',
              receiptNumber: receiptResult.receiptNumber,
              receiptId: receiptResult.receiptId,
              outstandingBalance: 0,
              paymentConfirmedAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
      }

      t.update(txRef, {
        ...successTxUpdate,
        paymentId: paymentRef.id,
        receiptId: receiptResult.receiptId,
        receiptNumber: receiptResult.receiptNumber,
        officialReceiptNumber: receiptResult.receiptNumber,
      });
      return 'paid';
    }

    // ── POS Sale Settlement Path ──
    if (posSaleRef) {
      if (!posSaleSnap?.exists) {
        t.update(txRef, { ...successTxUpdate, needsReview: true, reviewReason: 'POS sale no longer exists' });
        return 'duplicate_payment';
      }
      const posSale = posSaleSnap.data()!;
      if (posSale.paymentStatus === 'PAID') {
        t.update(txRef, {
          ...successTxUpdate,
          needsReview: true,
          reviewReason: 'POS sale was already marked PAID — possible double payment, consider refund.',
        });
        return 'duplicate_payment';
      }

      const result = writePosContribution(t, {
        method: 'mpesa',
        paidAmount,
        resolvedRefCode,
        receiptNumber: realReceipt,
        payerPhone,
        payerName: tx.payerName,
        contributionId: input.checkoutRequestId,
        checkoutRequestId: input.checkoutRequestId,
        recordedBy: 'mpesa_stk_push',
        paymentRef,
        businessId: tx.businessId,
        posSaleRef,
        posSaleId: posSaleId!,
        posSale,
        receiptCounter,
      });

      t.update(txRef, {
        ...successTxUpdate,
        paymentId: paymentRef.id,
        receiptId: result.receiptId,
        receiptNumber: result.receiptNumber,
        officialReceiptNumber: result.receiptNumber,
        ...(result.overpaid > 1 ? {
          needsReview: true,
          reviewReason: `Overpaid by KES ${result.overpaid} on POS sale — consider refund.`,
        } : {}),
      });
      return 'paid';
    }

    if (!bookingRef || !bookingSnap?.exists) {
      t.update(txRef, { ...successTxUpdate, needsReview: true, reviewReason: 'Booking no longer exists' });
      return 'duplicate_payment';
    }

    const booking = bookingSnap.data()!;

    // Booking was already settled (e.g. cash at desk, wallet checkout, or second STK prompt). Flag for refund review.
    if (booking.paymentStatus === 'PAID') {
      t.update(txRef, {
        ...successTxUpdate,
        needsReview: true,
        reviewReason: 'Booking was already marked PAID — possible double payment, consider refund.',
      });
      if (
        booking.paymentMethod === 'wallet' ||
        Boolean(booking.walletPaymentId) ||
        Number(booking.walletAmountPaid) > 0
      ) {
        const excRef = db.collection('businesses').doc(tx.businessId).collection('walletExceptions').doc();
        t.set(excRef, {
          exceptionId: excRef.id,
          businessId: tx.businessId,
          category: 'DOUBLE_PAYMENT_EXTERNAL_MPESA',
          relatedBookingId: bookingId,
          relatedWalletId: booking.customerId || null,
          checkoutRequestId: input.checkoutRequestId,
          mpesaReceiptNumber: realReceipt || null,
          expectedValue: 'Single settlement',
          observedValue: `M-Pesa callback arrived after booking #${booking.bookingCode || bookingId} was settled by Wallet`,
          severity: 'HIGH',
          status: 'OPEN',
          summary: `Double-payment risk: M-Pesa receipt ${realReceipt || input.checkoutRequestId} received for booking #${booking.bookingCode || bookingId} already paid by Wallet.`,
          detectedAt: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
      }
      return 'duplicate_payment';
    }

    const result = writeBookingContribution(t, {
      db,
      bookingId,
      bookingRef,
      booking,
      custSnap,
      customerRef,
      extraCustomerRefs,
      receiptCounter,
      earnLedgerRef: stkEarnRef!,
      earnLedgerExists: Boolean(stkEarnSnap?.exists),
      method: 'mpesa',
      paidAmount,
      resolvedRefCode,
      receiptNumber: realReceipt,
      payerPhone,
      payerName: tx.payerName,
      contributionId: input.checkoutRequestId,
      checkoutRequestId: input.checkoutRequestId,
      recordedBy: 'mpesa_stk_push',
      paymentRef,
      txLoyaltyPoints: Number(tx.loyaltyPointsToRedeem) || 0,
      txLoyaltyDiscount: Number(tx.loyaltyDiscountAmount) || 0,
      loyaltyKesPerPoint: stkKesPerPoint,
      hourlyRatePoints: stkHourlyPts,
      dailyRatePoints: stkDailyPts,
    });

    t.update(txRef, {
      ...successTxUpdate,
      paymentId: paymentRef.id,
      receiptId: result.receiptId,
      receiptNumber: result.receiptNumber,
      officialReceiptNumber: result.receiptNumber,
      ...(result.overpaid > 1 ? {
        needsReview: true,
        reviewReason: `Overpaid by KES ${result.overpaid} — consider refund.`,
      } : {}),
    });
    return 'paid';
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Cash contributions (staff-recorded part / full payments)
// ─────────────────────────────────────────────────────────────────────────────

export interface CashContributionInput {
  businessId: string;
  bookingId?: string;
  posSaleId?: string;
  amount: number;
  payerName?: string | null;
  payerPhone?: string | null;
  recordedBy: string;
  /** Client-generated unique key — a double-click / retry with the same key is a no-op. */
  idempotencyKey: string;
}

export type CashContributionResult =
  | {
      ok: true;
      duplicate: boolean;
      fullyPaid: boolean;
      reference: string;
      receiptId?: string;
      receiptNumber?: string;
      amount: number;
      balanceRemaining: number;
      contributionCount: number;
    }
  | { ok: false; status: number; error: string };

export async function applyCashContribution(
  input: CashContributionInput
): Promise<CashContributionResult> {
  if (!adminDb) return { ok: false, status: 500, error: 'Database not initialized' };
  const db = adminDb;

  if (!input.bookingId && !input.posSaleId) {
    return { ok: false, status: 400, error: 'Missing bookingId or posSaleId' };
  }
  if (!input.idempotencyKey || input.idempotencyKey.length < 8) {
    return { ok: false, status: 400, error: 'Missing idempotency key' };
  }

  const keyHash = createHash('sha1').update(`${input.businessId}:${input.idempotencyKey}`).digest('hex');
  const paymentRef = db.collection('payments').doc(`cash_${keyHash}`);
  const fallbackRefCode = `CSH-${keyHash.slice(0, 6).toUpperCase()}`;
  const payerPhone = input.payerPhone || '';

  const bookingRef = input.bookingId && !input.posSaleId ? db.collection('bookings').doc(input.bookingId) : null;
  const posSaleRef = input.posSaleId
    ? db.collection('businesses').doc(input.businessId).collection('pos_sales').doc(input.posSaleId)
    : null;

  let customerRef: FirebaseFirestore.DocumentReference | null = null;
  let extraCustomerRefs: FirebaseFirestore.DocumentReference[] = [];
  if (bookingRef) {
    const refs = await resolveBookingCustomerRefs(db, bookingRef);
    customerRef = refs.customerRef;
    extraCustomerRefs = refs.extraCustomerRefs;
  }

  const loyaltyCfg = await getLoyaltyConfig(input.businessId).catch(() => null);
  const hourlyRule = loyaltyCfg?.rules?.find((r) => r.type === 'HOURLY_RIDE');
  const dailyRule = loyaltyCfg?.rules?.find((r) => r.type === 'FULL_DAY_RIDE');
  const cashEarnRef = input.bookingId
    ? db.collection('loyaltyTransactions').doc(`earn_booking_${input.bookingId}`)
    : db.collection('loyaltyTransactions').doc(`earn_unused_${keyHash}`);

  try {
    return await db.runTransaction<CashContributionResult>(async (t) => {
      const [existingPayment, bookingSnap, posSnap, custSnap, cashEarnSnap, receiptCounter] = await Promise.all([
        t.get(paymentRef),
        bookingRef ? t.get(bookingRef) : Promise.resolve(null),
        posSaleRef ? t.get(posSaleRef) : Promise.resolve(null),
        customerRef ? t.get(customerRef) : Promise.resolve(null),
        t.get(cashEarnRef),
        prepareReceiptCounterInTx(t, input.businessId),
      ]);

      const parent = (bookingSnap ?? posSnap)?.data();
      if (!parent || !(bookingSnap ?? posSnap)!.exists) {
        return { ok: false, status: 404, error: 'Payment target not found' };
      }

      const isBooking = Boolean(bookingRef);
      const parentBusinessId = isBooking ? parent.businessId : input.businessId;
      if (parentBusinessId !== input.businessId) {
        return { ok: false, status: 404, error: 'Payment target not found' };
      }

      // Idempotent replay: return the current state without writing again.
      if (existingPayment.exists) {
        const bal = isBooking ? computeBookingBalance(parent) : computePosBalance(parent);
        const existingRef = String(existingPayment.data()?.receiptNumber || existingPayment.data()?.reference || fallbackRefCode);
        return {
          ok: true,
          duplicate: true,
          fullyPaid: parent.paymentStatus === 'PAID',
          reference: existingRef,
          receiptId: existingPayment.data()?.receiptId,
          receiptNumber: existingPayment.data()?.receiptNumber || existingRef,
          amount: Number(existingPayment.data()?.amount) || input.amount,
          balanceRemaining: Math.ceil(bal.due),
          contributionCount: Number(parent.paymentContributionCount) || 0,
        };
      }

      if (parent.paymentStatus === 'PAID') {
        return { ok: false, status: 409, error: 'This payment is already settled.' };
      }
      if (isBooking && (parent.bookingStatus === 'CANCELLED' || parent.bookingStatus === 'EXPIRED')) {
        return { ok: false, status: 409, error: `Cannot record payment for a ${parent.bookingStatus.toLowerCase()} booking.` };
      }
      if (isBooking && !PAYABLE_BOOKING_STATUSES.includes(parent.bookingStatus)) {
        return { ok: false, status: 409, error: 'Payment cannot be processed for this booking status.' };
      }
      if ((Number(parent.paymentContributionCount) || 0) >= MAX_CONTRIBUTIONS) {
        return { ok: false, status: 429, error: `Maximum of ${MAX_CONTRIBUTIONS} payments reached on this record.` };
      }

      const bal = isBooking ? computeBookingBalance(parent) : computePosBalance(parent);
      const check = validateContributionAmount(input.amount, bal.due);
      if (!check.ok) return { ok: false, status: 400, error: check.error };

      let result: ContributionResult;
      if (isBooking) {
        result = writeBookingContribution(t, {
          db,
          bookingId: input.bookingId!,
          bookingRef: bookingRef!,
          booking: parent,
          custSnap,
          customerRef,
          extraCustomerRefs,
          receiptCounter,
          earnLedgerRef: cashEarnRef,
          earnLedgerExists: cashEarnSnap.exists,
          method: 'cash',
          paidAmount: check.amount,
          resolvedRefCode: fallbackRefCode,
          payerPhone,
          payerName: input.payerName,
          contributionId: paymentRef.id,
          recordedBy: input.recordedBy,
          paymentRef,
          txLoyaltyPoints: 0,
          txLoyaltyDiscount: 0,
          hourlyRatePoints: hourlyRule?.points,
          dailyRatePoints: dailyRule?.points,
        });
      } else {
        result = writePosContribution(t, {
          method: 'cash',
          paidAmount: check.amount,
          resolvedRefCode: fallbackRefCode,
          payerPhone,
          payerName: input.payerName,
          contributionId: paymentRef.id,
          recordedBy: input.recordedBy,
          paymentRef,
          businessId: input.businessId,
          posSaleRef: posSaleRef!,
          posSaleId: input.posSaleId!,
          posSale: parent,
          receiptCounter,
        });
      }

      return {
        ok: true,
        duplicate: false,
        fullyPaid: result.fullyPaid,
        reference: result.receiptNumber,
        receiptId: result.receiptId,
        receiptNumber: result.receiptNumber,
        amount: check.amount,
        balanceRemaining: result.balanceRemaining,
        contributionCount: result.contributionCount,
      };
    });
  } catch (err) {
    console.error('[Payments] Cash contribution failed:', err);
    return { ok: false, status: 500, error: 'Could not record cash payment' };
  }
}
