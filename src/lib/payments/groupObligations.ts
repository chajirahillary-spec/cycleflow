import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import type { GroupPaymentMode, GroupPaymentSummary } from '@/lib/types';
import {
  prepareReceiptCounterInTx,
  commitReceiptIssueInTx,
} from '@/lib/receipts/issueReceipt';
import {
  buildInitialObligationDrafts,
  computeEqualAllocations,
  computeGroupPaymentSummary,
  validateCustomSplitAllocations,
  type InitialObligationDraft,
} from './groupObligationsPure';

export {
  buildInitialObligationDrafts,
  computeEqualAllocations,
  computeGroupPaymentSummary,
  validateCustomSplitAllocations,
  type InitialObligationDraft,
};

/**
 * Re-syncs obligation allocations with actual returned child booking fares where applicable
 * (for `LEADER_PAYS_ALL` and `INDIVIDUAL_PAYS_OWN`), and updates `groupCheckouts.paymentSummary`.
 */
export async function syncGroupObligationsAndSummary(groupCheckoutId: string): Promise<GroupPaymentSummary | null> {
  if (!adminDb) return null;

  const groupRef = adminDb.collection('groupCheckouts').doc(groupCheckoutId);
  const [groupSnap, obsSnap] = await Promise.all([
    groupRef.get(),
    adminDb.collection('paymentObligations').where('groupCheckoutId', '==', groupCheckoutId).get(),
  ]);
  if (!groupSnap.exists) return null;

  const group = groupSnap.data()!;
  const mode: GroupPaymentMode = group.paymentMode || 'LEADER_PAYS_ALL';
  const bookingIds: string[] = Array.isArray(group.bookingIds) ? group.bookingIds : [];
  const bookingSnaps = await Promise.all(
    bookingIds.map((id) => adminDb!.collection('bookings').doc(id).get())
  );
  const bookings = bookingSnaps.map((s) => (s.exists ? { id: s.id, ...s.data()! } : null)).filter(Boolean) as any[];

  const nonCancelledBookings = bookings.filter((b) => b.bookingStatus !== 'CANCELLED');
  const actualBookingsTotal = nonCancelledBookings.reduce(
    (sum, b) => sum + (Number(b.totalFare) || 0),
    0
  );

  const obs = obsSnap.docs.map((d) => ({ ref: d.ref, id: d.id, ...d.data()! })) as any[];
  const batch = adminDb.batch();

  if (obs.length > 0 && actualBookingsTotal > 0) {
    if (mode === 'LEADER_PAYS_ALL' && obs.length === 1) {
      const ob = obs[0];
      const alloc = Number(actualBookingsTotal.toFixed(2));
      const paid = Number((Number(ob.paidAmount) || 0).toFixed(2));
      const bal = Number(Math.max(0, alloc - paid).toFixed(2));
      const st = bal <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'PENDING';
      ob.allocatedAmount = alloc;
      ob.balanceRemaining = bal;
      ob.status = st;
      batch.update(ob.ref, {
        allocatedAmount: alloc,
        balanceRemaining: bal,
        status: st,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else if (mode === 'INDIVIDUAL_PAYS_OWN') {
      const byBooking = new Map(nonCancelledBookings.map((b) => [b.id, b]));
      for (const ob of obs) {
        const linked = ob.bookingId ? byBooking.get(ob.bookingId) : null;
        if (!linked || typeof linked.totalFare !== 'number') continue;
        const alloc = Number(linked.totalFare.toFixed(2));
        const paidFromBooking = linked.paymentStatus === 'PAID' ? alloc : Number(ob.paidAmount) || 0;
        const bal = Number(Math.max(0, alloc - paidFromBooking).toFixed(2));
        const st = bal <= 0 ? 'PAID' : paidFromBooking > 0 ? 'PARTIAL' : 'PENDING';
        ob.allocatedAmount = alloc;
        ob.paidAmount = paidFromBooking;
        ob.balanceRemaining = bal;
        ob.status = st;
        batch.update(ob.ref, {
          allocatedAmount: alloc,
          paidAmount: paidFromBooking,
          balanceRemaining: bal,
          status: st,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
  }

  const summary = computeGroupPaymentSummary(
    mode,
    obs,
    actualBookingsTotal > 0 ? actualBookingsTotal : undefined
  );
  batch.update(groupRef, {
    paymentSummary: summary,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return summary;
}

/**
 * Settles a group `paymentObligations` record (via Cash, Manual M-Pesa, or STK Callback),
 * writes an immutable `payments` entry + official `receipts` document, updates `groupCheckouts.paymentSummary`,
 * and marks any covered returned child `bookings` as `COMPLETED` + `PAID` once settled.
 */
export async function recordGroupObligationPayment(params: {
  businessId: string;
  groupCheckoutId: string;
  obligationId: string;
  amount: number;
  method: 'cash' | 'mpesa';
  mpesaReceiptNumber?: string | null;
  mpesaCheckoutRequestId?: string | null;
  payerPhone?: string | null;
  recordedBy: string;
  recordedByEmail?: string | null;
  notes?: string | null;
}): Promise<{
  paymentId: string;
  receiptId: string;
  receiptNumber: string;
  obligationStatus: string;
  balanceRemaining: number;
}> {
  if (!adminDb) throw new Error('Database not initialized');

  const {
    businessId,
    groupCheckoutId,
    obligationId,
    amount,
    method,
    mpesaReceiptNumber,
    mpesaCheckoutRequestId,
    payerPhone,
    recordedBy,
    recordedByEmail,
    notes,
  } = params;

  const cleanAmount = Number(Number(amount || 0).toFixed(2));
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    throw new Error('Payment amount must be greater than KES 0.');
  }

  const obRef = adminDb.collection('paymentObligations').doc(obligationId);
  const groupRef = adminDb.collection('groupCheckouts').doc(groupCheckoutId);
  const allObsQuery = adminDb
    .collection('paymentObligations')
    .where('groupCheckoutId', '==', groupCheckoutId);

  let resultPayload = {
    paymentId: '',
    receiptId: '',
    receiptNumber: '',
    obligationStatus: 'PENDING',
    balanceRemaining: 0,
  };

  await adminDb.runTransaction(async (transaction) => {
    const [obSnap, groupSnap, allObsSnap, counterState] = await Promise.all([
      transaction.get(obRef),
      transaction.get(groupRef),
      transaction.get(allObsQuery),
      prepareReceiptCounterInTx(transaction, businessId),
    ]);

    if (!obSnap.exists) throw new Error('Payment obligation record not found.');
    if (!groupSnap.exists) throw new Error('Group check-out record not found.');

    const ob = obSnap.data()!;
    const group = groupSnap.data()!;

    if (ob.businessId !== businessId || ob.groupCheckoutId !== groupCheckoutId) {
      throw new Error('Security Error: Payment obligation does not belong to this group or business.');
    }

    if (ob.status === 'PAID') {
      throw new Error('This payment obligation is already fully paid.');
    }

    const allocated = Number(ob.allocatedAmount) || 0;
    const prevPaid = Number(ob.paidAmount) || 0;
    const newPaid = Number((prevPaid + cleanAmount).toFixed(2));
    const newBalance = Number(Math.max(0, allocated - newPaid).toFixed(2));
    const newStatus: 'PENDING' | 'PARTIAL' | 'PAID' =
      newBalance <= 0 ? 'PAID' : 'PARTIAL';

    // Read linked booking docs before any write
    const bookingIds: string[] = ob.bookingId
      ? [ob.bookingId]
      : Array.isArray(group.bookingIds)
      ? group.bookingIds
      : [];
    const bookingSnaps = await Promise.all(
      bookingIds.map((bid) => transaction.get(adminDb!.collection('bookings').doc(bid)))
    );

    const paymentRef = adminDb!.collection('payments').doc();
    const paymentId = paymentRef.id;

    const receiptResult = commitReceiptIssueInTx(
      transaction,
      counterState,
      {
        businessId,
        paymentId,
        bookingId: ob.bookingId || null,
        bookingCode: group.groupCode || null,
        customerId: ob.payerCustomerId || group.leader?.customerId || null,
        customerName: ob.payerName || group.leader?.name || null,
        customerPhone: payerPhone || ob.payerPhone || group.leader?.phone || null,
        method,
        amount: cleanAmount,
        mpesaReceiptNumber: mpesaReceiptNumber || null,
        mpesaCheckoutRequestId: mpesaCheckoutRequestId || null,
        recordedBy,
        notes: notes || `Group ${group.groupCode} (${ob.payerName})`,
      },
      1
    );

    transaction.set(paymentRef, {
      id: paymentId,
      businessId,
      groupCheckoutId,
      groupCode: group.groupCode,
      obligationId,
      bookingId: ob.bookingId || null,
      bookingCode: group.groupCode || null,
      customerId: ob.payerCustomerId || group.leader?.customerId || null,
      customerName: ob.payerName,
      customerPhone: payerPhone || ob.payerPhone || null,
      amount: cleanAmount,
      method,
      mpesaReceiptNumber: mpesaReceiptNumber || null,
      mpesaCheckoutRequestId: mpesaCheckoutRequestId || null,
      receiptNumber: receiptResult.receiptNumber,
      receiptId: receiptResult.receiptId,
      recordedBy,
      notes: notes || `Group payment obligation (${ob.payerType})`,
      status: 'COMPLETED',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    transaction.update(obRef, {
      paidAmount: newPaid,
      balanceRemaining: newBalance,
      status: newStatus,
      paymentMethod: method,
      ...(mpesaReceiptNumber ? { receiptNumber: receiptResult.receiptNumber } : { receiptNumber: receiptResult.receiptNumber }),
      ...(payerPhone ? { payerPhone } : {}),
      ...(newStatus === 'PAID' ? { paidAt: FieldValue.serverTimestamp() } : {}),
      recordedBy,
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Update parent summary
    const updatedObsList = allObsSnap.docs.map((d) =>
      d.id === obligationId
        ? { ...d.data(), paidAmount: newPaid, balanceRemaining: newBalance, status: newStatus }
        : d.data()
    );
    const mode: GroupPaymentMode = group.paymentMode || 'LEADER_PAYS_ALL';
    const nextSummary = computeGroupPaymentSummary(mode, updatedObsList);

    transaction.update(groupRef, {
      paymentSummary: nextSummary,
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Propagate PAID status onto covered child booking(s) that have already returned
    if (ob.bookingId && newStatus === 'PAID') {
      const bSnap = bookingSnaps[0];
      if (bSnap?.exists) {
        const b = bSnap.data()!;
        const isReturned = b.bookingStatus === 'PAYMENT_PENDING' || b.bookingStatus === 'COMPLETED';
        if (isReturned && b.paymentStatus !== 'PAID') {
          transaction.update(bSnap.ref, {
            paymentStatus: 'PAID',
            bookingStatus: 'COMPLETED',
            paymentMethod: method,
            mpesaReceiptNumber: mpesaReceiptNumber || b.mpesaReceiptNumber || null,
            receiptNumber: receiptResult.receiptNumber,
            receiptId: receiptResult.receiptId,
            paidCashAmount: Number(((Number(b.paidCashAmount) || 0) + cleanAmount).toFixed(2)),
            outstandingBalance: 0,
            paymentConfirmedAt: FieldValue.serverTimestamp(),
            paymentConfirmedBy: recordedBy,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    } else if (!ob.bookingId && nextSummary.status === 'PAID') {
      // Group-level pool (LEADER_PAYS_ALL or CUSTOM_SPLIT): when full group total is satisfied, settle returned unpaid child bookings
      for (const bSnap of bookingSnaps) {
        if (!bSnap.exists) continue;
        const b = bSnap.data()!;
        if (b.bookingStatus === 'PAYMENT_PENDING' && b.paymentStatus !== 'PAID') {
          transaction.update(bSnap.ref, {
            paymentStatus: 'PAID',
            bookingStatus: 'COMPLETED',
            paymentMethod: method,
            receiptNumber: receiptResult.receiptNumber,
            receiptId: receiptResult.receiptId,
            outstandingBalance: 0,
            paymentConfirmedAt: FieldValue.serverTimestamp(),
            paymentConfirmedBy: recordedBy,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    }

    const auditRef = adminDb!.collection('auditLogs').doc();
    transaction.set(auditRef, {
      id: auditRef.id,
      businessId,
      action: 'GROUP_PAYMENT_RECORD',
      performedByUid: recordedBy,
      performedByEmail: recordedByEmail || 'operator@cycleflow.com',
      entityId: groupCheckoutId,
      details: {
        groupCode: group.groupCode,
        obligationId,
        payerName: ob.payerName,
        amount: cleanAmount,
        method,
        receiptNumber: receiptResult.receiptNumber,
        mpesaReceiptNumber: mpesaReceiptNumber || null,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    resultPayload = {
      paymentId,
      receiptId: receiptResult.receiptId,
      receiptNumber: receiptResult.receiptNumber,
      obligationStatus: newStatus,
      balanceRemaining: newBalance,
    };
  });

  return resultPayload;
}
