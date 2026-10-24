import type { Metadata } from 'next';
import { Suspense } from 'react';
import AuthScreen from '@/components/auth/AuthScreen';
import JsonLd from '@/components/seo/JsonLd';
import {
  getSoftwareApplicationSchema,
  getCanonicalUrl,
  getFaqPageSchema,
  DEFAULT_PLATFORM_SEO,
} from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Cycleflow — Bike Rental Management Software',
  description:
    'Cycleflow is bike rental management software for managing bookings, fleet, customers, payments, maintenance, analytics, and rental operations from one platform.',
  alternates: {
    canonical: getCanonicalUrl('/'),
  },
  openGraph: {
    title: 'Cycleflow — Bike Rental Management Software',
    description:
      'Manage bike rental bookings, fleet tracking, maintenance, and point of sale from one simple platform.',
    url: getCanonicalUrl('/'),
  },
};

export default function HomePage() {
  const softwareSchema = getSoftwareApplicationSchema();
  const faqSchema = getFaqPageSchema(DEFAULT_PLATFORM_SEO.aiSearch.faqItems);

  return (
    <>
      <JsonLd data={[softwareSchema, faqSchema]} />
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center">
            <div className="w-8 h-8 border-3 border-emerald-800 border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        <AuthScreen />
      </Suspense>
    </>
  );
}
