import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { computeFleetAnalytics } from '@/lib/analytics/bikeMetrics';

export const dynamic = 'force-dynamic';

/**
 * GET /api/analytics/fleet
 * Query params:
 *   - bikeId (optional): compute detailed metrics for a single bike
 *   - period: today | week | month | 30d | 3m | 6m | year | all | custom
 *   - startDate, endDate (YYYY-MM-DD when period=custom)
 */
export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'analytics-fleet-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;

    if (
      !hasAuthPermission(authContext!, 'VIEW_ANALYTICS') &&
      !hasAuthPermission(authContext!, 'VIEW_FLEET')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Requires VIEW_ANALYTICS or VIEW_FLEET permission.' },
        { status: 403 }
      );
    }

    const { businessId } = authContext!;
    const sp = req.nextUrl.searchParams;
    const bikeId = sp.get('bikeId')?.trim() || null;
    const period = sp.get('period')?.trim() || '30d';
    const startDate = sp.get('startDate')?.trim() || null;
    const endDate = sp.get('endDate')?.trim() || null;

    const report = await computeFleetAnalytics({
      businessId,
      bikeId,
      period,
      startDate,
      endDate,
    });

    return NextResponse.json({ success: true, ...report });
  } catch (error: any) {
    console.error('Fleet analytics GET error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to compute fleet analytics' },
      { status: 500 }
    );
  }
}
