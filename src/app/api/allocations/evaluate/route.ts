import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { evaluateCustomerBikeAllocation } from '@/lib/intelligence/allocationEngine';

export const dynamic = 'force-dynamic';

/**
 * POST /api/allocations/evaluate
 * Evaluates a customer's reliability eligibility for one or more bikes and returns
 * prioritized available recommendations.
 */
export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'alloc-eval' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'CREATE_BOOKING',
    });
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => ({}));
    const bikeIds = Array.isArray(body?.bikeIds)
      ? body.bikeIds.map((x: any) => String(x)).filter(Boolean)
      : body?.bikeId
      ? [String(body.bikeId)]
      : [];

    const evaluation = await evaluateCustomerBikeAllocation({
      businessId: authContext!.businessId,
      customerId: body?.customerId ? String(body.customerId) : null,
      customerPhone: body?.customerPhone ? String(body.customerPhone) : null,
      bikeIds,
    });

    return NextResponse.json({ success: true, ...evaluation });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to evaluate bike allocation eligibility' },
      { status: 500 }
    );
  }
}
