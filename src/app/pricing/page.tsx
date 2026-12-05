import type { Metadata } from 'next';
import JsonLd from '@/components/seo/JsonLd';
import PlatformPricingView from '@/components/public/PlatformPricingView';
import { DEFAULT_PRICING_FAQS } from '@/lib/cms/platformPricingDefaults';
import { getBreadcrumbSchema, getCanonicalUrl, getFaqPageSchema } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Pricing Plans — Transparent Software for Bike Rentals',
  description:
    'Simple, predictable subscription pricing for bike rental businesses. 0% booking fees, unlimited reservations, and 14-day free trial on all plans.',
  alternates: {
    canonical: getCanonicalUrl('/pricing'),
  },
  openGraph: {
    title: 'Cycleflow Pricing — 0% Commission Bike Rental Software',
    description:
      'Predictable pricing for bike rental shops. No booking commission cuts. Includes counter POS, online reservations, and fleet maintenance.',
    url: getCanonicalUrl('/pricing'),
  },
};

export default function PricingPage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Pricing', url: '/pricing' },
  ]);

  const faqSchema = getFaqPageSchema(
    DEFAULT_PRICING_FAQS.map((f) => ({ question: f.question, answer: f.answer }))
  );

  return (
    <>
      <JsonLd data={[breadcrumbs, faqSchema]} />
      <PlatformPricingView />
    </>
  );
}
