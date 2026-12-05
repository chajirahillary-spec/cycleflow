import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import {
  getOrComputeCustomerReliability,
  recalculateCustomerReliability,
  setCustomerReliabilityOverride,
} from '@/lib/intelligence/reliabilityEngine';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'customer-rel-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { id: customerId } = await ctx.params;
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_CUSTOMER_RELIABILITY',
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { businessId } = authContext!;
    const [profile, incidentsSnap, allocSnap] = await Promise.all([
      getOrComputeCustomerReliability(businessId, customerId),
      adminDb
        .collection('damageIncidents')
        .where('businessId', '==', businessId)
        .where('customerId', '==', customerId)
        .orderBy('occurredAt', 'desc')
        .limit(30)
        .get(),
      adminDb
        .collection('bikeAllocationHistory')
        .where('businessId', '==', businessId)
        .where('customerId', '==', customerId)
        .orderBy('createdAt', 'desc')
        .limit(20)
        .get(),
    ]);

    return NextResponse.json({
      success: true,
      profile,
      incidents: incidentsSnap.docs.map((d) => ({
        ...d.data(),
        id: d.id,
        occurredAt: d.data()?.occurredAt?.toDate?.()?.toISOString?.() || null,
        createdAt: d.data()?.createdAt?.toDate?.()?.toISOString?.() || null,
      })),
      allocationHistory: allocSnap.docs.map((d) => ({
        ...d.data(),
        id: d.id,
        createdAt: d.data()?.createdAt?.toDate?.()?.toISOString?.() || null,
      })),
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to load customer reliability profile' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'customer-rel-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { id: customerId } = await ctx.params;
    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'recalculate');

    if (action === 'override-tier') {
      if (
        !hasAuthPermission(authContext!, 'OVERRIDE_RELIABILITY_TIER') &&
        !hasAuthPermission(authContext!, 'OVERRIDE_ALLOCATION_RESTRICTION') &&
        !hasAuthPermission(authContext!, 'MANAGE_DAMAGE_INCIDENTS')
      ) {
        return NextResponse.json(
          { error: 'Forbidden: Only authorized managers/owners can override reliability tier.' },
          { status: 403 }
        );
      }
      const tier = body.tier || null;
      const reason = String(body.reason || '').trim();
      if (tier && reason.length < 5) {
        return NextResponse.json(
          { error: 'Provide a clear reason (at least 5 characters) for the manual override.' },
          { status: 400 }
        );
      }

      const profile = await setCustomerReliabilityOverride({
        businessId: authContext!.businessId,
        customerId,
        tier,
        reason,
        expiresAt: body.expiresAt || null,
        byUid: authContext!.uid,
        byEmail: authContext!.email,
      });
      return NextResponse.json({ success: true, profile });
    }

    const profile = await recalculateCustomerReliability(authContext!.businessId, customerId);
    return NextResponse.json({ success: true, profile });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to update reliability profile' },
      { status: 500 }
    );
  }
}
