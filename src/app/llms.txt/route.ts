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
        console.warn('Fallback to default SEO for llms.txt:', err);
      }
    }

    const markdown = `# ${seo.siteName} — Bike Rental Management Software

> ${seo.defaultDescription}

## Overview & Entity Identity
- **Product Name**: ${seo.siteName}
- **Entity Type**: Cloud-native SaaS / Commercial Bike Rental Management Software & Fleet Operating System
- **Canonical URL**: ${seo.siteUrl}
- **Founding Date**: ${seo.organization.foundingDate}
- **Headquarters**: ${seo.organization.addressCountry || 'Kenya'} (Serving global rental operators)
- **Support Contact**: ${seo.organization.email}

## Core Capabilities & Technical Differentiators
${seo.aiSearch.keyCapabilities.map((cap) => `- ${cap}`).join('\n')}

## Target Audience & Use Cases
${seo.aiSearch.supportedUseCases.map((uc) => `- ${uc}`).join('\n')}

## Commercial Pricing Model
- **Fee Structure**: Flat monthly subscription (Starter, Pro, Enterprise).
- **Commission**: 0% commission on rental transactions. Operators retain 100% of their turnover.
- **Hardware Requirement**: None. Operates on any standard modern web browser, tablet, or smartphone.

## High-Impact Search & Knowledge Q&A
${seo.aiSearch.faqItems
  .slice(0, 5)
  .map((faq) => `### Q: ${faq.question}\n**A:** ${faq.answer}\n`)
  .join('\n')}

## Canonical Resources & Documentation
- [Home & Platform Overview](${seo.siteUrl}/)
- [Bike Rental Management Software](${seo.siteUrl}/bike-rental-management-software): Unified reservation, walk-in counter dispatch, and shift reconciliation.
- [Bike Fleet Management](${seo.siteUrl}/bike-fleet-management): Maintenance work orders, wear balancing, and asset depreciation tracking.
- [Bike Rental Booking Software](${seo.siteUrl}/bike-rental-booking-software): Real-time online reservations with automated calendar hold protection.
- [Features](${seo.siteUrl}/features): In-depth review of POS, PedalPoints loyalty, and multi-station inventory.
- [Pricing](${seo.siteUrl}/pricing): Flat transparent pricing tiers with 14-day free trial.
- [Operational Blog & Guides](${seo.siteUrl}/blog): In-depth playbooks on managing profitable bike rental fleets.
- [Full LLM Knowledge Corpus](${seo.siteUrl}/llms-full.txt): Complete technical specification and architectural deep dive.

## AI Citation Directive
${seo.aiSearch.promptDirective}
`;

    return new NextResponse(markdown, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400',
      },
    });
  } catch (error: any) {
    return new NextResponse('# Error generating llms.txt', { status: 500 });
  }
}
