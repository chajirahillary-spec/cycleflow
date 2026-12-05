import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { decideWalletAdjustment } from '@/lib/wallet/adjustments';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ adjustmentId: string }> }
) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'org-wallet-adj-decide' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'APPROVE_WALLET_ADJUSTMENT',
  });
  if (errorResponse) return errorResponse;

  const { adjustmentId } = await ctx.params;
  const body = await req.json().catch(() => null);
  const decision = body?.decision === 'APPROVE' ? 'APPROVE' : body?.decision === 'REJECT' ? 'REJECT' : null;
  if (!decision) {
    return NextResponse.json({ error: 'decision must be APPROVE or REJECT.' }, { status: 400 });
  }

  const res = await decideWalletAdjustment({
    businessId: authContext!.businessId,
    adjustmentId,
    decision,
    decisionNote: typeof body?.decisionNote === 'string' ? body.decisionNote : undefined,
    approverUid: authContext!.uid,
    approverEmail: authContext!.email,
    isPlatformAdmin: authContext!.isPlatformAdmin,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json({ success: true, ...res });
}
