import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyScopedCallbackToken } from '@/lib/mpesa/config';
import { backfillMpesaReceipt, normalizeMpesaReceipt } from '@/lib/mpesa/settlement';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ token: string }> };

function parseStrictResultCode(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'boolean') return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) ? parsed : null;
}

function extractTxStatusResult(body: Record<string, unknown>): {
  conversationId: string | null;
  originatorConversationId: string | null;
  resultCode: number | null;
  resultDesc: string | null;
  receiptNumber: string | null;
  amount: number | null;
} {
  const result = ((body?.Result && typeof body.Result === 'object' ? body.Result : body) ||
    {}) as Record<string, unknown>;
  const resultParams = result.ResultParameters as { ResultParameter?: unknown } | undefined;
  const params: Array<{ Key?: string; Value?: unknown }> = Array.isArray(
    resultParams?.ResultParameter
  )
    ? resultParams!.ResultParameter
    : [];

  const receiptParam = params.find((p) => p?.Key === 'ReceiptNo' || p?.Key === 'TransactionID');
  const receiptRaw = receiptParam?.Value ? String(receiptParam.Value) : null;
  const amountParam = params.find((p) => p?.Key === 'Amount');
  const parsedAmount =
    amountParam?.Value !== undefined && Number.isFinite(Number(amountParam.Value))
      ? Number(amountParam.Value)
      : null;

  return {
    conversationId: result?.ConversationID ? String(result.ConversationID).trim() : null,
    originatorConversationId: result?.OriginatorConversationID
      ? String(result.OriginatorConversationID).trim()
      : null,
    resultCode: parseStrictResultCode(result?.ResultCode),
    resultDesc: result?.ResultDesc ? String(result.ResultDesc).slice(0, 200) : null,
    receiptNumber: normalizeMpesaReceipt(receiptRaw),
    amount: parsedAmount,
  };
}

export async function POST(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 120, windowMs: 60_000, keyPrefix: 'tx-status-callback' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  try {
    const { token } = await ctx.params;
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const parsed = body
      ? extractTxStatusResult(body)
      : {
          conversationId: null,
          originatorConversationId: null,
          resultCode: null,
          resultDesc: null,
          receiptNumber: null,
          amount: null,
        };

    const authorized = await verifyScopedCallbackToken({
      presentedToken: token,
      originatorConversationId: parsed.originatorConversationId ?? undefined,
      conversationId: parsed.conversationId ?? undefined,
    });

    if (!authorized) {
      return NextResponse.json({ ResultCode: 1, ResultDesc: 'Unauthorized' }, { status: 401 });
    }

    if (!body || !adminDb) {
      return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }

    // Store strictly sanitized/minimal callback metadata (never raw unredacted third-party payloads)
    await adminDb.collection('mpesaCallbackLogs').add({
      source: 'transaction_status',
      conversationId: parsed.conversationId,
      originatorConversationId: parsed.originatorConversationId,
      resultCode: parsed.resultCode,
      resultDesc: parsed.resultDesc,
      receiptNumber: parsed.receiptNumber,
      amount: parsed.amount,
      receivedAt: FieldValue.serverTimestamp(),
    });

    if (
      parsed.resultCode === 0 &&
      parsed.receiptNumber &&
      (parsed.conversationId || parsed.originatorConversationId)
    ) {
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
        const txData = txDoc.data() as { businessId?: string; amount?: number };
        const txBusinessId = String(txData?.businessId || '');
        const expectedAmount = Number(txData?.amount || 0);
        if (
          parsed.amount !== null &&
          expectedAmount > 0 &&
          parsed.amount + 0.5 < expectedAmount
        ) {
          await txDoc.ref
            .update({
              needsReview: true,
              reviewReason: `TransactionStatus amount (${parsed.amount}) less than expected (${expectedAmount}).`,
              updatedAt: FieldValue.serverTimestamp(),
            })
            .catch(() => undefined);
        }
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
