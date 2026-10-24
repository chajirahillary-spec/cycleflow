import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminStorage } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { FieldValue } from 'firebase-admin/firestore';

export async function GET() {
  try {
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const doc = await adminDb.collection('systemSettings').doc('platformBranding').get();
    if (!doc.exists) {
      return NextResponse.json({
        faviconUrl: null,
        logoUrl: null,
        platformName: 'CycleFlow',
        updatedAt: null,
      });
    }

    const data = doc.data() || {};
    return NextResponse.json({
      faviconUrl: data.faviconUrl || data.logoUrl || null,
      logoUrl: data.logoUrl || data.faviconUrl || null,
      platformName: data.platformName || 'CycleFlow',
      updatedAt: data.updatedAt || null,
    });
  } catch (error: any) {
    console.error('Fetch branding error:', error);
    return NextResponse.json({ error: error.message || 'Failed to load branding' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    const { isPlatformAdmin, uid, email } = authContext!;
    if (!isPlatformAdmin) {
      return NextResponse.json({ error: 'Forbidden: Super Admin access required' }, { status: 403 });
    }

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const body = await req.json();
    const { faviconUrl, logoUrl, platformName } = body;

    const updatePayload: Record<string, any> = {
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: email || uid,
    };

    if (faviconUrl !== undefined) {
      updatePayload.faviconUrl = faviconUrl;
      if (logoUrl === undefined) {
        updatePayload.logoUrl = faviconUrl;
      }
    }
    if (logoUrl !== undefined) {
      updatePayload.logoUrl = logoUrl;
      if (faviconUrl === undefined) {
        updatePayload.faviconUrl = logoUrl;
      }
    }
    if (platformName !== undefined) updatePayload.platformName = platformName;

    await adminDb.collection('systemSettings').doc('platformBranding').set(updatePayload, { merge: true });

    return NextResponse.json({
      success: true,
      message: 'Platform branding updated successfully',
      ...updatePayload,
    });
  } catch (error: any) {
    console.error('Update branding error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update branding' }, { status: 500 });
  }
}
