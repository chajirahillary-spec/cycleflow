import { DocumentReference, FieldValue, Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { formatReceiptNumber, getEatYearMonth } from './format';

export { formatReceiptNumber, getEatYearMonth };

export interface ReceiptCounterState {
  businessId: string;
  codePrefix: string;
  yearMonth: string;
  counterRef: DocumentReference;
  baseSeq: number;
}

export interface IssueReceiptInput {
  businessId: string;
  paymentId: string;
  bookingId?: string | null;
  bookingCode?: string | null;
  posSaleId?: string | null;
  saleCode?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  method: string;
  amount: number;
  discountSettled?: number;
  currency?: string;
  mpesaReceiptNumber?: string | null;
  mpesaCheckoutRequestId?: string | null;
  recordedBy: string;
  notes?: string | null;
}

export interface IssuedReceiptResult {
  receiptId: string;
  receiptNumber: string;
  receiptRef: DocumentReference;
}

/**
 * Phase 1 (READ-ONLY) of transactional receipt issuance.
 * Must be executed BEFORE any transaction writes.
 */
export async function prepareReceiptCounterInTx(
  transaction: Transaction,
  businessId: string,
  codePrefixHint?: string | null,
  now: Date = new Date()
): Promise<ReceiptCounterState> {
  if (!adminDb) throw new Error('Database not initialized');

  const yearMonth = getEatYearMonth(now);
  const counterRef = adminDb
    .collection('businesses')
    .doc(businessId)
    .collection('settings')
    .doc(`receiptCounters_${yearMonth}`);

  const bizRef = adminDb.collection('businesses').doc(businessId);
  const [counterSnap, bizSnap] = await Promise.all([
    transaction.get(counterRef),
    codePrefixHint ? Promise.resolve(null) : transaction.get(bizRef),
  ]);

  const rawPrefix =
    codePrefixHint ||
    (bizSnap?.exists ? bizSnap.data()?.codePrefix : null) ||
    (businessId === 'swift-pedals' ? 'SP' : 'CF');

  const baseSeq = counterSnap.exists ? Number(counterSnap.data()?.lastSeq) || 0 : 0;

  return {
    businessId,
    codePrefix: String(rawPrefix),
    yearMonth,
    counterRef,
    baseSeq,
  };
}

/**
 * Phase 2 (WRITES ONLY) of transactional receipt issuance.
 * Allocates the next sequential `RCP-...` number, increments the monthly counter,
 * and writes an immutable document into `receipts/{receiptId}`.
 */
export function commitReceiptIssueInTx(
  transaction: Transaction,
  counterState: ReceiptCounterState,
  input: IssueReceiptInput,
  seqOffset: number = 1
): IssuedReceiptResult {
  if (!adminDb) throw new Error('Database not initialized');

  const seq = counterState.baseSeq + Math.max(1, seqOffset);
  const receiptNumber = formatReceiptNumber(counterState.codePrefix, counterState.yearMonth, seq);

  const receiptId = input.paymentId ? `rcp_${input.paymentId}` : adminDb.collection('receipts').doc().id;
  const receiptRef = adminDb.collection('receipts').doc(receiptId);

  transaction.set(
    counterState.counterRef,
    {
      businessId: counterState.businessId,
      yearMonth: counterState.yearMonth,
      lastSeq: seq,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  transaction.set(receiptRef, {
    id: receiptId,
    receiptNumber,
    businessId: input.businessId,
    paymentId: input.paymentId,
    bookingId: input.bookingId || null,
    bookingCode: input.bookingCode || null,
    posSaleId: input.posSaleId || null,
    saleCode: input.saleCode || null,
    customerId: input.customerId || null,
    customerName: input.customerName || 'Customer',
    customerPhone: input.customerPhone || null,
    method: input.method,
    amount: Number(input.amount) || 0,
    discountSettled: Number(input.discountSettled) || 0,
    currency: input.currency || 'KES',
    mpesaReceiptNumber: input.mpesaReceiptNumber || null,
    mpesaCheckoutRequestId: input.mpesaCheckoutRequestId || null,
    recordedBy: input.recordedBy || 'system',
    status: 'ISSUED',
    notes: input.notes || null,
    issuedAt: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
  });

  return {
    receiptId,
    receiptNumber,
    receiptRef,
  };
}
