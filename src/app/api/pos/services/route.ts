import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'pos-services-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    if (
      !hasAuthPermission(authContext!, 'MANAGE_POS') &&
      !hasAuthPermission(authContext!, 'MANAGE_PRICING')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Requires MANAGE_POS or MANAGE_PRICING permission.' },
        { status: 403 }
      );
    }

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, uid, email } = authContext!;
    const body = await req.json();

    const name = String(body?.name || '').trim();
    if (!name) {
      return NextResponse.json({ error: 'Service name is required.' }, { status: 400 });
    }
    const price = Math.max(0, parseFloat(String(body?.price ?? 0)) || 0);
    const description = typeof body?.description === 'string' ? body.description.trim() : '';

    const col = adminDb.collection('businesses').doc(businessId).collection('repair_services');
    const id = body?.id ? String(body.id).trim() : '';

    if (id) {
      const ref = col.doc(id);
      const snap = await ref.get();
      if (!snap.exists) {
        return NextResponse.json({ error: 'Repair service not found.' }, { status: 404 });
      }
      await ref.update({
        name,
        price,
        description,
        updatedAt: FieldValue.serverTimestamp(),
      });
      await adminDb.collection('auditLogs').add({
        businessId,
        action: 'POS_SERVICE_UPDATED',
        performedByUid: uid,
        performedByEmail: email || 'staff',
        entityId: id,
        details: { name, price },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ success: true, id, updated: true });
    }

    const ref = col.doc();
    await ref.set({
      id: ref.id,
      businessId,
      name,
      price,
      category: 'repair',
      description,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await adminDb.collection('auditLogs').add({
      businessId,
      action: 'POS_SERVICE_CREATED',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: ref.id,
      details: { name, price },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id: ref.id, created: true });
  } catch (err: unknown) {
    console.error('POS services POST error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save repair service' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'pos-services-del' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    if (
      !hasAuthPermission(authContext!, 'MANAGE_POS') &&
      !hasAuthPermission(authContext!, 'MANAGE_PRICING')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Requires MANAGE_POS or MANAGE_PRICING permission.' },
        { status: 403 }
      );
    }

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, uid, email } = authContext!;
    const id = req.nextUrl.searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Service id is required.' }, { status: 400 });
    }

    const ref = adminDb.collection('businesses').doc(businessId).collection('repair_services').doc(id);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Repair service not found.' }, { status: 404 });
    }

    await ref.delete();
    await adminDb.collection('auditLogs').add({
      businessId,
      action: 'POS_SERVICE_DELETED',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: id,
      details: { name: snap.data()?.name || id },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    console.error('POS services DELETE error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete repair service' },
      { status: 500 }
    );
  }
}
