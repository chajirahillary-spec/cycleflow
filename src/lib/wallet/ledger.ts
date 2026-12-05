import { FieldValue, Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import type {
  JournalAccountType,
  JournalLine,
  LedgerDirection,
  WalletAccount,
  WalletLedgerEntry,
  WalletLedgerEntryType,
} from './types';
import {
  SUPPORTED_WALLET_CURRENCY,
  assertBalancedJournalLines,
  computeWalletBalanceFromLedger,
  hashPostingDocId,
  minorToKes,
} from './money';
import { attachCustomerWalletSyncInTx, walletDocRef } from './accounts';

export class InsufficientWalletBalanceError extends Error {
  constructor(
    public readonly availableMinor: number,
    public readonly requiredMinor: number,
    public readonly shortfallMinor: number
  ) {
    super(
      `Insufficient wallet balance: available KES ${minorToKes(availableMinor)}, required KES ${minorToKes(requiredMinor)} (shortfall KES ${minorToKes(shortfallMinor)}).`
    );
    this.name = 'InsufficientWalletBalanceError';
  }
}

export class DuplicatePostingError extends Error {
  constructor(public readonly postingReference: string) {
    super(`Duplicate financial posting blocked for reference '${postingReference}'.`);
    this.name = 'DuplicatePostingError';
  }
}

export function ledgerCollectionRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('walletLedger');
}

export function journalsCollectionRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('financialJournals');
}

export function accountCodeFor(businessId: string, type: JournalAccountType): string {
  return `${type}:${businessId}`;
}

export interface PreparedLedgerRefs {
  ledgerRef: FirebaseFirestore.DocumentReference;
  journalRef: FirebaseFirestore.DocumentReference;
  ledgerSnap: FirebaseFirestore.DocumentSnapshot;
  journalSnap: FirebaseFirestore.DocumentSnapshot;
}

/**
 * Phase 1 (READ-ONLY) before transaction writes.
 */
export async function prepareLedgerPostingInTx(
  t: Transaction,
  businessId: string,
  postingReference: string
): Promise<PreparedLedgerRefs> {
  const docId = hashPostingDocId(postingReference);
  const ledgerRef = ledgerCollectionRef(businessId).doc(docId);
  const journalRef = journalsCollectionRef(businessId).doc(`jrn_${docId}`);
  const [ledgerSnap, journalSnap] = await Promise.all([t.get(ledgerRef), t.get(journalRef)]);
  return { ledgerRef, journalRef, ledgerSnap, journalSnap };
}

export interface CommitLedgerAndJournalParams {
  businessId: string;
  wallet: WalletAccount;
  walletExists: boolean;
  walletRef: FirebaseFirestore.DocumentReference;
  customerRef?: FirebaseFirestore.DocumentReference | null;
  customerExists?: boolean;
  prepared: PreparedLedgerRefs;
  type: WalletLedgerEntryType;
  direction: LedgerDirection;
  amountMinor: number;
  sourceType: 'DEPOSIT' | 'RENTAL_PAYMENT' | 'ADJUSTMENT' | 'REVERSAL';
  sourceId: string;
  postingReference: string;
  journalLines: JournalLine[];
  originalJournalId?: string | null;
  relatedBookingId?: string | null;
  relatedBookingCode?: string | null;
  mpesaReceiptNumber?: string | null;
  description: string;
  actorUid: string;
  actorType: 'customer' | 'staff' | 'system';
  /** Allow negative only if explicitly needed by an exceptional administrative correction; default false. */
  allowNegativeBalance?: boolean;
}

export interface CommitLedgerAndJournalResult {
  alreadyPosted: boolean;
  ledgerEntryId: string;
  journalId: string;
  balanceBeforeMinor: number;
  balanceAfterMinor: number;
}

/**
 * Phase 2 (WRITES ONLY) inside Firestore transaction.
 * Atomically enforces:
 * - Idempotency via deterministic ledger & journal doc IDs
 * - Positive integer minor units
 * - Non-negative wallet balance lower limit
 * - Balanced double-entry financial journal (debits === credits)
 * - Synced wallet projection & customer.walletBalance projection
 */
export function commitLedgerAndJournalInTx(
  t: Transaction,
  p: CommitLedgerAndJournalParams
): CommitLedgerAndJournalResult {
  if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor <= 0) {
    throw new Error('Ledger amountMinor must be a positive safe integer.');
  }

  // Idempotent check
  if (p.prepared.ledgerSnap.exists) {
    const existing = p.prepared.ledgerSnap.data()!;
    return {
      alreadyPosted: true,
      ledgerEntryId: p.prepared.ledgerRef.id,
      journalId: existing.journalId || p.prepared.journalRef.id,
      balanceBeforeMinor: Number(existing.balanceBeforeMinor) || 0,
      balanceAfterMinor: Number(existing.balanceAfterMinor) || 0,
    };
  }

  const { totalDebitMinor, totalCreditMinor } = assertBalancedJournalLines(p.journalLines);

  const balanceBeforeMinor = Number(p.wallet.availableBalanceMinor) || 0;
  const signedDelta = p.direction === 'CREDIT' ? p.amountMinor : -p.amountMinor;
  const balanceAfterMinor = balanceBeforeMinor + signedDelta;

  if (balanceAfterMinor < 0 && !p.allowNegativeBalance) {
    throw new InsufficientWalletBalanceError(
      balanceBeforeMinor,
      p.amountMinor,
      p.amountMinor - balanceBeforeMinor
    );
  }

  const ledgerEntryId = p.prepared.ledgerRef.id;
  const journalId = p.prepared.journalRef.id;

  // 1. Immutable Ledger Entry
  t.set(p.prepared.ledgerRef, {
    entryId: ledgerEntryId,
    walletId: p.wallet.walletId,
    customerId: p.wallet.customerId,
    userId: p.wallet.userId || null,
    businessId: p.businessId,
    type: p.type,
    direction: p.direction,
    amountMinor: p.amountMinor,
    currency: SUPPORTED_WALLET_CURRENCY,
    balanceBeforeMinor,
    balanceAfterMinor,
    status: 'POSTED',
    sourceType: p.sourceType,
    sourceId: p.sourceId,
    postingReference: p.postingReference,
    journalId,
    relatedBookingId: p.relatedBookingId || null,
    relatedBookingCode: p.relatedBookingCode || null,
    mpesaReceiptNumber: p.mpesaReceiptNumber || null,
    description: p.description,
    actorUid: p.actorUid,
    actorType: p.actorType,
    createdAt: FieldValue.serverTimestamp(),
    postedAt: FieldValue.serverTimestamp(),
  });

  // 2. Immutable Balanced Financial Journal
  if (!p.prepared.journalSnap.exists) {
    t.set(p.prepared.journalRef, {
      journalId,
      businessId: p.businessId,
      currency: SUPPORTED_WALLET_CURRENCY,
      sourceType: p.sourceType,
      sourceId: p.sourceId,
      postingReference: p.postingReference,
      originalJournalId: p.originalJournalId || null,
      status: 'POSTED',
      lines: p.journalLines,
      totalDebitMinor,
      totalCreditMinor,
      description: p.description,
      createdBy: p.actorUid,
      createdAt: FieldValue.serverTimestamp(),
      postedAt: FieldValue.serverTimestamp(),
    });
  }

  // 3. Update Wallet Projection
  const nextDeposited =
    Number(p.wallet.totalDepositedMinor || 0) + (p.type === 'DEPOSIT_CREDIT' ? p.amountMinor : 0);
  const nextSpent =
    Number(p.wallet.totalSpentMinor || 0) + (p.type === 'RENTAL_DEBIT' ? p.amountMinor : 0);
  const adjDelta =
    p.type === 'ADJUSTMENT_CREDIT' || (p.type === 'REVERSAL_CREDIT' && p.direction === 'CREDIT')
      ? p.amountMinor
      : p.type === 'ADJUSTMENT_DEBIT' || p.type === 'REVERSAL_DEBIT'
      ? -p.amountMinor
      : 0;
  const nextAdjusted = Number(p.wallet.totalAdjustedNetMinor || 0) + adjDelta;

  const projectionFields = {
    walletId: p.wallet.walletId,
    businessId: p.businessId,
    customerId: p.wallet.customerId,
    userId: p.wallet.userId || null,
    customerName: p.wallet.customerName,
    customerPhone: p.wallet.customerPhone,
    canonicalPhone: p.wallet.canonicalPhone,
    currency: SUPPORTED_WALLET_CURRENCY,
    availableBalanceMinor: balanceAfterMinor,
    totalDepositedMinor: nextDeposited,
    totalSpentMinor: nextSpent,
    totalAdjustedNetMinor: nextAdjusted,
    status: p.wallet.status || 'ACTIVE',
    version: (Number(p.wallet.version) || 0) + 1,
    lastLedgerEntryId: ledgerEntryId,
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (p.walletExists) {
    t.update(p.walletRef, projectionFields);
  } else {
    t.set(p.walletRef, {
      ...projectionFields,
      suspensionReason: null,
      suspendedAt: null,
      suspendedBy: null,
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  // 4. Sync read-only Customer projection
  if (p.customerRef && p.customerExists) {
    attachCustomerWalletSyncInTx(t, p.customerRef, balanceAfterMinor);
  }

  return {
    alreadyPosted: false,
    ledgerEntryId,
    journalId,
    balanceBeforeMinor,
    balanceAfterMinor,
  };
}

/**
 * Rebuilds a wallet's materialized balance projection strictly from its immutable ledger.
 * Never mutates or deletes any ledger entry.
 */
export async function rebuildWalletProjection(params: {
  businessId: string;
  walletId: string;
  applyRepair?: boolean;
  actorUid?: string;
  actorEmail?: string;
}): Promise<{
  walletId: string;
  ledgerCount: number;
  storedBalanceMinor: number;
  derivedBalanceMinor: number;
  storedDepositedMinor: number;
  derivedDepositedMinor: number;
  storedSpentMinor: number;
  derivedSpentMinor: number;
  mismatch: boolean;
  repaired: boolean;
  continuityErrors: string[];
}> {
  if (!adminDb) throw new Error('Database not initialized');
  const { businessId, walletId, applyRepair = false, actorUid = 'system', actorEmail = 'system@cycleflow' } = params;

  const snap = await ledgerCollectionRef(businessId)
    .where('walletId', '==', walletId)
    .orderBy('postedAt', 'asc')
    .get()
    .catch(async () => {
      const unordered = await ledgerCollectionRef(businessId).where('walletId', '==', walletId).get();
      return {
        docs: [...unordered.docs].sort((a, b) => {
          const am = a.data().postedAt?.toMillis?.() ?? a.data().createdAt?.toMillis?.() ?? 0;
          const bm = b.data().postedAt?.toMillis?.() ?? b.data().createdAt?.toMillis?.() ?? 0;
          return am - bm;
        }),
      };
    });

  const entries = snap.docs.map((d) => d.data() as WalletLedgerEntry);
  const derived = computeWalletBalanceFromLedger(entries);

  const wRef = walletDocRef(businessId, walletId);
  const cRef = adminDb.collection('customers').doc(walletId);
  const wSnap = await wRef.get();
  const wData = wSnap.exists ? wSnap.data()! : null;

  const storedBalanceMinor = Number(wData?.availableBalanceMinor ?? 0);
  const storedDepositedMinor = Number(wData?.totalDepositedMinor ?? 0);
  const storedSpentMinor = Number(wData?.totalSpentMinor ?? 0);
  const mismatch =
    storedBalanceMinor !== derived.availableBalanceMinor ||
    storedDepositedMinor !== derived.totalDepositedMinor ||
    storedSpentMinor !== derived.totalSpentMinor;

  let repaired = false;
  if (applyRepair && mismatch && derived.continuityErrors.length === 0) {
    await adminDb.runTransaction(async (t) => {
      const [freshW, freshC] = await Promise.all([t.get(wRef), t.get(cRef)]);
      const lastEntryId = entries.length > 0 ? entries[entries.length - 1].entryId : null;
      const storedLastEntryId = freshW.exists ? (freshW.data()?.lastLedgerEntryId ?? null) : null;
      if (freshW.exists && storedLastEntryId !== lastEntryId) {
        throw new Error('CONCURRENT_LEDGER_WRITE: Wallet changed while rebuilding projection. Retry safely.');
      }
      if (freshW.exists) {
        t.update(wRef, {
          availableBalanceMinor: derived.availableBalanceMinor,
          totalDepositedMinor: derived.totalDepositedMinor,
          totalSpentMinor: derived.totalSpentMinor,
          totalAdjustedNetMinor: derived.totalAdjustedNetMinor,
          lastLedgerEntryId: lastEntryId,
          lastReconciledAt: FieldValue.serverTimestamp(),
          version: (Number(freshW.data()?.version) || 0) + 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      if (freshC.exists) {
        attachCustomerWalletSyncInTx(t, cRef, derived.availableBalanceMinor);
      }
      const auditRef = adminDb!.collection('auditLogs').doc();
      t.set(auditRef, {
        id: auditRef.id,
        businessId,
        action: 'WALLET_RECOVERY_ACTION',
        performedByUid: actorUid,
        performedByEmail: actorEmail,
        entityId: walletId,
        details: {
          recoveryAction: 'REBUILD_PROJECTION',
          storedBalanceMinor,
          derivedBalanceMinor: derived.availableBalanceMinor,
        },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
    });
    repaired = true;
  }

  return {
    walletId,
    ledgerCount: entries.length,
    storedBalanceMinor,
    derivedBalanceMinor: derived.availableBalanceMinor,
    storedDepositedMinor,
    derivedDepositedMinor: derived.totalDepositedMinor,
    storedSpentMinor,
    derivedSpentMinor: derived.totalSpentMinor,
    mismatch,
    repaired,
    continuityErrors: derived.continuityErrors,
  };
}
