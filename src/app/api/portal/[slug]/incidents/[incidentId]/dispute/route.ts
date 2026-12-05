import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

/**
 * POST /api/portal/[slug]/incidents/[incidentId]/dispute
 * Allows a customer to dispute a damage assessment linked to their verified booking/phone.
 */
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ slug: string; incidentId: string }> }
) {
  try {
    const rl = rateLimit(req, { limit: 15, windowMs: 60_000, keyPrefix: 'portal-incident-dispute' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { slug, incidentId } = await ctx.params;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
    if (portalCheck.errorResponse || !portalCheck.business) {
      return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }
    const business = portalCheck.business;

    const body = await req.json().catch(() => null);
    const disputeNote = String(body?.disputeNote || '').trim();
    const customerPhone = String(body?.customerPhone || '').trim();

    if (!disputeNote || disputeNote.length < 5) {
      return NextResponse.json({ error: 'Please explain why you are disputing this incident.' }, { status: 400 });
    }
    if (!customerPhone) {
      return NextResponse.json({ error: 'Phone verification is required to submit a dispute.' }, { status: 400 });
    }

    const incRef = adminDb.collection('damageIncidents').doc(incidentId);
    const incSnap = await incRef.get();
    if (!incSnap.exists) {
      return NextResponse.json({ error: 'Incident not found' }, { status: 404 });
    }
    const inc = incSnap.data()!;
    if (inc.businessId !== business.id) {
      return NextResponse.json({ error: 'Incident not found' }, { status: 404 });
    }

    const keys = generatePhoneLookupKeys(customerPhone);
    const incPhoneKeys = inc.customerPhone ? generatePhoneLookupKeys(inc.customerPhone) : [];
    const phoneMatches = keys.some((k) => incPhoneKeys.includes(k));
    if (!phoneMatches) {
      return NextResponse.json({ error: 'Phone number does not match the booking on record.' }, { status: 403 });
    }

    if (inc.status === 'CLOSED' || inc.status === 'NOT_ATTRIBUTABLE') {
      return NextResponse.json({ error: `Cannot dispute an incident already marked ${inc.status}.` }, { status: 409 });
    }

    const batch = adminDb.batch();
    batch.update(incRef, {
      status: 'DISPUTED',
      disputeNote: disputeNote.slice(0, 800),
      disputedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const notifRef = adminDb.collection('notifications').doc();
    batch.set(notifRef, {
      id: notifRef.id,
      businessId: business.id,
      type: 'MAINTENANCE',
      priority: 'WARNING',
      message: `Customer ${inc.customerName || 'Rider'} disputed damage incident on bike ${inc.bikeCode} (${inc.bookingCode || inc.bookingId}).`,
      relatedBookingId: inc.bookingId || null,
      relatedBikeId: inc.bikeId || null,
      read: false,
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      businessId: business.id,
      action: 'DAMAGE_INCIDENT_DISPUTED',
      performedByUid: inc.customerId || 'portal_customer',
      performedByEmail: customerPhone,
      entityId: incidentId,
      details: { bikeCode: inc.bikeCode, bookingId: inc.bookingId, disputeNote: disputeNote.slice(0, 200) },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    if (inc.customerId) {
      const { recalculateCustomerReliability } = await import('@/lib/intelligence/reliabilityEngine');
      await recalculateCustomerReliability(business.id, inc.customerId).catch(() => {});
    }

    return NextResponse.json({ success: true, status: 'DISPUTED' });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to submit dispute' }, { status: 500 });
  }
}
