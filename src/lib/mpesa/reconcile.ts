/**
 * Optional Safaricom Daraja Transaction Status API reconciler (SERVER ONLY).
 *
 * Scans recent `SUCCESS` mpesaTransactions that are still missing an authentic
 * 10-char `MpesaReceiptNumber` (`receiptPending === true`), checks `mpesaCallbackLogs`
 * first, and (when `MPESA_INITIATOR_NAME` + `MPESA_SECURITY_CREDENTIAL` are set)
 * dispatches a Daraja TransactionStatus query so Safaricom sends the receipt to
 * `/api/payments/tx-status-callback/[token]`.
 */

import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { getDarajaEndpoints, resolveCallbackToken, resolveMpesaConfig } from './config';
import { extractSafeCallbackBaseUrl } from './tenantConfigPure';
import { getAccessToken } from './daraja';
import { backfillMpesaReceipt, isRealMpesaReceipt } from './settlement';
import { extractReceiptFromCallbackPayload } from './receipt';

export const extractReceiptFromCallback = extractReceiptFromCallbackPayload;

export interface ReconcileSummary {
  pendingScanned: number;
  recoveredFromLogs: number;
  queriedDaraja: number;
  skippedReason?: string;
}

export interface SingleReconcileResult {
  recoveredReceipt: string | null;
  queriedDaraja: boolean;
}

const RECONCILE_QUERY_COOLDOWN_MS = 12_000;

async function processPendingTxDoc(
  docSnap: FirebaseFirestore.DocumentSnapshot,
  opts: {
    initiatorName: string;
    securityCredential: string;
    fallbackCallbackToken: string | null;
    envBaseUrl: string;
    triggerDarajaQuery: boolean;
  }
): Promise<{ status: 'already_has' | 'recovered' | 'queried' | 'skipped'; receipt?: string }> {
  if (!adminDb || !docSnap.exists) return { status: 'skipped' };
  const tx = docSnap.data()!;
  if (isRealMpesaReceipt(tx.mpesaReceiptNumber)) {
    return { status: 'already_has', receipt: String(tx.mpesaReceiptNumber).trim().toUpperCase() };
  }

  // 1. Check inline rawCallback or callback logs first (zero external calls)
  let logReceipt = extractReceiptFromCallback(tx.rawCallback);
  if (!logReceipt) {
    const logSnap = await adminDb
      .collection('mpesaCallbackLogs')
      .where('checkoutRequestId', '==', docSnap.id)
      .limit(5)
      .get();
    for (const l of logSnap.docs) {
      const ld = l.data();
      logReceipt =
        extractReceiptFromCallback(ld) ||
        extractReceiptFromCallback(ld?.rawBody) ||
        extractReceiptFromCallback(ld?.rawCallback);
      if (logReceipt) break;
    }
  }

  if (logReceipt && tx.businessId) {
    const recoveryRes = await backfillMpesaReceipt({
      checkoutRequestId: docSnap.id,
      businessId: String(tx.businessId),
      receipt: logReceipt,
      by: 'system:callback-log-recovery',
      byEmail: 'system@cycleflow',
    }).catch(() => null);
    if (recoveryRes?.ok) {
      return { status: 'recovered', receipt: logReceipt };
    }
    // Check if concurrently backfilled by webhook
    const recheck = await docSnap.ref.get();
    const recheckReceipt = recheck.data()?.mpesaReceiptNumber;
    if (isRealMpesaReceipt(recheckReceipt)) {
      return { status: 'recovered', receipt: String(recheckReceipt).trim().toUpperCase() };
    }
    return { status: 'skipped' };
  }

  // 2. If Daraja Initiator credentials exist, dispatch TransactionStatusQuery
  const businessId = tx.businessId;
  if (!opts.triggerDarajaQuery || !opts.initiatorName || !opts.securityCredential || !businessId) {
    return { status: 'skipped' };
  }

  const lastRequestedMs = tx.reconcileRequestedAt?.toMillis?.() ?? 0;
  if (lastRequestedMs && Date.now() - lastRequestedMs < RECONCILE_QUERY_COOLDOWN_MS) {
    return { status: 'skipped' };
  }

  const bizCallbackToken = (await resolveCallbackToken(String(businessId))) || opts.fallbackCallbackToken;
  if (!bizCallbackToken) return { status: 'skipped' };

  try {
    const cfg = await resolveMpesaConfig(businessId, undefined, { forReconciliation: true });
    if (!cfg) return { status: 'skipped' };

    const token = await getAccessToken(cfg);
    const endpoints = getDarajaEndpoints(cfg.environment);
    const cfgBaseUrl = extractSafeCallbackBaseUrl(cfg.callbackUrl);
    const effectiveBase = cfgBaseUrl && cfgBaseUrl.startsWith('https://') ? cfgBaseUrl : opts.envBaseUrl;
    const resultUrl = `${effectiveBase}/api/payments/tx-status-callback/${bizCallbackToken}`;

    const res = await fetch(endpoints.transactionStatus, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        Initiator: opts.initiatorName,
        SecurityCredential: opts.securityCredential,
        CommandID: 'TransactionStatusQuery',
        OriginalConversationID: docSnap.id,
        PartyA: cfg.shortCode,
        IdentifierType: '4',
        ResultURL: resultUrl,
        QueueTimeOutURL: resultUrl,
        Remarks: 'CycleFlow receipt reconciliation',
        Occasion: tx.bookingCode || tx.saleCode || docSnap.id,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const body = await res.json().catch(() => ({}));
    if (res.ok && body.OriginatorConversationID) {
      await docSnap.ref.update({
        reconcileOriginatorConversationId: String(body.OriginatorConversationID),
        reconcileConversationId: body.ConversationID ? String(body.ConversationID) : null,
        reconcileRequestedAt: FieldValue.serverTimestamp(),
      });
      return { status: 'queried' };
    }
  } catch (err) {
    console.warn(`[reconcile] Failed TransactionStatus query for ${docSnap.id}:`, err);
  }

  return { status: 'skipped' };
}

export async function reconcileSingleMpesaTransaction(
  checkoutRequestId: string,
  options?: { triggerDarajaQuery?: boolean }
): Promise<SingleReconcileResult> {
  if (!adminDb || !checkoutRequestId) {
    return { recoveredReceipt: null, queriedDaraja: false };
  }
  const docSnap = await adminDb.collection('mpesaTransactions').doc(checkoutRequestId).get();
  if (!docSnap.exists || docSnap.data()?.status !== 'SUCCESS') {
    return { recoveredReceipt: null, queriedDaraja: false };
  }

  const initiatorName = process.env.MPESA_INITIATOR_NAME?.trim() || '';
  const securityCredential = process.env.MPESA_SECURITY_CREDENTIAL?.trim() || '';
  const envBaseUrl = (
    process.env.MPESA_CALLBACK_BASE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://cycleflow.site'
  ).replace(/\/$/, '');
  const fallbackCallbackToken =
    options?.triggerDarajaQuery && initiatorName && securityCredential
      ? await resolveCallbackToken()
      : null;

  const outcome = await processPendingTxDoc(docSnap, {
    initiatorName,
    securityCredential,
    fallbackCallbackToken,
    envBaseUrl,
    triggerDarajaQuery: Boolean(options?.triggerDarajaQuery),
  });

  return {
    recoveredReceipt: outcome.receipt ?? null,
    queriedDaraja: outcome.status === 'queried',
  };
}

export async function reconcilePendingMpesaReceipts(limitCount = 15): Promise<ReconcileSummary> {
  if (!adminDb) {
    return { pendingScanned: 0, recoveredFromLogs: 0, queriedDaraja: 0, skippedReason: 'adminDb unavailable' };
  }

  const snap = await adminDb
    .collection('mpesaTransactions')
    .where('status', '==', 'SUCCESS')
    .where('receiptPending', '==', true)
    .limit(limitCount)
    .get();

  const summary: ReconcileSummary = {
    pendingScanned: snap.size,
    recoveredFromLogs: 0,
    queriedDaraja: 0,
  };

  if (snap.empty) return summary;

  const initiatorName = process.env.MPESA_INITIATOR_NAME?.trim() || '';
  const securityCredential = process.env.MPESA_SECURITY_CREDENTIAL?.trim() || '';
  const canQueryDaraja = Boolean(initiatorName && securityCredential);
  if (!canQueryDaraja) {
    summary.skippedReason = 'MPESA_INITIATOR_NAME / MPESA_SECURITY_CREDENTIAL not configured';
  }

  const fallbackCallbackToken = await resolveCallbackToken();
  const envBaseUrl = (
    process.env.MPESA_CALLBACK_BASE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://cycleflow.site'
  ).replace(/\/$/, '');

  for (const docSnap of snap.docs) {
    const outcome = await processPendingTxDoc(docSnap, {
      initiatorName,
      securityCredential,
      fallbackCallbackToken,
      envBaseUrl,
      triggerDarajaQuery: canQueryDaraja,
    });
    if (outcome.status === 'recovered') summary.recoveredFromLogs++;
    else if (outcome.status === 'queried') summary.queriedDaraja++;
  }

  return summary;
}
