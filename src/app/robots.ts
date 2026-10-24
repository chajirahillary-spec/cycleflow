import { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  const publicAllowed = [
    '/',
    '/features',
    '/pricing',
    '/about',
    '/contact',
    '/bike-rental-management-software',
    '/bike-fleet-management',
    '/bike-rental-booking-software',
    '/blog',
    '/blog/*',
    '/llms.txt',
    '/llms-full.txt',
    '/api/seo/ai-manifest',
  ];

  const privateDisallowed = [
    '/api/',
    '/dashboard',
    '/dashboard/*',
    '/fleet',
    '/fleet/*',
    '/bookings',
    '/bookings/*',
    '/customers',
    '/customers/*',
    '/pos',
    '/pos/*',
    '/maintenance',
    '/maintenance/*',
    '/analytics',
    '/analytics/*',
    '/settings',
    '/settings/*',
    '/platform',
    '/platform/*',
    '/login',
    '/signup',
    '/notifications',
    '/portal/',
    '/portal/*',
  ];

  return {
    rules: [
      // Standard search engine bots (Google, Bing, Yahoo, DuckDuckGo)
      {
        userAgent: '*',
        allow: publicAllowed,
        disallow: privateDisallowed,
      },
      // OpenAI ChatGPT Search & Web Crawler
      {
        userAgent: ['GPTBot', 'ChatGPT-User'],
        allow: publicAllowed,
        disallow: privateDisallowed,
      },
      // Perplexity AI Search Crawler
      {
        userAgent: 'PerplexityBot',
        allow: publicAllowed,
        disallow: privateDisallowed,
      },
      // Anthropic Claude Search Crawler
      {
        userAgent: ['ClaudeBot', 'anthropic-ai'],
        allow: publicAllowed,
        disallow: privateDisallowed,
      },
      // Google Extended (Gemini & AI Overviews)
      {
        userAgent: 'Google-Extended',
        allow: publicAllowed,
        disallow: privateDisallowed,
      },
      // Apple Intelligence Search
      {
        userAgent: ['Applebot', 'Applebot-Extended'],
        allow: publicAllowed,
        disallow: privateDisallowed,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
