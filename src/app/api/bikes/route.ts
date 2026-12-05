import { NextRequest, NextResponse } from 'next/server';
import { adminDb, getAdminStorageBucket } from '@/lib/firebase/admin';
import { buildFirebaseDownloadUrl } from '@/lib/firebase/storageConfig';
import { FieldValue } from 'firebase-admin/firestore';
import { v4 as uuidv4 } from 'uuid';
import { verifyApiAuth } from '@/lib/firebase/authServer';

const MAX_BIKE_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB server guard (client compresses to <5MB)

const EXTENSION_MIME_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
};

function resolveBikeImageContentType(file: File): string | null {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType.startsWith('image/')) {
    return rawType === 'image/jpg' ? 'image/jpeg' : rawType;
  }
  const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
  if (ext && EXTENSION_MIME_MAP[ext]) {
    return EXTENSION_MIME_MAP[ext];
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_FLEET',
    });
    if (errorResponse) return errorResponse;

    const { businessId, uid } = authContext!;
    const bucket = getAdminStorageBucket();
    if (!adminDb || !bucket) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    // Read FormData containing the actual File and the stringified JSON
    const formData = await req.formData();
    const file = formData.get('image') as File | null;
    const bikeDataStr = formData.get('bikeData') as string | null;

    if (!file || !bikeDataStr) {
      return NextResponse.json({ error: 'Bad Request: Missing image file or bikeData' }, { status: 400 });
    }

    if (file.size === 0) {
      return NextResponse.json({ error: 'Bad Request: Image file is empty' }, { status: 400 });
    }

    if (file.size > MAX_BIKE_IMAGE_BYTES) {
      return NextResponse.json({ error: 'Bad Request: Image file exceeds 10MB limit' }, { status: 400 });
    }

    const contentType = resolveBikeImageContentType(file);
    if (!contentType) {
      return NextResponse.json(
        { error: 'Bad Request: Invalid image format. Please upload JPG, PNG, or WEBP.' },
        { status: 400 }
      );
    }

    let bikeData;
    try {
      bikeData = JSON.parse(bikeDataStr);
    } catch {
      return NextResponse.json({ error: 'Bad Request: Invalid bikeData JSON' }, { status: 400 });
    }

    const { name, category, type, brand, color, specifications, hourlyRate, dailyRate, location, condition } = bikeData;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return NextResponse.json({ error: 'Bad Request: Missing bike name' }, { status: 400 });
    }

    const resolvedCategory = category || 'City/Hybrid Bike';
    const resolvedType = type || 'Hybrid Bike';
    const resolvedBrand = brand || 'Hybrid Fleet';
    const resolvedColor = color || 'Black';
    const resolvedCondition = condition || 'Excellent';
    const resolvedLocation = location || 'Main Station';

    // Read image bytes before starting the Firestore transaction so unreadable files never mutate counters
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Fetch business document to get codePrefix (e.g. 'SP', 'BH') and defaults
    const bizDoc = await adminDb.collection('businesses').doc(businessId).get();
    const bizData = bizDoc.exists ? bizDoc.data() : null;

    // Sanitize and normalize codePrefix (replace Unicode variations like Š/ẞ with standard ASCII S)
    const rawPrefix = bizData?.codePrefix || (businessId === 'swift-pedals' ? 'SP' : 'BK');
    const sanitizedPrefix = rawPrefix
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // remove diacritics
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase() || (businessId === 'swift-pedals' ? 'SP' : 'BK');
    const codePrefix = sanitizedPrefix === 'SS' ? 'SP' : sanitizedPrefix;
    const defaultLocation = bizData?.settings?.rental?.defaultLocation || resolvedLocation;

    const tenantCounterRef = adminDb.collection('businesses').doc(businessId).collection('settings').doc('counters');
    const downloadToken = uuidv4();
    let allocatedCount = 0;
    let generatedBikeCode = '';
    let bikeDocId = '';
    let downloadUrl = '';
    let permanentStoragePath = '';

    await adminDb.runTransaction(async (transaction) => {
      const counterDoc = await transaction.get(tenantCounterRef);
      let nextCount = 1;
      if (counterDoc.exists) {
        const data = counterDoc.data();
        nextCount = (Number(data?.bikes) || 0) + 1;
      }

      // Ensure we never overwrite an existing bike document (e.g. shared prefix across orgs)
      let candidateCode = '';
      let candidateDocId = '';
      for (let attempt = 0; attempt < 50; attempt++) {
        const paddedCount = String(nextCount).padStart(3, '0');
        const code = `${codePrefix}-${paddedCount}`;
        const existingSnap = await transaction.get(adminDb!.collection('bikes').doc(code));
        if (!existingSnap.exists) {
          candidateCode = code;
          candidateDocId = code;
          break;
        }
        nextCount += 1;
      }

      if (!candidateDocId) {
        const paddedCount = String(nextCount).padStart(3, '0');
        candidateCode = `${codePrefix}-${paddedCount}`;
        candidateDocId = `${businessId}_${candidateCode}_${uuidv4().slice(0, 6)}`;
      }

      allocatedCount = nextCount;
      generatedBikeCode = candidateCode;
      bikeDocId = candidateDocId;

      transaction.set(
        tenantCounterRef,
        {
          bikes: nextCount,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      permanentStoragePath = `businesses/${businessId}/bikes/${generatedBikeCode}/primary.jpg`;
      downloadUrl = buildFirebaseDownloadUrl(bucket.name, permanentStoragePath, downloadToken);

      const bikeDocRef = adminDb!.collection('bikes').doc(bikeDocId);
      transaction.set(bikeDocRef, {
        id: bikeDocId,
        businessId,
        bikeCode: generatedBikeCode,
        name: name.trim(),
        category: resolvedCategory,
        type: resolvedType,
        brand: resolvedBrand,
        color: resolvedColor,
        condition: resolvedCondition,
        location: defaultLocation,
        specifications: {
          gears: specifications?.gears || '7-Speed Shimano',
          suspension: specifications?.suspension || 'Front Suspension',
          wheelSize: specifications?.wheelSize || '28"',
          frameMaterial: specifications?.frameMaterial || 'Aluminum Alloy',
          brakeType: specifications?.brakeType || 'Hydraulic Disc',
        },
        imageUrl: downloadUrl,
        storagePath: permanentStoragePath,
        hourlyRate: Number(hourlyRate) || 60,
        dailyRate: Number(dailyRate) || 300,
        performanceClass: bikeData.performanceClass || 'STANDARD',
        status: 'AVAILABLE',
        totalRentals: 0,
        totalRevenue: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    import('@/lib/analytics/bikeMetrics')
      .then(({ recordBikeStatusEvent }) =>
        recordBikeStatusEvent({
          businessId,
          bikeId: bikeDocId,
          bikeCode: generatedBikeCode,
          previousStatus: null,
          newStatus: 'AVAILABLE',
          changedBy: uid,
          reason: 'Bike registered',
        })
      )
      .catch(() => {});

    // Save image to Storage
    try {
      const permFile = bucket.file(permanentStoragePath);
      await permFile.save(buffer, {
        resumable: false,
        metadata: {
          contentType,
          metadata: {
            firebaseStorageDownloadTokens: downloadToken,
            businessId,
            uploadedBy: uid,
          },
        },
      });
    } catch (uploadError) {
      console.error('Failed to upload final image to storage:', {
        bucket: bucket.name,
        permanentStoragePath,
        businessId,
        bikeDocId,
        error: uploadError,
      });
      await adminDb
        .collection('bikes')
        .doc(bikeDocId)
        .delete()
        .catch((revertErr) => {
          console.error('Failed to delete bike doc during upload rollback:', revertErr);
        });
      await adminDb
        .runTransaction(async (tx) => {
          const currentCounter = await tx.get(tenantCounterRef);
          if (currentCounter.exists && currentCounter.data()?.bikes === allocatedCount) {
            tx.set(
              tenantCounterRef,
              {
                bikes: Math.max(0, allocatedCount - 1),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true }
            );
          }
        })
        .catch((counterErr) => {
          console.warn('Failed to roll back bike counter after upload error:', counterErr);
        });
      return NextResponse.json({ error: 'Image upload failed. Bike registration reverted.' }, { status: 500 });
    }

    return NextResponse.json({ success: true, bikeId: bikeDocId, bikeCode: generatedBikeCode, businessId });
  } catch (error: any) {
    console.error('Register bike route error:', error);
    return NextResponse.json({ error: error.message || 'An error occurred during bike registration' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'DELETE_BIKE',
    });
    if (errorResponse) return errorResponse;

    const { businessId: callerBusinessId, isPlatformAdmin } = authContext!;
    const url = new URL(req.url);
    const bikeId = url.searchParams.get('id') || url.searchParams.get('bikeId');

    if (!bikeId) {
      return NextResponse.json({ error: 'Bad Request: Missing bike ID' }, { status: 400 });
    }

    const bikeRef = adminDb!.collection('bikes').doc(bikeId);
    const bikeSnap = await bikeRef.get();
    if (!bikeSnap.exists) {
      return NextResponse.json({ error: 'Bike not found.' }, { status: 404 });
    }

    const bike = bikeSnap.data()!;
    const bikeBusinessId = bike.businessId || callerBusinessId;

    if (!isPlatformAdmin && bikeBusinessId !== callerBusinessId) {
      return NextResponse.json({ error: 'Forbidden: You cannot delete bikes from another organization.' }, { status: 403 });
    }

    if (bike.status === 'RENTED') {
      return NextResponse.json({ error: 'Cannot delete a bike that is currently RENTED. Return the rental first.' }, { status: 400 });
    }

    // Attempt to delete photo from storage if stored in Cloud Storage
    const bucket = getAdminStorageBucket();
    if (bike.storagePath && bucket) {
      try {
        await bucket.file(bike.storagePath).delete({ ignoreNotFound: true });
      } catch (err) {
        console.warn('Storage cleanup warning on bike deletion:', err);
      }
    }

    await bikeRef.delete();
    import('@/lib/analytics/bikeMetrics')
      .then(({ recordBikeStatusEvent }) =>
        recordBikeStatusEvent({
          businessId: bikeBusinessId,
          bikeId,
          bikeCode: bike.bikeCode || bikeId,
          previousStatus: bike.status || 'AVAILABLE',
          newStatus: 'RETIRED',
          changedBy: authContext!.uid,
          reason: 'Bike removed from fleet',
        })
      )
      .catch(() => {});
    return NextResponse.json({ success: true, message: 'Bike deleted successfully.' });
  } catch (error: any) {
    console.error('Delete bike error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete bike' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_FLEET',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const { businessId: callerBusinessId, uid, email, isPlatformAdmin } = authContext!;
    const { hasAuthPermission } = await import('@/lib/groupCheckoutAuth');
    const body = await req.json();
    const bikeId = typeof body?.id === 'string' ? body.id.trim() : '';

    if (!bikeId) {
      return NextResponse.json({ error: 'Bad Request: Missing bike id' }, { status: 400 });
    }

    const bikeRef = adminDb.collection('bikes').doc(bikeId);
    const bikeSnap = await bikeRef.get();
    if (!bikeSnap.exists) {
      return NextResponse.json({ error: 'Bike not found.' }, { status: 404 });
    }

    const bike = bikeSnap.data()!;
    const bikeBusinessId = bike.businessId || callerBusinessId;
    if (!isPlatformAdmin && bikeBusinessId !== callerBusinessId) {
      return NextResponse.json(
        { error: 'Forbidden: You cannot modify bikes from another organization.' },
        { status: 403 }
      );
    }

    const updates: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
    };
    const stringFields = ['name', 'category', 'type', 'color', 'location', 'condition', 'status'] as const;
    for (const key of stringFields) {
      if (typeof body?.[key] === 'string' && body[key].trim()) {
        updates[key] = body[key].trim();
      }
    }
    if (body?.specifications && typeof body.specifications === 'object') {
      updates.specifications = body.specifications;
    }
    if (body?.hourlyRate !== undefined) {
      const hr = Number(body.hourlyRate);
      if (Number.isFinite(hr) && hr >= 0) updates.hourlyRate = hr;
    }
    if (body?.dailyRate !== undefined) {
      const dr = Number(body.dailyRate);
      if (Number.isFinite(dr) && dr >= 0) updates.dailyRate = dr;
    }
    if (typeof body?.performanceClass === 'string' && body.performanceClass.trim()) {
      if (isPlatformAdmin || hasAuthPermission(authContext!, 'MANAGE_BIKE_CLASSIFICATIONS')) {
        updates.performanceClass = body.performanceClass.trim();
      }
    }

    await bikeRef.update(updates);

    await adminDb.collection('auditLogs').add({
      businessId: bikeBusinessId,
      action: 'BIKE_UPDATED',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: bikeId,
      details: { updatedFields: Object.keys(updates).filter((k) => k !== 'updatedAt') },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id: bikeId });
  } catch (error: unknown) {
    console.error('Update bike route error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update bike details' },
      { status: 500 }
    );
  }
}
