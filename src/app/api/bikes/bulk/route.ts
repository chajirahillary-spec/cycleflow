import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { BikeStatus } from '@/lib/types';

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_FLEET',
    });
    if (errorResponse) return errorResponse;

    const { businessId: callerBusinessId, isPlatformAdmin, uid, email } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const body = await req.json();
    const { action, bikeIds, reason } = body;

    if (
      action === 'DELETE' &&
      !isPlatformAdmin &&
      !(authContext!.effectivePermissions || []).includes('DELETE_BIKE')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Missing DELETE_BIKE permission for bulk deletion.' },
        { status: 403 }
      );
    }

    if (!Array.isArray(bikeIds) || bikeIds.length === 0) {
      return NextResponse.json({ error: 'Bad Request: bikeIds array is required and must not be empty.' }, { status: 400 });
    }

    if (bikeIds.length > 100) {
      return NextResponse.json({ error: 'Bad Request: Bulk action limit is 100 bikes per batch.' }, { status: 400 });
    }

    const validActions = ['MAINTENANCE', 'AVAILABLE', 'RETIRE', 'REACTIVATE', 'DELETE'];
    if (!validActions.includes(action)) {
      return NextResponse.json({ error: `Invalid bulk action: '${action}'. Valid actions are: ${validActions.join(', ')}` }, { status: 400 });
    }

    // 1. Fetch all requested bikes
    const bikeRefs = bikeIds.map((id: string) => adminDb!.collection('bikes').doc(id));
    const bikeSnaps = await adminDb.getAll(...bikeRefs);

    const missingBikes: string[] = [];
    const forbiddenBikes: string[] = [];
    const safetyViolations: string[] = [];
    const validBikes: Array<{ id: string; ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData }> = [];

    for (let i = 0; i < bikeSnaps.length; i++) {
      const snap = bikeSnaps[i];
      const bikeId = bikeIds[i];

      if (!snap.exists) {
        missingBikes.push(bikeId);
        continue;
      }

      const data = snap.data()!;
      const bikeBusinessId = data.businessId || callerBusinessId;

      if (!isPlatformAdmin && bikeBusinessId !== callerBusinessId) {
        forbiddenBikes.push(data.bikeCode || bikeId);
        continue;
      }

      const currentStatus: BikeStatus = data.status;
      const bikeCode = data.bikeCode || bikeId;

      // 2. Safety validation checks per action
      if (action === 'MAINTENANCE') {
        if (currentStatus === 'RENTED') {
          safetyViolations.push(`${bikeCode} is actively on rent`);
          continue;
        }
        if (currentStatus === 'RESERVED' || currentStatus === 'GROUP_RIDE_RESERVED') {
          safetyViolations.push(`${bikeCode} has an active reservation pass`);
          continue;
        }
      } else if (action === 'AVAILABLE') {
        if (currentStatus === 'RENTED') {
          safetyViolations.push(`${bikeCode} is currently on rent (must be returned first)`);
          continue;
        }
      } else if (action === 'RETIRE') {
        if (currentStatus === 'RENTED') {
          safetyViolations.push(`${bikeCode} is actively on rent`);
          continue;
        }
        if (currentStatus === 'RESERVED' || currentStatus === 'GROUP_RIDE_RESERVED') {
          safetyViolations.push(`${bikeCode} has an active reservation pass`);
          continue;
        }
      } else if (action === 'REACTIVATE') {
        if (currentStatus !== 'RETIRED') {
          safetyViolations.push(`${bikeCode} is not retired (current status: ${currentStatus})`);
          continue;
        }
      } else if (action === 'DELETE') {
        if (currentStatus === 'RENTED') {
          safetyViolations.push(`${bikeCode} is actively on rent`);
          continue;
        }
        if (currentStatus === 'RESERVED' || currentStatus === 'GROUP_RIDE_RESERVED') {
          safetyViolations.push(`${bikeCode} has an active reservation pass`);
          continue;
        }
      }

      validBikes.push({ id: bikeId, ref: snap.ref, data });
    }

    if (forbiddenBikes.length > 0) {
      return NextResponse.json({
        error: `Forbidden: You do not have permission to modify bicycles belonging to another organization (${forbiddenBikes.join(', ')}).`,
      }, { status: 403 });
    }

    if (validBikes.length === 0) {
      return NextResponse.json({
        error: `Cannot complete bulk action. Safety rules prevented all selected bikes: ${safetyViolations.join('; ')}`,
        safetyViolations,
      }, { status: 400 });
    }

    // 3. Execute atomic batch write
    const batch = adminDb.batch();

    validBikes.forEach(({ ref, data }) => {
      if (action === 'DELETE') {
        batch.delete(ref);
      } else {
        let newStatus: BikeStatus = 'AVAILABLE';
        if (action === 'MAINTENANCE') newStatus = 'MAINTENANCE';
        else if (action === 'AVAILABLE' || action === 'REACTIVATE') newStatus = 'AVAILABLE';
        else if (action === 'RETIRE') newStatus = 'RETIRED';

        batch.update(ref, {
          status: newStatus,
          updatedAt: FieldValue.serverTimestamp(),
          lastStatusChangeBy: uid,
          ...(reason ? { lastStatusChangeReason: reason } : {}),
        });
      }
    });

    // 4. Immutable Audit Log
    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      businessId: callerBusinessId,
      action: `BULK_FLEET_${action}`,
      performedByUid: uid,
      performedByEmail: email || 'operator@cycleflow.com',
      entityCount: validBikes.length,
      bikeCodes: validBikes.map(b => b.data.bikeCode || b.id),
      details: {
        action,
        reason: reason || 'Bulk action from fleet manager',
        totalRequested: bikeIds.length,
        totalUpdated: validBikes.length,
        skippedViolations: safetyViolations,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    return NextResponse.json({
      success: true,
      message: `Bulk action '${action}' applied to ${validBikes.length} bike(s).`,
      updatedCount: validBikes.length,
      skippedCount: safetyViolations.length,
      safetyViolations: safetyViolations.length > 0 ? safetyViolations : undefined,
    });
  } catch (err: unknown) {
    console.error('Bulk fleet update error:', err);
    return NextResponse.json({
      error: err instanceof Error ? err.message : 'Failed to execute bulk action on fleet.',
    }, { status: 500 });
  }
}
