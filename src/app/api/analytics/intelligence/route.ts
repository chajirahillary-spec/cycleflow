import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { computeIntelligenceDashboard } from '@/lib/intelligence/customerAnalytics';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'intel-dash-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_ANALYTICS',
    });
    if (errorResponse) return errorResponse;

    const sp = req.nextUrl.searchParams;
    const report = await computeIntelligenceDashboard({
      businessId: authContext!.businessId,
      period: sp.get('period') || '30d',
      startDate: sp.get('startDate'),
      endDate: sp.get('endDate'),
    });

    return NextResponse.json({ success: true, ...report });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to compute intelligence report' },
      { status: 500 }
    );
  }
}
