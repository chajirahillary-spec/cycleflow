'use client';

import React, { useState, useMemo } from 'react';
import { usePlatformBranding } from '@/context/PlatformBrandingContext';
import { Bike } from 'lucide-react';

interface PlatformLogoProps {
  tenantLogoUrl?: string | null;
  forcePlatform?: boolean;
  alt?: string;
  className?: string;
  imgClassName?: string;
  fallbackIcon?: React.ReactNode;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

const SIZE_STYLES = {
  xs: { box: 'w-6 h-6 rounded-md p-0.5', icon: 'w-3.5 h-3.5' },
  sm: { box: 'w-7 h-7 rounded-lg p-1', icon: 'w-4 h-4' },
  md: { box: 'w-9 h-9 rounded-xl p-1.5', icon: 'w-5 h-5' },
  lg: { box: 'w-12 h-12 rounded-2xl p-2', icon: 'w-6 h-6' },
  xl: { box: 'w-14 h-14 rounded-2xl p-2.5', icon: 'w-7 h-7' },
};

export default function PlatformLogo({
  tenantLogoUrl,
  forcePlatform = false,
  alt = 'CycleFlow',
  className = '',
  imgClassName = 'w-full h-full object-contain',
  fallbackIcon,
  size = 'md',
}: PlatformLogoProps) {
  const { logoUrl, faviconUrl } = usePlatformBranding();
  const [failedUrls, setFailedUrls] = useState<Set<string>>(new Set());

  // Determine candidate URLs in priority order
  const candidateUrls: string[] = useMemo(() => {
    let list: (string | null | undefined)[] = [];
    if (forcePlatform) {
      // Platform branding explicitly requested: prioritize favicon/logo
      list = [faviconUrl, logoUrl];
    } else if (tenantLogoUrl && tenantLogoUrl.trim().length > 0) {
      // Tenant branding provided: try tenant first, then platform
      list = [tenantLogoUrl, faviconUrl, logoUrl];
    } else if (!fallbackIcon) {
      // No custom fallback icon provided: use platform branding
      list = [faviconUrl, logoUrl];
    }
    return list.filter((url): url is string => Boolean(url && typeof url === 'string' && url.trim().length > 0));
  }, [forcePlatform, tenantLogoUrl, faviconUrl, logoUrl, fallbackIcon]);

  const effectiveUrl = candidateUrls.find((url) => !failedUrls.has(url)) || null;
  const config = SIZE_STYLES[size];

  if (effectiveUrl) {
    return (
      <div
        className={`flex items-center justify-center shrink-0 overflow-hidden ${
          className || `${config.box} bg-white/10 border border-white/10`
        }`}
      >
        <img
          src={effectiveUrl}
          alt={alt}
          onError={() => {
            setFailedUrls((prev) => new Set(prev).add(effectiveUrl));
          }}
          className={imgClassName}
          loading="eager"
        />
      </div>
    );
  }

  // Fallback: render custom fallback icon or Bike icon in brand styling
  if (fallbackIcon) {
    return (
      <div className={`flex items-center justify-center shrink-0 ${className || config.box}`}>
        {fallbackIcon}
      </div>
    );
  }

  return (
    <div
      className={`flex items-center justify-center shrink-0 ${
        className || `${config.box} bg-[#087F5B] text-white shadow-sm`
      }`}
    >
      <Bike className={config.icon} />
    </div>
  );
}
