'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Bike, Compass } from 'lucide-react';
import CruiserNavbar from './CruiserNavbar';
import CruiserFooter from './CruiserFooter';
import WebsiteInactiveState from './WebsiteInactiveState';
import { getWebsiteActivationClient } from '@/lib/cms/websiteService';
import { PublicWebsiteSettings } from '@/lib/cms/types';
import { useAuth } from '@/context/AuthContext';
import { useEgertonPageCms, useEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import { VisualEditableButton } from '@/components/cms/VisualEditable';

export default function EgertonWebsiteShell({
  children,
  initialSettings,
}: {
  children: React.ReactNode;
  initialSettings?: PublicWebsiteSettings;
}) {
  const searchParams = useSearchParams();
  const { isPlatformAdmin, isAdmin } = useAuth();
  const { isSuperAdmin, isOrgOwner } = useEgertonCmsGlobal();
  const { content: cmsSettings } = useEgertonPageCms('settings');
  const { content: navContent } = useEgertonPageCms('navigation');
  const [settings, setSettings] = useState<PublicWebsiteSettings>(
    initialSettings || { isActive: false }
  );
  const [previewBypass, setPreviewBypass] = useState(false);
  const [checked, setChecked] = useState(Boolean(initialSettings));

  const hasPreviewParam = searchParams?.get('preview') === 'true';

  useEffect(() => {
    let mounted = true;
    getWebsiteActivationClient()
      .then((res) => {
        if (mounted) {
          setSettings(res);
          setChecked(true);
        }
      })
      .catch((err) => {
        console.warn('Failed to load activation status:', err);
        if (mounted) setChecked(true);
      });

    return () => {
      mounted = false;
    };
  }, []);

  // Dynamically reflect CMS uploaded favicon in the browser tab when configured
  useEffect(() => {
    const faviconUrl = (cmsSettings?.faviconUrl || '').trim();
    if (!faviconUrl) return;
    if (!faviconUrl.startsWith('https://') && !faviconUrl.startsWith('/')) return;

    const upsertLink = (rel: string) => {
      let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        document.head.appendChild(link);
      }
      link.href = faviconUrl;
    };

    upsertLink('icon');
    upsertLink('shortcut icon');
  }, [cmsSettings?.faviconUrl]);

  // Allow admins, organization owners, or ?preview=true to bypass inactive screen
  const canBypass = isPlatformAdmin || isAdmin || isSuperAdmin || isOrgOwner || hasPreviewParam || previewBypass;

  if (checked && !settings.isActive && !canBypass) {
    return (
      <WebsiteInactiveState
        settings={settings}
        onBypassPreview={() => setPreviewBypass(true)}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FFF8EF] text-[#242821] antialiased selection:bg-[#F47A20] selection:text-white pb-16 md:pb-0">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:px-4 focus:py-2 focus:rounded-full focus:bg-[#0F3628] focus:text-white focus:text-xs focus:font-bold focus:shadow-lg focus:ring-2 focus:ring-[#F47A20]"
      >
        Skip to main content
      </a>
      <CruiserNavbar />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <CruiserFooter />

      {/* Sticky Mobile Bottom CTA Bar */}
      {navContent.mobileBarVisible !== false && (
        <nav
          aria-label="Mobile quick navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0F3628]/95 backdrop-blur-md border-t border-white/15 px-3 py-2.5 shadow-2xl"
        >
          <div className="max-w-md mx-auto grid grid-cols-2 gap-2.5">
            <VisualEditableButton
              pageKey="navigation"
              textPath="mobileBarPrimaryText"
              urlPath="mobileBarPrimaryLink"
              label="Mobile Bar Primary Button"
              buttonText={navContent.mobileBarPrimaryText || 'Explore Bikes'}
              buttonUrl={navContent.mobileBarPrimaryLink || '/portal/egerton'}
              className="w-full flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-full bg-[#F47A20] hover:bg-[#d96716] text-white text-xs font-bold tracking-wide shadow-sm transition-colors"
            >
              <Bike className="w-3.5 h-3.5 shrink-0" />
              <span>{navContent.mobileBarPrimaryText || 'Explore Bikes'}</span>
            </VisualEditableButton>
            <VisualEditableButton
              pageKey="navigation"
              textPath="mobileBarSecondaryText"
              urlPath="mobileBarSecondaryLink"
              label="Mobile Bar Secondary Button"
              buttonText={navContent.mobileBarSecondaryText || 'Rides & Trails'}
              buttonUrl={navContent.mobileBarSecondaryLink || '/egerton/rides'}
              className="w-full flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-full bg-[#174D3A] hover:bg-[#1f624b] border border-white/15 text-white text-xs font-semibold tracking-wide transition-colors"
            >
              <Compass className="w-3.5 h-3.5 text-[#F47A20] shrink-0" />
              <span>{navContent.mobileBarSecondaryText || 'Rides & Trails'}</span>
            </VisualEditableButton>
          </div>
        </nav>
      )}
    </div>
  );
}
