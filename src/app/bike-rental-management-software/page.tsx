import type { Metadata } from 'next';
import JsonLd from '@/components/seo/JsonLd';
import { PlatformSolutionsView } from '@/components/public/PlatformSolutionsViews';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Bike Rental Management Software — All-in-One Operations',
  description:
    'Cycleflow is cloud bike rental management software. Unify online reservations, walk-in counter dispatch, fleet maintenance, and daily shift reconciliation.',
  alternates: {
    canonical: getCanonicalUrl('/bike-rental-management-software'),
  },
  openGraph: {
    title: 'Bike Rental Management Software — Cycleflow',
    description:
      'The modern operating system for bike rental shops. Eliminate double bookings, track fleet wear, and process walk-ins in seconds.',
    url: getCanonicalUrl('/bike-rental-management-software'),
  },
};

export default function BikeRentalManagementSoftwarePage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Solutions', url: '/features' },
    { name: 'Bike Rental Management Software', url: '/bike-rental-management-software' },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbs} />
      <PlatformSolutionsView slug="management" />
    </>
  );
}
