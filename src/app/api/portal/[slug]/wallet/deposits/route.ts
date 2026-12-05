import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { createHash } from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { resolveAuthenticatedCustomerWallet } from '@/lib/wallet/accounts';
import { initiateWalletDeposit } from '@/lib/wallet/deposits';
import { sanitizeWalletTermsVersion } from '@/lib/wallet/terms';
import { assertClientDidNotInjectCheckoutTarget } from '@/lib/mpesa/paymentSeparationPure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 15, windowMs: 60_000, keyPrefix: 'wallet-deposit-post' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { slug } = await ctx.params;
  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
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
    createCustomerIfMissing: true,
  });
  if (!ownerRes.ok) {
    return NextResponse.json({ error: ownerRes.error, code: ownerRes.code }, { status: ownerRes.status });
  }

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const injectedErr = assertClientDidNotInjectCheckoutTarget(body);
  if (injectedErr) {
    return NextResponse.json({ error: injectedErr }, { status: 400 });
  }

  const result = await initiateWalletDeposit({
    businessId: business.id,
    businessSlug: business.slug,
    uid,
    customerId: ownerRes.owner.customerId,
    customerName: ownerRes.owner.displayName,
    customerRegistrationNumber:
      String(ownerRes.owner.customerData?.registrationNumber || ownerRes.owner.customerData?.customerRegNumber || '').trim() ||
      null,
    customerPhone: ownerRes.owner.userPhone,
    canonicalPhone: ownerRes.owner.canonicalPhone,
    walletId: ownerRes.owner.walletId,
    amountKes: body.amountKes ?? body.amount,
    phoneNumber: typeof body.phone === 'string' ? body.phone : typeof body.phoneNumber === 'string' ? body.phoneNumber : ownerRes.owner.userPhone,
    idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : '',
    acceptedTermsVersion: typeof body.acceptedTermsVersion === 'string' ? body.acceptedTermsVersion : undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        existingDepositId: result.existingDepositId ?? null,
        checkoutRequestId: result.checkoutRequestId ?? null,
      },
      { status: result.status }
    );
  }

  // Record explicit versioned Terms acceptance when initiated from the deposit flow
  const acceptedTermsVersion = typeof body.acceptedTermsVersion === 'string' ? body.acceptedTermsVersion.trim() : '';
  if (adminDb && acceptedTermsVersion) {
    const safeVer = sanitizeWalletTermsVersion(acceptedTermsVersion);
    const accRef = adminDb
      .collection('businesses')
      .doc(business.id)
      .collection('walletTermsAcceptances')
      .doc(`${ownerRes.owner.customerId}_${safeVer}`);
    const ua = req.headers.get('user-agent') || '';
    const uaHash = ua ? createHash('sha256').update(ua).digest('hex').slice(0, 16) : null;
    await accRef
      .create({
        businessId: business.id,
        customerId: ownerRes.owner.customerId,
        walletId: ownerRes.owner.walletId,
        userId: uid,
        termsVersion: acceptedTermsVersion,
        userAgentHash: uaHash,
        acceptedAt: FieldValue.serverTimestamp(),
      })
      .catch(() => undefined);
  }

  return NextResponse.json({
    success: true,
    duplicate: result.duplicate,
    depositId: result.depositId,
    checkoutRequestId: result.checkoutRequestId,
    amountMinor: result.amountMinor,
    amountKes: result.amountKes,
    phone: result.phone,
    message: result.message,
  });
}
