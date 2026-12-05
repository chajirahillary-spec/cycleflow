import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'inspections-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_FLEET',
    });
    if (errorResponse) return errorResponse;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { businessId } = authContext!;
    const bikeId = req.nextUrl.searchParams.get('bikeId')?.trim() || '';
    const bookingId = req.nextUrl.searchParams.get('bookingId')?.trim() || '';

    let q = adminDb
      .collection('bikeInspections')
      .where('businessId', '==', businessId)
      .orderBy('inspectedAt', 'desc')
      .limit(100);

    if (bikeId) {
      q = adminDb
        .collection('bikeInspections')
        .where('businessId', '==', businessId)
        .where('bikeId', '==', bikeId)
        .orderBy('inspectedAt', 'desc')
        .limit(50);
    }

    const snap = await q.get();
    const list = snap.docs
      .map((d) => ({
        id: d.id,
        ...d.data(),
        inspectedAt: d.data()?.inspectedAt?.toDate?.()?.toISOString?.() || null,
      }))
      .filter((it: any) => !bookingId || it.bookingId === bookingId);

    return NextResponse.json({ success: true, inspections: list });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to load inspections' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'inspections-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'RETURN_BOOKING',
    });
    if (errorResponse) return errorResponse;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { businessId, uid } = authContext!;
    const body = await req.json().catch(() => null);
    if (!body?.bikeId || !body?.phase) {
      return NextResponse.json({ error: 'bikeId and phase are required' }, { status: 400 });
    }

    const bikeRef = adminDb.collection('bikes').doc(String(body.bikeId));
    const bikeSnap = await bikeRef.get();
    if (!bikeSnap.exists) {
      return NextResponse.json({ error: 'Bike not found' }, { status: 404 });
    }
    const bike = bikeSnap.data()!;
    if (bike.businessId !== businessId && !authContext!.isPlatformAdmin) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const phase = ['PRE_CHECKOUT', 'POST_RETURN', 'PERIODIC'].includes(body.phase)
      ? body.phase
      : 'PERIODIC';
    const condition = String(body.condition || bike.condition || 'Good condition').trim();
    const checklist = {
      brakesOk: body.checklist?.brakesOk !== false,
      tiresOk: body.checklist?.tiresOk !== false,
      drivetrainOk: body.checklist?.drivetrainOk !== false,
      frameOk: body.checklist?.frameOk !== false,
      accessoriesComplete: body.checklist?.accessoriesComplete !== false,
    };
    const passed =
      body.passed !== undefined
        ? Boolean(body.passed)
        : Object.values(checklist).every(Boolean);

    const ref = adminDb.collection('bikeInspections').doc();
    const batch = adminDb.batch();
    batch.set(ref, {
      id: ref.id,
      businessId,
      bikeId: bikeSnap.id,
      bikeCode: bike.bikeCode || bikeSnap.id,
      bookingId: body.bookingId ? String(body.bookingId) : null,
      phase,
      condition,
      checklist,
      missingAccessories: Array.isArray(body.missingAccessories) ? body.missingAccessories : [],
      photoUrls: Array.isArray(body.photoUrls) ? body.photoUrls.slice(0, 8) : [],
      notes: body.notes ? String(body.notes).trim().slice(0, 500) : null,
      passed,
      inspectedByUid: uid,
      inspectedAt: body.inspectedAt ? Timestamp.fromDate(new Date(body.inspectedAt)) : FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    batch.update(bikeRef, {
      condition,
      lastInspectionAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (body.bookingId && phase === 'PRE_CHECKOUT') {
      const bookingRef = adminDb.collection('bookings').doc(String(body.bookingId));
      const bookingSnap = await bookingRef.get();
      if (!bookingSnap.exists || (bookingSnap.data()?.businessId !== businessId && !authContext!.isPlatformAdmin)) {
        return NextResponse.json({ error: 'Forbidden: Booking does not belong to this organization' }, { status: 403 });
      }
      batch.update(bookingRef, {
        preCheckoutCondition: condition,
        preCheckoutPhotoUrl: Array.isArray(body.photoUrls) && body.photoUrls[0] ? body.photoUrls[0] : null,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    await batch.commit();
    return NextResponse.json({ success: true, inspectionId: ref.id });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to save inspection' }, { status: 500 });
  }
}
