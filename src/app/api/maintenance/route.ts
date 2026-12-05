import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    if (
      !hasAuthPermission(authContext!, 'CREATE_MAINTENANCE') &&
      !hasAuthPermission(authContext!, 'MANAGE_MAINTENANCE')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Requires CREATE_MAINTENANCE or MANAGE_MAINTENANCE permission.' },
        { status: 403 }
      );
    }

    const { businessId } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const body = await req.json();
    const { bikeId, issue, description, estimatedCompletionDate } = body;

    if (!bikeId || !issue || !description) {
      return NextResponse.json({ error: 'Bad Request: Missing bikeId, issue or description' }, { status: 400 });
    }

    const bikesCollection = adminDb.collection('bikes');
    const maintenanceCollection = adminDb.collection('maintenance');
    const notificationsCollection = adminDb.collection('notifications');

    let maintenanceId = '';

    await adminDb.runTransaction(async (transaction) => {
      const bikeRef = bikesCollection.doc(bikeId);
      const bikeSnap = await transaction.get(bikeRef);

      if (!bikeSnap.exists) throw new Error('Selected bike does not exist in registry.');

      const bike = bikeSnap.data()!;
      if (bike.businessId && bike.businessId !== businessId) {
        throw new Error('Forbidden: Selected bike does not belong to your organization.');
      }

      if (bike.status === 'RENTED') {
        throw new Error('Cannot place a rented bike into maintenance. It must be returned first.');
      }

      const newMaintRef = maintenanceCollection.doc();
      maintenanceId = newMaintRef.id;

      transaction.set(newMaintRef, {
        id: maintenanceId,
        businessId,
        bikeId,
        bikeCode: bike.bikeCode,
        bikeName: bike.name,
        issue,
        issueType: issue,
        description,
        estimatedCompletionDate: estimatedCompletionDate || null,
        dateReported: FieldValue.serverTimestamp(),
        reportedAt: FieldValue.serverTimestamp(),
        dateStarted: null,
        dateCompleted: null,
        status: 'OPEN',
        partsUsed: [],
        partsConsumed: [],
        laborCost: 0,
        partsCost: 0,
        totalCost: 0,
        cost: 0,
        notes: '',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      transaction.update(bikeRef, { status: 'MAINTENANCE', updatedAt: FieldValue.serverTimestamp() });

      const newNotificationRef = notificationsCollection.doc();
      transaction.set(newNotificationRef, {
        id: newNotificationRef.id,
        businessId,
        type: 'MAINTENANCE',
        priority: 'WARNING',
        message: `Maintenance ticket opened for ${bike.bikeCode} (${bike.name}): "${issue}". Bike set to MAINTENANCE status.`,
        timestamp: FieldValue.serverTimestamp(),
        read: false,
        relatedBookingId: null,
        relatedBikeId: bikeId,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    import('@/lib/analytics/bikeMetrics')
      .then(({ recordBikeStatusEvent }) =>
        recordBikeStatusEvent({
          businessId,
          bikeId,
          bikeCode: bikeId,
          previousStatus: 'AVAILABLE',
          newStatus: 'MAINTENANCE',
          changedBy: authContext!.uid,
          maintenanceId,
          reason: `Maintenance reported: ${issue || 'Service'}`,
        })
      )
      .catch(() => {});

    return NextResponse.json({ success: true, maintenanceId, businessId });
  } catch (error: any) {
    console.error('Create maintenance route error:', error);
    return NextResponse.json({ error: error.message || 'An error occurred during maintenance logging' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_MAINTENANCE',
    });
    if (errorResponse) return errorResponse;

    const { businessId, isPlatformAdmin } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const body = await req.json();
    const { action, bikeId } = body;

    if (action === 'release-bike' && bikeId) {
      const bikeRef = adminDb.collection('bikes').doc(bikeId);
      const bikeSnap = await bikeRef.get();
      if (!bikeSnap.exists) {
        return NextResponse.json({ error: 'Bike not found.' }, { status: 404 });
      }

      const bike = bikeSnap.data()!;
      if (!isPlatformAdmin && bike.businessId && bike.businessId !== businessId) {
        throw new Error('Forbidden: Bike belongs to another organization.');
      }

      await bikeRef.update({
        status: 'AVAILABLE',
        condition: 'Good condition',
        updatedAt: FieldValue.serverTimestamp(),
      });

      const { recordBikeStatusEvent } = await import('@/lib/analytics/bikeMetrics');
      await recordBikeStatusEvent({
        businessId: bike.businessId || businessId,
        bikeId,
        bikeCode: bike.bikeCode || null,
        previousStatus: bike.status || 'MAINTENANCE',
        newStatus: 'AVAILABLE',
        changedBy: authContext!.uid,
        reason: 'Released from maintenance',
      }).catch(() => {});

      return NextResponse.json({ success: true, message: `Bike ${bike.bikeCode} restored to AVAILABLE status.` });
    }

    return NextResponse.json({ error: 'Bad Request: Unknown action' }, { status: 400 });
  } catch (error: any) {
    console.error('Maintenance route PATCH error:', error);
    return NextResponse.json({ error: error.message || 'Error executing maintenance action' }, { status: 500 });
  }
}
