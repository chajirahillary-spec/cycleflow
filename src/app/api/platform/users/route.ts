import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth, invalidateAuthCache } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'platform-users-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { errorResponse } = await verifyApiAuth(req, {
    allowPlatformAdminOnly: true,
    skipBusinessCheck: true,
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const snap = await adminDb.collection('users').limit(300).get();
  const users = snap.docs.map((d) => {
    const u = d.data();
    return {
      uid: d.id,
      email: u.email || '',
      displayName: u.displayName || '',
      phone: u.phone || '',
      isPlatformAdmin: Boolean(u.isPlatformAdmin),
      lastActiveBusinessId: u.lastActiveBusinessId || null,
      createdAt: (u.createdAt as { toDate?: () => Date } | undefined)?.toDate?.()?.toISOString?.() || null,
    };
  });

  return NextResponse.json({ success: true, users });
}

export async function PATCH(req: NextRequest) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'platform-users-patch' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    allowPlatformAdminOnly: true,
    skipBusinessCheck: true,
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { uid: actorUid, email: actorEmail } = authContext!;
  const body = await req.json().catch(() => null);
  const targetUid = String(body?.targetUid || '').trim();
  const isPlatformAdmin = Boolean(body?.isPlatformAdmin);

  if (!targetUid) {
    return NextResponse.json({ error: 'Missing targetUid' }, { status: 400 });
  }
  if (targetUid === actorUid && !isPlatformAdmin) {
    return NextResponse.json(
      { error: 'Forbidden: You cannot revoke your own Platform Super-Admin privileges.' },
      { status: 400 }
    );
  }

  const userRef = adminDb.collection('users').doc(targetUid);
  const adminRef = adminDb.collection('admins').doc(targetUid);
  const userSnap = await userRef.get();
  if (!userSnap.exists) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }
  const prevAdmin = Boolean(userSnap.data()?.isPlatformAdmin);

  await adminDb.runTransaction(async (t) => {
    t.update(userRef, {
      isPlatformAdmin,
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (!isPlatformAdmin) {
      t.delete(adminRef);
    } else {
      t.set(
        adminRef,
        {
          uid: targetUid,
          email: userSnap.data()?.email || '',
          active: true,
          grantedBy: actorEmail || actorUid,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
    const auditRef = adminDb!.collection('auditLogs').doc();
    t.set(auditRef, {
      id: auditRef.id,
      businessId: 'platform',
      action: isPlatformAdmin ? 'PLATFORM_ADMIN_GRANTED' : 'PLATFORM_ADMIN_REVOKED',
      performedByUid: actorUid,
      performedByEmail: actorEmail,
      entityId: targetUid,
      details: {
        targetEmail: userSnap.data()?.email || '',
        previousValue: prevAdmin,
        newValue: isPlatformAdmin,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  invalidateAuthCache(targetUid);
  return NextResponse.json({ success: true, targetUid, isPlatformAdmin });
}
