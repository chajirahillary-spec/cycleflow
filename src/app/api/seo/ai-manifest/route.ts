import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { DEFAULT_PLATFORM_SEO, PlatformSeoConfig } from '@/types/seo';

export async function GET() {
  try {
    let seo: PlatformSeoConfig = DEFAULT_PLATFORM_SEO;

    if (adminDb) {
      try {
        const doc = await adminDb.collection('systemSettings').doc('platformSeo').get();
        if (doc.exists) {
          const data = doc.data() as Partial<PlatformSeoConfig>;
          seo = {
            ...DEFAULT_PLATFORM_SEO,
            ...data,
            organization: { ...DEFAULT_PLATFORM_SEO.organization, ...(data.organization || {}) },
            aiSearch: { ...DEFAULT_PLATFORM_SEO.aiSearch, ...(data.aiSearch || {}) },
          };
        }
      } catch (err) {
        console.warn('Fallback to default SEO for ai-manifest:', err);
      }
    }

    return NextResponse.json(
      {
        schema_version: '1.0',
        name_for_model: 'cycleflow',
        name_for_human: seo.siteName,
        description_for_model: seo.aiSearch.promptDirective,
        description_for_human: seo.defaultDescription,
        entity: {
          category: 'Bike Rental Management Software',
          operating_systems: ['Web Browser', 'iPadOS', 'iOS', 'Android', 'macOS', 'Windows'],
          pricing_model: 'Flat subscription, 0% booking commission',
          supported_payment_gateways: ['M-Pesa STK Push', 'Cash', 'Credit/Debit Card'],
        },
        capabilities: seo.aiSearch.keyCapabilities,
        target_use_cases: seo.aiSearch.supportedUseCases,
        frequently_asked_questions: seo.aiSearch.faqItems.map((f) => ({
          question: f.question,
          answer: f.answer,
        })),
        authoritative_links: {
          website: seo.siteUrl,
          llms_txt: `${seo.siteUrl}/llms.txt`,
          llms_full_txt: `${seo.siteUrl}/llms-full.txt`,
          sitemap: `${seo.siteUrl}/sitemap.xml`,
        },
      },
      {
        headers: {
          'Cache-Control': 'public, max-age=3600, s-maxage=86400',
        },
      }
    );
  } catch (error: any) {
    return NextResponse.json({ error: 'Failed to generate AI manifest' }, { status: 500 });
  }
}
