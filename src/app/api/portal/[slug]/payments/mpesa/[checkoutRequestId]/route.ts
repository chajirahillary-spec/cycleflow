import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { checkRateLimit, getClientIp, createRateLimitResponse } from '@/lib/rateLimit';
import { resolvePortalBusiness } from '@/lib/mpesa/business';
import { resolveMpesaConfig } from '@/lib/mpesa/config';
import { queryStkStatus, classifyFailureCategory } from '@/lib/mpesa/daraja';
import { extractReceiptFromCallback, reconcileSingleMpesaTransaction } from '@/lib/mpesa/reconcile';
import { reportIssue, wasReported } from '@/lib/diagnostics/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { normalizeMpesaReceipt } from '@/lib/mpesa/receipt';
import { isSafeDocId } from '@/lib/customers/searchPure';
import {
  applyStkResult,
  backfillMpesaReceipt,
  computeBookingBalance,
  computePosBalance,
  isRealMpesaReceipt,
  MPESA_TX_COLLECTION,
} from '@/lib/mpesa/settlement';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ slug: string; checkoutRequestId: string }> };

const QUERY_AFTER_SECONDS = 20;       // Give the callback a chance first
const MIN_SECONDS_BETWEEN_QUERIES = 10;
const GIVE_UP_AFTER_SECONDS = 180;    // STK prompts expire on the handset well before this

/**
 * GET /api/portal/[slug]/payments/mpesa/[checkoutRequestId]
 * Polled by the portal UI. Normally the Daraja callback settles the transaction; if it is late or
 * lost (common in local dev), this falls back to the STK Query API.
 */
export async function GET(req: NextRequest, ctx: RouteContext) {
  const { slug, checkoutRequestId } = await ctx.params;
  if (!isSafeDocId(checkoutRequestId)) {
    return NextResponse.json({ error: 'Invalid payment request identifier' }, { status: 400 });
  }

  // Polling is every ~3s (~20/min); allow headroom for manual "Verify" clicks but stop abuse.
  const rl = checkRateLimit(`${getClientIp(req)}:${checkoutRequestId}`, {
    limit: 45,
    windowMs: 60_000,
    keyPrefix: 'mpesa-status',
  });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const business = await resolvePortalBusiness(slug);
  if (!business) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });

  const txRef = adminDb.collection(MPESA_TX_COLLECTION).doc(checkoutRequestId);
  let snap = await txRef.get();
  if (!snap.exists || snap.data()!.businessId !== business.id) {
    return NextResponse.json({ error: 'Payment request not found' }, { status: 404 });
  }
  if (
    snap.data()!.paymentPurpose === 'WALLET_DEPOSIT' ||
    snap.data()!.targetType === 'wallet_deposit'
  ) {
    return NextResponse.json(
      { error: 'Wallet deposit status must be queried through /wallet/deposits endpoint.' },
      { status: 404 }
    );
  }

  const forceQuery = req.nextUrl.searchParams.get('force') === '1';
  let tx = snap.data()!;

  // Reconcile if PENDING, or if the customer explicitly clicked "Check Status" on a delayed/TIMEOUT prompt
  if (tx.status === 'PENDING' || (forceQuery && tx.status === 'TIMEOUT')) {
    const nowMs = Date.now();
    const ageSec = (nowMs - (tx.createdAt?.toMillis?.() ?? nowMs)) / 1000;
    const sinceQuerySec = (nowMs - (tx.lastQueriedAt?.toMillis?.() ?? 0)) / 1000;

    const shouldQuery = forceQuery
      ? sinceQuerySec >= 5
      : (ageSec >= QUERY_AFTER_SECONDS && sinceQuerySec >= MIN_SECONDS_BETWEEN_QUERIES);

    if (shouldQuery) {
      try {
        await txRef.update({
          lastQueriedAt: FieldValue.serverTimestamp(),
          queryCount: FieldValue.increment(1),
        });
        const cfg = await resolveMpesaConfig(business.id, business.slug, { forReconciliation: true });
        if (cfg) {
          const result = await queryStkStatus(cfg, checkoutRequestId);
          if (result.state === 'final') {
            await applyStkResult({
              checkoutRequestId,
              resultCode: result.resultCode,
              resultDesc: result.resultDesc,
              via: 'query',
            });
          } else if (tx.status === 'PENDING' && ageSec >= GIVE_UP_AFTER_SECONDS) {
            await applyStkResult({
              checkoutRequestId,
              resultCode: 1037,
              resultDesc: 'No confirmation received from M-Pesa in time',
              via: 'query',
            });
          }
        }
      } catch (err) {
        // Non-fatal: the UI keeps polling and the callback may still arrive.
        console.warn('[M-Pesa] STK query failed:', err instanceof Error ? err.message : err);
        if (!wasReported(err)) {
          // Not a Daraja HTTP failure (those are reported by the Daraja client) — e.g. settlement threw.
          await reportIssue({
            req,
            error: err,
            area: 'mpesa',
            routeKey: 'portal.mpesa.status',
            businessId: business.id,
            code: 'MPESA_STATUS_RECONCILE_FAILED',
            severity: 'P1',
            mpesa: { checkoutRequestId, txStatus: String(tx.status || '') },
            background: true,
          });
        }
      }
      snap = await txRef.get();
      tx = snap.data()!;
    }
  }

  // Only ever expose a GENUINE M-Pesa receipt. Legacy placeholders ("MP-XXXXXX") are treated as missing.
  const genuine = (v: unknown) => (isRealMpesaReceipt(v) ? String(v).trim().toUpperCase() : null);
  let resolvedRef = genuine(tx.mpesaReceiptNumber) || genuine(tx.transactionCode);
  if (!resolvedRef && tx.status === 'SUCCESS' && tx.rawCallback) {
    const metaReceipt = genuine(extractReceiptFromCallback(tx.rawCallback));
    if (metaReceipt) {
      await applyStkResult({
        checkoutRequestId,
        resultCode: 0,
        resultDesc: typeof tx.resultDesc === 'string' && tx.resultDesc ? tx.resultDesc : 'Confirmed',
        receiptNumber: metaReceipt,
        via: 'callback',
      }).catch(() => null);
      snap = await txRef.get();
      tx = snap.data()!;
      resolvedRef = genuine(tx.mpesaReceiptNumber) || genuine(tx.transactionCode) || metaReceipt;
    }
  }
  if (!resolvedRef && tx.status === 'SUCCESS') {
    const completedAtMs = tx.completedAt?.toMillis?.() ?? tx.updatedAt?.toMillis?.() ?? 0;
    const sinceCompletedSec = completedAtMs ? (Date.now() - completedAtMs) / 1000 : 10;
    const rec = await reconcileSingleMpesaTransaction(checkoutRequestId, {
      triggerDarajaQuery: forceQuery || sinceCompletedSec >= 5,
    }).catch(() => ({ recoveredReceipt: null, queriedDaraja: false }));
    if (rec.recoveredReceipt) {
      snap = await txRef.get();
      tx = snap.data()!;
      resolvedRef = genuine(tx.mpesaReceiptNumber) || genuine(tx.transactionCode) || genuine(rec.recoveredReceipt);
    }
  }
  const receiptPending = tx.status === 'SUCCESS' && !resolvedRef;

  // After a successful contribution, tell the UI whether the whole balance is now covered
  // (a partial payment must NOT be presented as "fully paid").
  let fullyPaid = false;
  let balanceRemaining: number | null = null;
  let amountPaidTotal: number | null = null;
  let officialReceiptNumber: string | null =
    (typeof tx.officialReceiptNumber === 'string' && tx.officialReceiptNumber.trim()
      ? tx.officialReceiptNumber.trim()
      : null) ||
    (typeof tx.receiptNumber === 'string' && tx.receiptNumber.trim() && !genuine(tx.receiptNumber)
      ? tx.receiptNumber.trim()
      : null);
  if (tx.status === 'SUCCESS') {
    try {
      const parentRef = tx.posSaleId
        ? adminDb.collection('businesses').doc(business.id).collection('pos_sales').doc(tx.posSaleId)
        : tx.bookingId
        ? adminDb.collection('bookings').doc(tx.bookingId)
        : null;
      const parentSnap = parentRef ? await parentRef.get() : null;
      if (parentSnap?.exists) {
        const p = parentSnap.data()!;
        const bal = tx.posSaleId ? computePosBalance(p) : computeBookingBalance(p);
        fullyPaid = p.paymentStatus === 'PAID';
        balanceRemaining = fullyPaid ? 0 : Math.ceil(bal.due);
        amountPaidTotal = bal.cashPaid;
        if (!officialReceiptNumber && typeof p.latestReceiptNumber === 'string' && p.latestReceiptNumber.trim()) {
          officialReceiptNumber = p.latestReceiptNumber.trim();
        }
      }
    } catch {
      // non-fatal — the UI falls back to the transaction status
    }
  }

  return NextResponse.json({
    checkoutRequestId,
    status: tx.status as 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'TIMEOUT',
    resultCode: tx.resultCode ?? null,
    failureCategory:
      tx.failureCategory ||
      (typeof tx.resultCode === 'number' ? classifyFailureCategory(tx.resultCode) : null),
    message: tx.status === 'PENDING'
      ? 'Waiting for customer to enter M-Pesa PIN…'
      : (tx.customerMessage || tx.resultDesc || ''),
    amount: tx.paidAmount ?? tx.amount,
    receiptNumber: resolvedRef,
    mpesaReceiptNumber: resolvedRef,
    officialReceiptNumber,
    transactionCode: resolvedRef,
    receiptPending,
    fullyPaid,
    balanceRemaining,
    amountPaidTotal,
  });
}

/**
 * POST /api/portal/[slug]/payments/mpesa/[checkoutRequestId]
 * Body: { receipt: string }
 *
 * Staff-only. Attaches the exact M-Pesa code (from the customer's confirmation SMS or the M-Pesa
 * statement) to a payment that was confirmed before Safaricom's callback delivered the receipt.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const { slug, checkoutRequestId } = await ctx.params;
  if (!isSafeDocId(checkoutRequestId)) {
    return NextResponse.json({ error: 'Invalid payment request identifier' }, { status: 400 });
  }

  const rl = checkRateLimit(`${getClientIp(req)}:receipt:${checkoutRequestId}`, {
    limit: 10,
    windowMs: 60_000,
    keyPrefix: 'mpesa-receipt-entry',
  });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { requireApprovedPortalBusiness } = await import('@/lib/mpesa/business');
  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_PUBLIC');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found' }, { status: 404 });
  }
  const business = portalCheck.business;

  const txSnap = await adminDb.collection(MPESA_TX_COLLECTION).doc(checkoutRequestId).get();
  if (!txSnap.exists || txSnap.data()!.businessId !== business.id) {
    return NextResponse.json({ error: 'Payment request not found' }, { status: 404 });
  }
  if (
    txSnap.data()!.paymentPurpose === 'WALLET_DEPOSIT' ||
    txSnap.data()!.targetType === 'wallet_deposit'
  ) {
    return NextResponse.json(
      { error: 'Cannot backfill a booking receipt onto a wallet deposit transaction.' },
      { status: 400 }
    );
  }

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: txSnap.data()!.posSaleId ? 'MANAGE_POS' : 'RECORD_PAYMENT',
    orgAccessMode: 'SETTLE_EXISTING_RENTAL',
  });
  if (errorResponse) return errorResponse;
  if (!authContext!.isPlatformAdmin && authContext!.businessId !== business.id) {
    return NextResponse.json({ error: 'Forbidden: Cross-organization receipt backfill denied.' }, { status: 403 });
  }

  let body: { receipt?: unknown; mpesaReceiptNumber?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const rawReceipt =
    typeof body.receipt === 'string'
      ? body.receipt
      : typeof body.mpesaReceiptNumber === 'string'
        ? body.mpesaReceiptNumber
        : '';
  const normalizedReceipt = normalizeMpesaReceipt(rawReceipt) || rawReceipt.trim().toUpperCase();

  const result = await backfillMpesaReceipt({
    checkoutRequestId,
    businessId: business.id,
    receipt: normalizedReceipt,
    by: authContext!.uid,
    byEmail: authContext!.email,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({
    success: true,
    receipt: normalizedReceipt,
    receiptNumber: normalizedReceipt,
    mpesaReceiptNumber: normalizedReceipt,
  });
}
