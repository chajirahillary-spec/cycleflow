import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { checkDistributedRateLimit } from '@/lib/rateLimitDistributed';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { resolveAuthenticatedCustomerWallet } from '@/lib/wallet/accounts';
import { settleBookingWithWallet } from '@/lib/wallet/payments';
import { minorToKes } from '@/lib/wallet/money';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ slug: string }> };

/**
 * POST /api/portal/[slug]/wallet/pay-booking
 * Settles an individual returned rental using the authenticated customer's org-specific wallet
 * (or staff-assisted with PROCESS_WALLET_PAYMENT when booking belongs to the org).
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'wallet-pay-booking' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { slug } = await ctx.params;
  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found' }, { status: 404 });
  }
  const business = portalCheck.business;

  const body = await req.json().catch(() => null);
  const bookingId = typeof body?.bookingId === 'string' ? body.bookingId.trim() : '';
  const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
  if (!bookingId) {
    return NextResponse.json({ error: 'Missing bookingId' }, { status: 400 });
  }

  const callerAuth = await verifyApiAuth(req, { skipBusinessCheck: true });
  if (callerAuth.errorResponse) return callerAuth.errorResponse;
  const { uid, email } = callerAuth.authContext!;

  const distRl = await checkDistributedRateLimit(`wallet:pay:${uid}`, { limit: 20, windowMs: 10 * 60_000 });
  if (!distRl.success) return createRateLimitResponse(distRl.retryAfterSeconds);

  const ownerRes = await resolveAuthenticatedCustomerWallet({
    uid,
    email,
    businessId: business.id,
    createCustomerIfMissing: false,
  });
  if (!ownerRes.ok) {
    return NextResponse.json({ error: ownerRes.error, code: ownerRes.code }, { status: ownerRes.status });
  }

  const result = await settleBookingWithWallet({
    businessId: business.id,
    bookingId,
    walletId: ownerRes.owner.walletId,
    customerId: ownerRes.owner.customerId,
    uid,
    customerPhone: ownerRes.owner.userPhone,
    actorType: 'customer',
    actorLabel: `customer_wallet:${uid}`,
    idempotencyKey,
    redeemLoyalty: Boolean(body?.redeemLoyalty),
    pointsToRedeem: Number(body?.pointsToRedeem) || 0,
    loyaltyDiscountAmount: Number(body?.loyaltyDiscountAmount) || 0,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        code: result.code,
        ...(result.availableMinor !== undefined
          ? {
              availableMinor: result.availableMinor,
              availableKes: minorToKes(result.availableMinor),
              requiredMinor: result.requiredMinor,
              requiredKes: minorToKes(result.requiredMinor!),
              shortfallMinor: result.shortfallMinor,
              shortfallKes: minorToKes(result.shortfallMinor!),
            }
          : {}),
      },
      { status: result.status }
    );
  }

  return NextResponse.json({
    success: true,
    ...result,
  });
}
