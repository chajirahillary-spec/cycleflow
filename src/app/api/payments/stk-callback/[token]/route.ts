import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { getCallbackToken, verifyScopedCallbackToken } from '@/lib/mpesa/config';
import { applyStkResult, parseCallbackMetadata } from '@/lib/mpesa/settlement';
import { isSafeDocId } from '@/lib/customers/searchPure';
import { reportIssue } from '@/lib/diagnostics/server';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ token: string }> };

// Daraja expects this acknowledgement shape.
const ACK = { ResultCode: 0, ResultDesc: 'Accepted' };

function parseStrictResultCode(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'boolean') return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) ? parsed : null;
}

function maskPhoneForAudit(phone: string | null): string | null {
  if (!phone) return null;
  const clean = phone.trim();
  if (clean.length <= 6) return '••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-3)}`;
}

/**
 * POST /api/payments/stk-callback/[token]
 *
 * Lipa Na M-Pesa Online result callback from Safaricom.
 * NOTE: the path intentionally avoids words like "mpesa"/"safaricom" — Daraja rejects callback URLs
 * containing them. Daraja does not sign callbacks, so we authenticate with a constant-time
 * tenant-scoped path token and only ever act on CheckoutRequestIDs created by CycleFlow.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 180, windowMs: 60_000, keyPrefix: 'stk-callback' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { token } = await ctx.params;

  let payload: {
    Body?: {
      stkCallback?: {
        CheckoutRequestID?: unknown;
        MerchantRequestID?: unknown;
        ResultCode?: unknown;
        ResultDesc?: unknown;
        CallbackMetadata?: { Item?: Array<{ Name: string; Value?: unknown }> };
      };
    };
  } | null = null;
  let validJson = true;
  try {
    payload = await req.json();
  } catch {
    validJson = false;
  }

  const rawCheckoutId = payload?.Body?.stkCallback?.CheckoutRequestID
    ? String(payload.Body.stkCallback.CheckoutRequestID).trim()
    : '';
  const checkoutRequestIdHint = isSafeDocId(rawCheckoutId) ? rawCheckoutId : undefined;

  const authorized = await verifyScopedCallbackToken({
    presentedToken: token,
    checkoutRequestId: checkoutRequestIdHint,
  });

  if (!authorized) {
    const probeRl = rateLimit(req, { limit: 10, windowMs: 60_000, keyPrefix: 'stk-callback-unauth' });
    if (!probeRl.success) {
      return NextResponse.json({ ResultCode: 1, ResultDesc: 'Unauthorized' }, { status: 429 });
    }
    const probeCb = payload?.Body?.stkCallback;
    const probeResultCode = parseStrictResultCode(probeCb?.ResultCode);
    if (checkoutRequestIdHint) {
      await reportIssue({
        req,
        area: 'mpesa',
        routeKey: 'payments.stk-callback',
        code: 'MPESA_CALLBACK_TOKEN_MISMATCH',
        severity: 'P0',
        message: getCallbackToken()
          ? 'A Daraja-shaped callback was rejected: the callback URL token does not match the organization verification token.'
          : 'A Daraja-shaped callback was rejected: callback token validation failed.',
        status: 401,
        mpesa: {
          checkoutRequestId: checkoutRequestIdHint,
          ...(probeResultCode !== null ? { resultCode: probeResultCode } : {}),
        },
      });
    }
    return NextResponse.json({ ResultCode: 1, ResultDesc: 'Unauthorized' }, { status: 401 });
  }

  if (!validJson) {
    return NextResponse.json({ ResultCode: 1, ResultDesc: 'Invalid JSON' }, { status: 400 });
  }

  const cb = payload?.Body?.stkCallback;
  if (!cb?.CheckoutRequestID || !checkoutRequestIdHint) {
    console.warn('[M-Pesa] Callback missing or invalid CheckoutRequestID');
    return NextResponse.json({ ResultCode: 1, ResultDesc: 'Invalid CheckoutRequestID' }, { status: 400 });
  }

  const resultCode = parseStrictResultCode(cb.ResultCode);
  if (resultCode === null) {
    console.warn(`[M-Pesa] Callback ${checkoutRequestIdHint} rejected due to invalid ResultCode`);
    return NextResponse.json({ ResultCode: 1, ResultDesc: 'Invalid ResultCode' }, { status: 400 });
  }

  try {
    const meta = parseCallbackMetadata(cb.CallbackMetadata?.Item);
    const sanitizedSummary = {
      checkoutRequestId: checkoutRequestIdHint,
      merchantRequestId: cb.MerchantRequestID ? String(cb.MerchantRequestID).trim() : null,
      resultCode,
      resultDesc: String(cb.ResultDesc || '').slice(0, 200),
      amount: meta.amount,
      receiptNumber: meta.receiptNumber,
      phoneMasked: maskPhoneForAudit(meta.phone),
      transactionDate: meta.transactionDate,
    };

    const outcome = await applyStkResult({
      checkoutRequestId: checkoutRequestIdHint,
      merchantRequestId: sanitizedSummary.merchantRequestId,
      resultCode,
      resultDesc: sanitizedSummary.resultDesc,
      via: 'callback',
      receiptNumber: meta.receiptNumber,
      paidAmount: meta.amount,
      paidPhone: meta.phone,
      transactionDate: meta.transactionDate,
      raw: sanitizedSummary,
    });
    console.info(`[M-Pesa] Callback ${checkoutRequestIdHint} code=${resultCode} -> ${outcome}`);
    if (
      outcome !== 'paid' &&
      outcome !== 'receipt_backfilled' &&
      resultCode === 0 &&
      meta.receiptNumber &&
      adminDb
    ) {
      await adminDb
        .collection('mpesaCallbackLogs')
        .add({
          source: 'stk_callback_fallback',
          checkoutRequestId: checkoutRequestIdHint,
          merchantRequestId: sanitizedSummary.merchantRequestId,
          resultCode,
          resultDesc: sanitizedSummary.resultDesc,
          receiptNumber: meta.receiptNumber,
          amount: meta.amount,
          outcome,
          receivedAt: FieldValue.serverTimestamp(),
        })
        .catch(() => undefined);
    }
  } catch (err) {
    // Still ACK: Safaricom doesn't retry usefully, and the status poller's STK Query will reconcile.
    console.error('[M-Pesa] Failed to process callback:', err);
    try {
      const meta = parseCallbackMetadata(cb.CallbackMetadata?.Item);
      if (resultCode === 0 && meta.receiptNumber && adminDb) {
        await adminDb.collection('mpesaCallbackLogs').add({
          source: 'stk_callback_error',
          checkoutRequestId: checkoutRequestIdHint,
          resultCode,
          receiptNumber: meta.receiptNumber,
          amount: meta.amount,
          receivedAt: FieldValue.serverTimestamp(),
        });
      }
    } catch {
      /* ignore log failure */
    }
    await reportIssue({
      req,
      error: err,
      area: 'mpesa',
      routeKey: 'payments.stk-callback',
      code: 'MPESA_CALLBACK_PROCESSING_FAILED',
      severity: 'P0',
      mpesa: { checkoutRequestId: checkoutRequestIdHint, resultCode },
    });
  }

  return NextResponse.json(ACK);
}
