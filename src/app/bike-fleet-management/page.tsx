import type { Metadata } from 'next';
import JsonLd from '@/components/seo/JsonLd';
import { PlatformSolutionsView } from '@/components/public/PlatformSolutionsViews';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Bike Fleet Management Software — Maintain & Track Your Fleet',
  description:
    'Cycleflow helps rental operators track bike fleet inventory, automate maintenance work orders, balance rental wear, and protect resale value.',
  alternates: {
    canonical: getCanonicalUrl('/bike-fleet-management'),
  },
  openGraph: {
    title: 'Bike Fleet Management Software — Cycleflow',
    description:
      'Keep your entire bicycle fleet in peak condition. Proactive wear balancing, maintenance intervals, and workshop parts tracking.',
    url: getCanonicalUrl('/bike-fleet-management'),
  },
};

export default function BikeFleetManagementPage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Solutions', url: '/features' },
    { name: 'Bike Fleet Management', url: '/bike-fleet-management' },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbs} />
      <PlatformSolutionsView slug="fleet" />
    </>
  );
}
