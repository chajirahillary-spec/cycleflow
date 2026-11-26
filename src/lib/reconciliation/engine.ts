import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { calculateTier } from '@/lib/loyaltyEngine';
import { normalizeKenyanPhone, toCanonicalPhone } from '@/lib/phoneUtils';
import { isRealMpesaReceipt } from '@/lib/mpesa/receipt';
import { getBookingPaidCashAmount } from '@/lib/metrics/definitions';

export type AnomalyClass = 'CLASS_A' | 'CLASS_B' | 'CLASS_C';

export interface ReconciliationFinding {
  id: string;
  anomalyClass: AnomalyClass;
  category:
    | 'MISSING_CANONICAL_PHONE'
    | 'CUSTOMER_SPEND_DRIFT'
    | 'CUSTOMER_RENTAL_DRIFT'
    | 'CUSTOMER_LOYALTY_DRIFT'
    | 'PAID_BOOKING_MISSING_PAYMENT'
    | 'PAYMENT_MISSING_RECEIPT'
    | 'UNPAID_BOOKING_PREMATURE_POINTS'
    | 'INVALID_MPESA_RECEIPT'
    | 'DUPLICATE_CUSTOMER_PROFILE';
  businessId: string;
  entityType: 'customer' | 'booking' | 'payment' | 'phoneGroup';
  entityId: string;
  summary: string;
  currentValue?: unknown;
  expectedValue?: unknown;
  safeAutoRepair: boolean;
}

export interface ReconciliationOptions {
  businessId?: string | null;
  mode?: 'dry_run' | 'apply';
  confirmApply?: boolean;
  /** Which anomaly classes are permitted to auto-apply (defaults strictly to CLASS_A only) */
  applyClasses?: AnomalyClass[];
  triggeredBy: string;
  recordRun?: boolean;
}

export interface ReconciliationReport {
  runId: string;
  mode: 'dry_run' | 'apply';
  businessId: string | null;
  summary: {
    scannedCustomers: number;
    scannedBookings: number;
    scannedPayments: number;
    scannedReceipts: number;
    classACount: number;
    classBCount: number;
    classCCount: number;
    appliedRepairs: number;
  };
  findings: ReconciliationFinding[];
}

/**
 * Controlled platform-wide data reconciliation engine.
 * Strictly DRY-RUN by default; writes ONLY deterministic Class A repairs when
 * `mode === 'apply' && confirmApply === true`. Never deletes records or auto-merges Class C conflicts.
 */
export async function runReconciliation(opts: ReconciliationOptions): Promise<ReconciliationReport> {
  if (!adminDb) throw new Error('Database not initialized');
  const db = adminDb;

  const isApply = opts.mode === 'apply' && opts.confirmApply === true;
  const allowedClasses = new Set<AnomalyClass>(opts.applyClasses || ['CLASS_A']);
  const targetBiz = opts.businessId ? opts.businessId.trim() : null;

  const custQ = targetBiz
    ? db.collection('customers').where('businessId', '==', targetBiz)
    : db.collection('customers');
  const bookQ = targetBiz
    ? db.collection('bookings').where('businessId', '==', targetBiz)
    : db.collection('bookings');
  const payQ = targetBiz
    ? db.collection('payments').where('businessId', '==', targetBiz)
    : db.collection('payments');
  const recQ = targetBiz
    ? db.collection('receipts').where('businessId', '==', targetBiz)
    : db.collection('receipts');
  const ltxQ = targetBiz
    ? db.collection('loyaltyTransactions').where('businessId', '==', targetBiz)
    : db.collection('loyaltyTransactions');

  const [custSnap, bookSnap, paySnap, recSnap, ltxSnap] = await Promise.all([
    custQ.get(),
    bookQ.get(),
    payQ.get(),
    recQ.get(),
    ltxQ.get(),
  ]);

  const findings: ReconciliationFinding[] = [];
  const batchWrites: Array<(b: FirebaseFirestore.WriteBatch) => void> = [];

  // Index payments by bookingId and receipts by paymentId
  const paymentsByBooking = new Map<string, FirebaseFirestore.QueryDocumentSnapshot[]>();
  const paymentsById = new Map<string, FirebaseFirestore.DocumentData>();
  const receiptByPaymentId = new Set<string>();

  for (const rDoc of recSnap.docs) {
    const pid = rDoc.data()?.paymentId;
    if (typeof pid === 'string' && pid) receiptByPaymentId.add(pid);
  }

  for (const pDoc of paySnap.docs) {
    const p = pDoc.data();
    paymentsById.set(pDoc.id, p);
    if (p.bookingId) {
      const arr = paymentsByBooking.get(p.bookingId) || [];
      arr.push(pDoc);
      paymentsByBooking.set(p.bookingId, arr);
    }

    const pStatus = String(p.status || '').toUpperCase();
    const cash = Number(p.cashAmount ?? p.amount ?? 0) || 0;
    if (
      (pStatus === 'COMPLETED' || pStatus === 'PAID') &&
      cash > 0 &&
      !p.receiptId &&
      !receiptByPaymentId.has(pDoc.id)
    ) {
      findings.push({
        id: `pay_no_rcp_${pDoc.id}`,
        anomalyClass: 'CLASS_B',
        category: 'PAYMENT_MISSING_RECEIPT',
        businessId: p.businessId || '',
        entityType: 'payment',
        entityId: pDoc.id,
        summary: `Monetary payment (${cash} KES, method=${p.method}) has no linked receipt in receipts/`,
        currentValue: p.reference || null,
        expectedValue: 'receipts/{id}',
        safeAutoRepair: false,
      });
    }
  }

  // Group active customers by (businessId, canonicalPhone) to detect Class C duplicates
  const phoneGroups = new Map<string, FirebaseFirestore.QueryDocumentSnapshot[]>();
  const activeCustomerById = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();

  for (const cDoc of custSnap.docs) {
    const c = cDoc.data();
    if (c.status === 'ARCHIVED') continue;
    activeCustomerById.set(cDoc.id, cDoc);
    const biz = String(c.businessId || '');
    const canon = toCanonicalPhone(c.canonicalPhone || c.phone || '');
    if (canon) {
      const k = `${biz}::${canon}`;
      const arr = phoneGroups.get(k) || [];
      arr.push(cDoc);
      phoneGroups.set(k, arr);

      if (c.canonicalPhone !== canon) {
        findings.push({
          id: `canon_phone_${cDoc.id}`,
          anomalyClass: 'CLASS_A',
          category: 'MISSING_CANONICAL_PHONE',
          businessId: biz,
          entityType: 'customer',
          entityId: cDoc.id,
          summary: `Customer ${c.name || cDoc.id} missing canonicalPhone`,
          currentValue: c.canonicalPhone || null,
          expectedValue: canon,
          safeAutoRepair: true,
        });
        if (isApply && allowedClasses.has('CLASS_A')) {
          const norm = normalizeKenyanPhone(c.phone || '');
          batchWrites.push((b) =>
            b.update(cDoc.ref, {
              canonicalPhone: canon,
              ...(norm.isValid && !c.phone ? { phone: norm.local } : {}),
              updatedAt: FieldValue.serverTimestamp(),
            })
          );
        }
      }
    }
  }

  for (const [key, docs] of phoneGroups.entries()) {
    const [biz, canon] = key.split('::');
    if (docs.length > 1) {
      findings.push({
        id: `dup_cust_${biz}_${canon}`,
        anomalyClass: 'CLASS_C',
        category: 'DUPLICATE_CUSTOMER_PROFILE',
        businessId: biz,
        entityType: 'phoneGroup',
        entityId: canon,
        summary: `${docs.length} active customer profiles share phone ${canon}`,
        currentValue: docs.map((d) => d.id),
        expectedValue: 'Single canonical profile + archived duplicates',
        safeAutoRepair: false,
      });
    }
  }

  // Aggregate authoritative paid spend & rentals per customerId from bookings
  const expectedSpendByCust = new Map<string, number>();
  const expectedRentalsByCust = new Map<string, number>();

  for (const bDoc of bookSnap.docs) {
    const b = bDoc.data();
    const biz = String(b.businessId || '');
    const isPaid = b.paymentStatus === 'PAID';
    const bStatus = String(b.bookingStatus || '').toUpperCase();

    if (isPaid) {
      const linkedPayments = paymentsByBooking.get(bDoc.id) || [];
      if (linkedPayments.length === 0) {
        findings.push({
          id: `paid_no_pay_${bDoc.id}`,
          anomalyClass: 'CLASS_B',
          category: 'PAID_BOOKING_MISSING_PAYMENT',
          businessId: biz,
          entityType: 'booking',
          entityId: bDoc.id,
          summary: `Booking #${b.bookingCode || bDoc.id} is PAID with 0 documents in payments/`,
          currentValue: getBookingPaidCashAmount(b),
          expectedValue: 'At least 1 payment record',
          safeAutoRepair: false,
        });
      }

      if (b.paymentMethod === 'mpesa' && b.mpesaReceiptNumber && !isRealMpesaReceipt(b.mpesaReceiptNumber, b.bookingCode)) {
        findings.push({
          id: `bad_mpesa_${bDoc.id}`,
          anomalyClass: 'CLASS_B',
          category: 'INVALID_MPESA_RECEIPT',
          businessId: biz,
          entityType: 'booking',
          entityId: bDoc.id,
          summary: `Booking #${b.bookingCode || bDoc.id} has non-Safaricom mpesaReceiptNumber`,
          currentValue: b.mpesaReceiptNumber,
          expectedValue: 'Valid 10-char Safaricom receipt or null',
          safeAutoRepair: false,
        });
      }

      if (b.customerId) {
        const paidCash = getBookingPaidCashAmount(b);
        expectedSpendByCust.set(b.customerId, Number(((expectedSpendByCust.get(b.customerId) || 0) + paidCash).toFixed(2)));
        if (bStatus === 'COMPLETED' || bStatus === 'PAYMENT_PENDING' || (bStatus === 'CANCELLED' && b.cancellationType === 'partial_swap')) {
          expectedRentalsByCust.set(b.customerId, (expectedRentalsByCust.get(b.customerId) || 0) + 1);
        }
      }
    } else if (Number(b.loyaltyPointsEarned) > 0 && (bStatus === 'PAYMENT_PENDING' || bStatus === 'COMPLETED')) {
      findings.push({
        id: `unpaid_pts_${bDoc.id}`,
        anomalyClass: 'CLASS_B',
        category: 'UNPAID_BOOKING_PREMATURE_POINTS',
        businessId: biz,
        entityType: 'booking',
        entityId: bDoc.id,
        summary: `Unpaid booking #${b.bookingCode || bDoc.id} has loyaltyPointsEarned=${b.loyaltyPointsEarned}`,
        currentValue: b.loyaltyPointsEarned,
        expectedValue: 0,
        safeAutoRepair: false,
      });
    }
  }

  // Aggregate loyalty ledger per customerId
  const ledgerNetByCust = new Map<string, number>();
  const ledgerLifetimeByCust = new Map<string, number>();

  for (const lDoc of ltxSnap.docs) {
    const l = lDoc.data();
    const cid = l.customerId;
    if (!cid) continue;
    const pts = Number(l.points) || 0;
    const type = String(l.type || '').toUpperCase();
    ledgerNetByCust.set(cid, (ledgerNetByCust.get(cid) || 0) + pts);
    if (pts > 0 && (type === 'EARN' || type === 'BONUS' || type === 'MANUAL_ADJUSTMENT' || type === 'ADJUSTMENT')) {
      ledgerLifetimeByCust.set(cid, (ledgerLifetimeByCust.get(cid) || 0) + pts);
    }
  }

  // Check spend/rental/loyalty drift for single-profile (non-duplicate) customers (Class A)
  for (const [cid, cDoc] of activeCustomerById.entries()) {
    const c = cDoc.data();
    const biz = String(c.businessId || '');
    const canon = toCanonicalPhone(c.canonicalPhone || c.phone || '');
    const isDuplicate = canon ? (phoneGroups.get(`${biz}::${canon}`)?.length || 0) > 1 : false;
    if (isDuplicate) continue; // Duplicate profiles are handled via Class C merge first

    const expSpend = expectedSpendByCust.get(cid) || 0;
    const curSpend = Number(c.totalSpent) || 0;
    const expRentals = expectedRentalsByCust.get(cid) || 0;
    const curRentals = Number(c.totalRentals) || 0;

    const patch: Record<string, any> = {};

    if (Math.abs(expSpend - curSpend) > 0.5) {
      findings.push({
        id: `spend_drift_${cid}`,
        anomalyClass: 'CLASS_A',
        category: 'CUSTOMER_SPEND_DRIFT',
        businessId: biz,
        entityType: 'customer',
        entityId: cid,
        summary: `${c.name || cid} totalSpent (${curSpend}) != verified PAID bookings (${expSpend})`,
        currentValue: curSpend,
        expectedValue: expSpend,
        safeAutoRepair: true,
      });
      patch.totalSpent = expSpend;
      patch['stats.totalPaidAmount'] = expSpend;
    }

    if (expRentals !== curRentals) {
      findings.push({
        id: `rental_drift_${cid}`,
        anomalyClass: 'CLASS_A',
        category: 'CUSTOMER_RENTAL_DRIFT',
        businessId: biz,
        entityType: 'customer',
        entityId: cid,
        summary: `${c.name || cid} totalRentals (${curRentals}) != completed PAID rentals (${expRentals})`,
        currentValue: curRentals,
        expectedValue: expRentals,
        safeAutoRepair: true,
      });
      patch.totalRentals = expRentals;
      patch['stats.totalRentals'] = expRentals;
    }

    if (ledgerNetByCust.has(cid)) {
      const expLoyalty = Math.max(0, ledgerNetByCust.get(cid) || 0);
      const curLoyalty = Number(c.loyaltyPoints) || 0;
      const expLifetime = Math.max(expLoyalty, ledgerLifetimeByCust.get(cid) || 0);
      if (expLoyalty !== curLoyalty) {
        findings.push({
          id: `loyalty_drift_${cid}`,
          anomalyClass: 'CLASS_A',
          category: 'CUSTOMER_LOYALTY_DRIFT',
          businessId: biz,
          entityType: 'customer',
          entityId: cid,
          summary: `${c.name || cid} loyaltyPoints (${curLoyalty}) != ledger sum (${expLoyalty})`,
          currentValue: curLoyalty,
          expectedValue: expLoyalty,
          safeAutoRepair: true,
        });
        patch.loyaltyPoints = expLoyalty;
        patch['stats.availablePoints'] = expLoyalty;
        patch.lifetimePoints = Math.max(Number(c.lifetimePoints) || 0, expLifetime);
        patch.membershipTier = calculateTier(patch.lifetimePoints);
      }
    }

    if (Object.keys(patch).length > 0 && isApply && allowedClasses.has('CLASS_A')) {
      batchWrites.push((b) =>
        b.update(cDoc.ref, {
          ...patch,
          updatedAt: FieldValue.serverTimestamp(),
        })
      );
    }
  }

  let appliedRepairs = 0;
  if (isApply && batchWrites.length > 0) {
    const CHUNK = 400;
    for (let i = 0; i < batchWrites.length; i += CHUNK) {
      const batch = db.batch();
      const slice = batchWrites.slice(i, i + CHUNK);
      for (const fn of slice) fn(batch);
      await batch.commit();
      appliedRepairs += slice.length;
    }
  }

  const classACount = findings.filter((f) => f.anomalyClass === 'CLASS_A').length;
  const classBCount = findings.filter((f) => f.anomalyClass === 'CLASS_B').length;
  const classCCount = findings.filter((f) => f.anomalyClass === 'CLASS_C').length;

  const summary = {
    scannedCustomers: custSnap.size,
    scannedBookings: bookSnap.size,
    scannedPayments: paySnap.size,
    scannedReceipts: recSnap.size,
    classACount,
    classBCount,
    classCCount,
    appliedRepairs,
  };

  let runId = `dry_${Date.now()}`;
  if (opts.recordRun !== false) {
    const runRef = db.collection('reconciliationRuns').doc();
    runId = runRef.id;
    await runRef.set({
      id: runId,
      businessId: targetBiz,
      mode: isApply ? 'apply' : 'dry_run',
      scope: targetBiz || 'all',
      triggeredBy: opts.triggeredBy,
      summary,
      itemsCount: findings.length,
      appliedCount: appliedRepairs,
      sampleFindings: findings.slice(0, 100),
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  return {
    runId,
    mode: isApply ? 'apply' : 'dry_run',
    businessId: targetBiz,
    summary,
    findings,
  };
}
