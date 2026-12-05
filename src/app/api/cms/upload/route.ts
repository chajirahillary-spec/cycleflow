import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminStorageBucket, adminStorageBucketName } from '@/lib/firebase/admin';
import { buildFirebaseDownloadUrl } from '@/lib/firebase/storageConfig';
import { verifyCmsRequestAuth } from '@/lib/cms/serverCmsService';
import { normalizeCmsOrgId } from '@/lib/cms/cmsUtils';

const MAX_BYTES = 15 * 1024 * 1024; // 15MB
const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
};

const MIME_ALIAS: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/x-png': 'image/png',
  'image/svg': 'image/svg+xml',
  'image/ico': 'image/x-icon',
  'application/ico': 'image/x-icon',
};

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('file');
    const rawOrgId = String(formData.get('orgId') || 'egerton').trim();
    const rawFolder = String(formData.get('folder') || 'general').trim();

    const targetOrg = rawOrgId === 'platform' ? 'platform' : normalizeCmsOrgId(rawOrgId);
    const { auth, errorResponse } = await verifyCmsRequestAuth(req, targetOrg);
    if (errorResponse || !auth) return errorResponse!;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Image file is required.' }, { status: 400 });
    }

    if (file.size === 0 || file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: 'File must be between 1 byte and 15 MB.' },
        { status: 400 }
      );
    }

    const rawMime = (file.type || '').trim().toLowerCase();
    const normalizedMime = MIME_ALIAS[rawMime] || rawMime;
    const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
    const contentType = ALLOWED_MIME.has(normalizedMime)
      ? normalizedMime
      : EXT_MIME[ext] || '';

    if (!contentType || !ALLOWED_MIME.has(contentType)) {
      return NextResponse.json(
        { error: 'Unsupported image type. Allowed: JPG, PNG, WEBP, GIF, AVIF, SVG, ICO.' },
        { status: 400 }
      );
    }

    const bucket = getAdminStorageBucket();
    if (!bucket) {
      return NextResponse.json(
        { error: 'Firebase Admin Storage bucket is not configured.' },
        { status: 500 }
      );
    }

    const cleanFolder = rawFolder.replace(/[^a-zA-Z0-9_-]/g, '') || 'general';
    const cleanName = (file.name || 'asset.png').replace(/[^a-zA-Z0-9.-]/g, '_');
    const timestamp = Date.now();
    const storagePath =
      targetOrg === 'platform'
        ? `platform/branding/${cleanFolder}/${timestamp}_${cleanName}`
        : `organisations/${targetOrg}/website/${cleanFolder}/${timestamp}_${cleanName}`;

    const downloadToken = randomUUID();
    const buffer = Buffer.from(await file.arrayBuffer());

    await bucket.file(storagePath).save(buffer, {
      resumable: false,
      metadata: {
        contentType,
        cacheControl: 'public, max-age=31536000',
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
          uploadedBy: auth.email || auth.uid,
          originalName: file.name,
          section: cleanFolder,
          organisationId: targetOrg,
        },
      },
    });

    const downloadUrl = buildFirebaseDownloadUrl(
      adminStorageBucketName,
      storagePath,
      downloadToken
    );

    return NextResponse.json({
      success: true,
      downloadUrl,
      storagePath,
      fileName: file.name,
      contentType,
      sizeBytes: file.size,
    });
  } catch (err: any) {
    console.error('[API /cms/upload Error]:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to upload CMS image' },
      { status: 500 }
    );
  }
}
