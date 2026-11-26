import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

const ALLOWED_ACTIONS = new Set([
  'FARE_OVERRIDE',
  'SHIFT_CLOSEOUT',
  'STATUS_OVERRIDE',
  'CUSTOMER_DELETE',
  'CUSTOMER_ARCHIVE',
  'BIKE_DELETE',
  'PLAN_CHANGE',
  'POS_SALE',
  'EXPENSE_CREATE',
  'INVENTORY_RESTOCK',
  'GROUP_CHECKOUT_EVENT',
]);

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'audit-log-post' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const body = await req.json().catch(() => null);
    if (!body || !body.action || !body.entityId) {
      return NextResponse.json({ error: 'Missing required audit fields (action, entityId)' }, { status: 400 });
    }

    const { businessId: callerBusinessId, uid, email, isPlatformAdmin } = authContext!;
    const targetBusinessId =
      isPlatformAdmin && typeof body.businessId === 'string' && body.businessId.trim()
        ? body.businessId.trim()
        : callerBusinessId;

    const action = String(body.action).trim().toUpperCase();
    if (!ALLOWED_ACTIONS.has(action)) {
      return NextResponse.json({ error: `Invalid audit action '${action}'` }, { status: 400 });
    }

    const ref = adminDb.collection('auditLogs').doc();
    await ref.set({
      id: ref.id,
      businessId: targetBusinessId,
      action,
      performedByUid: uid,
      performedByEmail: email || 'staff@cycleflow.com',
      entityId: String(body.entityId),
      details: body.details && typeof body.details === 'object' ? body.details : {},
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : '',
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id: ref.id });
  } catch (err: any) {
    console.error('Audit log POST error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to record audit log' }, { status: 500 });
  }
}
