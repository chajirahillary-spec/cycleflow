import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { resolvePortalBusiness } from '@/lib/mpesa/business';
import { getOrgDateString } from '@/lib/orgTime';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/portal/[slug]/demand
 * Logs real customer demand signals when a customer requests or checks an unavailable bike.
 */
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string }> }
) {
  try {
    const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'portal-demand-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { slug } = await ctx.params;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const business = await resolvePortalBusiness(slug);
    if (!business) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const body = await req.json().catch(() => null);
    const bikeId = String(body?.bikeId || '').trim();
    if (!bikeId) return NextResponse.json({ error: 'bikeId is required' }, { status: 400 });

    const [bikeSnap, bizSnap] = await Promise.all([
      adminDb.collection('bikes').doc(bikeId).get(),
      adminDb.collection('businesses').doc(business.id).get(),
    ]);
    if (!bikeSnap.exists || bikeSnap.data()?.businessId !== business.id) {
      return NextResponse.json({ error: 'Bike not found' }, { status: 404 });
    }
    const bike = bikeSnap.data()!;
    const timezone = bizSnap.data()?.timezone;

    const ref = adminDb.collection('bikeDemandEvents').doc();
    await ref.set({
      id: ref.id,
      businessId: business.id,
      bikeId,
      bikeCode: bike.bikeCode || bikeId,
      eventType: body?.eventType === 'WAITLIST_INTEREST' ? 'WAITLIST_INTEREST' : 'PORTAL_UNAVAILABLE_VIEW',
      customerId: body?.customerId ? String(body.customerId) : null,
      source: 'portal',
      dateStr: getOrgDateString(new Date(), timezone),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, eventId: ref.id });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to record demand signal' }, { status: 500 });
  }
}
