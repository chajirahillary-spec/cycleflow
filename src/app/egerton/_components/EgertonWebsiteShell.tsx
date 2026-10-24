'use client';

import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import CruiserNavbar from './CruiserNavbar';
import CruiserFooter from './CruiserFooter';
import WebsiteInactiveState from './WebsiteInactiveState';
import { getWebsiteActivationClient } from '@/lib/cms/websiteService';
import { PublicWebsiteSettings } from '@/lib/cms/types';
import { useAuth } from '@/context/AuthContext';
import { Eye, ShieldAlert, ArrowUpRight } from 'lucide-react';

export default function EgertonWebsiteShell({
  children,
  initialSettings,
}: {
  children: React.ReactNode;
  initialSettings?: PublicWebsiteSettings;
}) {
  const searchParams = useSearchParams();
  const { isPlatformAdmin, isAdmin } = useAuth();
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

  // Allow admins or ?preview=true to bypass inactive screen
  const canBypass = isPlatformAdmin || isAdmin || hasPreviewParam || previewBypass;

  if (checked && !settings.isActive && !canBypass) {
    return (
      <WebsiteInactiveState
        settings={settings}
        onBypassPreview={() => setPreviewBypass(true)}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FFF8EF] text-[#242821] antialiased selection:bg-[#F47A20] selection:text-white">
      <CruiserNavbar />
      <main className="flex-1">{children}</main>
      <CruiserFooter />
    </div>
  );
}
