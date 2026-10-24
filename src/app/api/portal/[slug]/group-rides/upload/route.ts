import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminStorage } from '@/lib/firebase/admin';
import { v4 as uuidv4 } from 'uuid';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

async function getBusinessId(slug: string): Promise<string | null> {
  if (!adminDb) return null;
  let doc = await adminDb.collection('businesses').doc(slug).get();
  if (!doc.exists) {
    const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
    if (snap.empty) return null;
    doc = snap.docs[0];
  }
  return doc.id;
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export async function POST(req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  try {
    const rateCheck = rateLimit(req, { limit: 10, windowMs: 5 * 60 * 1000, keyPrefix: 'group-ride-upload' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { slug } = await ctx.params;
    const businessId = (await getBusinessId(slug)) || slug;

    const formData = await req.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'No image file provided' }, { status: 400 });
    }

    // Security Gate: Whitelist only safe raster images. Explicitly block SVG (Stored XSS vector)
    if (!ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
      return NextResponse.json({ error: 'Invalid file type. Only JPEG, PNG, and WebP images are allowed.' }, { status: 400 });
    }

    // Limit to 5MB
    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'Image size exceeds 5MB limit' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Try uploading to Firebase Admin Storage bucket
    if (adminStorage) {
      try {
        const bucket = adminStorage.bucket();
        const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
        const sanitizedExt = ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ? ext : 'jpg';
        const storagePath = `businesses/${businessId}/group-rides/ride_${Date.now()}_${uuidv4().slice(0, 8)}.${sanitizedExt}`;
        const storageFile = bucket.file(storagePath);
        const downloadToken = uuidv4();

        await storageFile.save(buffer, {
          metadata: {
            contentType: file.type || 'image/jpeg',
            metadata: {
              firebaseStorageDownloadTokens: downloadToken,
              businessId,
              originalName: file.name,
            },
          },
        });

        const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || bucket.name;
        const imageUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(
          storagePath
        )}?alt=media&token=${downloadToken}`;

        return NextResponse.json({ success: true, imageUrl, storagePath });
      } catch (storageError) {
        console.warn('Firebase Storage upload failed, falling back to base64:', storageError);
      }
    }

    // Fallback: Return data URL if storage bucket is not available or errored
    const base64 = buffer.toString('base64');
    const dataUrl = `data:${file.type};base64,${base64}`;

    return NextResponse.json({ success: true, imageUrl: dataUrl });
  } catch (error: any) {
    console.error('Group ride image upload error:', error);
    return NextResponse.json({ error: error.message || 'Failed to upload image' }, { status: 500 });
  }
}
