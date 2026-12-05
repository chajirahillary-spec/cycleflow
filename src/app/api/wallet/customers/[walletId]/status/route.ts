import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { checkDistributedRateLimit } from '@/lib/rateLimitDistributed';
import { getOrgWalletConfigBundle } from '@/lib/wallet/config';
import { updateCustomerWalletStatus } from '@/lib/wallet/accounts';
import { isSafeDocId } from '@/lib/customers/searchPure';
import type { WalletStatus } from '@/lib/wallet/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set<WalletStatus>([
  'ACTIVE',
  'DEPOSITS_SUSPENDED',
  'SPENDING_SUSPENDED',
  'SUSPENDED',
]);

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ walletId: string }> }
) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'org-wallet-status' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'MANAGE_WALLET_STATUS',
    orgAccessMode: 'OPERATION',
  });
  if (errorResponse) return errorResponse;

  const { walletId } = await ctx.params;
  if (!isSafeDocId(walletId)) {
    return NextResponse.json({ error: 'Invalid customer wallet reference.' }, { status: 400 });
  }

  const dist = await checkDistributedRateLimit(`wallet-status:${authContext!.uid}`, {
    limit: 30,
    windowMs: 60_000,
  }).catch(() => ({ success: true }));
  if (!dist.success) {
    return NextResponse.json({ error: 'Too many wallet status updates. Please wait a moment.' }, { status: 429 });
  }

  const bundle = await getOrgWalletConfigBundle(authContext!.businessId);
  if (!bundle.walletEntitled || bundle.businessStatus !== 'APPROVED') {
    return NextResponse.json(
      { error: 'Digital Wallet controls require an active organization wallet entitlement.' },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const nextStatus = String(body?.status || '').trim() as WalletStatus;
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';

  if (!VALID_STATUSES.has(nextStatus)) {
    return NextResponse.json({ error: 'Invalid wallet status requested.' }, { status: 400 });
  }
  if (nextStatus !== 'ACTIVE' && reason.length < 4) {
    return NextResponse.json(
      { error: 'Unable to suspend this wallet without a clear audit reason (min 4 characters).' },
      { status: 400 }
    );
  }

  try {
    const res = await updateCustomerWalletStatus({
      businessId: authContext!.businessId,
      walletId,
      nextStatus,
      reason: reason || 'Reactivated by administrator',
      actorUid: authContext!.uid,
      actorEmail: authContext!.email,
    });
    return NextResponse.json({ success: true, ...res });
  } catch (err: unknown) {
    const safeMsg =
      err instanceof Error && err.message.includes('NOT_FOUND')
        ? 'Customer record not found in this organization.'
        : 'Unable to update wallet status right now. No changes were applied.';
    return NextResponse.json({ error: safeMsg }, { status: 400 });
  }
}
