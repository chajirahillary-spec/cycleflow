import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { FieldValue } from 'firebase-admin/firestore';
import { DEFAULT_PLATFORM_SEO, PlatformSeoConfig } from '@/types/seo';

export async function GET() {
  try {
    if (!adminDb) {
      return NextResponse.json(DEFAULT_PLATFORM_SEO);
    }

    const doc = await adminDb.collection('systemSettings').doc('platformSeo').get();
    if (!doc.exists) {
      return NextResponse.json({
        ...DEFAULT_PLATFORM_SEO,
        isCustomized: false,
      });
    }

    const data = doc.data() as Partial<PlatformSeoConfig>;
    return NextResponse.json({
      ...DEFAULT_PLATFORM_SEO,
      ...data,
      organization: {
        ...DEFAULT_PLATFORM_SEO.organization,
        ...(data.organization || {}),
      },
      aiSearch: {
        ...DEFAULT_PLATFORM_SEO.aiSearch,
        ...(data.aiSearch || {}),
        aiBotPermissions: {
          ...DEFAULT_PLATFORM_SEO.aiSearch.aiBotPermissions,
          ...(data.aiSearch?.aiBotPermissions || {}),
        },
      },
      routeOverrides: {
        ...DEFAULT_PLATFORM_SEO.routeOverrides,
        ...(data.routeOverrides || {}),
      },
      isCustomized: true,
    });
  } catch (error: any) {
    console.error('Fetch SEO config error:', error);
    return NextResponse.json(DEFAULT_PLATFORM_SEO);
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

    const updatePayload: Record<string, any> = {
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: email || uid,
    };

    const allowedFields = [
      'siteUrl',
      'siteName',
      'defaultTitle',
      'titleTemplate',
      'defaultDescription',
      'primaryKeywords',
      'secondaryKeywords',
      'ogImageUrl',
      'twitterHandle',
      'organization',
      'aiSearch',
      'routeOverrides',
    ];

    for (const field of allowedFields) {
      if (body[field] !== undefined) {
        updatePayload[field] = body[field];
      }
    }

    await adminDb.collection('systemSettings').doc('platformSeo').set(updatePayload, { merge: true });

    return NextResponse.json({
      success: true,
      message: 'Platform SEO & Generative Engine Optimization config updated successfully',
      updatedAt: new Date().toISOString(),
      updatedBy: email || uid,
    });
  } catch (error: any) {
    console.error('Update SEO config error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update SEO config' }, { status: 500 });
  }
}
