import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { resolveAuthenticatedCustomerWallet, walletDocRef } from '@/lib/wallet/accounts';
import { checkAndSyncWalletDepositStatus, depositsCollectionRef } from '@/lib/wallet/deposits';
import { minorToKes } from '@/lib/wallet/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ slug: string; depositId: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 45, windowMs: 60_000, keyPrefix: 'wallet-deposit-status' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { slug, depositId } = await ctx.params;
  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_PUBLIC');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found' }, { status: 404 });
  }
  const business = portalCheck.business;

  const callerAuth = await verifyApiAuth(req, { skipBusinessCheck: true });
  if (callerAuth.errorResponse) return callerAuth.errorResponse;
  const { uid, email } = callerAuth.authContext!;

  const ownerRes = await resolveAuthenticatedCustomerWallet({
    uid,
    email,
    businessId: business.id,
    createCustomerIfMissing: false,
  });
  if (!ownerRes.ok) {
    return NextResponse.json({ error: ownerRes.error }, { status: ownerRes.status });
  }

  const preSnap = await depositsCollectionRef(business.id).doc(depositId).get();
  if (!preSnap.exists || preSnap.data()?.walletId !== ownerRes.owner.walletId) {
    return NextResponse.json({ error: 'Deposit not found' }, { status: 404 });
  }

  const forceQuery = req.nextUrl.searchParams.get('force') === '1';
  const dep = await checkAndSyncWalletDepositStatus({
    businessId: business.id,
    businessSlug: business.slug,
    depositId,
    forceQuery,
  });

  if (!dep) {
    return NextResponse.json({ error: 'Deposit not found' }, { status: 404 });
  }

  const wSnap = await walletDocRef(business.id, ownerRes.owner.walletId).get();
  const updatedBalanceMinor = wSnap.exists ? Number(wSnap.data()?.availableBalanceMinor) || 0 : 0;

  return NextResponse.json({
    depositId: dep.depositId,
    checkoutRequestId: dep.checkoutRequestId,
    amountMinor: dep.amountMinor,
    amountKes: minorToKes(dep.amountMinor),
    paymentStatus: dep.paymentStatus,
    verificationStatus: dep.verificationStatus,
    postingStatus: dep.postingStatus,
    mpesaReceiptNumber: dep.mpesaReceiptNumber || null,
    ledgerEntryId: dep.ledgerEntryId || null,
    customerMessage: dep.customerMessage || null,
    failureCategory: dep.failureCategory || null,
    updatedWalletBalanceMinor: updatedBalanceMinor,
    updatedWalletBalanceKes: minorToKes(updatedBalanceMinor),
  });
}
