import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import {
  ALLOWED_ATTRIBUTIONS,
  ALLOWED_DAMAGE_SEVERITIES,
  ALLOWED_INCIDENT_STATUSES,
} from '@/lib/intelligence/damageIncidents';

export const dynamic = 'force-dynamic';

/**
 * PATCH /api/damage-incidents/[id]
 * Authorized manager/owner review endpoint: moves incidents through investigation,
 * confirmation, dismissal (`NOT_ATTRIBUTABLE`), settlement (`RESOLVED`), or closure (`CLOSED`),
 * and automatically recalculates the linked customer's reliability profile.
 */
export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  try {
    const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'damage-incident-patch' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { id: incidentId } = await ctx.params;
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_DAMAGE_INCIDENTS',
    });
    if (errorResponse) return errorResponse;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { businessId, uid, email, isPlatformAdmin } = authContext!;
    const body = await req.json().catch(() => null);
    if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

    const incRef = adminDb.collection('damageIncidents').doc(incidentId);
    const incSnap = await incRef.get();
    if (!incSnap.exists) {
      return NextResponse.json({ error: 'Damage incident not found' }, { status: 404 });
    }
    const existing = incSnap.data()!;
    const targetBizId = existing.businessId || businessId;
    if (!isPlatformAdmin && targetBizId !== businessId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const nextStatus = body.status && ALLOWED_INCIDENT_STATUSES.includes(body.status)
      ? body.status
      : existing.status;
    const nextAttribution = body.attribution && ALLOWED_ATTRIBUTIONS.includes(body.attribution)
      ? body.attribution
      : existing.attribution;
    const nextSeverity = body.severity && ALLOWED_DAMAGE_SEVERITIES.includes(body.severity)
      ? body.severity
      : existing.severity;

    if (nextStatus === 'CONFIRMED' && nextAttribution === 'PENDING') {
      return NextResponse.json(
        { error: 'Specify attribution (Customer Attributable vs Normal Wear/Pre-Existing/Mechanical) before confirming.' },
        { status: 400 }
      );
    }

    const assessedRepairCost =
      body.assessedRepairCost !== undefined
        ? Math.max(0, Number(body.assessedRepairCost) || 0)
        : Number(existing.assessedRepairCost) || 0;
    const settledAmount =
      body.settledAmount !== undefined
        ? Math.max(0, Number(body.settledAmount) || 0)
        : Number(existing.settledAmount) || 0;

    const batch = adminDb.batch();
    batch.update(incRef, {
      status: nextStatus,
      attribution:
        nextStatus === 'NOT_ATTRIBUTABLE' && nextAttribution === 'PENDING'
          ? 'NORMAL_WEAR'
          : nextAttribution,
      severity: nextAttribution === 'CUSTOMER_ATTRIBUTABLE' ? nextSeverity : 'NON_CUSTOMER',
      assessedRepairCost,
      settledAmount,
      resolutionNote:
        body.resolutionNote !== undefined
          ? String(body.resolutionNote || '').trim().slice(0, 600)
          : existing.resolutionNote || null,
      reviewedByUid: uid,
      reviewedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      businessId: targetBizId,
      action: 'DAMAGE_INCIDENT_REVIEWED',
      performedByUid: uid,
      performedByEmail: email || 'manager@cycleflow.com',
      entityId: incidentId,
      details: {
        previousStatus: existing.status,
        nextStatus,
        nextAttribution,
        nextSeverity,
        assessedRepairCost,
        settledAmount,
        customerId: existing.customerId || null,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    // Recalculate linked customer's reliability profile immediately
    let updatedProfile = null;
    if (existing.customerId) {
      const { recalculateCustomerReliability } = await import('@/lib/intelligence/reliabilityEngine');
      updatedProfile = await recalculateCustomerReliability(targetBizId, existing.customerId).catch(() => null);
    }

    return NextResponse.json({
      success: true,
      incidentId,
      status: nextStatus,
      reliabilityProfile: updatedProfile,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to update damage incident' }, { status: 500 });
  }
}
