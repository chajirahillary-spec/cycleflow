'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import HeroCarousel from '@/components/public/HeroCarousel';
import {
  GalleryMediaItem,
  GalleryPlacement,
  HeroContrastMode,
  HeroSlideItem,
} from '@/lib/cms/types';
import {
  resolveBanner,
  resolveHeroSlides,
  sanitizeCmsImageUrl,
} from '@/lib/cms/imagePolicy';

export interface PageHeroBreadcrumb {
  label: string;
  href?: string;
}

interface PageHeroProps {
  directImageUrl?: string | null;
  explicitSlides?: HeroSlideItem[] | null;
  placement: GalleryPlacement;
  galleryItems?: GalleryMediaItem[] | null;
  preferredContrastMode?: HeroContrastMode;
  preferredFocalPoint?: string;
  fallbackAlt?: string;
  defaultTitle?: string;
  defaultSubtitle?: string;
  variant?: 'standard' | 'compact' | 'article-cover';
  minHeightClass?: string;
  breadcrumbs?: PageHeroBreadcrumb[];
  children: React.ReactNode;
}

const VARIANT_HEIGHT: Record<'standard' | 'compact' | 'article-cover', string> = {
  standard: 'min-h-[500px] sm:min-h-[560px] lg:min-h-[620px]',
  compact: 'min-h-[380px] sm:min-h-[420px] lg:min-h-[460px]',
  'article-cover': 'min-h-[420px] sm:min-h-[480px] lg:min-h-[520px]',
};

/**
 * Reusable inner-page Hero banner supporting Firebase Gallery image resolution,
 * optional multi-slide carousel rotation, adaptive scrim contrast, and optional breadcrumbs.
 */
export default function PageHero({
  directImageUrl,
  explicitSlides,
  placement,
  galleryItems,
  preferredContrastMode = 'auto',
  preferredFocalPoint = 'center center',
  fallbackAlt = 'Egerton Campus Cruisers highland photography',
  defaultTitle,
  defaultSubtitle,
  variant = 'standard',
  minHeightClass,
  breadcrumbs,
  children,
}: PageHeroProps) {
  const slides = useMemo<HeroSlideItem[]>(() => {
    const cleanDirect = sanitizeCmsImageUrl(directImageUrl);
    const primaryBanner = resolveBanner({
      directImageUrl: cleanDirect,
      placement,
      galleryItems,
      fallbackAlt,
      preferredContrastMode,
      preferredFocalPoint,
    });

    const pool = resolveHeroSlides({
      explicitSlides,
      placement,
      galleryItems,
      defaultTitle,
      defaultSubtitle,
    });

    if (primaryBanner) {
      const merged: HeroSlideItem[] = [
        {
          id: `primary-${placement}`,
          image: primaryBanner.url,
          alt: primaryBanner.alt,
          title: defaultTitle || '',
          subtitle: defaultSubtitle || '',
          focalPoint: primaryBanner.focalPoint,
          luminance: primaryBanner.luminance,
          contrastMode: primaryBanner.contrastMode || preferredContrastMode,
        },
      ];
      for (const extra of pool) {
        if (extra.image !== primaryBanner.url) {
          merged.push(extra);
        }
      }
      return merged;
    }

    return pool;
  }, [
    directImageUrl,
    explicitSlides,
    placement,
    galleryItems,
    fallbackAlt,
    preferredContrastMode,
    preferredFocalPoint,
    defaultTitle,
    defaultSubtitle,
  ]);

  const resolvedHeight = minHeightClass || VARIANT_HEIGHT[variant];

  return (
    <HeroCarousel
      slides={slides}
      minHeightClass={resolvedHeight}
      showControls={slides.length > 1}
    >
      <div className="max-w-[1240px] mx-auto w-full flex flex-col">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            className="inline-flex items-center flex-wrap gap-1.5 text-xs text-[#E2EFE7]/90 mb-5 bg-black/25 backdrop-blur-md border border-white/15 px-3.5 py-1.5 rounded-full w-fit"
          >
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={`${crumb.label}-${idx}`}>
                  {idx > 0 && <ChevronRight className="w-3 h-3 text-white/50 shrink-0" />}
                  {crumb.href && !isLast ? (
                    <Link
                      href={crumb.href}
                      className="hover:text-[#F47A20] transition-colors font-medium"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span className={isLast ? 'text-[#F47A20] font-semibold' : 'font-medium'}>
                      {crumb.label}
                    </span>
                  )}
                </React.Fragment>
              );
            })}
          </nav>
        )}
        {children}
      </div>
    </HeroCarousel>
  );
}
