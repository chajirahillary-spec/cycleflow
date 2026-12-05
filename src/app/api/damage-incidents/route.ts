import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { createDamageIncidentRecord } from '@/lib/intelligence/damageIncidents';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'damage-incidents-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_MAINTENANCE',
    });
    if (errorResponse) return errorResponse;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { businessId } = authContext!;
    const sp = req.nextUrl.searchParams;
    const statusFilter = sp.get('status')?.trim().toUpperCase() || '';
    const customerIdFilter = sp.get('customerId')?.trim() || '';
    const bikeIdFilter = sp.get('bikeId')?.trim() || '';

    let q = adminDb
      .collection('damageIncidents')
      .where('businessId', '==', businessId)
      .orderBy('occurredAt', 'desc')
      .limit(150);

    if (customerIdFilter) {
      q = adminDb
        .collection('damageIncidents')
        .where('businessId', '==', businessId)
        .where('customerId', '==', customerIdFilter)
        .orderBy('occurredAt', 'desc')
        .limit(100);
    } else if (bikeIdFilter) {
      q = adminDb
        .collection('damageIncidents')
        .where('businessId', '==', businessId)
        .where('bikeId', '==', bikeIdFilter)
        .orderBy('occurredAt', 'desc')
        .limit(100);
    }

    const snap = await q.get();
    const incidents = snap.docs
      .map((d) => {
        const data = d.data();
        return {
          ...data,
          id: d.id,
          occurredAt: data.occurredAt?.toDate?.()?.toISOString?.() || null,
          createdAt: data.createdAt?.toDate?.()?.toISOString?.() || null,
          reviewedAt: data.reviewedAt?.toDate?.()?.toISOString?.() || null,
          disputedAt: data.disputedAt?.toDate?.()?.toISOString?.() || null,
        };
      })
      .filter((it: any) => !statusFilter || statusFilter === 'ALL' || it.status === statusFilter);

    return NextResponse.json({ success: true, incidents });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to load damage incidents' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'damage-incidents-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'RETURN_BOOKING',
    });
    if (errorResponse) return errorResponse;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { businessId, uid, email, isPlatformAdmin } = authContext!;
    const body = await req.json().catch(() => null);
    if (!body?.bookingId || !body?.description) {
      return NextResponse.json({ error: 'bookingId and description are required' }, { status: 400 });
    }

    const bSnap = await adminDb.collection('bookings').doc(String(body.bookingId)).get();
    if (!bSnap.exists) {
      return NextResponse.json({ error: 'Linked booking not found' }, { status: 404 });
    }
    const booking = bSnap.data()!;
    if (!isPlatformAdmin && booking.businessId !== businessId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const incidentId = await createDamageIncidentRecord({
      businessId: booking.businessId || businessId,
      bikeId: booking.bikeId,
      bikeCode: booking.bikeCode || '',
      bikeName: booking.bikeName || null,
      bookingId: bSnap.id,
      bookingCode: booking.bookingCode || null,
      customerId: booking.customerId || null,
      customerName: booking.customerName || null,
      customerPhone: booking.customerPhone || null,
      inspectionId: body.inspectionId || null,
      maintenanceId: body.maintenanceId || null,
      category: body.category || 'Other',
      severity: body.severity || 'MINOR_ACCIDENTAL',
      preCheckoutCondition: booking.preCheckoutCondition || body.preCheckoutCondition || null,
      conditionAtReturn: body.conditionAtReturn || booking.returnCondition || 'Damaged',
      description: String(body.description),
      evidencePhotoUrls: Array.isArray(body.evidencePhotoUrls) ? body.evidencePhotoUrls : [],
      preExistingSuspected: Boolean(body.preExistingSuspected),
      customerRelatedSuspected: Boolean(body.customerRelatedSuspected),
      assessedRepairCost: Number(body.assessedRepairCost) || 0,
      reportedByUid: uid,
      reportedByName: email || null,
      occurredAt: booking.actualReturnAt?.toDate?.() || new Date(),
    });

    return NextResponse.json({ success: true, incidentId });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to create damage incident' }, { status: 500 });
  }
}
