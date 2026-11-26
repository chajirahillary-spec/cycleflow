import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { getValidCallbackTokens, matchCallbackToken } from '@/lib/mpesa/config';
import { backfillMpesaReceipt, normalizeMpesaReceipt } from '@/lib/mpesa/settlement';

type RouteContext<T> = { params: Promise<{ token: string }> };

function extractTxStatusResult(body: any): {
  conversationId: string | null;
  originatorConversationId: string | null;
  resultCode: number | null;
  receiptNumber: string | null;
} {
  const result = body?.Result || body;
  const params: Array<{ Key?: string; Value?: unknown }> = Array.isArray(result?.ResultParameters?.ResultParameter)
    ? result.ResultParameters.ResultParameter
    : [];

  const receiptParam = params.find((p) => p?.Key === 'ReceiptNo' || p?.Key === 'TransactionID');
  const receiptRaw = receiptParam?.Value ? String(receiptParam.Value) : null;
  return {
    conversationId: result?.ConversationID ? String(result.ConversationID) : null,
    originatorConversationId: result?.OriginatorConversationID
      ? String(result.OriginatorConversationID)
      : null,
    resultCode: result?.ResultCode !== undefined ? Number(result.ResultCode) : null,
    receiptNumber: normalizeMpesaReceipt(receiptRaw),
  };
}

export async function POST(
  req: NextRequest,
  ctx: RouteContext<'/api/payments/tx-status-callback/[token]'>
) {
  try {
    const { token } = await ctx.params;
    let validTokens = await getValidCallbackTokens();
    let authorized = matchCallbackToken(token, validTokens);
    if (!authorized) {
      validTokens = await getValidCallbackTokens({ forceRefresh: true });
      authorized = matchCallbackToken(token, validTokens);
    }
    if (!authorized) {
      return NextResponse.json({ ResultCode: 1, ResultDesc: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || !adminDb) {
      return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    const parsed = extractTxStatusResult(body);

    // Log callback payload for auditability
    await adminDb.collection('mpesaCallbackLogs').add({
      source: 'transaction_status',
      conversationId: parsed.conversationId,
      originatorConversationId: parsed.originatorConversationId,
      resultCode: parsed.resultCode,
      receiptNumber: parsed.receiptNumber,
      rawBody: body,
      receivedAt: FieldValue.serverTimestamp(),
    });

    if (parsed.resultCode === 0 && parsed.receiptNumber && (parsed.conversationId || parsed.originatorConversationId)) {
      const txQuery = parsed.originatorConversationId
        ? adminDb
            .collection('mpesaTransactions')
            .where('reconcileOriginatorConversationId', '==', parsed.originatorConversationId)
            .limit(1)
        : adminDb
            .collection('mpesaTransactions')
            .where('reconcileConversationId', '==', parsed.conversationId)
            .limit(1);

      const snap = await txQuery.get();
      if (!snap.empty) {
        const txDoc = snap.docs[0];
        const txBusinessId = String((txDoc.data() as { businessId?: string })?.businessId || '');
        if (txBusinessId) {
          await backfillMpesaReceipt({
            checkoutRequestId: txDoc.id,
            businessId: txBusinessId,
            receipt: parsed.receiptNumber,
            by: 'system:daraja-tx-status',
            byEmail: 'system@cycleflow',
          }).catch((err) => {
            console.warn('[tx-status-callback] backfill skipped:', err?.message || err);
          });
        }
      }
    }

    return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  } catch (err) {
    console.error('[tx-status-callback] error:', err);
    return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }
}
