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
import { getAccessToken } from './daraja';
import { backfillMpesaReceipt, isRealMpesaReceipt, normalizeMpesaReceipt } from './settlement';

export interface ReconcileSummary {
  pendingScanned: number;
  recoveredFromLogs: number;
  queriedDaraja: number;
  skippedReason?: string;
}

function extractReceiptFromCallback(raw: any): string | null {
  const items = raw?.Body?.stkCallback?.CallbackMetadata?.Item;
  if (!Array.isArray(items)) return null;
  const hit = items.find((i: any) => i?.Name === 'MpesaReceiptNumber');
  return normalizeMpesaReceipt(hit?.Value ? String(hit.Value) : null);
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

  const callbackToken = await resolveCallbackToken();
  const baseUrl = (
    process.env.MPESA_CALLBACK_BASE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://cycleflow.site'
  ).replace(/\/$/, '');

  for (const docSnap of snap.docs) {
    const tx = docSnap.data();
    if (isRealMpesaReceipt(tx.mpesaReceiptNumber)) continue;

    // 1. Check inline rawCallback or callback logs first (zero external calls)
    let logReceipt = extractReceiptFromCallback(tx.rawCallback);
    if (!logReceipt) {
      const logSnap = await adminDb
        .collection('mpesaCallbackLogs')
        .where('checkoutRequestId', '==', docSnap.id)
        .limit(3)
        .get();
      for (const l of logSnap.docs) {
        logReceipt = extractReceiptFromCallback(l.data()?.rawBody || l.data()?.rawCallback);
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
        summary.recoveredFromLogs++;
      }
      continue;
    }

    // 2. If Daraja Initiator credentials exist, trigger TransactionStatus Query
    if (!canQueryDaraja || !callbackToken) continue;

    const businessId = tx.businessId;
    if (!businessId) continue;

    try {
      const cfg = await resolveMpesaConfig(businessId, undefined, { forReconciliation: true });
      if (!cfg) continue;

      const token = await getAccessToken(cfg);
      const endpoints = getDarajaEndpoints(cfg.environment);
      const resultUrl = `${baseUrl}/api/payments/tx-status-callback/${callbackToken}`;

      const res = await fetch(endpoints.transactionStatus, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          Initiator: initiatorName,
          SecurityCredential: securityCredential,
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
        summary.queriedDaraja++;
      }
    } catch (err) {
      console.warn(`[reconcile] Failed TransactionStatus query for ${docSnap.id}:`, err);
    }
  }

  return summary;
}
