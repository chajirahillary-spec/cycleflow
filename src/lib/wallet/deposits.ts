import { createHash } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { normalizeKenyanPhone } from '@/lib/phoneUtils';
import { checkDistributedRateLimit } from '@/lib/rateLimitDistributed';
import { resolveMpesaConfig, type MpesaConfig } from '@/lib/mpesa/config';
import {
  DarajaError,
  classifyFailureCategory,
  classifyResultCode,
  friendlyResultMessage,
  initiateStkPush,
  queryStkStatus,
} from '@/lib/mpesa/daraja';
import { isRealMpesaReceipt, normalizeMpesaReceipt } from '@/lib/mpesa/receipt';
import {
  resolveMpesaTransactionPurpose,
  validateWalletDepositBinding,
} from '@/lib/mpesa/paymentSeparationPure';
import { reportIssue } from '@/lib/diagnostics/server';
import { getOrgWalletConfigBundle, evaluateWalletGate } from './config';
import { readWalletInTxOrDefault, walletDocRef } from './accounts';
import {
  accountCodeFor,
  commitLedgerAndJournalInTx,
  prepareLedgerPostingInTx,
} from './ledger';
import {
  MINOR_UNITS_PER_KES,
  SUPPORTED_WALLET_CURRENCY,
  buildIdempotencyLockId,
  buildPostingReference,
  buildReceiptClaimId,
  minorToWholeKes,
  parseKesToMinor,
  parseWholeKesDepositToMinor,
  validateDepositLimits,
} from './money';
import type {
  MerchantConfigSnapshot,
  WalletAccount,
  WalletDeposit,
  WalletExceptionSeverity,
} from './types';

const PENDING_DEPOSIT_LOCK_SECONDS = 75;

export function depositsCollectionRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('walletDeposits');
}

export function exceptionsCollectionRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('walletExceptions');
}

export function buildMerchantConfigSnapshot(cfg: MpesaConfig): MerchantConfigSnapshot {
  const canonical = `${cfg.environment}|${cfg.shortCode}|${cfg.partyB}|${cfg.transactionType}|${cfg.source}`;
  const configHash = createHash('sha256').update(canonical).digest('hex').slice(0, 16);
  return {
    environment: cfg.environment,
    shortCode: cfg.shortCode,
    partyB: cfg.partyB,
    transactionType: cfg.transactionType,
    configSource: cfg.source,
    configVersion: `${cfg.source}:${cfg.shortCode}:${cfg.partyB}:${configHash.slice(0, 8)}`,
    configHash,
  };
}

function eatDayStartMs(now: Date = new Date()): number {
  const eatStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return Date.parse(`${eatStr}T00:00:00+03:00`);
}

function eatMonthStartMs(now: Date = new Date()): number {
  const eatStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
  }).format(now);
  return Date.parse(`${eatStr}-01T00:00:00+03:00`);
}

export async function getWalletDepositUsageMinor(
  businessId: string,
  walletId: string
): Promise<{ dailyUsedMinor: number; monthlyUsedMinor: number }> {
  if (!adminDb) return { dailyUsedMinor: 0, monthlyUsedMinor: 0 };
  const monthStart = Timestamp.fromMillis(eatMonthStartMs());
  const dayStartMs = eatDayStartMs();
  const snap = await depositsCollectionRef(businessId)
    .where('walletId', '==', walletId)
    .where('createdAt', '>=', monthStart)
    .limit(200)
    .get()
    .catch(async () => {
      return await depositsCollectionRef(businessId)
        .where('walletId', '==', walletId)
        .limit(200)
        .get();
    });

  let dailyUsedMinor = 0;
  let monthlyUsedMinor = 0;
  const monthStartMs = monthStart.toMillis();

  for (const doc of snap.docs) {
    const d = doc.data() as WalletDeposit;
    // Count succeeded/posted and active pending deposits toward limits so concurrent attempts cannot bypass caps
    if (d.paymentStatus === 'FAILED' || d.paymentStatus === 'CANCELLED' || d.paymentStatus === 'EXPIRED') {
      continue;
    }
    const createdMs = (d.createdAt as Timestamp | undefined)?.toMillis?.() ?? 0;
    const amt = Number(d.amountMinor) || 0;
    if (createdMs >= monthStartMs) monthlyUsedMinor += amt;
    if (createdMs >= dayStartMs) dailyUsedMinor += amt;
  }

  return { dailyUsedMinor, monthlyUsedMinor };
}

export async function recordWalletException(params: {
  businessId: string;
  category:
    | 'MPESA_PAID_NOT_CREDITED'
    | 'CREDIT_WITHOUT_VERIFIED_PAYMENT'
    | 'DUPLICATE_MPESA_RECEIPT'
    | 'DUPLICATE_CREDIT'
    | 'DUPLICATE_DEBIT'
    | 'DEBIT_WITHOUT_ELIGIBLE_RENTAL'
    | 'RENTAL_PAID_WITHOUT_POSTING'
    | 'AMOUNT_MISMATCH'
    | 'MERCHANT_MISMATCH'
    | 'LONG_PENDING_DEPOSIT'
    | 'MISSING_JOURNAL'
    | 'UNBALANCED_JOURNAL'
    | 'PROJECTION_MISMATCH'
    | 'UNAUTHORIZED_ADJUSTMENT'
    | 'INVALID_REVERSAL_REFERENCE'
    | 'DOUBLE_PAYMENT_EXTERNAL_MPESA'
    | 'CALLBACK_BINDING_MISMATCH'
    | 'CROSS_PURPOSE_ROUTING_BLOCKED'
    | 'CROSS_PURPOSE_RECEIPT_REUSE';
  exceptionId?: string;
  relatedDepositId?: string | null;
  relatedPaymentId?: string | null;
  relatedBookingId?: string | null;
  relatedWalletId?: string | null;
  relatedJournalId?: string | null;
  checkoutRequestId?: string | null;
  mpesaReceiptNumber?: string | null;
  expectedValue: unknown;
  observedValue: unknown;
  differenceMinor?: number | null;
  severity: WalletExceptionSeverity;
  summary: string;
  evidence?: Record<string, unknown>;
}): Promise<string> {
  if (!adminDb) throw new Error('Database not initialized');
  const col = exceptionsCollectionRef(params.businessId);
  const ref = params.exceptionId ? col.doc(params.exceptionId) : col.doc();
  const existing = await ref.get();
  if (existing.exists) return ref.id;

  await ref.set({
    exceptionId: ref.id,
    businessId: params.businessId,
    category: params.category,
    relatedDepositId: params.relatedDepositId || null,
    relatedPaymentId: params.relatedPaymentId || null,
    relatedBookingId: params.relatedBookingId || null,
    relatedWalletId: params.relatedWalletId || null,
    relatedJournalId: params.relatedJournalId || null,
    checkoutRequestId: params.checkoutRequestId || null,
    mpesaReceiptNumber: params.mpesaReceiptNumber || null,
    expectedValue: params.expectedValue ?? null,
    observedValue: params.observedValue ?? null,
    differenceMinor: params.differenceMinor ?? null,
    severity: params.severity,
    status: 'OPEN',
    summary: params.summary,
    evidence: params.evidence || {},
    resolutionNotes: null,
    resolvedBy: null,
    resolvedAt: null,
    detectedAt: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
  });
  return ref.id;
}

export interface InitiateWalletDepositInput {
  businessId: string;
  businessSlug: string;
  uid: string;
  customerId: string;
  customerName: string;
  customerRegistrationNumber?: string | null;
  customerPhone: string;
  canonicalPhone: string;
  walletId: string;
  amountKes: unknown;
  phoneNumber: string;
  idempotencyKey: string;
  acceptedTermsVersion?: string;
}

export type InitiateWalletDepositResult =
  | {
      ok: true;
      duplicate: boolean;
      depositId: string;
      checkoutRequestId: string;
      amountMinor: number;
      amountKes: number;
      phone: string;
      merchantShortCode: string;
      merchantPartyB: string;
      message: string;
    }
  | { ok: false; status: number; error: string; existingDepositId?: string; checkoutRequestId?: string | null };

export async function initiateWalletDeposit(
  input: InitiateWalletDepositInput
): Promise<InitiateWalletDepositResult> {
  if (!adminDb) return { ok: false, status: 500, error: 'Database not initialized' };
  const db = adminDb;

  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 8) {
    return { ok: false, status: 400, error: 'A valid idempotencyKey (min 8 chars) is required.' };
  }

  let amountMinor: number;
  try {
    amountMinor = parseWholeKesDepositToMinor(input.amountKes);
  } catch (err: unknown) {
    return { ok: false, status: 400, error: err instanceof Error ? err.message : 'Invalid deposit amount.' };
  }

  const parsedPhone = normalizeKenyanPhone(input.phoneNumber || input.customerPhone);
  if (!parsedPhone.isValid) {
    return { ok: false, status: 400, error: 'Enter a valid Kenyan M-Pesa number (e.g. 0712 345 678).' };
  }

  const [bundle, usage, walletSnap] = await Promise.all([
    getOrgWalletConfigBundle(input.businessId),
    getWalletDepositUsageMinor(input.businessId, input.walletId),
    walletDocRef(input.businessId, input.walletId).get(),
  ]);

  if (!bundle.businessExists) {
    return { ok: false, status: 404, error: 'Organization not found.' };
  }

  const walletStatus: WalletAccount['status'] = walletSnap.exists
    ? ((walletSnap.data()!.status as WalletAccount['status']) || 'ACTIVE')
    : 'ACTIVE';
  const gate = evaluateWalletGate({
    operation: 'DEPOSIT',
    platformConfig: bundle.platformConfig,
    businessStatus: bundle.businessStatus,
    walletEntitled: bundle.walletEntitled,
    walletEntitlementStatus: bundle.walletEntitlement.status,
    orgSettings: bundle.orgSettings,
    walletStatus,
  });
  if (!gate.allowed) {
    return { ok: false, status: 403, error: gate.message || 'Wallet deposits are currently disabled.' };
  }

  const acceptedVersion = typeof input.acceptedTermsVersion === 'string' ? input.acceptedTermsVersion.trim() : '';
  if (!acceptedVersion || acceptedVersion !== bundle.orgSettings.termsVersion) {
    return {
      ok: false,
      status: 409,
      error: `Please review and accept the latest Digital Wallet Terms of Service (version ${bundle.orgSettings.termsVersion}).`,
    };
  }

  const limitCheck = validateDepositLimits({
    amountMinor,
    currency: SUPPORTED_WALLET_CURRENCY,
    orgSettings: bundle.orgSettings,
    platformConfig: bundle.platformConfig,
    dailyUsedMinor: usage.dailyUsedMinor,
    monthlyUsedMinor: usage.monthlyUsedMinor,
  });
  if (!limitCheck.ok) {
    return { ok: false, status: 400, error: limitCheck.error };
  }

  const lockId = buildIdempotencyLockId('deposit_init', input.businessId, input.idempotencyKey);
  const lockRef = db.collection('walletIdempotencyLocks').doc(lockId);

  // Check existing idempotent deposit or active pending prompt
  const existingLockSnap = await lockRef.get();
  if (existingLockSnap.exists && existingLockSnap.data()?.depositId) {
    const prevDepositId = String(existingLockSnap.data()!.depositId);
    const prevSnap = await depositsCollectionRef(input.businessId).doc(prevDepositId).get();
    if (prevSnap.exists) {
      const prev = prevSnap.data() as WalletDeposit;
      if (prev.checkoutRequestId) {
        return {
          ok: true,
          duplicate: true,
          depositId: prev.depositId,
          checkoutRequestId: prev.checkoutRequestId,
          amountMinor: prev.amountMinor,
          amountKes: minorToWholeKes(prev.amountMinor),
          phone: prev.phoneNumber,
          merchantShortCode: prev.merchantConfigSnapshot.shortCode,
          merchantPartyB: prev.merchantConfigSnapshot.partyB,
          message: 'Resuming existing deposit request.',
        };
      }
      if (prev.paymentStatus === 'CREATED' || prev.paymentStatus === 'INITIATING') {
        return {
          ok: false,
          status: 409,
          error: 'This deposit request is already being initiated. Please wait a moment.',
          existingDepositId: prev.depositId,
        };
      }
    }
  }

  // Rate limits (after idempotency check)
  const [userRl, phoneRl] = await Promise.all([
    checkDistributedRateLimit(`wallet:dep:u:${input.uid}`, { limit: 10, windowMs: 10 * 60_000 }),
    checkDistributedRateLimit(`wallet:dep:p:${parsedPhone.digitsOnly}`, { limit: 5, windowMs: 10 * 60_000 }),
  ]);
  if (!userRl.success) {
    return { ok: false, status: 429, error: 'Too many deposit attempts. Please wait a few minutes.' };
  }
  if (!phoneRl.success) {
    return { ok: false, status: 429, error: 'Too many M-Pesa prompts sent to this phone. Please wait a few minutes.' };
  }

  // Ensure no overlapping in-flight deposit prompt (< 75s old) for this wallet
  const recentDepositsSnap = await depositsCollectionRef(input.businessId)
    .where('walletId', '==', input.walletId)
    .where('paymentStatus', 'in', ['INITIATING', 'PENDING'])
    .limit(5)
    .get()
    .catch(() => ({ docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] }));

  const nowMs = Date.now();
  for (const d of recentDepositsSnap.docs) {
    const dep = d.data() as WalletDeposit;
    const createdMs = (dep.createdAt as Timestamp | undefined)?.toMillis?.() ?? 0;
    if (nowMs - createdMs < PENDING_DEPOSIT_LOCK_SECONDS * 1000) {
      return {
        ok: false,
        status: 409,
        error: 'You already have a pending M-Pesa deposit prompt. Complete or wait for it to resolve before starting another.',
        existingDepositId: dep.depositId,
        checkoutRequestId: dep.checkoutRequestId,
      };
    }
  }

  // Resolve organization's Safaricom M-Pesa configuration (strictly org-scoped Till/Paybill)
  let cfg: MpesaConfig | null;
  try {
    cfg = await resolveMpesaConfig(input.businessId, input.businessSlug);
  } catch (err: unknown) {
    await reportIssue({
      area: 'mpesa',
      routeKey: 'wallet.deposit.initiate',
      businessId: input.businessId,
      error: err,
      code: 'WALLET_MPESA_CONFIG_ERROR',
      severity: 'P0',
    });
    return {
      ok: false,
      status: 503,
      error: 'M-Pesa gateway is temporarily misconfigured for this organization.',
    };
  }
  if (!cfg) {
    return {
      ok: false,
      status: 403,
      error: 'M-Pesa STK Push is not enabled for this organization.',
    };
  }

  const merchantSnapshot = buildMerchantConfigSnapshot(cfg);
  const depositRef = depositsCollectionRef(input.businessId).doc();
  const depositId = depositRef.id;

  // Step 1: Atomically claim idempotency lock and create deposit in INITIATING state
  const createdOrExisting = await db.runTransaction(async (t) => {
    const [existingLock, wSnap] = await Promise.all([
      t.get(lockRef),
      t.get(walletDocRef(input.businessId, input.walletId)),
    ]);
    if (existingLock.exists) {
      const lData = existingLock.data()!;
      if (lData.status !== 'FAILED' && lData.depositId) {
        return { duplicate: true as const, depositId: String(lData.depositId) };
      }
    }

    // Check transactional pending deposit timestamp on wallet doc to block concurrent distinct-key prompts
    const wData = wSnap.exists ? wSnap.data()! : null;
    const lastPendingAtMs =
      (wData?.lastPendingDepositAt as Timestamp | undefined)?.toMillis?.() ?? 0;
    const activePendingDepositId = typeof wData?.lastPendingDepositId === 'string' ? wData.lastPendingDepositId : null;
    if (lastPendingAtMs > 0 && nowMs - lastPendingAtMs < PENDING_DEPOSIT_LOCK_SECONDS * 1000 && activePendingDepositId) {
      const activeDepSnap = await t.get(depositsCollectionRef(input.businessId).doc(activePendingDepositId));
      const activeDep = activeDepSnap.exists ? (activeDepSnap.data() as WalletDeposit) : null;
      if (activeDep && (activeDep.paymentStatus === 'INITIATING' || activeDep.paymentStatus === 'PENDING')) {
        return { duplicate: true as const, depositId: activePendingDepositId };
      }
    }

    // Ensure wallet doc exists in ACTIVE state on first deposit & stamp transactional pending lock
    if (!wSnap.exists) {
      const { account } = readWalletInTxOrDefault(wSnap, {
        businessId: input.businessId,
        customerId: input.customerId,
        userId: input.uid,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        canonicalPhone: input.canonicalPhone,
      });
      t.set(walletDocRef(input.businessId, input.walletId), {
        ...account,
        lastPendingDepositAt: FieldValue.serverTimestamp(),
        lastPendingDepositId: depositId,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      t.update(walletDocRef(input.businessId, input.walletId), {
        lastPendingDepositAt: FieldValue.serverTimestamp(),
        lastPendingDepositId: depositId,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    t.set(lockRef, {
      lockId,
      scope: 'deposit_init',
      businessId: input.businessId,
      depositId,
      status: 'ACTIVE',
      createdAt: FieldValue.serverTimestamp(),
    });

    t.set(depositRef, {
      depositId,
      paymentPurpose: 'WALLET_DEPOSIT',
      businessId: input.businessId,
      walletId: input.walletId,
      customerId: input.customerId,
      userId: input.uid,
      customerName: (input.customerName || '').trim() || null,
      customerRegistrationNumber: (input.customerRegistrationNumber || '').trim() || null,
      customerResolutionStatus: (input.customerName || '').trim() ? 'RESOLVED' : 'UNRESOLVED',
      customerPhone: input.customerPhone,
      phoneNumber: parsedPhone.digitsOnly,
      amountMinor,
      paidAmountMinor: null,
      currency: SUPPORTED_WALLET_CURRENCY,
      merchantAccountId: `${merchantSnapshot.shortCode}:${merchantSnapshot.partyB}`,
      merchantConfigurationVersion: merchantSnapshot.configVersion,
      merchantConfigSnapshot: merchantSnapshot,
      checkoutRequestId: null,
      merchantRequestId: null,
      mpesaReceiptNumber: null,
      paymentStatus: 'INITIATING',
      verificationStatus: 'UNVERIFIED',
      postingStatus: 'NOT_POSTED',
      idempotencyKey: input.idempotencyKey.trim(),
      termsVersion: bundle.orgSettings.termsVersion,
      ledgerEntryId: null,
      journalId: null,
      failureCategory: null,
      customerMessage: null,
      resultCode: null,
      resultDesc: null,
      exceptionReason: null,
      postingAttempts: 0,
      lastPostingError: null,
      expiresAt: Timestamp.fromMillis(nowMs + 5 * 60_000),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      verifiedAt: null,
      postedAt: null,
    });

    return { duplicate: false as const, depositId };
  });

  if (createdOrExisting.duplicate) {
    const prevSnap = await depositsCollectionRef(input.businessId).doc(createdOrExisting.depositId).get();
    const prev = prevSnap.data() as WalletDeposit | undefined;
    if (prev?.checkoutRequestId) {
      return {
        ok: true,
        duplicate: true,
        depositId: prev.depositId,
        checkoutRequestId: prev.checkoutRequestId,
        amountMinor: prev.amountMinor,
        amountKes: minorToWholeKes(prev.amountMinor),
        phone: prev.phoneNumber,
        merchantShortCode: prev.merchantConfigSnapshot.shortCode,
        merchantPartyB: prev.merchantConfigSnapshot.partyB,
        message: 'Resuming existing deposit request.',
      };
    }
    return {
      ok: false,
      status: 409,
      error: 'Deposit request is already in progress.',
      existingDepositId: createdOrExisting.depositId,
    };
  }

  // Step 2: Call Safaricom Daraja STK Push OUTSIDE Firestore transaction
  const amountKes = minorToWholeKes(amountMinor);
  try {
    const stk = await initiateStkPush(cfg, {
      amount: amountKes,
      phone: parsedPhone.digitsOnly,
      accountReference: cfg.accountReference || `WLT-${depositId.slice(0, 8).toUpperCase()}`,
      description: 'Wallet Topup',
    });

    const txRef = db.collection('mpesaTransactions').doc(stk.CheckoutRequestID);
    let txWriteErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await db.runTransaction(async (t) => {
          const existingTx = await t.get(txRef);
          if (!existingTx.exists) {
            t.set(txRef, {
              id: stk.CheckoutRequestID,
              checkoutRequestId: stk.CheckoutRequestID,
              merchantRequestId: stk.MerchantRequestID,
              businessId: input.businessId,
              businessSlug: input.businessSlug,
              paymentPurpose: 'WALLET_DEPOSIT',
              targetType: 'wallet_deposit',
              walletDepositId: depositId,
              walletId: input.walletId,
              customerId: input.customerId,
              userId: input.uid,
              customerName: input.customerName,
              initiatedBy: input.uid,
              phone: parsedPhone.digitsOnly,
              amount: amountKes,
              amountMinor,
              currency: SUPPORTED_WALLET_CURRENCY,
              environment: cfg!.environment,
              shortCode: cfg!.shortCode,
              partyB: cfg!.partyB,
              transactionType: cfg!.transactionType,
              configSource: cfg!.source,
              merchantConfigurationVersion: merchantSnapshot.configVersion,
              status: 'PENDING',
              customerMessage: stk.CustomerMessage || null,
              queryCount: 0,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
          t.update(depositRef, {
            checkoutRequestId: stk.CheckoutRequestID,
            merchantRequestId: stk.MerchantRequestID,
            paymentStatus: 'PENDING',
            customerMessage: stk.CustomerMessage || 'Check your phone and enter your M-Pesa PIN.',
            updatedAt: FieldValue.serverTimestamp(),
          });
        });
        txWriteErr = null;
        break;
      } catch (e) {
        txWriteErr = e;
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
    if (txWriteErr) {
      await reportIssue({
        area: 'mpesa',
        routeKey: 'wallet.deposit.post_stk_persist',
        businessId: input.businessId,
        error: txWriteErr,
        code: 'WALLET_DEPOSIT_TX_LINK_FAILED',
        severity: 'P0',
        mpesa: { checkoutRequestId: stk.CheckoutRequestID },
      }).catch(() => undefined);
      throw txWriteErr;
    }

    return {
      ok: true,
      duplicate: false,
      depositId,
      checkoutRequestId: stk.CheckoutRequestID,
      amountMinor,
      amountKes,
      phone: parsedPhone.digitsOnly,
      merchantShortCode: cfg.shortCode,
      merchantPartyB: cfg.partyB,
      message: stk.CustomerMessage || 'Check your phone and enter your M-Pesa PIN.',
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Daraja STK Push initiation failed';
    await Promise.all([
      depositRef.update({
        paymentStatus: 'FAILED',
        failureCategory: 'SYSTEM_ERROR',
        resultDesc: msg,
        updatedAt: FieldValue.serverTimestamp(),
      }).catch(() => {}),
      lockRef.set({ status: 'FAILED', updatedAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => {}),
    ]);

    if (err instanceof DarajaError) {
      return {
        ok: false,
        status: 502,
        error: 'M-Pesa could not send the deposit prompt right now. Please try again.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: 'Could not reach M-Pesa to initiate deposit.',
    };
  }
}

export interface WalletDepositStkInput {
  checkoutRequestId: string;
  merchantRequestId?: string | null;
  resultCode: number;
  resultDesc: string;
  via: 'callback' | 'query';
  receiptNumber?: string | null;
  paidAmount?: number | null;
  paidPhone?: string | null;
  transactionDate?: string | null;
  raw?: unknown;
}

/**
 * Durable handler for M-Pesa STK outcomes targeting a `wallet_deposit`.
 * Separates external payment status, verification status, and internal ledger posting status.
 */
export async function handleWalletDepositStkOutcome(
  input: WalletDepositStkInput
): Promise<'not_found' | 'already_final' | 'failed_recorded' | 'paid' | 'duplicate_payment' | 'receipt_backfilled'> {
  if (!adminDb) throw new Error('Database not initialized');
  const db = adminDb;

  const txRef = db.collection('mpesaTransactions').doc(input.checkoutRequestId);
  const txSnap = await txRef.get();
  if (!txSnap.exists) return 'not_found';

  const tx = txSnap.data()!;
  const resolvedPurpose = resolveMpesaTransactionPurpose(tx as Record<string, unknown>);
  if (!resolvedPurpose.ok || resolvedPurpose.purpose !== 'WALLET_DEPOSIT') {
    const errReason = resolvedPurpose.ok
      ? `Cross-purpose block: ${resolvedPurpose.purpose} cannot enter wallet deposit workflow.`
      : resolvedPurpose.reason;
    const biz = String(tx.businessId || '');
    if (biz) {
      await recordWalletException({
        businessId: biz,
        category: 'CROSS_PURPOSE_ROUTING_BLOCKED',
        exceptionId: `cross_purpose_${input.checkoutRequestId}`,
        relatedDepositId: tx.walletDepositId ? String(tx.walletDepositId) : null,
        relatedBookingId: tx.bookingId ? String(tx.bookingId) : null,
        relatedWalletId: tx.walletId ? String(tx.walletId) : null,
        checkoutRequestId: input.checkoutRequestId,
        expectedValue: 'WALLET_DEPOSIT',
        observedValue: resolvedPurpose.ok ? resolvedPurpose.purpose : resolvedPurpose.code,
        severity: 'CRITICAL',
        summary: errReason,
      }).catch(() => {});
    }
    await db.collection('mpesaCallbackLogs').add({
      kind: 'cross_purpose_blocked',
      checkoutRequestId: input.checkoutRequestId,
      creditedToWallet: false,
      reason: errReason,
      createdAt: FieldValue.serverTimestamp(),
    }).catch(() => {});
    return 'duplicate_payment';
  }

  const businessId = String(tx.businessId || '');
  const depositId = String(tx.walletDepositId || '');
  if (!businessId || !depositId) return 'not_found';

  // 1. Persist durable event log before processing
  const eventHash = createHash('sha1')
    .update(`${input.checkoutRequestId}:${input.via}:${input.resultCode}:${input.receiptNumber || ''}`)
    .digest('hex')
    .slice(0, 16);
  const eventRef = db.collection('walletPaymentEvents').doc(`evt_${eventHash}`);
  await eventRef.set(
    {
      eventId: eventRef.id,
      checkoutRequestId: input.checkoutRequestId,
      businessId,
      depositId,
      via: input.via,
      resultCode: input.resultCode,
      resultDesc: input.resultDesc,
      receiptNumber: input.receiptNumber ?? null,
      paidAmount: input.paidAmount ?? null,
      paidPhone: input.paidPhone ?? null,
      rawPayload: input.raw ?? null,
      processingStatus: 'PROCESSING',
      attempts: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  const depositRef = depositsCollectionRef(businessId).doc(depositId);
  const finalStatus = classifyResultCode(input.resultCode);

  if (finalStatus !== 'SUCCESS') {
    const mappedDepositStatus = finalStatus === 'TIMEOUT' ? 'EXPIRED' : finalStatus;
    const failureCategory = classifyFailureCategory(input.resultCode);
    const customerMsg = friendlyResultMessage(input.resultCode, input.resultDesc);

    const outcome = await db.runTransaction(async (t) => {
      const [freshTx, freshDep] = await Promise.all([t.get(txRef), t.get(depositRef)]);
      const txStatus = freshTx.data()?.status;
      const depStatus = freshDep.data()?.paymentStatus;
      if (txStatus === 'SUCCESS' || depStatus === 'SUCCEEDED') {
        return 'already_final' as const;
      }
      if (txStatus !== 'PENDING' && depStatus !== 'PENDING' && depStatus !== 'INITIATING') {
        return 'already_final' as const;
      }

      t.update(txRef, {
        status: finalStatus,
        resultCode: input.resultCode,
        resultDesc: input.resultDesc,
        failureCategory,
        customerMessage: customerMsg,
        settledVia: input.via,
        ...(input.raw !== undefined ? { rawCallback: input.raw } : {}),
        completedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      if (freshDep.exists) {
        t.update(depositRef, {
          paymentStatus: mappedDepositStatus,
          resultCode: input.resultCode,
          resultDesc: input.resultDesc,
          failureCategory,
          customerMessage: customerMsg,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      return 'failed_recorded' as const;
    });

    await eventRef.set(
      { processingStatus: 'COMPLETED', outcome, processedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    return outcome;
  }

  // ── External M-Pesa Payment Succeeded (ResultCode === 0) ──────────────────
  const normalizedReceipt = normalizeMpesaReceipt(input.receiptNumber);
  const genuineIncomingReceipt =
    normalizedReceipt && isRealMpesaReceipt(normalizedReceipt) ? normalizedReceipt : null;

  let paidAmountMinor: number | null = null;
  if (input.paidAmount !== undefined && input.paidAmount !== null) {
    try {
      paidAmountMinor = parseKesToMinor(input.paidAmount);
    } catch {
      paidAmountMinor = null;
    }
  }

  const verificationOutcome = await db.runTransaction(async (t) => {
    const [freshTx, freshDep] = await Promise.all([t.get(txRef), t.get(depositRef)]);
    if (!freshDep.exists) {
      return { kind: 'missing_deposit' as const };
    }
    const dep = freshDep.data() as WalletDeposit;
    const txData = freshTx.data()!;

    // Already posted — backfill receipt only if needed (should already have receipt)
    if (dep.postingStatus === 'POSTED') {
      return { kind: 'already_final' as const, deposit: dep };
    }

    const effectiveReceipt =
      genuineIncomingReceipt ||
      (isRealMpesaReceipt(dep.mpesaReceiptNumber) ? normalizeMpesaReceipt(dep.mpesaReceiptNumber) : null) ||
      (isRealMpesaReceipt(txData.mpesaReceiptNumber) ? normalizeMpesaReceipt(txData.mpesaReceiptNumber) : null);

    // Strict binding & amount verification before any ledger posting
    const effectivePaidMinor = paidAmountMinor ?? dep.paidAmountMinor ?? null;
    const binding = validateWalletDepositBinding({
      checkoutRequestId: input.checkoutRequestId,
      incomingMerchantRequestId: input.merchantRequestId,
      tx: txData as Record<string, unknown>,
      deposit: dep,
      paidAmountMinor: effectivePaidMinor,
      via: input.via,
      resultCode: input.resultCode,
    });
    if (!binding.ok) {
      t.update(txRef, {
        status: 'SUCCESS',
        resultCode: 0,
        resultDesc: input.resultDesc,
        paidAmount: effectivePaidMinor !== null ? effectivePaidMinor / MINOR_UNITS_PER_KES : txData.amount,
        mpesaReceiptNumber: effectiveReceipt,
        needsReview: true,
        reviewReason: binding.reason,
        ...(input.raw !== undefined ? { rawCallback: input.raw } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
      t.update(depositRef, {
        paymentStatus: 'SUCCEEDED',
        verificationStatus: 'MISMATCH',
        postingStatus: 'EXCEPTION',
        paidAmountMinor: effectivePaidMinor,
        mpesaReceiptNumber: effectiveReceipt,
        resultCode: 0,
        resultDesc: input.resultDesc,
        exceptionReason: binding.reason,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return {
        kind: 'binding_or_amount_mismatch' as const,
        category: binding.category,
        reason: binding.reason,
        expectedMinor: dep.amountMinor,
        observedMinor: effectivePaidMinor,
        receipt: effectiveReceipt,
        walletId: dep.walletId,
      };
    }

    // Preserve verified/succeeded external payment even if receipt hasn't arrived yet (e.g. STK Query settled first)
    const txBase = {
      status: 'SUCCESS',
      resultCode: 0,
      resultDesc: input.resultDesc,
      settledVia: input.via,
      mpesaReceiptNumber: effectiveReceipt,
      transactionCode: effectiveReceipt,
      receiptPending: !effectiveReceipt,
      paidAmount: (effectivePaidMinor ?? dep.amountMinor) / MINOR_UNITS_PER_KES,
      paidPhone: input.paidPhone ?? txData.phone,
      transactionDate: input.transactionDate ?? txData.transactionDate ?? null,
      ...(input.raw !== undefined ? { rawCallback: input.raw } : {}),
      completedAt: txData.completedAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    t.update(txRef, txBase);

    if (!effectiveReceipt) {
      // M-Pesa succeeded via STK Query before callback delivered MpesaReceiptNumber.
      // Preserve SUCCEEDED state; wait for callback or TransactionStatus query to supply receipt before crediting!
      t.update(depositRef, {
        paymentStatus: 'SUCCEEDED',
        verificationStatus: 'UNVERIFIED',
        postingStatus: 'POSTING_PENDING',
        paidAmountMinor: effectivePaidMinor ?? dep.amountMinor,
        resultCode: 0,
        resultDesc: input.resultDesc,
        customerMessage: 'Payment confirmed by M-Pesa. Awaiting receipt verification to credit wallet.',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { kind: 'awaiting_receipt' as const };
    }

    t.update(depositRef, {
      paymentStatus: 'SUCCEEDED',
      verificationStatus: 'VERIFIED',
      postingStatus: dep.postingStatus === 'NOT_POSTED' ? 'POSTING_PENDING' : dep.postingStatus,
      mpesaReceiptNumber: effectiveReceipt,
      paidAmountMinor: effectivePaidMinor ?? dep.amountMinor,
      resultCode: 0,
      resultDesc: input.resultDesc,
      verifiedAt: dep.verifiedAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { kind: 'ready_to_post' as const, receipt: effectiveReceipt };
  });

  if (verificationOutcome.kind === 'missing_deposit') {
    await eventRef.set({ processingStatus: 'FAILED', lastError: 'Deposit doc missing' }, { merge: true });
    return 'not_found';
  }
  if (verificationOutcome.kind === 'already_final') {
    await eventRef.set({ processingStatus: 'COMPLETED', outcome: 'already_final' }, { merge: true });
    return 'already_final';
  }
  if (verificationOutcome.kind === 'binding_or_amount_mismatch') {
    await recordWalletException({
      businessId,
      category: verificationOutcome.category,
      exceptionId: `bind_mismatch_${depositId}`,
      relatedDepositId: depositId,
      relatedWalletId: verificationOutcome.walletId,
      checkoutRequestId: input.checkoutRequestId,
      mpesaReceiptNumber: verificationOutcome.receipt,
      expectedValue: verificationOutcome.expectedMinor,
      observedValue: verificationOutcome.observedMinor,
      differenceMinor:
        verificationOutcome.observedMinor !== null
          ? verificationOutcome.observedMinor - verificationOutcome.expectedMinor
          : null,
      severity: 'CRITICAL',
      summary: verificationOutcome.reason,
    });
    await eventRef.set({ processingStatus: 'EXCEPTION', outcome: verificationOutcome.category }, { merge: true });
    return 'duplicate_payment';
  }
  if (verificationOutcome.kind === 'awaiting_receipt') {
    await eventRef.set({ processingStatus: 'AWAITING_RECEIPT' }, { merge: true });
    return 'paid';
  }

  // Step 3: Post verified deposit to immutable ledger & balanced journal (idempotent & retryable)
  const postRes = await postVerifiedDepositToLedger({ businessId, depositId });
  await eventRef.set(
    {
      processingStatus: postRes.ok ? 'COMPLETED' : postRes.duplicateReceipt ? 'EXCEPTION' : 'RETRY_PENDING',
      outcome: postRes.ok ? 'posted' : postRes.error,
      processedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  if (postRes.duplicateReceipt) return 'duplicate_payment';
  return 'paid';
}

/**
 * Posts an externally verified (`paymentStatus === 'SUCCEEDED'`, `verificationStatus === 'VERIFIED'`)
 * deposit into `walletLedger` and `financialJournals` atomically.
 * Safe to retry arbitrarily many times.
 */
export async function postVerifiedDepositToLedger(params: {
  businessId: string;
  depositId: string;
  actorUid?: string;
}): Promise<{ ok: boolean; alreadyPosted?: boolean; duplicateReceipt?: boolean; error?: string }> {
  if (!adminDb) return { ok: false, error: 'Database not initialized' };
  const db = adminDb;
  const { businessId, depositId, actorUid = 'system:mpesa' } = params;

  const depositRef = depositsCollectionRef(businessId).doc(depositId);
  const preSnap = await depositRef.get();
  if (!preSnap.exists) return { ok: false, error: 'Deposit not found' };
  const preDep = preSnap.data() as WalletDeposit;

  if (preDep.postingStatus === 'POSTED') {
    return { ok: true, alreadyPosted: true };
  }
  if (preDep.paymentStatus !== 'SUCCEEDED' || preDep.verificationStatus !== 'VERIFIED') {
    return { ok: false, error: `Deposit is not verified for posting (${preDep.paymentStatus}/${preDep.verificationStatus}).` };
  }
  if (!preDep.mpesaReceiptNumber || !isRealMpesaReceipt(preDep.mpesaReceiptNumber)) {
    return { ok: false, error: 'Missing genuine M-Pesa receipt number.' };
  }
  if (preDep.paymentPurpose && preDep.paymentPurpose !== 'WALLET_DEPOSIT') {
    return { ok: false, error: 'Cross-purpose block: deposit document does not have WALLET_DEPOSIT purpose.' };
  }

  // Prevent cross-purpose receipt reuse (e.g. a receipt already belonging to a booking/rental payment)
  const crossReceiptSnap = await db
    .collection('mpesaTransactions')
    .where('mpesaReceiptNumber', '==', preDep.mpesaReceiptNumber)
    .limit(5)
    .get();
  const conflictingTx = crossReceiptSnap.docs.find((doc) => {
    const d = doc.data();
    const sameCheckout = Boolean(preDep.checkoutRequestId && doc.id === preDep.checkoutRequestId);
    const sameDeposit = String(d.walletDepositId || '') === depositId;
    const isNonWallet = d.targetType !== 'wallet_deposit' || (d.paymentPurpose && d.paymentPurpose !== 'WALLET_DEPOSIT');
    return !sameCheckout && (!sameDeposit || isNonWallet);
  });
  if (conflictingTx) {
    const cData = conflictingTx.data();
    await depositRef.update({
      verificationStatus: 'DUPLICATE_RECEIPT',
      postingStatus: 'EXCEPTION',
      exceptionReason: `Receipt ${preDep.mpesaReceiptNumber} already belongs to ${cData.paymentPurpose || cData.targetType || 'another transaction'} (${conflictingTx.id}).`,
      updatedAt: FieldValue.serverTimestamp(),
    });
    await recordWalletException({
      businessId,
      category: 'CROSS_PURPOSE_RECEIPT_REUSE',
      exceptionId: `cross_rcp_${preDep.mpesaReceiptNumber}_${depositId}`,
      relatedDepositId: depositId,
      relatedWalletId: preDep.walletId,
      relatedBookingId: cData.bookingId ? String(cData.bookingId) : null,
      checkoutRequestId: preDep.checkoutRequestId,
      mpesaReceiptNumber: preDep.mpesaReceiptNumber,
      expectedValue: depositId,
      observedValue: conflictingTx.id,
      severity: 'CRITICAL',
      summary: `Blocked reuse of M-Pesa receipt ${preDep.mpesaReceiptNumber} from ${cData.paymentPurpose || cData.targetType || conflictingTx.id} onto wallet deposit ${depositId}.`,
    });
    return { ok: false, duplicateReceipt: true, error: 'M-Pesa receipt is already used by another transaction.' };
  }

  const shortCode = preDep.merchantConfigSnapshot?.shortCode || preDep.merchantAccountId.split(':')[0] || 'DEFAULT';
  const claimId = buildReceiptClaimId(shortCode, preDep.mpesaReceiptNumber);
  const claimRef = db.collection('walletReceiptClaims').doc(claimId);
  const wRef = walletDocRef(businessId, preDep.walletId);
  const cRef = db.collection('customers').doc(preDep.customerId);
  const postingReference = buildPostingReference('deposit', depositId);

  try {
    const txOutcome = await db.runTransaction(async (t) => {
      const [depSnap, claimSnap, wSnap, cSnap, prepared] = await Promise.all([
        t.get(depositRef),
        t.get(claimRef),
        t.get(wRef),
        t.get(cRef),
        prepareLedgerPostingInTx(t, businessId, postingReference),
      ]);

      const dep = depSnap.data() as WalletDeposit;
      if (dep.postingStatus === 'POSTED' || prepared.ledgerSnap.exists) {
        return { kind: 'already_posted' as const };
      }

      if (claimSnap.exists && claimSnap.data()?.depositId !== depositId) {
        t.update(depositRef, {
          verificationStatus: 'DUPLICATE_RECEIPT',
          postingStatus: 'EXCEPTION',
          exceptionReason: `M-Pesa receipt ${dep.mpesaReceiptNumber} already credited deposit ${claimSnap.data()?.depositId}.`,
          updatedAt: FieldValue.serverTimestamp(),
        });
        return {
          kind: 'duplicate_receipt' as const,
          existingDepositId: String(claimSnap.data()?.depositId || ''),
          receipt: dep.mpesaReceiptNumber!,
        };
      }

      const { exists: walletExists, account: wallet } = readWalletInTxOrDefault(wSnap, {
        businessId,
        customerId: dep.customerId,
        userId: dep.userId,
        customerName: cSnap.exists ? String(cSnap.data()?.name || 'Customer') : 'Customer',
        customerPhone: dep.customerPhone,
        canonicalPhone: cSnap.exists ? String(cSnap.data()?.canonicalPhone || '') : '',
      });

      t.set(claimRef, {
        claimId,
        businessId,
        shortCode,
        mpesaReceiptNumber: dep.mpesaReceiptNumber,
        depositId,
        checkoutRequestId: dep.checkoutRequestId,
        amountMinor: dep.amountMinor,
        claimedAt: FieldValue.serverTimestamp(),
      });

      const posted = commitLedgerAndJournalInTx(t, {
        businessId,
        wallet,
        walletExists,
        walletRef: wRef,
        customerRef: cRef,
        customerExists: cSnap.exists,
        prepared,
        type: 'DEPOSIT_CREDIT',
        direction: 'CREDIT',
        amountMinor: dep.amountMinor,
        sourceType: 'DEPOSIT',
        sourceId: depositId,
        postingReference,
        journalLines: [
          {
            accountType: 'ORG_MPESA_COLLECTION',
            accountCode: accountCodeFor(businessId, 'ORG_MPESA_COLLECTION'),
            direction: 'DEBIT',
            amountMinor: dep.amountMinor,
          },
          {
            accountType: 'CUSTOMER_PREPAID_LIABILITY',
            accountCode: accountCodeFor(businessId, 'CUSTOMER_PREPAID_LIABILITY'),
            direction: 'CREDIT',
            amountMinor: dep.amountMinor,
          },
        ],
        mpesaReceiptNumber: dep.mpesaReceiptNumber,
        description: `M-Pesa wallet deposit (${dep.mpesaReceiptNumber}) to Till ${dep.merchantConfigSnapshot?.partyB || shortCode}`,
        actorUid,
        actorType: actorUid.startsWith('system') ? 'system' : 'staff',
      });

      t.update(depositRef, {
        postingStatus: 'POSTED',
        ledgerEntryId: posted.ledgerEntryId,
        journalId: posted.journalId,
        customerMessage: `Wallet credited with KES ${minorToWholeKes(dep.amountMinor).toLocaleString()} (${dep.mpesaReceiptNumber}).`,
        postedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (dep.checkoutRequestId) {
        const mpesaTxRef = db.collection('mpesaTransactions').doc(dep.checkoutRequestId);
        t.set(
          mpesaTxRef,
          {
            paymentId: posted.ledgerEntryId,
            walletPostedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }

      return { kind: 'posted' as const };
    });

    if (txOutcome.kind === 'duplicate_receipt') {
      await recordWalletException({
        businessId,
        category: 'DUPLICATE_MPESA_RECEIPT',
        exceptionId: `dup_rcp_${claimId}_${depositId}`,
        relatedDepositId: depositId,
        relatedWalletId: preDep.walletId,
        checkoutRequestId: preDep.checkoutRequestId,
        mpesaReceiptNumber: txOutcome.receipt,
        expectedValue: 'Unique Safaricom receipt per deposit',
        observedValue: txOutcome.existingDepositId,
        severity: 'CRITICAL',
        summary: `Receipt ${txOutcome.receipt} attempted to credit deposit ${depositId} after already crediting ${txOutcome.existingDepositId}.`,
      });
      return { ok: false, duplicateReceipt: true, error: 'Duplicate M-Pesa receipt blocked.' };
    }

    return { ok: true, alreadyPosted: txOutcome.kind === 'already_posted' };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await depositRef
      .update({
        postingStatus: 'POSTING_FAILED',
        postingAttempts: FieldValue.increment(1),
        lastPostingError: errMsg.slice(0, 400),
        updatedAt: FieldValue.serverTimestamp(),
      })
      .catch(() => {});
    return { ok: false, error: errMsg };
  }
}

/**
 * Queries Daraja STK status for a single wallet deposit if still PENDING, and attempts ledger posting
 * if verified. Never initiates a second STK push.
 */
export async function checkAndSyncWalletDepositStatus(params: {
  businessId: string;
  businessSlug?: string;
  depositId: string;
  forceQuery?: boolean;
}): Promise<WalletDeposit | null> {
  if (!adminDb) return null;
  const depRef = depositsCollectionRef(params.businessId).doc(params.depositId);
  let snap = await depRef.get();
  if (!snap.exists) return null;

  let dep = snap.data() as WalletDeposit;

  // Retry unposted verified deposits
  if (
    dep.paymentStatus === 'SUCCEEDED' &&
    dep.verificationStatus === 'VERIFIED' &&
    (dep.postingStatus === 'POSTING_PENDING' || dep.postingStatus === 'POSTING_FAILED')
  ) {
    await postVerifiedDepositToLedger({ businessId: params.businessId, depositId: params.depositId });
    snap = await depRef.get();
    dep = snap.data() as WalletDeposit;
    return dep;
  }

  // If SUCCEEDED but missing receipt, check mpesaTransactions / mpesaCallbackLogs
  if (
    dep.paymentStatus === 'SUCCEEDED' &&
    dep.verificationStatus === 'UNVERIFIED' &&
    dep.checkoutRequestId
  ) {
    const txSnap = await adminDb.collection('mpesaTransactions').doc(dep.checkoutRequestId).get();
    const txReceipt = txSnap.exists ? normalizeMpesaReceipt(txSnap.data()?.mpesaReceiptNumber) : null;
    if (txReceipt && isRealMpesaReceipt(txReceipt)) {
      await handleWalletDepositStkOutcome({
        checkoutRequestId: dep.checkoutRequestId,
        resultCode: 0,
        resultDesc: 'Receipt recovered',
        via: 'callback',
        receiptNumber: txReceipt,
      });
      snap = await depRef.get();
      dep = snap.data() as WalletDeposit;
      return dep;
    }
  }

  if (
    (dep.paymentStatus === 'PENDING' || (params.forceQuery && dep.paymentStatus === 'EXPIRED')) &&
    dep.checkoutRequestId
  ) {
    const createdMs = (dep.createdAt as Timestamp | undefined)?.toMillis?.() ?? Date.now();
    const lastQueriedMs = ((dep as { lastQueriedAt?: Timestamp }).lastQueriedAt as Timestamp | undefined)?.toMillis?.() ?? 0;
    const ageSec = (Date.now() - createdMs) / 1000;
    const sinceLastQuerySec = (Date.now() - lastQueriedMs) / 1000;
    if ((params.forceQuery && sinceLastQuerySec >= 10) || (!params.forceQuery && ageSec >= 20 && sinceLastQuerySec >= 10)) {
      await depRef.update({ lastQueriedAt: FieldValue.serverTimestamp() }).catch(() => undefined);
      const cfg = await resolveMpesaConfig(params.businessId, params.businessSlug, {
        forReconciliation: true,
      }).catch(() => null);
      if (cfg) {
        const res = await queryStkStatus(cfg, dep.checkoutRequestId).catch(() => null);
        if (res?.state === 'final') {
          await handleWalletDepositStkOutcome({
            checkoutRequestId: dep.checkoutRequestId,
            resultCode: res.resultCode,
            resultDesc: res.resultDesc,
            via: 'query',
          });
        } else if (dep.paymentStatus === 'PENDING' && ageSec >= 180) {
          await handleWalletDepositStkOutcome({
            checkoutRequestId: dep.checkoutRequestId,
            resultCode: 1037,
            resultDesc: 'No confirmation received from M-Pesa in time',
            via: 'query',
          });
        }
        snap = await depRef.get();
        dep = snap.data() as WalletDeposit;
      }
    }
  }

  return dep;
}
