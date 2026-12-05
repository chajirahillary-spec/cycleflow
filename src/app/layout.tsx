import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { ToastProvider } from '@/context/ToastContext';
import { FinancialPrivacyProvider } from '@/context/FinancialPrivacyContext';
import JsonLd from '@/components/seo/JsonLd';
import { getOrganizationSchema, getWebSiteSchema, SITE_URL } from '@/lib/seo';

const spaceGrotesk = localFont({
  variable: '--font-space-grotesk',
  display: 'swap',
  src: [
    { path: './fonts/space-grotesk-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: './fonts/space-grotesk-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/space-grotesk-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: './fonts/space-grotesk-latin-700-normal.woff2', weight: '700', style: 'normal' },
  ],
});

const ibmPlexSans = localFont({
  variable: '--font-ibm-plex-sans',
  display: 'swap',
  src: [
    { path: './fonts/ibm-plex-sans-latin-300-normal.woff2', weight: '300', style: 'normal' },
    { path: './fonts/ibm-plex-sans-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: './fonts/ibm-plex-sans-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/ibm-plex-sans-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: './fonts/ibm-plex-sans-latin-700-normal.woff2', weight: '700', style: 'normal' },
  ],
});

const ibmPlexMono = localFont({
  variable: '--font-ibm-plex-mono',
  display: 'swap',
  src: [
    { path: './fonts/ibm-plex-mono-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: './fonts/ibm-plex-mono-latin-500-normal.woff2', weight: '500', style: 'normal' },
    { path: './fonts/ibm-plex-mono-latin-600-normal.woff2', weight: '600', style: 'normal' },
    { path: './fonts/ibm-plex-mono-latin-700-normal.woff2', weight: '700', style: 'normal' },
  ],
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
      suppressHydrationWarning
      className={`${spaceGrotesk.variable} ${ibmPlexSans.variable} ${ibmPlexMono.variable} h-full antialiased`}
    >
      <head>
        <JsonLd data={[organizationSchema, webSiteSchema]} />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-full text-[#17201D] font-sans flex flex-col selection:bg-emerald-800 selection:text-white"
      >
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
