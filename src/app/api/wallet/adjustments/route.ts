import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { adjustmentsCollectionRef, requestWalletAdjustment } from '@/lib/wallet/adjustments';
import { minorToKes } from '@/lib/wallet/money';
import type { WalletAdjustment } from '@/lib/wallet/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'org-wallet-adj-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'VIEW_WALLET_TRANSACTIONS',
    orgAccessMode: 'READ',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const snap = await adjustmentsCollectionRef(authContext!.businessId)
    .orderBy('createdAt', 'desc')
    .limit(50)
    .get()
    .catch(() => adjustmentsCollectionRef(authContext!.businessId).limit(50).get());

  const adjustments = snap.docs.map((d) => {
    const a = d.data() as WalletAdjustment;
    const toIso = (val: unknown) =>
      (val as { toDate?: () => Date } | null | undefined)?.toDate?.()?.toISOString?.() || null;
    return {
      adjustmentId: a.adjustmentId || d.id,
      walletId: a.walletId,
      customerId: a.customerId,
      customerName: a.customerName,
      direction: a.direction,
      amountKes: minorToKes(a.amountMinor),
      currency: a.currency,
      reason: a.reason,
      evidenceRef: a.evidenceRef,
      requestedByEmail: a.requestedByEmail,
      approvedByEmail: a.approvedByEmail || null,
      status: a.status,
      decisionNote: a.decisionNote || null,
      ledgerEntryId: a.ledgerEntryId || null,
      createdAt: toIso(a.createdAt),
      decidedAt: toIso(a.decidedAt),
      postedAt: toIso(a.postedAt),
    };
  });

  return NextResponse.json({ success: true, adjustments });
}

export async function POST(req: NextRequest) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'org-wallet-adj-post' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'REQUEST_WALLET_ADJUSTMENT',
  });
  if (errorResponse) return errorResponse;

  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

  const direction = body.direction === 'DEBIT' ? 'DEBIT' : body.direction === 'CREDIT' ? 'CREDIT' : null;
  if (!direction) {
    return NextResponse.json({ error: 'Direction must be CREDIT or DEBIT.' }, { status: 400 });
  }

  const res = await requestWalletAdjustment({
    businessId: authContext!.businessId,
    walletId: String(body.walletId || '').trim(),
    direction,
    amountKes: body.amountKes ?? body.amount,
    reason: String(body.reason || ''),
    evidenceRef: String(body.evidenceRef || ''),
    requesterUid: authContext!.uid,
    requesterEmail: authContext!.email,
    idempotencyKey: String(body.idempotencyKey || ''),
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }

  return NextResponse.json({
    success: true,
    duplicate: res.duplicate,
    adjustment: {
      adjustmentId: res.adjustment.adjustmentId,
      walletId: res.adjustment.walletId,
      customerName: res.adjustment.customerName,
      direction: res.adjustment.direction,
      amountKes: minorToKes(res.adjustment.amountMinor),
      status: res.adjustment.status,
      requiresIndependentApproval: res.adjustment.requiresIndependentApproval,
    },
  });
}
