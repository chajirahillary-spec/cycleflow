import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import {
  checkAndSyncWalletDepositStatus,
  depositsCollectionRef,
  exceptionsCollectionRef,
  postVerifiedDepositToLedger,
  recordWalletException,
} from './deposits';
import {
  journalsCollectionRef,
  ledgerCollectionRef,
  rebuildWalletProjection,
} from './ledger';
import { walletPaymentsCollectionRef } from './payments';
import { adjustmentsCollectionRef } from './adjustments';
import { computeWalletBalanceFromLedger, minorToKes } from './money';
import type {
  FinancialJournal,
  WalletAccount,
  WalletAdjustment,
  WalletDeposit,
  WalletException,
  WalletLedgerEntry,
  WalletPayment,
} from './types';

export function walletReconciliationsCollectionRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('walletReconciliations');
}

export interface OrgWalletFinancialOverview {
  businessId: string;
  currency: 'KES';
  totalMpesaCollectionsMinor: number;
  totalPrepaidCreditIssuedMinor: number;
  totalRentalCreditConsumedMinor: number;
  earnedWalletRentalRevenueMinor: number;
  outstandingPrepaidLiabilityMinor: number;
  netAdjustmentsMinor: number;
  journalTotalDebitsMinor: number;
  journalTotalCreditsMinor: number;
  journalsBalanced: boolean;
  counts: {
    totalWallets: number;
    activeWallets: number;
    suspendedWallets: number;
    succeededDeposits: number;
    postedDeposits: number;
    pendingDeposits: number;
    failedDeposits: number;
    walletRentalPayments: number;
    pendingAdjustments: number;
    postedAdjustments: number;
    openExceptions: number;
  };
}

export async function computeOrgWalletFinancialOverview(
  businessId: string
): Promise<OrgWalletFinancialOverview> {
  if (!adminDb) throw new Error('Database not initialized');

  const [walletsSnap, depositsSnap, paymentsSnap, ledgerSnap, journalsSnap, adjSnap, excSnap] =
    await Promise.all([
      adminDb.collection('businesses').doc(businessId).collection('wallets').get(),
      depositsCollectionRef(businessId).get(),
      walletPaymentsCollectionRef(businessId).get(),
      ledgerCollectionRef(businessId).get(),
      journalsCollectionRef(businessId).get(),
      adjustmentsCollectionRef(businessId).get(),
      exceptionsCollectionRef(businessId).where('status', 'in', ['OPEN', 'INVESTIGATING']).get(),
    ]);

  let activeWallets = 0;
  let suspendedWallets = 0;
  let outstandingPrepaidLiabilityMinor = 0;
  for (const d of walletsSnap.docs) {
    const w = d.data() as WalletAccount;
    outstandingPrepaidLiabilityMinor += Number(w.availableBalanceMinor) || 0;
    if (w.status === 'ACTIVE') activeWallets++;
    else suspendedWallets++;
  }

  let totalMpesaCollectionsMinor = 0;
  let succeededDeposits = 0;
  let postedDeposits = 0;
  let pendingDeposits = 0;
  let failedDeposits = 0;
  for (const d of depositsSnap.docs) {
    const dep = d.data() as WalletDeposit;
    if (dep.paymentStatus === 'SUCCEEDED') {
      succeededDeposits++;
      totalMpesaCollectionsMinor += Number(dep.paidAmountMinor ?? dep.amountMinor) || 0;
      if (dep.postingStatus === 'POSTED') postedDeposits++;
    } else if (dep.paymentStatus === 'PENDING' || dep.paymentStatus === 'INITIATING' || dep.paymentStatus === 'CREATED') {
      pendingDeposits++;
    } else {
      failedDeposits++;
    }
  }

  let totalPrepaidCreditIssuedMinor = 0;
  let totalRentalCreditConsumedMinor = 0;
  let netAdjustmentsMinor = 0;
  for (const d of ledgerSnap.docs) {
    const e = d.data() as WalletLedgerEntry;
    const amt = Number(e.amountMinor) || 0;
    if (e.type === 'DEPOSIT_CREDIT') totalPrepaidCreditIssuedMinor += amt;
    else if (e.type === 'RENTAL_DEBIT') totalRentalCreditConsumedMinor += amt;
    else if (e.type === 'ADJUSTMENT_CREDIT' || e.type === 'REVERSAL_CREDIT') netAdjustmentsMinor += amt;
    else if (e.type === 'ADJUSTMENT_DEBIT' || e.type === 'REVERSAL_DEBIT') netAdjustmentsMinor -= amt;
  }

  let journalTotalDebitsMinor = 0;
  let journalTotalCreditsMinor = 0;
  let earnedWalletRentalRevenueMinor = 0;
  for (const d of journalsSnap.docs) {
    const j = d.data() as FinancialJournal;
    journalTotalDebitsMinor += Number(j.totalDebitMinor) || 0;
    journalTotalCreditsMinor += Number(j.totalCreditMinor) || 0;
    for (const line of j.lines || []) {
      if (line.accountType === 'RENTAL_SERVICE_REVENUE') {
        earnedWalletRentalRevenueMinor +=
          line.direction === 'CREDIT' ? Number(line.amountMinor) || 0 : -(Number(line.amountMinor) || 0);
      }
    }
  }

  let pendingAdjustments = 0;
  let postedAdjustments = 0;
  for (const d of adjSnap.docs) {
    const a = d.data() as WalletAdjustment;
    if (a.status === 'PENDING_APPROVAL') pendingAdjustments++;
    else if (a.status === 'POSTED') postedAdjustments++;
  }

  return {
    businessId,
    currency: 'KES',
    totalMpesaCollectionsMinor,
    totalPrepaidCreditIssuedMinor,
    totalRentalCreditConsumedMinor,
    earnedWalletRentalRevenueMinor,
    outstandingPrepaidLiabilityMinor,
    netAdjustmentsMinor,
    journalTotalDebitsMinor,
    journalTotalCreditsMinor,
    journalsBalanced: journalTotalDebitsMinor === journalTotalCreditsMinor,
    counts: {
      totalWallets: walletsSnap.size,
      activeWallets,
      suspendedWallets,
      succeededDeposits,
      postedDeposits,
      pendingDeposits,
      failedDeposits,
      walletRentalPayments: paymentsSnap.size,
      pendingAdjustments,
      postedAdjustments,
      openExceptions: excSnap.size,
    },
  };
}

export interface WalletReconciliationFinding {
  category: WalletException['category'];
  severity: WalletException['severity'];
  summary: string;
  relatedDepositId?: string | null;
  relatedPaymentId?: string | null;
  relatedBookingId?: string | null;
  relatedWalletId?: string | null;
  relatedJournalId?: string | null;
  expectedValue: unknown;
  observedValue: unknown;
  differenceMinor?: number | null;
}

export async function runOrgWalletReconciliation(params: {
  businessId: string;
  triggeredBy: string;
  autoRetryPostings?: boolean;
  recordRun?: boolean;
}): Promise<{
  runId: string;
  businessId: string;
  summary: {
    walletsChecked: number;
    depositsChecked: number;
    paymentsChecked: number;
    ledgerEntriesChecked: number;
    journalsChecked: number;
    discrepanciesFound: number;
    autoRetriedPostings: number;
    journalsBalanced: boolean;
  };
  findings: WalletReconciliationFinding[];
}> {
  if (!adminDb) throw new Error('Database not initialized');
  const db = adminDb;
  const { businessId, triggeredBy, autoRetryPostings = true, recordRun = true } = params;

  const [walletsSnap, depositsSnap, paymentsSnap, ledgerSnap, journalsSnap] = await Promise.all([
    db.collection('businesses').doc(businessId).collection('wallets').get(),
    depositsCollectionRef(businessId).get(),
    walletPaymentsCollectionRef(businessId).get(),
    ledgerCollectionRef(businessId).get(),
    journalsCollectionRef(businessId).get(),
  ]);

  const findings: WalletReconciliationFinding[] = [];
  let autoRetriedPostings = 0;

  const ledgerById = new Map<string, WalletLedgerEntry>();
  const ledgerByWallet = new Map<string, WalletLedgerEntry[]>();
  for (const d of ledgerSnap.docs) {
    const e = d.data() as WalletLedgerEntry;
    ledgerById.set(d.id, e);
    const arr = ledgerByWallet.get(e.walletId) || [];
    arr.push(e);
    ledgerByWallet.set(e.walletId, arr);
  }

  const journalById = new Map<string, FinancialJournal>();
  for (const d of journalsSnap.docs) {
    const j = d.data() as FinancialJournal;
    journalById.set(d.id, j);
    if (j.totalDebitMinor !== j.totalCreditMinor) {
      findings.push({
        category: 'UNBALANCED_JOURNAL',
        severity: 'CRITICAL',
        summary: `Journal ${j.journalId} is unbalanced (debits=${j.totalDebitMinor}, credits=${j.totalCreditMinor}).`,
        relatedJournalId: j.journalId,
        expectedValue: j.totalDebitMinor,
        observedValue: j.totalCreditMinor,
        differenceMinor: j.totalCreditMinor - j.totalDebitMinor,
      });
    }
  }

  // 1. Check ledger -> journal parity & wallet projection parity
  for (const [walletId, entries] of ledgerByWallet.entries()) {
    entries.sort((a, b) => {
      const am = (a.postedAt as Timestamp | undefined)?.toMillis?.() ?? 0;
      const bm = (b.postedAt as Timestamp | undefined)?.toMillis?.() ?? 0;
      return am - bm;
    });
    for (const e of entries) {
      if (!journalById.has(e.journalId)) {
        findings.push({
          category: 'MISSING_JOURNAL',
          severity: 'HIGH',
          summary: `Ledger entry ${e.entryId} references missing journal ${e.journalId}.`,
          relatedWalletId: walletId,
          relatedJournalId: e.journalId,
          expectedValue: e.journalId,
          observedValue: null,
        });
      }
    }
    const derived = computeWalletBalanceFromLedger(entries);
    const wDoc = walletsSnap.docs.find((w) => w.id === walletId);
    const storedMinor = Number(wDoc?.data()?.availableBalanceMinor ?? 0);
    if (storedMinor !== derived.availableBalanceMinor || derived.continuityErrors.length > 0) {
      findings.push({
        category: 'PROJECTION_MISMATCH',
        severity: 'CRITICAL',
        summary: `Wallet ${walletId} projection (${storedMinor}) differs from ledger (${derived.availableBalanceMinor}).`,
        relatedWalletId: walletId,
        expectedValue: derived.availableBalanceMinor,
        observedValue: storedMinor,
        differenceMinor: storedMinor - derived.availableBalanceMinor,
      });
    }
  }

  // 2. Check deposits: unposted verified deposits, long-pending deposits, duplicate receipts, ledger without verified deposit
  const depositById = new Map<string, WalletDeposit>();
  const receiptSeen = new Map<string, string>();
  const nowMs = Date.now();

  for (const d of depositsSnap.docs) {
    const dep = d.data() as WalletDeposit;
    depositById.set(d.id, dep);

    if (dep.mpesaReceiptNumber) {
      const sc = dep.merchantConfigSnapshot?.shortCode || 'DEFAULT';
      const rk = `${sc}:${dep.mpesaReceiptNumber}`;
      const prevDep = receiptSeen.get(rk);
      if (prevDep && prevDep !== dep.depositId) {
        findings.push({
          category: 'DUPLICATE_MPESA_RECEIPT',
          severity: 'CRITICAL',
          summary: `M-Pesa receipt ${dep.mpesaReceiptNumber} appears on both deposit ${prevDep} and ${dep.depositId}.`,
          relatedDepositId: dep.depositId,
          relatedWalletId: dep.walletId,
          expectedValue: prevDep,
          observedValue: dep.depositId,
        });
      } else {
        receiptSeen.set(rk, dep.depositId);
      }
    }

    if (dep.checkoutRequestId) {
      const txSnap = await db.collection('mpesaTransactions').doc(dep.checkoutRequestId).get();
      if (txSnap.exists) {
        const tx = txSnap.data()!;
        const isValidDepositTx =
          (tx.paymentPurpose === 'WALLET_DEPOSIT' || (!tx.paymentPurpose && tx.targetType === 'wallet_deposit')) &&
          !tx.bookingId &&
          !tx.posSaleId &&
          !tx.groupCheckoutId &&
          String(tx.walletDepositId || '') === dep.depositId;
        if (!isValidDepositTx) {
          findings.push({
            category: 'CROSS_PURPOSE_ROUTING_BLOCKED',
            severity: 'CRITICAL',
            summary: `Deposit ${dep.depositId} linked M-Pesa transaction ${dep.checkoutRequestId} does not cleanly resolve to WALLET_DEPOSIT.`,
            relatedDepositId: dep.depositId,
            relatedWalletId: dep.walletId,
            expectedValue: 'WALLET_DEPOSIT',
            observedValue: tx.paymentPurpose || tx.targetType || 'non_wallet',
          });
        }
      }
    }

    if (dep.paymentStatus === 'SUCCEEDED' && dep.postingStatus !== 'POSTED') {
      if (autoRetryPostings && dep.verificationStatus === 'VERIFIED') {
        const retried = await postVerifiedDepositToLedger({
          businessId,
          depositId: dep.depositId,
          actorUid: 'system:reconciler',
        });
        if (retried.ok && !retried.alreadyPosted) {
          autoRetriedPostings++;
          continue;
        }
      }
      findings.push({
        category: 'MPESA_PAID_NOT_CREDITED',
        severity: 'CRITICAL',
        summary: `Deposit ${dep.depositId} succeeded in M-Pesa (${dep.mpesaReceiptNumber || 'receipt pending'}) but postingStatus=${dep.postingStatus}.`,
        relatedDepositId: dep.depositId,
        relatedWalletId: dep.walletId,
        expectedValue: 'POSTED',
        observedValue: `${dep.verificationStatus}/${dep.postingStatus}`,
      });
    }

    if (dep.paymentStatus === 'PENDING') {
      const createdMs = (dep.createdAt as Timestamp | undefined)?.toMillis?.() ?? nowMs;
      if (nowMs - createdMs > 15 * 60_000) {
        findings.push({
          category: 'LONG_PENDING_DEPOSIT',
          severity: 'MEDIUM',
          summary: `Deposit ${dep.depositId} has been PENDING for over 15 minutes.`,
          relatedDepositId: dep.depositId,
          relatedWalletId: dep.walletId,
          expectedValue: 'Finalized status',
          observedValue: 'PENDING',
        });
      }
    }
  }

  for (const e of ledgerById.values()) {
    if (e.type === 'DEPOSIT_CREDIT') {
      const dep = depositById.get(e.sourceId);
      if (!dep || dep.paymentStatus !== 'SUCCEEDED' || dep.verificationStatus !== 'VERIFIED') {
        findings.push({
          category: 'CREDIT_WITHOUT_VERIFIED_PAYMENT',
          severity: 'CRITICAL',
          summary: `Wallet credit ${e.entryId} lacks a verified SUCCEEDED deposit (${e.sourceId}).`,
          relatedDepositId: e.sourceId,
          relatedWalletId: e.walletId,
          expectedValue: 'SUCCEEDED/VERIFIED deposit',
          observedValue: dep ? `${dep.paymentStatus}/${dep.verificationStatus}` : 'MISSING',
        });
      }
    }
  }

  // 3. Check rental payments -> ledger & booking parity
  for (const pDoc of paymentsSnap.docs) {
    const wp = pDoc.data() as WalletPayment;
    if (!ledgerById.has(wp.ledgerEntryId)) {
      findings.push({
        category: 'RENTAL_PAID_WITHOUT_POSTING',
        severity: 'CRITICAL',
        summary: `Wallet payment ${wp.paymentId} references missing ledger entry ${wp.ledgerEntryId}.`,
        relatedPaymentId: wp.paymentId,
        relatedBookingId: wp.bookingId,
        relatedWalletId: wp.walletId,
        expectedValue: wp.ledgerEntryId,
        observedValue: null,
      });
    }
    const bSnap = await db.collection('bookings').doc(wp.bookingId).get();
    const bData = bSnap.exists ? bSnap.data() : null;
    const isSplitPartialConfirmed =
      bData &&
      (bData.paymentStatus === 'PARTIAL' || bData.paymentStatus === 'PENDING') &&
      Number(bData.walletAmountPaid || 0) >= Number(wp.amountMinor || 0) / 100 &&
      (bData.bookingStatus === 'PAYMENT_PENDING' || bData.bookingStatus === 'COMPLETED');
    if (wp.status !== 'REVERSED' && (!bData || (bData.paymentStatus !== 'PAID' && !isSplitPartialConfirmed))) {
      findings.push({
        category: 'DEBIT_WITHOUT_ELIGIBLE_RENTAL',
        severity: 'HIGH',
        summary: `Wallet debit ${wp.paymentId} for booking ${wp.bookingId}, but booking is ${bData ? bData.paymentStatus : 'MISSING'}.`,
        relatedPaymentId: wp.paymentId,
        relatedBookingId: wp.bookingId,
        relatedWalletId: wp.walletId,
        expectedValue: 'PAID or PARTIAL split booking',
        observedValue: bData ? bData.paymentStatus : 'MISSING',
      });
    }
  }

  // Persist open exception records for any findings
  for (const f of findings) {
    const excKey = `rec_${f.category}_${f.relatedDepositId || f.relatedPaymentId || f.relatedJournalId || f.relatedWalletId || 'org'}`;
    await recordWalletException({
      businessId,
      exceptionId: excKey,
      category: f.category,
      relatedDepositId: f.relatedDepositId,
      relatedPaymentId: f.relatedPaymentId,
      relatedBookingId: f.relatedBookingId,
      relatedWalletId: f.relatedWalletId,
      relatedJournalId: f.relatedJournalId,
      expectedValue: f.expectedValue,
      observedValue: f.observedValue,
      differenceMinor: f.differenceMinor,
      severity: f.severity,
      summary: f.summary,
    });
  }

  const totalJournalDebits = Array.from(journalById.values()).reduce((s, j) => s + (Number(j.totalDebitMinor) || 0), 0);
  const totalJournalCredits = Array.from(journalById.values()).reduce((s, j) => s + (Number(j.totalCreditMinor) || 0), 0);

  const summary = {
    walletsChecked: walletsSnap.size,
    depositsChecked: depositsSnap.size,
    paymentsChecked: paymentsSnap.size,
    ledgerEntriesChecked: ledgerSnap.size,
    journalsChecked: journalsSnap.size,
    discrepanciesFound: findings.length,
    autoRetriedPostings,
    journalsBalanced: totalJournalDebits === totalJournalCredits,
  };

  let runId = `dry_${Date.now()}`;
  if (recordRun) {
    const runRef = walletReconciliationsCollectionRef(businessId).doc();
    runId = runRef.id;
    await runRef.set({
      runId,
      businessId,
      triggeredBy,
      summary,
      findingsCount: findings.length,
      sampleFindings: findings.slice(0, 50),
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  return { runId, businessId, summary, findings };
}

export async function reconcilePendingWalletDepositsBatch(limitCount = 20): Promise<{
  checkedPending: number;
  checkedUnposted: number;
  postedNow: number;
  queriedDaraja: number;
}> {
  if (!adminDb) return { checkedPending: 0, checkedUnposted: 0, postedNow: 0, queriedDaraja: 0 };
  const db = adminDb;

  let checkedPending = 0;
  let checkedUnposted = 0;
  let postedNow = 0;
  let queriedDaraja = 0;

  const unpostedSnap = await db
    .collectionGroup('walletDeposits')
    .where('postingStatus', 'in', ['POSTING_PENDING', 'POSTING_FAILED'])
    .limit(limitCount)
    .get();

  for (const d of unpostedSnap.docs) {
    checkedUnposted++;
    const dep = d.data() as WalletDeposit;
    const synced = await checkAndSyncWalletDepositStatus({
      businessId: dep.businessId,
      depositId: dep.depositId,
    }).catch(() => null);
    if (synced?.postingStatus === 'POSTED') postedNow++;
  }

  const twoMinsAgo = Timestamp.fromMillis(Date.now() - 2 * 60_000);
  const pendingSnap = await db
    .collectionGroup('walletDeposits')
    .where('paymentStatus', '==', 'PENDING')
    .where('createdAt', '<=', twoMinsAgo)
    .limit(limitCount)
    .get();

  for (const d of pendingSnap.docs) {
    checkedPending++;
    const dep = d.data() as WalletDeposit;
    queriedDaraja++;
    const synced = await checkAndSyncWalletDepositStatus({
      businessId: dep.businessId,
      depositId: dep.depositId,
      forceQuery: true,
    }).catch(() => null);
    if (synced?.postingStatus === 'POSTED') postedNow++;
  }

  return { checkedPending, checkedUnposted, postedNow, queriedDaraja };
}

export async function resolveWalletException(params: {
  businessId: string;
  exceptionId: string;
  status: 'INVESTIGATING' | 'RESOLVED';
  resolutionNotes: string;
  actorUid: string;
  actorEmail: string;
}) {
  if (!adminDb) throw new Error('Database not initialized');
  const ref = exceptionsCollectionRef(params.businessId).doc(params.exceptionId);
  await adminDb.runTransaction(async (t) => {
    const snap = await t.get(ref);
    if (!snap.exists) throw new Error('Exception record not found.');
    t.update(ref, {
      status: params.status,
      resolutionNotes: params.resolutionNotes.trim().slice(0, 1000),
      resolvedBy: params.actorEmail || params.actorUid,
      resolvedAt: params.status === 'RESOLVED' ? FieldValue.serverTimestamp() : null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    const auditRef = adminDb!.collection('auditLogs').doc();
    t.set(auditRef, {
      id: auditRef.id,
      businessId: params.businessId,
      action: 'WALLET_EXCEPTION_RESOLVED',
      performedByUid: params.actorUid,
      performedByEmail: params.actorEmail,
      entityId: params.exceptionId,
      details: { status: params.status, resolutionNotes: params.resolutionNotes.trim().slice(0, 300) },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
  });
}

export async function executeWalletRecoveryAction(params: {
  businessId: string;
  action: 'retry-posting' | 'check-mpesa-deposit' | 'rebuild-projection';
  depositId?: string;
  walletId?: string;
  actorUid: string;
  actorEmail: string;
}) {
  if (!adminDb) throw new Error('Database not initialized');

  if (params.action === 'retry-posting') {
    if (!params.depositId) throw new Error('depositId is required');
    const res = await postVerifiedDepositToLedger({
      businessId: params.businessId,
      depositId: params.depositId,
      actorUid: params.actorUid,
    });
    await adminDb
      .collection('auditLogs')
      .doc()
      .set({
        businessId: params.businessId,
        action: 'WALLET_RECOVERY_ACTION',
        performedByUid: params.actorUid,
        performedByEmail: params.actorEmail,
        entityId: params.depositId,
        details: { recoveryAction: 'RETRY_POSTING', ok: res.ok },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);
    return res;
  }

  if (params.action === 'check-mpesa-deposit') {
    if (!params.depositId) throw new Error('depositId is required');
    const dep = await checkAndSyncWalletDepositStatus({
      businessId: params.businessId,
      depositId: params.depositId,
      forceQuery: true,
    });
    await adminDb
      .collection('auditLogs')
      .doc()
      .set({
        businessId: params.businessId,
        action: 'WALLET_RECOVERY_ACTION',
        performedByUid: params.actorUid,
        performedByEmail: params.actorEmail,
        entityId: params.depositId,
        details: {
          recoveryAction: 'CHECK_MPESA_DEPOSIT',
          paymentStatus: dep?.paymentStatus || null,
          postingStatus: dep?.postingStatus || null,
        },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);
    return {
      ok: Boolean(dep),
      deposit: dep
        ? {
            depositId: dep.depositId,
            walletId: dep.walletId,
            paymentStatus: dep.paymentStatus,
            verificationStatus: dep.verificationStatus,
            postingStatus: dep.postingStatus,
            mpesaReceiptNumber: dep.mpesaReceiptNumber || null,
          }
        : null,
    };
  }

  if (params.action === 'rebuild-projection') {
    if (!params.walletId) throw new Error('walletId is required');
    const res = await rebuildWalletProjection({
      businessId: params.businessId,
      walletId: params.walletId,
      applyRepair: true,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
    });
    return { ok: res.continuityErrors.length === 0, ...res };
  }

  throw new Error('Unknown recovery action');
}

export function formatWalletOverviewForUi(o: OrgWalletFinancialOverview) {
  return {
    ...o,
    totalMpesaCollectionsKes: minorToKes(o.totalMpesaCollectionsMinor),
    totalPrepaidCreditIssuedKes: minorToKes(o.totalPrepaidCreditIssuedMinor),
    totalRentalCreditConsumedKes: minorToKes(o.totalRentalCreditConsumedMinor),
    earnedWalletRentalRevenueKes: minorToKes(o.earnedWalletRentalRevenueMinor),
    outstandingPrepaidLiabilityKes: minorToKes(o.outstandingPrepaidLiabilityMinor),
    netAdjustmentsKes: minorToKes(o.netAdjustmentsMinor),
  };
}
