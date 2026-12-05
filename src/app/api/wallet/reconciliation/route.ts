import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { exceptionsCollectionRef } from '@/lib/wallet/deposits';
import {
  resolveWalletException,
  runOrgWalletReconciliation,
  walletReconciliationsCollectionRef,
} from '@/lib/wallet/reconciliation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'org-wallet-rec-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'VIEW_WALLET_RECONCILIATION',
    orgAccessMode: 'READ',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const businessId = authContext!.businessId;
  const [runsSnap, excSnap] = await Promise.all([
    walletReconciliationsCollectionRef(businessId)
      .orderBy('createdAt', 'desc')
      .limit(15)
      .get()
      .catch(() => walletReconciliationsCollectionRef(businessId).limit(15).get()),
    exceptionsCollectionRef(businessId)
      .orderBy('createdAt', 'desc')
      .limit(50)
      .get()
      .catch(() => exceptionsCollectionRef(businessId).limit(50).get()),
  ]);

  const toIso = (val: unknown) =>
    (val as { toDate?: () => Date } | null | undefined)?.toDate?.()?.toISOString?.() || null;

  return NextResponse.json({
    success: true,
    runs: runsSnap.docs.map((d) => ({
      ...d.data(),
      createdAt: toIso(d.data().createdAt),
    })),
    exceptions: excSnap.docs.map((d) => ({
      ...d.data(),
      createdAt: toIso(d.data().createdAt),
      resolvedAt: toIso(d.data().resolvedAt),
    })),
  });
}

export async function POST(req: NextRequest) {
  const rl = rateLimit(req, { limit: 15, windowMs: 60_000, keyPrefix: 'org-wallet-rec-post' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  // Verify authentication and organization context BEFORE parsing request body
  const { authContext, errorResponse } = await verifyApiAuth(req, { orgAccessMode: 'OPERATION' });
  if (errorResponse) return errorResponse;
  const ctx = authContext!;

  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || 'run');

  if (action === 'resolve_exception') {
    const canResolve =
      ctx.isPlatformAdmin ||
      ctx.role === 'owner' ||
      (ctx.roles || []).includes('owner') ||
      (ctx.effectivePermissions || []).includes('RESOLVE_WALLET_EXCEPTIONS');
    if (!canResolve) {
      return NextResponse.json({ error: 'You do not have permission to resolve exceptions.' }, { status: 403 });
    }

    const exceptionId = String(body?.exceptionId || '').trim();
    const status = body?.status === 'INVESTIGATING' ? 'INVESTIGATING' : 'RESOLVED';
    const resolutionNotes = String(body?.resolutionNotes || '').trim().slice(0, 1000);
    if (!exceptionId || resolutionNotes.length < 5) {
      return NextResponse.json({ error: 'exceptionId and resolutionNotes (min 5 chars) are required.' }, { status: 400 });
    }
    try {
      await resolveWalletException({
        businessId: ctx.businessId,
        exceptionId,
        status,
        resolutionNotes,
        actorUid: ctx.uid,
        actorEmail: ctx.email,
      });
      return NextResponse.json({ success: true });
    } catch {
      return NextResponse.json({ error: 'Unable to update this exception record.' }, { status: 400 });
    }
  }

  const canRun =
    ctx.isPlatformAdmin ||
    ctx.role === 'owner' ||
    (ctx.roles || []).includes('owner') ||
    (ctx.effectivePermissions || []).includes('RUN_WALLET_RECONCILIATION');
  if (!canRun) {
    return NextResponse.json({ error: 'You do not have permission to run wallet reconciliation.' }, { status: 403 });
  }

  const report = await runOrgWalletReconciliation({
    businessId: ctx.businessId,
    triggeredBy: ctx.email || ctx.uid,
    autoRetryPostings: true,
    recordRun: true,
  });

  if (adminDb) {
    const { FieldValue } = await import('firebase-admin/firestore');
    await adminDb
      .collection('auditLogs')
      .doc()
      .set({
        businessId: ctx.businessId,
        action: 'WALLET_RECONCILIATION_RUN',
        performedByUid: ctx.uid,
        performedByEmail: ctx.email || 'staff',
        details: {
          runId: report.runId,
          discrepanciesFound: report.summary.discrepanciesFound,
          autoRetriedPostings: report.summary.autoRetriedPostings,
        },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);
  }

  return NextResponse.json({ success: true, report });
}
