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
import { classifyResultCode, classifyFailureCategory, friendlyResultMessage } from './daraja';

export const MPESA_TX_COLLECTION = 'mpesaTransactions';

/** Smallest single contribution (KES) — unless it clears the whole remaining balance. */
export const MIN_CONTRIBUTION_KES = 10;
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
  // `amountPaid` includes the loyalty discount once points were redeemed — strip it to get cash.
  const cashPaid = Math.max(0, (Number(b.amountPaid) || 0) - loyaltyDiscount);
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
  txLoyaltyPoints: number;
  txLoyaltyDiscount: number;
  hourlyRatePoints?: number;
  dailyRatePoints?: number;
}

interface ContributionResult {
  fullyPaid: boolean;
  newCashPaid: number;
  balanceRemaining: number;
  overpaid: number;
  contributionCount: number;
}

function buildContributionEntry(
  p: ContributionCommon,
  parentCustomerPhone: string | null | undefined,
  parentCustomerName: string
): ContributionEntry {
  const isThirdParty = !!parentCustomerPhone && !isSamePhone(p.payerPhone, parentCustomerPhone);
  return {
    id: p.contributionId,
    method: p.method,
    amount: p.paidAmount,
    payerName: (p.payerName && p.payerName.trim()) || (isThirdParty ? 'Friend' : parentCustomerName),
    payerPhoneMasked: maskPhone(p.payerPhone),
    isThirdParty,
    reference: p.resolvedRefCode,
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

  const previousCash = computeBookingBalance(booking).cashPaid;
  const newCashPaid = Number((previousCash + p.paidAmount).toFixed(2));
  const fullyPaid = newCashPaid + 0.5 >= effectiveCashDue; // tolerate rounding (STK amounts are Math.ceil'd)
  const overpaid = Math.max(0, Number((newCashPaid - effectiveCashDue).toFixed(2)));

  // Loyalty: award once, when the booking becomes fully paid.
  let pointsEarned = 0;
  let earnedDurationMins = 0;
  if (fullyPaid && (!booking.loyaltyPointsEarned || booking.loyaltyPointsEarned <= 0)) {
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

  // ── Customer (rider) loyalty writes — points always belong to the RIDER, never the payer ──
  let pointsDeducted = 0;
  let appliedDiscount = txLoyaltyDiscount;
  if (custSnap?.exists && customerRef) {
    const cust = custSnap.data()!;
    const currentPoints = Number(cust.loyaltyPoints) || 0;
    const currentLifetime = Number(cust.lifetimePoints) || currentPoints;

    if (txLoyaltyPoints > 0 && currentPoints > 0) {
      pointsDeducted = Math.min(txLoyaltyPoints, currentPoints);
      appliedDiscount = Math.min(txLoyaltyDiscount, totalFareDue);
    }

    const currentRentals = Number(cust.totalRentals) || 0;
    const isBookingDone = booking.bookingStatus === 'COMPLETED' || booking.bookingStatus === 'PAYMENT_PENDING';
    const newTotalRentals = fullyPaid && isBookingDone && !booking.totalRentalsIncremented ? currentRentals + 1 : currentRentals;
    const currentTotalSpent = Number(cust.totalSpent) || 0;
    const newTotalSpent = Number((currentTotalSpent + p.paidAmount).toFixed(2));

    if (pointsEarned > 0 || pointsDeducted > 0 || fullyPaid) {
      const newBalance = Math.max(0, currentPoints - pointsDeducted + pointsEarned);
      const newLifetime = currentLifetime + pointsEarned;
      const newTier = calculateTier(newLifetime);

      const redemptionCostKES = Number((pointsDeducted * 0.5).toFixed(2));
      const currentRedemptionCost = Number(cust.loyaltyRedemptionCostKES) || 0;
      const newRedemptionCost = Number((currentRedemptionCost + redemptionCostKES).toFixed(2));
      const newNetProfitKES = Number((newTotalSpent - newRedemptionCost).toFixed(2));

      t.update(customerRef, {
        loyaltyPoints: newBalance,
        lifetimePoints: newLifetime,
        membershipTier: newTier,
        totalRentals: newTotalRentals,
        totalSpent: newTotalSpent,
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
        const redeemLedgerRef = db.collection('loyaltyTransactions').doc();
        t.set(redeemLedgerRef, {
          id: redeemLedgerRef.id,
          businessId: booking.businessId,
          customerId: customerRef.id,
          customerName: booking.customerName || cust.name || 'Customer',
          customerPhone: booking.customerPhone || cust.phone || '',
          type: 'REDEEM',
          points: -pointsDeducted,
          source: 'mpesa_payment_redemption',
          rideId: bookingId,
          bookingCode: booking.bookingCode,
          idempotencyKey: `${bookingId}_mpesa_redemption`,
          description: `Redeemed ${pointsDeducted} pts (KES ${appliedDiscount} discount) on M-Pesa payment #${booking.bookingCode}`,
          balanceBefore: currentPoints,
          balanceAfter: currentPoints - pointsDeducted,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      if (pointsEarned > 0) {
        const isDaily = booking.rentalType === 'daily';
        const ledgerRef = db.collection('loyaltyTransactions').doc();
        t.set(ledgerRef, {
          id: ledgerRef.id,
          businessId: booking.businessId,
          customerId: customerRef.id,
          customerName: booking.customerName || cust.name || 'Customer',
          customerPhone: booking.customerPhone || cust.phone || '',
          type: 'EARN',
          points: pointsEarned,
          source: isDaily ? 'completed_fullday_ride' : 'completed_hourly_ride',
          rideId: bookingId,
          bookingCode: booking.bookingCode,
          idempotencyKey: `${bookingId}_payment_earn`,
          description: isDaily
            ? `Earned ${pointsEarned} pts for completed full-day ride (#${booking.bookingCode})`
            : `Earned ${pointsEarned} pts for ${earnedDurationMins} min(s) ride (#${booking.bookingCode})`,
          balanceBefore: currentPoints - pointsDeducted,
          balanceAfter: newBalance,
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    }
  } else {
    pointsEarned = 0; // No customer record to credit
  }

  const totalDiscountRecorded = existingLoyaltyDiscount + (pointsDeducted > 0 ? appliedDiscount : 0);
  const totalPointsRedeemedRecorded = (Number(booking.loyaltyPointsRedeemed) || 0) + pointsDeducted;
  const hasLoyaltyDiscount = totalDiscountRecorded > 0 || totalPointsRedeemedRecorded > 0;

  const entry = buildContributionEntry(p, booking.customerPhone, booking.customerName || 'Customer');
  const existingEntries = (booking.paymentContributions || []) as ContributionEntry[];
  const contributionCount = (Number(booking.paymentContributionCount) || existingEntries.length) + 1;
  const methodSummary = summarizeMethod(existingEntries, p.method, hasLoyaltyDiscount);

  const methodLabel = p.method === 'cash' ? 'Cash' : 'M-Pesa STK Push';
  t.set(p.paymentRef, {
    id: p.paymentRef.id,
    businessId: booking.businessId,
    bookingId,
    bookingCode: booking.bookingCode || null,
    customerId: booking.customerId || null,
    customerName: booking.customerName || 'Customer',
    amount: p.paidAmount,
    currency: 'KES',
    method: hasLoyaltyDiscount && contributionCount === 1 ? 'mixed' : p.method,
    reference: p.resolvedRefCode,
    transactionCode: p.resolvedRefCode,
    ...(p.checkoutRequestId ? { mpesaCheckoutRequestId: p.checkoutRequestId } : {}),
    payerPhone: p.payerPhone,
    payerName: entry.payerName,
    isThirdParty: entry.isThirdParty,
    contributionIndex: contributionCount,
    contributionKind: fullyPaid ? 'final' : 'partial',
    notes: hasLoyaltyDiscount && contributionCount === 1
      ? `${methodLabel} KES ${p.paidAmount} (${p.resolvedRefCode}) + ${totalPointsRedeemedRecorded} PedalPoints (KES ${totalDiscountRecorded} discount)`
      : `${methodLabel} KES ${p.paidAmount} from ${entry.payerName}${entry.isThirdParty ? ' (third party)' : ''} — ${p.resolvedRefCode}`,
    recordedBy: p.recordedBy,
    status: 'COMPLETED',
    timestamp: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  const isPostRide = booking.bookingStatus === 'COMPLETED' || booking.bookingStatus === 'PAYMENT_PENDING';
  t.update(bookingRef, {
    paymentStatus: fullyPaid ? 'PAID' : 'PENDING',
    ...(fullyPaid && isPostRide ? { bookingStatus: 'COMPLETED' } : {}),
    paymentMethod: methodSummary,
    amountPaid: Number((newCashPaid + totalDiscountRecorded).toFixed(2)),
    cashAmountPaid: newCashPaid,
    ...(pointsDeducted > 0
      ? { loyaltyPointsRedeemed: totalPointsRedeemedRecorded, loyaltyDiscountAmount: totalDiscountRecorded }
      : {}),
    loyaltyPointsEarned: (booking.loyaltyPointsEarned || 0) + pointsEarned,
    paymentContributions: FieldValue.arrayUnion(entry),
    paymentContributionCount: contributionCount,
    paymentReference: p.resolvedRefCode,
    transactionCode: p.resolvedRefCode,
    ...(p.method === 'mpesa'
      ? {
          mpesaReceiptNumber: p.receiptNumber ?? p.resolvedRefCode,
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
  };
}

interface PosContributionParams extends ContributionCommon {
  businessId: string;
  posSaleRef: FirebaseFirestore.DocumentReference;
  posSaleId: string;
  posSale: FirebaseFirestore.DocumentData;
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

  const entry = buildContributionEntry(p, posSale.customerPhone, posSale.customerName || 'Walk-in Customer');
  const existingEntries = (posSale.paymentContributions || []) as ContributionEntry[];
  const contributionCount = (Number(posSale.paymentContributionCount) || existingEntries.length) + 1;
  const methodSummary = summarizeMethod(existingEntries, p.method, false);
  const methodLabel = p.method === 'cash' ? 'Cash' : 'M-Pesa STK Push';

  t.set(p.paymentRef, {
    id: p.paymentRef.id,
    businessId: p.businessId,
    posSaleId: p.posSaleId,
    saleCode: posSale.saleCode || null,
    customerName: posSale.customerName || 'Walk-in Customer',
    amount: p.paidAmount,
    currency: 'KES',
    method: p.method,
    reference: p.resolvedRefCode,
    transactionCode: p.resolvedRefCode,
    ...(p.checkoutRequestId ? { mpesaCheckoutRequestId: p.checkoutRequestId } : {}),
    payerPhone: p.payerPhone,
    payerName: entry.payerName,
    isThirdParty: entry.isThirdParty,
    contributionIndex: contributionCount,
    contributionKind: fullyPaid ? 'final' : 'partial',
    notes: `POS Sale #${posSale.saleCode || p.posSaleId} — ${methodLabel} KES ${p.paidAmount} (${p.resolvedRefCode})`,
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
    paymentReference: p.resolvedRefCode,
    transactionCode: p.resolvedRefCode,
    ...(p.method === 'mpesa'
      ? {
          mpesaReceiptNumber: p.receiptNumber ?? p.resolvedRefCode,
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
  };
}

/** Rewrites the `reference` of one contribution entry (used when a late callback backfills a receipt). */
function withBackfilledReference(
  entries: ContributionEntry[] | undefined,
  contributionId: string,
  reference: string
): ContributionEntry[] | null {
  if (!entries || !entries.some((e) => e.id === contributionId)) return null;
  return entries.map((e) => (e.id === contributionId ? { ...e, reference } : e));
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
    await db.collection('mpesaCallbackLogs').add({
      kind: 'orphan',
      checkoutRequestId: input.checkoutRequestId,
      resultCode: input.resultCode,
      resultDesc: input.resultDesc,
      raw: input.raw ?? null,
      createdAt: FieldValue.serverTimestamp(),
    });
    return 'not_found';
  }

  const finalStatus = classifyResultCode(input.resultCode);
  const txData = preTx.data()!;
  const posSaleId: string | null = txData.posSaleId || null;
  const bookingId: string = txData.bookingId || '';
  const bookingRef = bookingId ? db.collection('bookings').doc(bookingId) : null;
  const posSaleRef =
    posSaleId && txData.businessId
      ? db.collection('businesses').doc(txData.businessId).collection('pos_sales').doc(posSaleId)
      : null;

  // Resolve the rider's customer references outside the transaction (queries can't run inside Admin
  // transactions as reads-with-locks); we re-read the docs inside the transaction.
  let customerRef: FirebaseFirestore.DocumentReference | null = null;
  let extraCustomerRefs: FirebaseFirestore.DocumentReference[] = [];
  if (finalStatus === 'SUCCESS' && bookingRef) {
    const refs = await resolveBookingCustomerRefs(db, bookingRef);
    customerRef = refs.customerRef;
    extraCustomerRefs = refs.extraCustomerRefs;
  }

  return db.runTransaction<ApplyOutcome>(async (t) => {
    // ── Reads (all reads must happen before writes) ──
    const txSnap = await t.get(txRef);
    const tx = txSnap.data()!;
    const bookingSnap = bookingRef ? await t.get(bookingRef) : null;
    const posSaleSnap = posSaleRef ? await t.get(posSaleRef) : null;
    const custSnap = customerRef ? await t.get(customerRef) : null;

    const baseTxUpdate = {
      resultCode: input.resultCode,
      resultDesc: input.resultDesc,
      updatedAt: FieldValue.serverTimestamp(),
      ...(input.raw !== undefined ? { rawCallback: input.raw } : {}),
    };

    // ── Already settled as SUCCESS: only backfill receipt details from a late callback ──
    if (tx.status === 'SUCCESS') {
      if (input.via === 'callback' && input.receiptNumber && (!tx.mpesaReceiptNumber || String(tx.mpesaReceiptNumber).startsWith('MP-'))) {
        t.update(txRef, {
          mpesaReceiptNumber: input.receiptNumber,
          transactionCode: input.receiptNumber,
          paidPhone: input.paidPhone ?? tx.paidPhone ?? null,
          transactionDate: input.transactionDate ?? null,
          rawCallback: input.raw ?? null,
          updatedAt: FieldValue.serverTimestamp(),
        });
        if (bookingRef && bookingSnap?.exists) {
          const b = bookingSnap.data()!;
          const patched = withBackfilledReference(b.paymentContributions, input.checkoutRequestId, input.receiptNumber);
          const isLatest = b.mpesaCheckoutRequestId === input.checkoutRequestId;
          if (patched || isLatest) {
            t.update(bookingRef, {
              ...(isLatest
                ? {
                    mpesaReceiptNumber: input.receiptNumber,
                    paymentReference: input.receiptNumber,
                    transactionCode: input.receiptNumber,
                  }
                : {}),
              ...(patched ? { paymentContributions: patched } : {}),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
        if (posSaleRef && posSaleSnap?.exists) {
          const s = posSaleSnap.data()!;
          const patched = withBackfilledReference(s.paymentContributions, input.checkoutRequestId, input.receiptNumber);
          const isLatest = s.mpesaCheckoutRequestId === input.checkoutRequestId;
          if (patched || isLatest) {
            t.update(posSaleRef, {
              ...(isLatest
                ? {
                    mpesaReceiptNumber: input.receiptNumber,
                    paymentReference: input.receiptNumber,
                    transactionCode: input.receiptNumber,
                  }
                : {}),
              ...(patched ? { paymentContributions: patched } : {}),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
        if (tx.paymentId) {
          t.update(db.collection('payments').doc(tx.paymentId), {
            reference: input.receiptNumber,
            transactionCode: input.receiptNumber,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        return 'receipt_backfilled';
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
      return 'failed_recorded';
    }

    // ── Success ── (note: a success can legitimately arrive after we marked TIMEOUT/FAILED;
    // money has moved, so we always settle it.)
    const expectedTxAmount = Number(tx.amount) || 0;
    const paidAmount = Number(input.paidAmount ?? expectedTxAmount) || expectedTxAmount;
    const amountMismatch = input.paidAmount !== undefined && input.paidAmount !== null && paidAmount < expectedTxAmount;
    const resolvedRefCode =
      input.receiptNumber ||
      (tx.mpesaReceiptNumber ? String(tx.mpesaReceiptNumber) : null) ||
      `MP-${input.checkoutRequestId.replace(/[^A-Za-z0-9]/g, '').slice(-6).toUpperCase()}`;

    const successTxUpdate = {
      ...baseTxUpdate,
      status: 'SUCCESS',
      failureCategory: 'NONE',
      customerMessage: friendlyResultMessage(0),
      settledVia: input.via,
      mpesaReceiptNumber: input.receiptNumber ?? resolvedRefCode,
      transactionCode: resolvedRefCode,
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
        receiptNumber: input.receiptNumber,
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
      });

      t.update(txRef, {
        ...successTxUpdate,
        paymentId: paymentRef.id,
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

    // Booking was already settled (e.g. cash at desk, or a second STK prompt). Flag for refund review.
    if (booking.paymentStatus === 'PAID') {
      t.update(txRef, {
        ...successTxUpdate,
        needsReview: true,
        reviewReason: 'Booking was already marked PAID — possible double payment, consider refund.',
      });
      return 'duplicate_payment';
    }

    const loyaltyCfg = await getLoyaltyConfig(tx.businessId).catch(() => null);
    const hourlyRule = loyaltyCfg?.rules?.find((r) => r.type === 'HOURLY_RIDE');
    const dailyRule = loyaltyCfg?.rules?.find((r) => r.type === 'FULL_DAY_RIDE');

    const result = writeBookingContribution(t, {
      db,
      bookingId,
      bookingRef,
      booking,
      custSnap,
      customerRef,
      extraCustomerRefs,
      method: 'mpesa',
      paidAmount,
      resolvedRefCode,
      receiptNumber: input.receiptNumber,
      payerPhone,
      payerName: tx.payerName,
      contributionId: input.checkoutRequestId,
      checkoutRequestId: input.checkoutRequestId,
      recordedBy: 'mpesa_stk_push',
      paymentRef,
      txLoyaltyPoints: Number(tx.loyaltyPointsToRedeem) || 0,
      txLoyaltyDiscount: Number(tx.loyaltyDiscountAmount) || 0,
      hourlyRatePoints: hourlyRule?.points,
      dailyRatePoints: dailyRule?.points,
    });

    t.update(txRef, {
      ...successTxUpdate,
      paymentId: paymentRef.id,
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
  const resolvedRefCode = `CSH-${keyHash.slice(0, 6).toUpperCase()}`;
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

  try {
    return await db.runTransaction<CashContributionResult>(async (t) => {
      const existingPayment = await t.get(paymentRef);
      const bookingSnap = bookingRef ? await t.get(bookingRef) : null;
      const posSnap = posSaleRef ? await t.get(posSaleRef) : null;
      const custSnap = customerRef ? await t.get(customerRef) : null;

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
        return {
          ok: true,
          duplicate: true,
          fullyPaid: parent.paymentStatus === 'PAID',
          reference: String(existingPayment.data()?.reference || resolvedRefCode),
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
          method: 'cash',
          paidAmount: check.amount,
          resolvedRefCode,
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
          resolvedRefCode,
          payerPhone,
          payerName: input.payerName,
          contributionId: paymentRef.id,
          recordedBy: input.recordedBy,
          paymentRef,
          businessId: input.businessId,
          posSaleRef: posSaleRef!,
          posSaleId: input.posSaleId!,
          posSale: parent,
        });
      }

      return {
        ok: true,
        duplicate: false,
        fullyPaid: result.fullyPaid,
        reference: resolvedRefCode,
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
