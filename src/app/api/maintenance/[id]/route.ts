import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { getKenyaDateString } from '@/lib/kenyaTime';

type RouteContext<T> = { params: Promise<{ id: string }> };

export async function PATCH(
  req: NextRequest,
  ctx: RouteContext<'/api/maintenance/[id]'>
) {
  try {
    const { id: maintenanceId } = await ctx.params;

    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    const { businessId: callerBusinessId, isPlatformAdmin } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const body = await req.json();
    const { action, ...args } = body;

    if (!action) {
      return NextResponse.json({ error: 'Bad Request: Missing action' }, { status: 400 });
    }

    const maintRef = adminDb.collection('maintenance').doc(maintenanceId);
    const bikesCollection = adminDb.collection('bikes');
    const notificationsCollection = adminDb.collection('notifications');

    // ── start-work ────────────────────────────────────────────────────────────
    if (action === 'start-work') {
      if (!hasAuthPermission(authContext!, 'MANAGE_MAINTENANCE')) {
        return NextResponse.json({ error: 'Forbidden: Requires MANAGE_MAINTENANCE permission.' }, { status: 403 });
      }
      await adminDb.runTransaction(async (transaction) => {
        const maintSnap = await transaction.get(maintRef);
        if (!maintSnap.exists) throw new Error('Maintenance record not found.');

        const maint = maintSnap.data()!;
        const recordBusinessId = maint.businessId || callerBusinessId;

        if (!isPlatformAdmin && recordBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify maintenance records for another organization.');
        }

        if (maint.status !== 'OPEN') {
          throw new Error(`Invalid Transition: Work is already ${maint.status}.`);
        }

        transaction.update(maintRef, {
          status: 'IN_PROGRESS',
          dateStarted: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return NextResponse.json({ success: true });
    }

    // ── complete-work ─────────────────────────────────────────────────────────
    if (action === 'complete-work') {
      if (
        !hasAuthPermission(authContext!, 'CLOSE_MAINTENANCE') &&
        !hasAuthPermission(authContext!, 'MANAGE_MAINTENANCE')
      ) {
        return NextResponse.json(
          { error: 'Forbidden: Requires CLOSE_MAINTENANCE or MANAGE_MAINTENANCE permission.' },
          { status: 403 }
        );
      }
      const { partsUsed, partsConsumed, laborCost, partsCost, isOutsideRepair, outsideVendor, notes } = args;
      const estimatedExpense = (Number(laborCost) || 0) + (Array.isArray(partsConsumed) ? 0 : (Number(partsCost) || 0));
      if (
        Boolean(isOutsideRepair) &&
        estimatedExpense > 0 &&
        !hasAuthPermission(authContext!, 'APPROVE_MAINTENANCE_EXPENSE') &&
        !hasAuthPermission(authContext!, 'MANAGE_MAINTENANCE') &&
        !hasAuthPermission(authContext!, 'MANAGE_EXPENSES')
      ) {
        return NextResponse.json(
          { error: 'Forbidden: Requires APPROVE_MAINTENANCE_EXPENSE, MANAGE_MAINTENANCE, or MANAGE_EXPENSES to record external repair expenses.' },
          { status: 403 }
        );
      }

      await adminDb.runTransaction(async (transaction) => {
        const maintSnap = await transaction.get(maintRef);
        if (!maintSnap.exists) throw new Error('Maintenance record not found.');

        const maint = maintSnap.data()!;
        const recordBusinessId = maint.businessId || callerBusinessId;

        if (!isPlatformAdmin && recordBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify maintenance records for another organization.');
        }

        if (maint.status === 'COMPLETED') {
          throw new Error('Maintenance record is already marked as completed.');
        }

        const bikeRef = bikesCollection.doc(maint.bikeId);
        const bikeSnap = await transaction.get(bikeRef);
        if (!bikeSnap.exists) throw new Error('Associated bike not found.');

        const labor = Number(laborCost) || 0;

        // Structured parts consumed (inventory-linked, at acquisition cost)
        const structuredParts: Array<{ itemId: string; name: string; quantity: number; unitCost: number; totalCost: number }> =
          Array.isArray(partsConsumed) ? partsConsumed : [];
        
        // Calculate parts cost: prefer structured parts total, fallback to manual partsCost entry
        const structuredPartsCost = structuredParts.reduce((sum: number, p: any) => sum + (Number(p.totalCost) || 0), 0);
        const parts = structuredParts.length > 0 ? structuredPartsCost : (Number(partsCost) || 0);
        const total = labor + parts;

        // Legacy text array for display (kept for backward compat)
        const partsArray = Array.isArray(partsUsed)
          ? partsUsed
          : typeof partsUsed === 'string'
            ? partsUsed.split(',').map((p: string) => p.trim()).filter(Boolean)
            : structuredParts.map((p: any) => `${p.name} x${p.quantity}`);

        // Deduct each structured part from inventory at cost (zero-profit internal consumption)
        for (const part of structuredParts) {
          if (part.itemId && part.quantity > 0) {
            const invRef = adminDb!
              .collection('businesses')
              .doc(recordBusinessId)
              .collection('inventory')
              .doc(part.itemId);
            transaction.update(invRef, {
              remainingStock: FieldValue.increment(-part.quantity),
              stockOutTotal: FieldValue.increment(part.quantity),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }

        transaction.update(maintRef, {
          status: 'COMPLETED',
          dateCompleted: FieldValue.serverTimestamp(),
          resolvedAt: FieldValue.serverTimestamp(),
          partsUsed: partsArray,
          partsConsumed: structuredParts,
          laborCost: labor,
          partsCost: parts,
          totalCost: total,
          cost: total,
          isOutsideRepair: Boolean(isOutsideRepair),
          outsideVendor: outsideVendor ? String(outsideVendor).trim() : null,
          notes: notes || '',
          updatedAt: FieldValue.serverTimestamp(),
        });

        transaction.update(bikeRef, {
          status: 'AVAILABLE',
          condition: 'Excellent',
          updatedAt: FieldValue.serverTimestamp(),
        });

        const alertRef = notificationsCollection.doc();
        const partsLabel = structuredParts.length > 0
          ? ` Parts used: ${structuredParts.map((p: any) => `${p.name} x${p.quantity}`).join(', ')}.`
          : partsArray.length > 0 ? ` Parts: ${partsArray.join(', ')}.` : '';
        transaction.set(alertRef, {
          id: alertRef.id,
          businessId: recordBusinessId,
          type: 'MAINTENANCE',
          priority: 'SUCCESS',
          message: `Maintenance completed for ${maint.bikeCode}. Cost: KES ${total.toLocaleString()}.${partsLabel} Bike returned to AVAILABLE status.`,
          timestamp: FieldValue.serverTimestamp(),
          read: false,
          relatedBookingId: null,
          relatedBikeId: maint.bikeId,
          createdAt: FieldValue.serverTimestamp(),
        });

        // An expense is ONLY made when an admin repairs bikes outside of the shop
        if (isOutsideRepair && total > 0) {
          const expenseRef = adminDb!.collection('businesses').doc(recordBusinessId).collection('expenses').doc();
          const codeSuffix = Math.floor(1000 + Math.random() * 9000);
          const todayStr = getKenyaDateString();
          const vendorLabel = outsideVendor ? ` [Vendor: ${outsideVendor}]` : '';
          transaction.set(expenseRef, {
            id: expenseRef.id,
            businessId: recordBusinessId,
            expenseCode: `EXP-${codeSuffix}`,
            item: `External Bike Repair: ${maint.bikeCode}${vendorLabel}`,
            category: 'Repair',
            quantity: 1,
            unitPrice: total,
            amount: total,
            date: FieldValue.serverTimestamp(),
            dateStr: todayStr,
            note: `Outside workshop repair #${maintenanceId} for ${maint.bikeCode}.${vendorLabel} Issue: ${maint.issue || 'Repair'}. External Labor: KES ${labor}, Outside Parts: KES ${parts}.`,
            linkedMaintenanceId: maintenanceId,
            recordedBy: authContext?.email || 'Admin',
            isOutsideRepair: true,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      });

      const completedSnap = await maintRef.get();
      const compMaint = completedSnap.data();
      if (compMaint?.bikeId) {
        const { recordBikeStatusEvent } = await import('@/lib/analytics/bikeMetrics');
        await recordBikeStatusEvent({
          businessId: compMaint.businessId || callerBusinessId,
          bikeId: compMaint.bikeId,
          bikeCode: compMaint.bikeCode || null,
          previousStatus: 'MAINTENANCE',
          newStatus: 'AVAILABLE',
          changedBy: authContext!.uid,
          maintenanceId,
          reason: 'Maintenance completed',
        }).catch(() => {});
      }

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Bad Request: Unknown action' }, { status: 400 });
  } catch (error: any) {
    console.error('Update maintenance action error:', error);
    return NextResponse.json({ error: error.message || 'An error occurred during maintenance modification' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  ctx: RouteContext<'/api/maintenance/[id]'>
) {
  try {
    const { id: maintenanceId } = await ctx.params;

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_MAINTENANCE',
    });
    if (errorResponse) return errorResponse;

    const { businessId: callerBusinessId, isPlatformAdmin } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const maintRef = adminDb.collection('maintenance').doc(maintenanceId);
    const maintSnap = await maintRef.get();
    if (!maintSnap.exists) {
      return NextResponse.json({ error: 'Maintenance record not found.' }, { status: 404 });
    }

    const maint = maintSnap.data()!;
    const recordBusinessId = maint.businessId || callerBusinessId;

    if (!isPlatformAdmin && recordBusinessId !== callerBusinessId) {
      return NextResponse.json({ error: 'Forbidden: You cannot delete maintenance records for another organization.' }, { status: 403 });
    }

    // If bike is in MAINTENANCE, check if there are other open tickets
    if (maint.bikeId) {
      const otherTicketsQuery = await adminDb
        .collection('maintenance')
        .where('businessId', '==', recordBusinessId)
        .where('bikeId', '==', maint.bikeId)
        .where('status', 'in', ['OPEN', 'IN_PROGRESS'])
        .get();

      const otherOpen = otherTicketsQuery.docs.filter((d) => d.id !== maintenanceId);
      if (otherOpen.length === 0) {
        const bikeRef = adminDb.collection('bikes').doc(maint.bikeId);
        const bikeSnap = await bikeRef.get();
        if (bikeSnap.exists && bikeSnap.data()?.status === 'MAINTENANCE') {
          await bikeRef.update({
            status: 'AVAILABLE',
            condition: 'Good condition',
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    }

    await maintRef.delete();
    return NextResponse.json({ success: true, message: 'Maintenance record deleted successfully.' });
  } catch (error: any) {
    console.error('Delete maintenance error:', error);
    return NextResponse.json({ error: error.message || 'An error occurred while deleting maintenance record' }, { status: 500 });
  }
}
