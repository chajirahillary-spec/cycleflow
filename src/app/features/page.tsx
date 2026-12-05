import type { Metadata } from 'next';
import JsonLd from '@/components/seo/JsonLd';
import PlatformFeaturesView from '@/components/public/PlatformFeaturesView';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Features — Bike Rental Management & Fleet Software',
  description:
    'Explore the complete feature set of Cycleflow: real-time fleet inventory, anti-conflict reservations, counter POS, maintenance tracking, and shift closeouts.',
  alternates: {
    canonical: getCanonicalUrl('/features'),
  },
  openGraph: {
    title: 'Cycleflow Features — Bike Rental Management & Fleet Software',
    description:
      'Everything you need to manage a modern bike rental operation: online bookings, fleet wear balancing, maintenance logs, and counter point-of-sale.',
    url: getCanonicalUrl('/features'),
  },
};

export default function FeaturesPage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Features', url: '/features' },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbs} />
      <PlatformFeaturesView />
    </>
  );
}
