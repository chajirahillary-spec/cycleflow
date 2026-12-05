import type { Metadata } from 'next';
import JsonLd from '@/components/seo/JsonLd';
import { PlatformSolutionsView } from '@/components/public/PlatformSolutionsViews';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Bike Rental Booking Software — Online Reservations & Inventory Locks',
  description:
    'Cycleflow is bike rental booking software with real-time atomic inventory locks, automated turnaround buffers, and frictionless self-service customer portals.',
  alternates: {
    canonical: getCanonicalUrl('/bike-rental-booking-software'),
  },
  openGraph: {
    title: 'Bike Rental Booking Software — Cycleflow',
    description:
      'Eliminate double bookings forever with atomic reservation locks and real-time inventory synchronization for bike rentals.',
    url: getCanonicalUrl('/bike-rental-booking-software'),
  },
};

export default function BikeRentalBookingSoftwarePage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Solutions', url: '/features' },
    { name: 'Bike Rental Booking Software', url: '/bike-rental-booking-software' },
  ]);

  return (
    <>
      <JsonLd data={breadcrumbs} />
      <PlatformSolutionsView slug="booking" />
    </>
  );
}
