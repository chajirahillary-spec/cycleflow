import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import {
  reconcilePendingWalletDepositsBatch,
  runOrgWalletReconciliation,
} from '@/lib/wallet/reconciliation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function isCronAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const custom = req.headers.get('x-cron-secret');
  if (custom && safeEqual(custom, secret)) return true;
  const auth = req.headers.get('authorization');
  return !!auth && auth.startsWith('Bearer ') && safeEqual(auth.slice(7), secret);
}

async function handle(req: NextRequest) {
  const rl = rateLimit(req, { limit: 15, windowMs: 60_000, keyPrefix: 'cron-wallet-reconcile' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  if (!isCronAuthorized(req)) {
    const auth = await verifyApiAuth(req, { allowPlatformAdminOnly: true, skipBusinessCheck: true }).catch(() => null);
    if (!auth || auth.errorResponse) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  if (!adminDb) {
    return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
  }

  const pendingBatch = await reconcilePendingWalletDepositsBatch(25);
  const fullReconcile = req.nextUrl.searchParams.get('full') === '1';

  const orgReports: Array<{ businessId: string; discrepanciesFound: number; autoRetriedPostings: number }> = [];
  if (fullReconcile) {
    const bizSnap = await adminDb
      .collection('businesses')
      .where('walletEnabled', '==', true)
      .get()
      .catch(() => ({ docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] }));
    for (const bDoc of bizSnap.docs) {
      const report = await runOrgWalletReconciliation({
        businessId: bDoc.id,
        triggeredBy: 'cron:wallet-reconcile',
        autoRetryPostings: true,
        recordRun: true,
      });
      orgReports.push({
        businessId: bDoc.id,
        discrepanciesFound: report.summary.discrepanciesFound,
        autoRetriedPostings: report.summary.autoRetriedPostings,
      });
    }
  }

  return NextResponse.json({
    success: true,
    pendingBatch,
    orgReports,
  });
}

export const GET = handle;
export const POST = handle;
