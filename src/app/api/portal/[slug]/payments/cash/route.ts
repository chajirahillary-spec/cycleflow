import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { checkDistributedRateLimit } from '@/lib/rateLimitDistributed';
import { resolvePortalBusiness } from '@/lib/mpesa/business';
import { applyCashContribution } from '@/lib/mpesa/settlement';
import { recordGroupObligationPayment } from '@/lib/payments/groupObligations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ slug: string }> };

/**
 * POST /api/portal/[slug]/payments/cash   (STAFF ONLY)
 * Body: { bookingId | posSaleId, amount, payerName?, payerPhone?, idempotencyKey }
 *
 * Records a cash payment as a contribution toward a booking / POS sale. It shares the exact same
 * settlement logic as M-Pesa contributions, so a part-M-Pesa / part-cash split is handled safely:
 * the record only becomes PAID once confirmed contributions cover the total.
 */
export async function POST(req: NextRequest, ctx: RouteContext) {
  const burst = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'portal-cash-contribution' });
  if (!burst.success) return createRateLimitResponse(burst.reset);

  const { slug } = await ctx.params;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const bookingId = typeof body?.bookingId === 'string' ? body.bookingId.trim() : '';
  const posSaleId = typeof body?.posSaleId === 'string' ? body.posSaleId.trim() : '';
  const groupCheckoutId = typeof body?.groupCheckoutId === 'string' ? body.groupCheckoutId.trim() : '';
  const obligationId = typeof body?.obligationId === 'string' ? body.obligationId.trim() : '';
  if (!bookingId && !posSaleId && !(groupCheckoutId && obligationId)) {
    return NextResponse.json({ error: 'Missing bookingId, posSaleId, or group obligationId' }, { status: 400 });
  }

  const { requireApprovedPortalBusiness } = await import('@/lib/mpesa/business');
  const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_PUBLIC');
  if (portalCheck.errorResponse || !portalCheck.business) {
    return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found' }, { status: 404 });
  }
  const business = portalCheck.business;

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: posSaleId && !bookingId ? 'MANAGE_POS' : 'RECORD_PAYMENT',
    orgAccessMode: bookingId || groupCheckoutId ? 'SETTLE_EXISTING_RENTAL' : 'OPERATION',
  });
  if (errorResponse) return errorResponse;
  if (!authContext!.isPlatformAdmin && authContext!.businessId !== business.id) {
    return NextResponse.json({ error: 'Forbidden: Cross-organization payment recording denied.' }, { status: 403 });
  }
  const uid = authContext!.uid;

  const limited = await checkDistributedRateLimit(`cash:staff:${uid}`, { limit: 40, windowMs: 10 * 60_000 });
  if (!limited.success) return createRateLimitResponse(limited.retryAfterSeconds);

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: 'Enter a valid cash amount.' }, { status: 400 });
  }

  const payerName =
    typeof body.payerName === 'string'
      ? body.payerName.replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 60)
      : '';
  const payerPhone = typeof body.payerPhone === 'string' ? body.payerPhone.trim().slice(0, 20) : '';
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim().slice(0, 80) : '';

  if (groupCheckoutId && obligationId) {
    try {
      const result = await recordGroupObligationPayment({
        businessId: business.id,
        groupCheckoutId,
        obligationId,
        amount,
        method: 'cash',
        payerPhone: payerPhone || null,
        recordedBy: uid,
        recordedByEmail: authContext?.email || null,
      });
      return NextResponse.json({
        success: true,
        duplicate: false,
        fullyPaid: result.obligationStatus === 'PAID',
        reference: result.receiptNumber,
        receiptId: result.receiptId,
        amount,
        balanceRemaining: result.balanceRemaining,
      });
    } catch (err: any) {
      return NextResponse.json({ error: err?.message || 'Failed to record group cash payment.' }, { status: 400 });
    }
  }

  const result = await applyCashContribution({
    businessId: business.id,
    ...(posSaleId && !bookingId ? { posSaleId } : { bookingId }),
    amount,
    payerName,
    payerPhone,
    recordedBy: uid,
    idempotencyKey,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({
    success: true,
    duplicate: result.duplicate,
    fullyPaid: result.fullyPaid,
    reference: result.reference,
    amount: result.amount,
    balanceRemaining: result.balanceRemaining,
    contributionCount: result.contributionCount,
  });
}
