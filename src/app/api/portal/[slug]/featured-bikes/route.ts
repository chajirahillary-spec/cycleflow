import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { getFeaturedFleetBikes } from '@/lib/cms/featuredFleetService';
import { fetchServerCmsContent } from '@/lib/cms/serverCmsService';
import { normalizeCmsOrgId } from '@/lib/cms/cmsUtils';
import { FeaturedFleetConfig } from '@/lib/cms/types';

type RouteContext = { params: Promise<{ slug: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug } = await ctx.params;
    const { searchParams } = new URL(req.url);
    const isPreview = searchParams.get('preview') === 'true';

    if (!adminDb) {
      return NextResponse.json({ error: 'Database uninitialized' }, { status: 500 });
    }

    // Resolve business ID
    let businessId = slug;
    const bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (!snap.empty) {
        businessId = snap.docs[0].id;
      }
    }

    const cmsOrgId = normalizeCmsOrgId(slug === 'egerton' ? 'egerton' : businessId);

    // Retrieve active CMS configuration for homepage via Admin SDK
    const homeContent = await fetchServerCmsContent('home', {
      orgId: cmsOrgId,
      preview: isPreview,
    });

    const fleetConfig: Partial<FeaturedFleetConfig> = homeContent.featuredFleet || {};

    // Get ranked bikes
    const result = await getFeaturedFleetBikes(businessId, fleetConfig, isPreview);

    return NextResponse.json(result, {
      headers: {
        'Cache-Control': isPreview
          ? 'no-store, max-age=0'
          : 'public, s-maxage=120, stale-while-revalidate=300',
      },
    });
  } catch (err: any) {
    console.error('[API /featured-bikes] Retrieval failed:', err);
    return NextResponse.json(
      { error: 'Failed to retrieve featured fleet' },
      { status: 500 }
    );
  }
}
