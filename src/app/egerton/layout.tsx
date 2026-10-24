import type { Metadata } from 'next';
import { Suspense } from 'react';
import './egerton.css';
import EgertonWebsiteShell from './_components/EgertonWebsiteShell';
import { EgertonCmsProvider } from '@/context/EgertonCmsContext';
import { FloatingCmsToolbar } from '@/components/cms/FloatingCmsToolbar';

export const metadata: Metadata = {
  title: {
    default: 'Egerton Campus Cruisers | Student Bike Rentals & Trail Expeditions',
    template: '%s | Egerton Campus Cruisers',
  },
  description:
    'The official student cycling collective at Egerton University Main Campus, Njoro. Student bike rentals, weekend trail rides to Lord Egerton Castle & Tatton Farm, and Rift Valley outdoor culture.',
  keywords: [
    'Egerton University cycling',
    'Campus Cruisers Njoro',
    'Egerton bike rental',
    'Lord Egerton Castle ride',
    'Tatton Farm cycling',
    'CycleFlow Egerton',
    'student transport Egerton',
    'Rift Valley mountain biking',
  ],
  openGraph: {
    title: 'Egerton Campus Cruisers | Egerton University, Njoro',
    description:
      'Fast, affordable campus transit and Saturday trail rides across Egerton University and the Rift Valley highlands.',
    url: 'https://cycleflow.co.ke/egerton',
    siteName: 'Egerton Campus Cruisers',
    locale: 'en_KE',
    type: 'website',
  },
};

export default function EgertonLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#174D3A] flex items-center justify-center text-white font-medium text-sm">
          Loading Egerton Campus Cruisers...
        </div>
      }
    >
      <EgertonCmsProvider>
        <div className="egerton-root min-h-screen flex flex-col w-full selection:bg-[#F47A20] selection:text-white">
          <EgertonWebsiteShell>{children}</EgertonWebsiteShell>
          <FloatingCmsToolbar />
        </div>
      </EgertonCmsProvider>
    </Suspense>
  );
}
