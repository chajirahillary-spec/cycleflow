import { NextRequest, NextResponse } from 'next/server';
import { getCallbackToken, getValidCallbackTokens, matchCallbackToken } from '@/lib/mpesa/config';
import { applyStkResult, parseCallbackMetadata } from '@/lib/mpesa/settlement';
import { reportIssue } from '@/lib/diagnostics/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ token: string }> };

// Daraja expects this acknowledgement shape.
const ACK = { ResultCode: 0, ResultDesc: 'Accepted' };

/**
 * POST /api/payments/stk-callback/[token]
 *
 * Lipa Na M-Pesa Online result callback from Safaricom.
 * NOTE: the path intentionally avoids words like "mpesa"/"safaricom" — Daraja rejects callback URLs
 * containing them. Daraja does not sign callbacks, so we authenticate with an unguessable path token
 * and only ever act on CheckoutRequestIDs we created ourselves.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const { token } = await ctx.params;

  let payload: any = null;
  let validJson = true;
  try {
    payload = await req.json();
  } catch {
    validJson = false;
  }

  const checkoutRequestIdHint = payload?.Body?.stkCallback?.CheckoutRequestID
    ? String(payload.Body.stkCallback.CheckoutRequestID)
    : undefined;

  let validTokens = await getValidCallbackTokens({ checkoutRequestId: checkoutRequestIdHint });
  let authorized = matchCallbackToken(token, validTokens);
  if (!authorized) {
    // Bypass cache once in case the token was rotated or freshly provisioned in Firestore.
    validTokens = await getValidCallbackTokens({
      checkoutRequestId: checkoutRequestIdHint,
      forceRefresh: true,
    });
    authorized = matchCallbackToken(token, validTokens);
  }

  if (!authorized) {
    // Random scanners hit this path too. Only treat it as an incident when the body really looks
    // like a Daraja callback — that means Safaricom is being rejected (token/config mismatch) and
    // no payment will ever settle through the callback.
    const probeCb = payload?.Body?.stkCallback;
    if (probeCb?.CheckoutRequestID) {
      await reportIssue({
        req,
        area: 'mpesa',
        routeKey: 'payments.stk-callback',
        code: 'MPESA_CALLBACK_TOKEN_MISMATCH',
        severity: 'P0',
        message:
          validTokens.length > 0 || getCallbackToken()
            ? 'A Daraja-shaped callback was rejected: the callback URL token does not match configured callback tokens.'
            : 'A Daraja-shaped callback was rejected: no callback token is configured on the server or gateway config.',
        status: 401,
        mpesa: { checkoutRequestId: String(probeCb.CheckoutRequestID), resultCode: Number(probeCb.ResultCode) },
      });
    }
    return NextResponse.json({ ResultCode: 1, ResultDesc: 'Unauthorized' }, { status: 401 });
  }

  if (!validJson) {
    return NextResponse.json({ ResultCode: 1, ResultDesc: 'Invalid JSON' }, { status: 400 });
  }

  const cb = payload?.Body?.stkCallback;
  if (!cb?.CheckoutRequestID) {
    console.warn('[M-Pesa] Callback without stkCallback.CheckoutRequestID');
    return NextResponse.json(ACK);
  }

  try {
    const meta = parseCallbackMetadata(cb.CallbackMetadata?.Item);
    const outcome = await applyStkResult({
      checkoutRequestId: String(cb.CheckoutRequestID),
      resultCode: Number(cb.ResultCode),
      resultDesc: String(cb.ResultDesc || ''),
      via: 'callback',
      receiptNumber: meta.receiptNumber,
      paidAmount: meta.amount,
      paidPhone: meta.phone,
      transactionDate: meta.transactionDate,
      raw: payload,
    });
    console.info(`[M-Pesa] Callback ${cb.CheckoutRequestID} code=${cb.ResultCode} -> ${outcome}`);
  } catch (err) {
    // Still ACK: Safaricom doesn't retry usefully, and the status poller's STK Query will reconcile.
    console.error('[M-Pesa] Failed to process callback:', err);
    // This used to be invisible: a payment may have succeeded without being recorded.
    await reportIssue({
      req,
      error: err,
      area: 'mpesa',
      routeKey: 'payments.stk-callback',
      code: 'MPESA_CALLBACK_PROCESSING_FAILED',
      severity: 'P0',
      mpesa: { checkoutRequestId: String(cb.CheckoutRequestID), resultCode: Number(cb.ResultCode) },
    });
  }

  return NextResponse.json(ACK);
}
