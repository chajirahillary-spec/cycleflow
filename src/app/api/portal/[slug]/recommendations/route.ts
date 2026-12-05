import { NextRequest, NextResponse } from 'next/server';
import { resolvePortalBusiness } from '@/lib/mpesa/business';
import { evaluateCustomerBikeAllocation } from '@/lib/intelligence/allocationEngine';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

/**
 * GET /api/portal/[slug]/recommendations?customerId=...&phone=...
 * Returns personalized, strictly AVAILABLE and customer-ELIGIBLE bike suggestions.
 * Never exposes internal damage/staff notes.
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string }> }
) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'portal-recs-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { slug } = await ctx.params;
    const business = await resolvePortalBusiness(slug);
    if (!business) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const sp = req.nextUrl.searchParams;
    const customerId = sp.get('customerId')?.trim() || null;
    const customerPhone = sp.get('phone')?.trim() || null;

    const evalRes = await evaluateCustomerBikeAllocation({
      businessId: business.id,
      customerId,
      customerPhone,
      bikeIds: [],
    });

    return NextResponse.json({
      success: true,
      recommendedBikes: evalRes.recommendedBikes,
      favoriteBikeIds: evalRes.preferences?.favoriteBikeIds || [],
      topCategory: evalRes.preferences?.topCategory || null,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to compute recommendations' },
      { status: 500 }
    );
  }
}
