import type { Metadata } from 'next';
import { Space_Grotesk, IBM_Plex_Sans, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { ToastProvider } from '@/context/ToastContext';
import { FinancialPrivacyProvider } from '@/context/FinancialPrivacyContext';
import JsonLd from '@/components/seo/JsonLd';
import { getOrganizationSchema, getWebSiteSchema, SITE_URL } from '@/lib/seo';

const spaceGrotesk = Space_Grotesk({
  variable: '--font-space-grotesk',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const ibmPlexSans = IBM_Plex_Sans({
  variable: '--font-ibm-plex-sans',
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  variable: '--font-ibm-plex-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

import PwaRegistration from '@/components/common/PwaRegistration';
import DynamicFavicon from '@/components/common/DynamicFavicon';
import { PlatformBrandingProvider } from '@/context/PlatformBrandingContext';
import DiagnosticsBridge from '@/components/common/DiagnosticsBridge';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  manifest: '/manifest.json',
  title: {
    default: 'Cycleflow — Bike Rental Management Software',
    template: '%s | Cycleflow',
  },
  description:
    'Cycleflow is bike rental management software for managing bookings, fleet, customers, payments, maintenance, analytics, and rental operations from one platform.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'Cycleflow — Bike Rental Management Software',
    description:
      'Manage bike rental bookings, fleet tracking, maintenance, and point of sale from one simple platform.',
    url: SITE_URL,
    siteName: 'Cycleflow',
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Cycleflow — Bike Rental Management Software',
    description:
      'Manage bike rental bookings, fleet tracking, maintenance, and point of sale from one simple platform.',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const organizationSchema = getOrganizationSchema();
  const webSiteSchema = getWebSiteSchema();

  return (
    <html
      lang="en"
      className={`${spaceGrotesk.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable} h-full antialiased`}
    >
      <head>
        <JsonLd data={[organizationSchema, webSiteSchema]} />
      </head>
      <body className="min-h-full text-[#17201D] font-sans flex flex-col selection:bg-emerald-800 selection:text-white">
        <PlatformBrandingProvider>
          <PwaRegistration />
          <DynamicFavicon />
          <AuthProvider>
            <ToastProvider>
              <DiagnosticsBridge />
              <FinancialPrivacyProvider>
                {children}
              </FinancialPrivacyProvider>
            </ToastProvider>
          </AuthProvider>
        </PlatformBrandingProvider>
      </body>
    </html>
  );
}
