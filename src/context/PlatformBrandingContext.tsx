'use client';

import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { db } from '@/lib/firebase/client';
import { doc, onSnapshot } from 'firebase/firestore';

interface PlatformBrandingContextType {
  logoUrl: string | null;
  faviconUrl: string | null;
  platformName: string;
  loading: boolean;
}

const BRANDING_CACHE_KEY = 'cycleflow_platform_branding_v1';

interface CachedBranding {
  logoUrl: string | null;
  faviconUrl: string | null;
  platformName: string;
}

function readCachedBranding(): CachedBranding | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BRANDING_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as CachedBranding;
  } catch {
    return null;
  }
}

function writeCachedBranding(branding: CachedBranding): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(branding));
  } catch {
    // Ignore storage quota errors
  }
}

const PlatformBrandingContext = createContext<PlatformBrandingContextType>({
  logoUrl: null,
  faviconUrl: null,
  platformName: 'CycleFlow',
  loading: false,
});

export function PlatformBrandingProvider({ children }: { children: React.ReactNode }) {
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [faviconUrl, setFaviconUrl] = useState<string | null>(null);
  const [platformName, setPlatformName] = useState<string>('CycleFlow');
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const cached = readCachedBranding();
    if (cached) {
      if (cached.faviconUrl) setFaviconUrl(cached.faviconUrl);
      if (cached.logoUrl) setLogoUrl(cached.logoUrl);
      if (cached.platformName) setPlatformName(cached.platformName);
      setLoading(false);
    } else {
      // Only perform REST fetch on cold first visit when no localStorage cache exists
      fetch('/api/platform/branding')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data) {
            const favicon = data.faviconUrl || data.logoUrl || null;
            const logo = data.logoUrl || data.faviconUrl || null;
            const name = data.platformName || 'CycleFlow';
            if (favicon) setFaviconUrl(favicon);
            if (logo) setLogoUrl(logo);
            if (data.platformName) setPlatformName(name);
            writeCachedBranding({ logoUrl: logo, faviconUrl: favicon, platformName: name });
          }
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }

    // Real-time listener keeps branding fresh and updates localStorage cache
    try {
      const unsub = onSnapshot(
        doc(db, 'systemSettings', 'platformBranding'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            const favicon = data.faviconUrl || data.logoUrl || null;
            const logo = data.logoUrl || data.faviconUrl || null;
            const name = data.platformName || 'CycleFlow';
            if (favicon) setFaviconUrl(favicon);
            if (logo) setLogoUrl(logo);
            if (data.platformName) setPlatformName(name);
            writeCachedBranding({ logoUrl: logo, faviconUrl: favicon, platformName: name });
          }
          setLoading(false);
        },
        () => {
          setLoading(false);
        }
      );
      return () => unsub();
    } catch {
      setLoading(false);
    }
  }, []);

  const value = useMemo(
    () => ({ logoUrl, faviconUrl, platformName, loading }),
    [logoUrl, faviconUrl, platformName, loading]
  );

  return (
    <PlatformBrandingContext.Provider value={value}>
      {children}
    </PlatformBrandingContext.Provider>
  );
}

export function usePlatformBranding() {
  return useContext(PlatformBrandingContext);
}
