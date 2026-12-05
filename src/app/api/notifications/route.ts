import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export async function PATCH(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'notifications-patch' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_NOTIFICATIONS',
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, isPlatformAdmin } = authContext!;
    const body = await req.json().catch(() => ({}));

    if (body?.markAllRead) {
      const snap = await adminDb
        .collection('notifications')
        .where('businessId', '==', businessId)
        .where('read', '==', false)
        .limit(300)
        .get();
      if (!snap.empty) {
        const batch = adminDb.batch();
        snap.docs.forEach((d) => batch.update(d.ref, { read: true, readAt: FieldValue.serverTimestamp() }));
        await batch.commit();
      }
      return NextResponse.json({ success: true, updated: snap.size });
    }

    const id = String(body?.id || '').trim();
    if (!id) {
      return NextResponse.json({ error: 'Notification id is required' }, { status: 400 });
    }

    const docRef = adminDb.collection('notifications').doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
    }
    const data = snap.data()!;
    if (!isPlatformAdmin && data.businessId !== businessId) {
      return NextResponse.json({ error: 'Forbidden: Cross-organization notification access denied.' }, { status: 403 });
    }

    await docRef.update({ read: true, readAt: FieldValue.serverTimestamp() });
    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    console.error('Notifications PATCH error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update notification' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'notifications-del' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_NOTIFICATIONS',
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { businessId, isPlatformAdmin } = authContext!;
    const id = req.nextUrl.searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Notification id is required' }, { status: 400 });
    }

    const docRef = adminDb.collection('notifications').doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Notification not found' }, { status: 404 });
    }
    const data = snap.data()!;
    if (!isPlatformAdmin && data.businessId !== businessId) {
      return NextResponse.json({ error: 'Forbidden: Cross-organization notification deletion denied.' }, { status: 403 });
    }

    await docRef.delete();
    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    console.error('Notifications DELETE error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete notification' },
      { status: 500 }
    );
  }
}
