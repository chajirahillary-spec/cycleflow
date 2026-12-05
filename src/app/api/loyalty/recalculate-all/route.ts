import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { recalculatePlatformLoyaltyPoints } from '@/lib/loyaltyRecalculation';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export async function POST(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 5, windowMs: 60000, keyPrefix: 'loyalty-recalc' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_LOYALTY_POINTS',
    });
    if (errorResponse) return errorResponse;

    const { businessId, isPlatformAdmin, email, role } = authContext!;
    const body = await req.json().catch(() => ({}));

    const dryRun = Boolean(body.dryRun);
    const targetCustomerId = body.customerId || null;
    const targetPhone = body.phone || null;
    const requestAll = Boolean(body.allBusinesses || body.allTimePlatform);

    // Only platform admin can run platform-wide across all businesses
    let effectiveBusinessId = businessId;
    if (requestAll) {
      if (!isPlatformAdmin) {
        return NextResponse.json(
          { error: 'Platform admin privileges required to recalculate across all organizations' },
          { status: 403 }
        );
      }
      effectiveBusinessId = 'ALL';
    }

    // Organization-wide bulk recalculation requires owner role or platform admin
    if (!targetCustomerId && !targetPhone && role !== 'owner' && !isPlatformAdmin) {
      return NextResponse.json(
        { error: 'Owner privileges required to trigger bulk organization loyalty recalculation' },
        { status: 403 }
      );
    }

    if (!effectiveBusinessId) {
      return NextResponse.json(
        { error: 'Organization identifier missing' },
        { status: 400 }
      );
    }

    const summary = await recalculatePlatformLoyaltyPoints({
      businessId: effectiveBusinessId,
      isPlatformAdmin,
      targetCustomerId,
      targetPhone,
      dryRun,
      adminEmail: email || 'admin',
    });

    return NextResponse.json(summary);
  } catch (error: any) {
    console.error('Loyalty recalculate-all error:', error);
    return NextResponse.json(
      { error: error.message || 'Loyalty points recalculation failed' },
      { status: 500 }
    );
  }
}
