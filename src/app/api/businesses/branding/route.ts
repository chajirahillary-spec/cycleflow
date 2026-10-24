import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminStorage } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { v4 as uuidv4 } from 'uuid';
import { verifyApiAuth } from '@/lib/firebase/authServer';

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_BUSINESS_SETTINGS',
    });
    if (errorResponse) return errorResponse;

    const { businessId, isPlatformAdmin } = authContext!;
    if (!adminDb || !adminStorage) {
      return NextResponse.json({ error: 'Firebase Admin SDK not configured' }, { status: 500 });
    }

    const formData = await req.formData();
    const file = formData.get('logo') as File | null;
    const targetBusinessId = (isPlatformAdmin && (formData.get('businessId') as string)) || businessId;

    if (!file) {
      return NextResponse.json({ error: 'No logo file provided' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const ext = file.name.split('.').pop() || 'png';
    const storagePath = `businesses/${targetBusinessId}/branding/logo_${Date.now()}.${ext}`;
    const bucket = adminStorage.bucket();
    const storageFile = bucket.file(storagePath);

    const downloadToken = uuidv4();
    await storageFile.save(buffer, {
      metadata: {
        contentType: file.type || 'image/png',
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
        },
      },
    });

    const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || bucket.name;
    const logoUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(
      storagePath
    )}?alt=media&token=${downloadToken}`;

    // Update Firestore business doc
    await adminDb.collection('businesses').doc(targetBusinessId).update({
      logoUrl,
      'settings.branding.logoUrl': logoUrl,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, logoUrl });
  } catch (error: any) {
    console.error('Logo upload error:', error);
    return NextResponse.json({ error: error.message || 'Failed to upload logo' }, { status: 500 });
  }
}
