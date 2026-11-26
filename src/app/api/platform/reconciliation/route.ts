import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { runReconciliation, AnomalyClass } from '@/lib/reconciliation/engine';

export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'platform-reconciliation-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      allowPlatformAdminOnly: true,
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const preview = req.nextUrl.searchParams.get('preview') === 'true';
    const businessId = req.nextUrl.searchParams.get('businessId') || null;

    if (preview) {
      const report = await runReconciliation({
        businessId,
        mode: 'dry_run',
        triggeredBy: authContext!.email || authContext!.uid,
        recordRun: false,
      });
      return NextResponse.json({ success: true, report });
    }

    const snap = await adminDb
      .collection('reconciliationRuns')
      .orderBy('createdAt', 'desc')
      .limit(25)
      .get();

    const runs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return NextResponse.json({ success: true, runs });
  } catch (err: any) {
    console.error('GET /api/platform/reconciliation error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to inspect reconciliation runs' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 10, windowMs: 60_000, keyPrefix: 'platform-reconciliation-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      allowPlatformAdminOnly: true,
    });
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => ({}));
    const mode = body?.mode === 'apply' ? 'apply' : 'dry_run';
    const confirmApply = body?.confirmApply === true;
    const businessId = typeof body?.businessId === 'string' && body.businessId.trim() ? body.businessId.trim() : null;
    const applyClasses: AnomalyClass[] = Array.isArray(body?.applyClasses)
      ? body.applyClasses.filter((c: unknown) => c === 'CLASS_A')
      : ['CLASS_A'];

    if (mode === 'apply' && !confirmApply) {
      return NextResponse.json(
        { error: 'Applying reconciliation repairs requires explicit confirmApply: true after reviewing dry-run output.' },
        { status: 400 }
      );
    }

    const report = await runReconciliation({
      businessId,
      mode,
      confirmApply,
      applyClasses,
      triggeredBy: authContext!.email || authContext!.uid,
      recordRun: true,
    });

    return NextResponse.json({ success: true, report });
  } catch (err: any) {
    console.error('POST /api/platform/reconciliation error:', err);
    return NextResponse.json({ error: err?.message || 'Reconciliation failed' }, { status: 500 });
  }
}
