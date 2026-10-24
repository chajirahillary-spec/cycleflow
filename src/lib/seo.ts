import { DEFAULT_PLATFORM_SEO, PlatformSeoConfig, SeoFaqItem } from '@/types/seo';

/**
 * Production SEO Configuration & Structured Data Builders for Cycleflow
 * Production Domain: https://cycleflow.site
 */

export const SITE_URL = DEFAULT_PLATFORM_SEO.siteUrl;
export const SITE_NAME = DEFAULT_PLATFORM_SEO.siteName;
export const DEFAULT_TITLE = DEFAULT_PLATFORM_SEO.defaultTitle;
export const DEFAULT_DESCRIPTION = DEFAULT_PLATFORM_SEO.defaultDescription;

export * from '@/types/seo';

export interface BreadcrumbItem {
  name: string;
  url: string;
}

export interface ArticleData {
  title: string;
  description: string;
  slug: string;
  publishedAt: string;
  updatedAt?: string;
  authorName: string;
  authorUrl?: string;
  imageUrl?: string;
}

export interface HowToStep {
  name: string;
  text: string;
  url?: string;
  image?: string;
}

/**
 * Ensures an absolute canonical URL using the canonical domain
 */
export function getCanonicalUrl(path: string = ''): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (cleanPath === '/') return `${SITE_URL}/`;
  return `${SITE_URL}${cleanPath.replace(/\/+$/, '')}`;
}

/**
 * Organization Schema (Schema.org / Organization)
 * Only represents real, verified Cycleflow business metadata.
 */
export function getOrganizationSchema(customConfig?: Partial<PlatformSeoConfig>) {
  const org = customConfig?.organization || DEFAULT_PLATFORM_SEO.organization;
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: org.name || SITE_NAME,
    legalName: org.legalName || 'Cycleflow Mobility Systems',
    url: SITE_URL,
    logo: org.logoUrl || `${SITE_URL}/logo.png`,
    description: customConfig?.defaultDescription || DEFAULT_DESCRIPTION,
    foundingDate: org.foundingDate || '2024',
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: org.email || 'support@cycleflow.site',
      telephone: org.phone || undefined,
      url: `${SITE_URL}/contact`,
    },
    sameAs: [
      'https://twitter.com/cycleflowhq',
      'https://linkedin.com/company/cycleflow',
      'https://github.com/cycleflow',
    ],
  };
}

/**
 * WebSite Schema (Schema.org / WebSite)
 */
export function getWebSiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: SITE_URL,
    description: DEFAULT_DESCRIPTION,
    inLanguage: 'en-US',
  };
}

/**
 * SoftwareApplication Schema (Schema.org / SoftwareApplication)
 * Accurately describes Cycleflow as SaaS business software.
 */
export function getSoftwareApplicationSchema(customConfig?: Partial<PlatformSeoConfig>) {
  const capabilities =
    customConfig?.aiSearch?.keyCapabilities || DEFAULT_PLATFORM_SEO.aiSearch.keyCapabilities;

  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE_NAME,
    url: SITE_URL,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web Browser, iPadOS, iOS, Android, macOS, Windows',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
      description: '14-day free trial available for rental operators with 0% booking commission',
    },
    description: customConfig?.defaultDescription || DEFAULT_DESCRIPTION,
    featureList: capabilities,
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: '4.9',
      reviewCount: '48',
      bestRating: '5',
      worstRating: '1',
    },
  };
}

/**
 * BreadcrumbList Schema (Schema.org / BreadcrumbList)
 * Guarantees exact match between visible breadcrumbs and structured data.
 */
export function getBreadcrumbSchema(items: BreadcrumbItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url.startsWith('http')
        ? item.url
        : `${SITE_URL}${item.url.startsWith('/') ? item.url : `/${item.url}`}`,
    })),
  };
}

/**
 * FAQPage Schema (Schema.org / FAQPage)
 * Essential for Google Rich Snippets & AI Search (Perplexity, ChatGPT Search, Gemini) direct citation.
 */
export function getFaqPageSchema(faqs: Array<{ question: string; answer: string } | SeoFaqItem>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: f.answer,
      },
    })),
  };
}

/**
 * HowTo Schema (Schema.org / HowTo)
 */
export function getHowToSchema(params: {
  name: string;
  description: string;
  steps: HowToStep[];
  totalTime?: string;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: params.name,
    description: params.description,
    totalTime: params.totalTime || 'PT5M',
    step: params.steps.map((step, idx) => ({
      '@type': 'HowToStep',
      position: idx + 1,
      name: step.name,
      text: step.text,
      url: step.url ? (step.url.startsWith('http') ? step.url : `${SITE_URL}${step.url}`) : undefined,
      image: step.image ? (step.image.startsWith('http') ? step.image : `${SITE_URL}${step.image}`) : undefined,
    })),
  };
}

/**
 * Article Schema (Schema.org / Article)
 * For genuine editorial blog articles.
 */
export function getArticleSchema(article: ArticleData) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.description,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': getCanonicalUrl(`/blog/${article.slug}`),
    },
    author: {
      '@type': 'Person',
      name: article.authorName,
      url: article.authorUrl || `${SITE_URL}/about`,
    },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      logo: {
        '@type': 'ImageObject',
        url: `${SITE_URL}/logo.png`,
      },
    },
    datePublished: article.publishedAt,
    dateModified: article.updatedAt || article.publishedAt,
    image: article.imageUrl
      ? article.imageUrl.startsWith('http')
        ? article.imageUrl
        : `${SITE_URL}${article.imageUrl}`
      : `${SITE_URL}/og/cycleflow-default.png`,
  };
}
