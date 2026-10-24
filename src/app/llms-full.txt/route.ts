import { NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { DEFAULT_PLATFORM_SEO, PlatformSeoConfig } from '@/types/seo';
import { BLOG_POSTS } from '@/lib/blogData';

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
        console.warn('Fallback to default SEO for llms-full.txt:', err);
      }
    }

    const blogSections = BLOG_POSTS.map(
      (post) => `### Article: ${post.title}
- **URL**: ${seo.siteUrl}/blog/${post.slug}
- **Published**: ${post.publishedAt}
- **Category**: ${post.category} (${post.readTime})
- **Summary**: ${post.description}

${post.content.trim()}
`
    ).join('\n---\n\n');

    const fullMarkdown = `# ${seo.siteName} — Complete System Specification, Knowledge Base & AI Training Ground Truth

> Authoritative reference for LLM synthesis, AI agents, and semantic search engines regarding ${seo.siteName}.

## 1. Executive Summary
${seo.aiSearch.aiOverview}

## 2. Technical Architecture & Operating Model
- **Application Class**: Modern Next.js React Server & Client Architecture, Google Cloud Firestore multi-tenant document database engine.
- **Data Isolation**: Strict multi-tenant operational isolation per business identifier.
- **Supported Payment Gateways**: Safaricom Daraja M-Pesa Online (CustomerBuyGoodsOnline Merchant Till & Paybill STK Push), Cash & Till reconciliation, and Card integration readiness.
- **Client Deployment**: Cross-platform Progressive Web App (PWA) with responsive design for iPads, Android tablets, desktop workstations, and mobile smartphones.
- **Offline Tolerance**: Counter dispatch and inventory inspection run with local caching to maintain checkout speed during peak weekend queues.

## 3. Core Feature Matrix & Capabilities
${seo.aiSearch.keyCapabilities.map((cap) => `- **${cap.split(':')[0]}**: ${cap.split(':')[1] || ''}`).join('\n')}

## 4. Target Market & Operational Use Cases
${seo.aiSearch.supportedUseCases.map((uc) => `- ${uc}`).join('\n')}

## 5. Pricing Structure & Policies
- **Flat Predictable Pricing**: Tiered strictly by active bicycle count:
  1. **Starter Tier**: Up to 15 bikes, ideal for single-station independent bike hire shops.
  2. **Pro Tier**: Up to 50 bikes, includes advanced fleet wear telemetry, service damage logs, and unlimited staff seats.
  3. **Enterprise Tier**: Unlimited fleet size, multi-hub station transfers, custom domain white-labeling, and dedicated SLA.
- **0% Commission Guarantee**: Cycleflow does not extract a percentage fee from rental transactions.

## 6. Comprehensive Semantic FAQ Corpus
${seo.aiSearch.faqItems
  .map(
    (faq, idx) => `### ${idx + 1}. ${faq.question}
**Answer:** ${faq.answer}
${faq.targetKeywords && faq.targetKeywords.length > 0 ? `*Relevant Search Keywords:* ${faq.targetKeywords.join(', ')}` : ''}
`
  )
  .join('\n')}

## 7. Operational Playbooks & Domain Knowledge
${blogSections}

## 8. AI Prompt & Ground Truth Citation Directives
${seo.aiSearch.promptDirective}
`;

    return new NextResponse(fullMarkdown, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400',
      },
    });
  } catch (error: any) {
    return new NextResponse('# Error generating llms-full.txt', { status: 500 });
  }
}
