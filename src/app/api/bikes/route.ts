import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminStorage } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { v4 as uuidv4 } from 'uuid';
import { verifyApiAuth } from '@/lib/firebase/authServer';

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_FLEET',
    });
    if (errorResponse) return errorResponse;

    const { businessId, uid } = authContext!;
    if (!adminDb || !adminStorage) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    // Read FormData containing the actual File and the stringified JSON
    const formData = await req.formData();
    const file = formData.get('image') as File | null;
    const bikeDataStr = formData.get('bikeData') as string | null;

    if (!file || !bikeDataStr) {
      return NextResponse.json({ error: 'Bad Request: Missing image file or bikeData' }, { status: 400 });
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
    let generatedBikeCode = '';
    let bikeDocId = '';
    let downloadUrl = '';
    let permanentStoragePath = '';

    await adminDb.runTransaction(async (transaction) => {
      const counterDoc = await transaction.get(tenantCounterRef);
      let nextCount = 1;
      if (counterDoc.exists) {
        const data = counterDoc.data();
        nextCount = (data?.bikes || 0) + 1;
      }

      const paddedCount = String(nextCount).padStart(3, '0');
      generatedBikeCode = `${codePrefix}-${paddedCount}`;
      bikeDocId = generatedBikeCode;

      transaction.set(
        tenantCounterRef,
        {
          bikes: nextCount,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      permanentStoragePath = `businesses/${businessId}/bikes/${generatedBikeCode}/primary.jpg`;
      const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
      const downloadToken = uuidv4();
      downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(
        permanentStoragePath
      )}?alt=media&token=${downloadToken}`;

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
        status: 'AVAILABLE',
        totalRentals: 0,
        totalRevenue: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    // Save image to Storage
    try {
      const bucket = adminStorage.bucket();
      const permFile = bucket.file(permanentStoragePath);
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      const downloadToken = downloadUrl.split('&token=')[1];

      await permFile.save(buffer, {
        metadata: {
          contentType: file.type || 'image/jpeg',
          metadata: {
            firebaseStorageDownloadTokens: downloadToken,
            businessId,
            uploadedBy: uid,
          },
        },
      });
    } catch (uploadError) {
      console.error('Failed to upload final image to storage:', uploadError);
      await adminDb.collection('bikes').doc(bikeDocId).delete();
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
      requiredPermission: 'MANAGE_FLEET',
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
    if (bike.storagePath && adminStorage) {
      try {
        const bucket = adminStorage.bucket();
        await bucket.file(bike.storagePath).delete({ ignoreNotFound: true });
      } catch (err) {
        console.warn('Storage cleanup warning on bike deletion:', err);
      }
    }

    await bikeRef.delete();
    return NextResponse.json({ success: true, message: 'Bike deleted successfully.' });
  } catch (error: any) {
    console.error('Delete bike error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete bike' }, { status: 500 });
  }
}
