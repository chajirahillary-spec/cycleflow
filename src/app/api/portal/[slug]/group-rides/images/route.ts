import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';
import { fetchTenantGalleryImages } from '@/lib/cms/serverGallery';

export async function GET(_req: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  try {
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { slug } = await ctx.params;
    const galleryImages = await fetchTenantGalleryImages(slug, slug);

    const snap = await adminDb.collection('groupRideDefaultImages').get();
    const customDefaultImages = snap.docs
      .map((doc) => ({
        id: doc.id,
        ...(doc.data() as {
          imageUrl?: string;
          isActive?: boolean;
          category?: string;
          name?: string;
          [key: string]: unknown;
        }),
      }))
      .filter((img) => img.isActive !== false)
      .map((img) => ({
        ...img,
        imageUrl: sanitizeCmsImageUrl(img.imageUrl),
      }))
      .filter((img) => Boolean(img.imageUrl));

    // Prefer real uploaded tenant Gallery images first, deduplicating any matching URLs
    const seenUrls = new Set<string>();
    const combined = [...galleryImages, ...customDefaultImages].filter((img) => {
      if (!img.imageUrl || seenUrls.has(img.imageUrl)) return false;
      seenUrls.add(img.imageUrl);
      return true;
    });

    return NextResponse.json({
      success: true,
      images: combined,
    });
  } catch (err: unknown) {
    console.error('Fetch group ride images error:', err);
    return NextResponse.json({ error: 'Failed to fetch default images' }, { status: 500 });
  }
}
