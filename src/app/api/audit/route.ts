import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import type { Permission } from '@/lib/permissions';

const ACTION_REQUIRED_PERMISSION: Partial<Record<string, Permission>> = {
  FARE_OVERRIDE: 'OVERRIDE_FARE',
  SHIFT_CLOSEOUT: 'SHIFT_RECONCILIATION',
  STATUS_OVERRIDE: 'MANAGE_BOOKINGS',
  CUSTOMER_DELETE: 'DELETE_CUSTOMER',
  CUSTOMER_ARCHIVE: 'MANAGE_CUSTOMERS',
  BIKE_DELETE: 'DELETE_BIKE',
  PLAN_CHANGE: 'MANAGE_SUBSCRIPTION',
  POS_SALE: 'MANAGE_POS',
  EXPENSE_CREATE: 'MANAGE_EXPENSES',
  INVENTORY_RESTOCK: 'MANAGE_INVENTORY',
  GROUP_CHECKOUT_EVENT: 'GROUP_CHECKOUT_VIEW',
  TIME_ADJUSTMENT: 'UPDATE_BOOKING',
  RETURN_EXTENSION: 'UPDATE_BOOKING',
  GROUP_PAYMENT_RECORD: 'RECORD_PAYMENT',
  FLEET_ANALYTICS_BACKFILL: 'MANAGE_BOOKINGS',
  DAMAGE_INCIDENT_CREATED: 'RETURN_BOOKING',
  DAMAGE_INCIDENT_REVIEWED: 'MANAGE_DAMAGE_INCIDENTS',
  DAMAGE_INCIDENT_DISPUTED: 'MANAGE_CUSTOMERS',
  RELIABILITY_OVERRIDE: 'OVERRIDE_RELIABILITY_TIER',
  ALLOCATION_OVERRIDE: 'OVERRIDE_ALLOCATION_RESTRICTION',
  BIKE_CLASSIFICATION_UPDATED: 'MANAGE_BIKE_CLASSIFICATIONS',
  INTELLIGENCE_POLICY_UPDATED: 'MANAGE_BIKE_CLASSIFICATIONS',
  INTELLIGENCE_BACKFILL: 'MANAGE_BIKE_CLASSIFICATIONS',
  WALLET_SETTINGS_UPDATED: 'MANAGE_WALLET_SETTINGS',
  WALLET_STATUS_CHANGED: 'MANAGE_WALLET_STATUS',
  WALLET_ADJUSTMENT_REQUESTED: 'REQUEST_WALLET_ADJUSTMENT',
  WALLET_ADJUSTMENT_DECIDED: 'APPROVE_WALLET_ADJUSTMENT',
  WALLET_EXCEPTION_RESOLVED: 'RESOLVE_WALLET_EXCEPTIONS',
  WALLET_RECOVERY_ACTION: 'MANAGE_PLATFORM',
};

const ALLOWED_ACTIONS = new Set(Object.keys(ACTION_REQUIRED_PERMISSION));

export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'audit-log-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const scope = req.nextUrl.searchParams.get('scope') || '';
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredAnyPermissions:
        scope === 'rbac' ? ['MANAGE_ACCESS_CONTROL', 'VIEW_AUDIT_LOGS'] : ['VIEW_AUDIT_LOGS'],
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { businessId, isPlatformAdmin } = authContext!;
    const requestedBiz =
      isPlatformAdmin && req.nextUrl.searchParams.get('businessId')?.trim()
        ? req.nextUrl.searchParams.get('businessId')!.trim()
        : businessId;

    const rbacActionsList = [
      'STAFF_ADDED',
      'STAFF_PERMISSIONS_UPDATED',
      'STAFF_STATUS_UPDATED',
      'STAFF_REMOVED',
      'ROLE_TEMPLATE_UPDATED',
      'STAFF_INVITE_CREATED',
      'STAFF_INVITE_ACCEPTED',
      'STAFF_INVITE_REVOKED',
    ];

    let queryRef: FirebaseFirestore.Query = adminDb
      .collection('auditLogs')
      .where('businessId', '==', requestedBiz);
    if (scope === 'rbac') {
      queryRef = queryRef.where('action', 'in', rbacActionsList);
    }

    const snap = await queryRef
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get()
      .catch(() => queryRef.limit(100).get());

    let logs = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        createdAt: (data.createdAt as { toDate?: () => Date } | undefined)?.toDate?.()?.toISOString?.() || null,
      };
    });

    if (scope === 'rbac') {
      logs.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    }

    return NextResponse.json({ success: true, logs });
  } catch (err: unknown) {
    console.error('Audit log GET error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch audit logs' },
      { status: 500 }
    );
  }
}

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

    const { businessId: callerBusinessId, uid, email, isPlatformAdmin, effectivePermissions = [] } = authContext!;
    const targetBusinessId =
      isPlatformAdmin && typeof body.businessId === 'string' && body.businessId.trim()
        ? body.businessId.trim()
        : callerBusinessId;

    const action = String(body.action).trim().toUpperCase();
    if (!ALLOWED_ACTIONS.has(action)) {
      return NextResponse.json({ error: `Invalid audit action '${action}'` }, { status: 400 });
    }
    const reqPerm = ACTION_REQUIRED_PERMISSION[action];
    if (reqPerm && !isPlatformAdmin && !effectivePermissions.includes(reqPerm)) {
      return NextResponse.json(
        { error: `Forbidden: Missing permission '${reqPerm}' for audit action '${action}'.` },
        { status: 403 }
      );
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
