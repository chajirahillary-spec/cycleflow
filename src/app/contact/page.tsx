import type { Metadata } from 'next';
import JsonLd from '@/components/seo/JsonLd';
import PlatformContactView from '@/components/public/PlatformContactView';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Contact — Cycleflow Bike Rental Software',
  description:
    'Get in touch with the Cycleflow team for fleet onboarding, custom hardware integrations, or multi-station deployments.',
  alternates: {
    canonical: getCanonicalUrl('/contact'),
  },
};

export default function ContactPage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Contact', url: '/contact' },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbs} />
      <PlatformContactView />
    </>
  );
}
