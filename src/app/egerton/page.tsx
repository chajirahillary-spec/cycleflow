'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  Bike,
  Compass,
  MapPin,
  Calendar,
  Clock,
  ArrowRight,
  ShieldCheck,
  ChevronRight,
  X,
  Sparkles,
  TreePine,
  CheckCircle2,
  Gauge,
  HeartHandshake,
} from 'lucide-react';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import {
  VisualEditableText,
  VisualEditableImage,
  VisualEditableButton,
  VisualEditableSection,
} from '@/components/cms/VisualEditable';
import { SignatureRouteItem } from '@/lib/cms/types';
import FeaturedFleetSection from '@/components/public/FeaturedFleetSection';
import HeroCarousel from '@/components/public/HeroCarousel';
import { resolveHeroSlides, sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';

export default function EgertonHomePage() {
  const { content } = useEgertonPageCms('home');
  const { content: galleryContent } = useEgertonPageCms('gallery');
  const [selectedRoute, setSelectedRoute] = useState<SignatureRouteItem | null>(null);
  const [activePhoto, setActivePhoto] = useState<{ title: string; category: string; image: string } | null>(null);
  const [availableBikeCount, setAvailableBikeCount] = useState<number | null>(null);

  const heroSlides = useMemo(
    () =>
      resolveHeroSlides({
        explicitSlides: content.heroSlides,
        placement: 'home_hero',
        galleryItems: galleryContent.items,
        defaultTitle: content.heroHeadline || 'Discover Egerton on Two Wheels.',
        defaultSubtitle: content.heroDescription,
      }),
    [content.heroSlides, galleryContent.items, content.heroHeadline, content.heroDescription]
  );

  useEffect(() => {
    let active = true;
    fetch('/api/portal/egerton/bikes?status=AVAILABLE&limit=50')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json) return;
        const count = typeof json.totalCount === 'number'
          ? json.totalCount
          : Array.isArray(json.bikes)
          ? json.bikes.length
          : null;
        if (typeof count === 'number') setAvailableBikeCount(count);
      })
      .catch(() => {
        // Non-blocking status enhancement; fallback gracefully
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="flex flex-col w-full bg-[#FFF8EF]">
      {/* =========================================================================
          SECTION 1: HERO — Firebase Gallery Carousel + Visual CMS Editing
          ========================================================================= */}
      <VisualEditableSection
        pageKey="home"
        visiblePath="showHeroSection"
        label="Hero Section"
        isVisible={content.showHeroSection !== false}
        className="w-full"
      >
        <HeroCarousel
          slides={heroSlides}
          minHeightClass="min-h-[580px] sm:min-h-[640px] lg:min-h-[720px]"
        >
          {(activeSlide) => (
            <div className="max-w-[1240px] mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
              {/* Left: Text & Action Cluster */}
              <div className="lg:col-span-8 flex flex-col gap-3.5 sm:gap-5 text-white">
                {/* Eyebrow Pills */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-2 bg-[#174D3A]/90 border border-white/20 backdrop-blur-md px-3 sm:px-3.5 py-1 sm:py-1.5 rounded-full w-fit shadow-md">
                    <span className="w-2 h-2 rounded-full bg-[#F47A20] animate-pulse" />
                    <VisualEditableText
                      pageKey="home"
                      path="heroBadge"
                      label="Hero Badge"
                      value={content.heroBadge || 'Egerton Campus Cruisers • Njoro Highlands'}
                      className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-[#E2EFE7]"
                      as="span"
                    />
                  </div>
                  {availableBikeCount !== null && (
                    <Link
                      href="/portal/egerton"
                      className="inline-flex items-center gap-1.5 bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-400/30 backdrop-blur-md px-3 py-1 sm:py-1.5 rounded-full text-[10px] sm:text-xs font-semibold text-emerald-200 transition-colors shadow-md"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      <span>
                        {availableBikeCount > 0
                          ? `${availableBikeCount} Bikes Available Now`
                          : 'Live Fleet Dispatch'}
                      </span>
                    </Link>
                  )}
                </div>

            {/* Responsive Main Headline */}
            <VisualEditableText
              pageKey="home"
              path="heroHeadline"
              label="Hero Headline"
              value={content.heroHeadline || 'Discover Egerton on Two Wheels.'}
              className="text-2xl xs:text-3xl sm:text-4xl md:text-5xl lg:text-[3.5rem] font-bold text-white tracking-tight leading-[1.2] sm:leading-[1.12] drop-shadow-md max-w-3xl"
              as="h1"
            />

            {/* Responsive Supporting Description */}
            <VisualEditableText
              pageKey="home"
              path="heroDescription"
              label="Hero Description"
              value={
                content.heroDescription ||
                'Experience campus life and the Great Rift Valley from a fresh perspective. Explore scenic routes, join group rides, and become part of a passionate student cycling community.'
              }
              isMultiline
              className="text-xs sm:text-sm md:text-base text-[#E2EFE7] max-w-2xl leading-relaxed drop-shadow-sm"
              as="p"
            />

            {/* Responsive Action Buttons with Visual CMS Link & Label Editing */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1 sm:pt-2">
              <VisualEditableButton
                pageKey="home"
                textPath="heroPrimaryCtaText"
                urlPath="heroPrimaryCtaLink"
                label="Hero Primary Button"
                buttonText={content.heroPrimaryCtaText || 'Explore Our Fleet'}
                buttonUrl={content.heroPrimaryCtaLink || '/portal/egerton'}
                className="btn-primary-adventure w-full sm:w-auto text-xs sm:text-sm py-2.5 sm:py-3.5 px-5 sm:px-7 text-center justify-center inline-flex items-center gap-2"
              >
                <Bike className="w-4 h-4 shrink-0" />
                <span>{content.heroPrimaryCtaText || 'Explore Our Fleet'}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </VisualEditableButton>

              <VisualEditableButton
                pageKey="home"
                textPath="heroSecondaryCtaText"
                urlPath="heroSecondaryCtaLink"
                label="Hero Secondary Button"
                buttonText={content.heroSecondaryCtaText || 'View Trails & Routes'}
                buttonUrl={content.heroSecondaryCtaLink || '/egerton/rides'}
                className="btn-secondary-jungle w-full sm:w-auto text-xs sm:text-sm py-2.5 sm:py-3.5 px-5 sm:px-7 text-center justify-center inline-flex items-center gap-2"
              >
                <span>{content.heroSecondaryCtaText || 'View Trails & Routes'}</span>
              </VisualEditableButton>
            </div>

            {/* Active Slide Photography Label (Carousel controls live in HeroCarousel bar) */}
            {activeSlide?.title && (
              <div className="inline-flex items-center gap-2 text-[11px] text-[#E2EFE7]/85 pt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#F47A20]" />
                <span className="font-medium truncate max-w-md">
                  {activeSlide.title}
                  {activeSlide.subtitle ? ` — ${activeSlide.subtitle}` : ''}
                </span>
              </div>
            )}

            {/* Key Field Stats Strip */}
            <div className="pt-4 sm:pt-6 mt-1 sm:mt-3 border-t border-white/15 grid grid-cols-3 gap-2 sm:gap-4 max-w-lg">
              <div>
                <VisualEditableText
                  pageKey="home"
                  path="liveStats.stat1Value"
                  label="Stat 1 Value"
                  value={content.liveStats?.stat1Value || '50+'}
                  className="text-lg sm:text-2xl font-bold text-white block"
                  as="span"
                />
                <VisualEditableText
                  pageKey="home"
                  path="liveStats.stat1Label"
                  label="Stat 1 Label"
                  value={content.liveStats?.stat1Label || 'Smart Fleet Bikes'}
                  className="text-[10px] sm:text-xs text-[#A5A89D] uppercase tracking-wider"
                  as="span"
                />
              </div>
              <div>
                <VisualEditableText
                  pageKey="home"
                  path="liveStats.stat2Value"
                  label="Stat 2 Value"
                  value={content.liveStats?.stat2Value || '180+'}
                  className="text-lg sm:text-2xl font-bold text-[#F47A20] block"
                  as="span"
                />
                <VisualEditableText
                  pageKey="home"
                  path="liveStats.stat2Label"
                  label="Stat 2 Label"
                  value={content.liveStats?.stat2Label || 'Active Cruisers'}
                  className="text-[10px] sm:text-xs text-[#A5A89D] uppercase tracking-wider"
                  as="span"
                />
              </div>
              <div>
                <VisualEditableText
                  pageKey="home"
                  path="liveStats.stat3Value"
                  label="Stat 3 Value"
                  value={content.liveStats?.stat3Value || '2,250m'}
                  className="text-lg sm:text-2xl font-bold text-[#7BAE72] block"
                  as="span"
                />
                <VisualEditableText
                  pageKey="home"
                  path="liveStats.stat3Label"
                  label="Stat 3 Label"
                  value={content.liveStats?.stat3Label || 'Highland Base'}
                  className="text-[10px] sm:text-xs text-[#A5A89D] uppercase tracking-wider"
                  as="span"
                />
              </div>
            </div>
          </div>

          {/* Right: Dispatch Field Stamp Card */}
          <div className="lg:col-span-4 bg-[#174D3A]/90 backdrop-blur-md p-5 sm:p-6 rounded-3xl border border-white/20 shadow-2xl flex flex-col gap-4 text-white">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <VisualEditableText
                pageKey="home"
                path="dispatchCardTitle"
                label="Dispatch Stamp Title"
                value={content.dispatchCardTitle || 'Active Dispatch'}
                className="text-[10px] font-bold uppercase tracking-widest text-[#7BAE72]"
                as="span"
              />
              <VisualEditableText
                pageKey="home"
                path="dispatchCardBadge"
                label="Dispatch Stamp Badge"
                value={content.dispatchCardBadge || 'Daily Hubs'}
                className="px-2.5 py-0.5 rounded-full bg-[#286B4B] text-white text-[10px] font-semibold"
                as="span"
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-start gap-3">
                <MapPin className="w-4 h-4 text-[#F47A20] shrink-0 mt-0.5" />
                <div className="text-xs">
                  <VisualEditableText
                    pageKey="home"
                    path="dispatchStationsLabel"
                    label="Stations Label"
                    value={content.dispatchStationsLabel || 'Stations Active'}
                    className="font-semibold block text-white"
                    as="span"
                  />
                  <VisualEditableText
                    pageKey="home"
                    path="dispatchStationsValue"
                    label="Stations Locations"
                    value={content.dispatchStationsValue || 'Kilimo Hall Veranda • Gate A Security Hub'}
                    className="text-[#E2EFE7]"
                    as="span"
                  />
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Clock className="w-4 h-4 text-[#7BAE72] shrink-0 mt-0.5" />
                <div className="text-xs">
                  <VisualEditableText
                    pageKey="home"
                    path="dispatchHoursLabel"
                    label="Hours Label"
                    value={content.dispatchHoursLabel || 'Operational Hours'}
                    className="font-semibold block text-white"
                    as="span"
                  />
                  <VisualEditableText
                    pageKey="home"
                    path="dispatchHoursValue"
                    label="Hours Schedule"
                    value={content.dispatchHoursValue || 'Monday – Sunday: 07:00 – 19:30 EAT'}
                    className="text-[#E2EFE7]"
                    as="span"
                  />
                </div>
              </div>

              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-[#F47A20] shrink-0 mt-0.5" />
                <div className="text-xs">
                  <VisualEditableText
                    pageKey="home"
                    path="dispatchSafetyLabel"
                    label="Safety Label"
                    value={content.dispatchSafetyLabel || 'Safety Equipment'}
                    className="font-semibold block text-white"
                    as="span"
                  />
                  <VisualEditableText
                    pageKey="home"
                    path="dispatchSafetyValue"
                    label="Safety Included"
                    value={content.dispatchSafetyValue || 'Helmets & Smart Keyless Locks included'}
                    className="text-[#E2EFE7]"
                    as="span"
                  />
                </div>
              </div>
            </div>

            <VisualEditableButton
              pageKey="home"
              textPath="dispatchButtonText"
              urlPath="dispatchButtonUrl"
              label="Dispatch Card Action"
              buttonText={content.dispatchButtonText || 'View Route Registry'}
              buttonUrl={content.dispatchButtonUrl || '/egerton/rides'}
              className="mt-1 w-full py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-semibold uppercase tracking-wider text-center transition-colors flex items-center justify-center gap-1.5 border border-white/10"
            >
              <span>{content.dispatchButtonText || 'View Route Registry'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </VisualEditableButton>
          </div>
        </div>
          )}
        </HeroCarousel>
      </VisualEditableSection>

      {/* =========================================================================
          SECTION 2: BIKE DISCOVERY — Dynamic Top-Performing Fleet (CMS Managed)
          ========================================================================= */}
      {content.showFleetSection !== false && (
        <FeaturedFleetSection
          orgSlug="egerton"
          cmsConfig={content.featuredFleet}
        />
      )}

      {/* =========================================================================
          SECTION 3: NATURE & TRAILS — Signature Graded Routes
          ========================================================================= */}
      <VisualEditableSection
        pageKey="home"
        visiblePath="showRoutesSection"
        label="Signature Routes"
        isVisible={content.showRoutesSection !== false}
        id="routes"
        className="w-full py-14 sm:py-20 px-margin-mobile lg:px-margin bg-[#F1E6D5] border-y border-[#E5D6C1]"
      >
        <div className="max-w-[1240px] mx-auto flex flex-col gap-8 sm:gap-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-[#174D3A] flex items-center gap-1.5 mb-1">
                <Compass className="w-4 h-4 text-[#F47A20]" />
                <VisualEditableText
                  pageKey="home"
                  path="routesBadge"
                  label="Routes Badge"
                  value={content.routesBadge || 'Topography & Trails'}
                  as="span"
                />
              </span>
              <VisualEditableText
                pageKey="home"
                path="routesHeading"
                label="Routes Heading"
                value={content.routesHeading || 'Signature Highlands Routes'}
                className="font-headline-xl text-[#242821] tracking-tight"
                as="h2"
              />
            </div>
            <Link
              href="/egerton/rides"
              className="inline-flex items-center gap-1.5 text-[#174D3A] hover:text-[#F47A20] font-semibold text-sm transition-colors"
            >
              <span>Explore All Graded Routes &rarr;</span>
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
            {(content.routesItems || []).map((route, idx) => (
              <article
                key={route.id || idx}
                className="bg-white rounded-2xl overflow-hidden border border-[#E5D6C1] shadow-sm hover:shadow-md transition-shadow flex flex-col"
              >
                <div className="relative h-56 w-full overflow-hidden">
                  <VisualEditableImage
                    pageKey="home"
                    path={`routesItems.${idx}.image`}
                    label={`${route.title} Cover`}
                    src={route.image}
                    alt={route.title}
                    folder="routes"
                    className="w-full h-full object-cover transition-transform duration-500 hover:scale-105"
                  />
                  <div className="absolute top-4 left-4 flex gap-2 pointer-events-none">
                    <span className="text-xs font-bold px-3 py-1 rounded-full shadow-sm bg-[#174D3A] text-white">
                      {route.gradeBadge}
                    </span>
                    <span className="text-xs font-bold px-3 py-1 rounded-full bg-white/95 text-[#242821] shadow-sm">
                      {route.distance}
                    </span>
                  </div>
                  <div className="absolute bottom-4 right-4 bg-black/75 backdrop-blur-sm text-white text-xs font-semibold px-3 py-1 rounded-full pointer-events-none">
                    {route.elevation}
                  </div>
                </div>

                <div className="p-6 flex flex-col justify-between flex-1 gap-4">
                  <div>
                    <VisualEditableText
                      pageKey="home"
                      path={`routesItems.${idx}.title`}
                      label={`Route ${idx + 1} Title`}
                      value={route.title}
                      className="font-headline-sm text-[#242821] mb-2 block"
                      as="h3"
                    />
                    <VisualEditableText
                      pageKey="home"
                      path={`routesItems.${idx}.description`}
                      label={`Route ${idx + 1} Description`}
                      value={route.description}
                      isMultiline
                      className="text-xs text-[#77796F] leading-relaxed block"
                      as="p"
                    />
                  </div>

                  <div className="pt-4 border-t border-[#E5D6C1] flex items-center justify-between">
                    <span className="text-xs text-[#286B4B] font-semibold">{route.surface}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedRoute(route)}
                      className="text-xs font-bold text-[#F47A20] hover:text-[#E06810] uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                    >
                      <span>Route Dossier</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </VisualEditableSection>

      {/* =========================================================================
          SECTION 4: ETHOS & PILLARS
          ========================================================================= */}
      <VisualEditableSection
        pageKey="home"
        visiblePath="showActivitiesSection"
        label="Club Ethos & Culture"
        isVisible={content.showActivitiesSection !== false}
        className="w-full py-14 sm:py-20 px-margin-mobile lg:px-margin bg-[#FFF8EF]"
      >
        <div className="max-w-[1240px] mx-auto flex flex-col gap-10">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <VisualEditableText
              pageKey="home"
              path="ethosBadge"
              label="Ethos Badge"
              value={content.ethosBadge || 'Our Philosophy'}
              className="text-xs font-bold uppercase tracking-wider text-[#F47A20] block"
              as="span"
            />
            <VisualEditableText
              pageKey="home"
              path="ethosHeading"
              label="Ethos Heading"
              value={content.ethosHeading || 'Why We Pedal in Njoro'}
              className="font-headline-xl text-[#242821] tracking-tight block"
              as="h2"
            />
            <VisualEditableText
              pageKey="home"
              path="ethosDescription"
              label="Ethos Description"
              value={
                content.ethosDescription ||
                'More than cycling hardware — we cultivate camaraderie, physical endurance, and environmental stewardship across campus.'
              }
              isMultiline
              className="text-sm text-[#77796F] block"
              as="p"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
            {(content.ethosPillars || []).map((pillar, idx) => (
              <div key={pillar.id || idx} className="p-6 rounded-2xl bg-[#F1E6D5] border border-[#E5D6C1] flex flex-col gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#174D3A] text-white flex items-center justify-center shadow-md">
                  <span className="material-symbols-outlined text-xl">{pillar.icon}</span>
                </div>
                <VisualEditableText
                  pageKey="home"
                  path={`ethosPillars.${idx}.title`}
                  label={`Pillar ${idx + 1} Title`}
                  value={pillar.title}
                  className="font-headline-sm text-[#242821]"
                  as="h3"
                />
                <VisualEditableText
                  pageKey="home"
                  path={`ethosPillars.${idx}.description`}
                  label={`Pillar ${idx + 1} Description`}
                  value={pillar.description}
                  isMultiline
                  className="text-xs text-[#77796F] leading-relaxed"
                  as="p"
                />
              </div>
            ))}
          </div>
        </div>
      </VisualEditableSection>

      {/* =========================================================================
          SECTION 5: PHOTO GALLERY
          ========================================================================= */}
      <VisualEditableSection
        pageKey="home"
        visiblePath="showGallerySection"
        label="Highland Gallery"
        isVisible={
          (content as { showGallerySection?: boolean }).showGallerySection !== false
        }
        className="w-full py-14 sm:py-20 px-margin-mobile lg:px-margin bg-[#0F3628] text-white"
      >
        <div className="max-w-[1240px] mx-auto flex flex-col gap-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <VisualEditableText
                pageKey="home"
                path="galleryBadge"
                label="Gallery Badge"
                value={content.galleryBadge || 'Highland Moments'}
                className="text-xs font-bold uppercase tracking-wider text-[#7BAE72] block mb-1"
                as="span"
              />
              <VisualEditableText
                pageKey="home"
                path="galleryHeading"
                label="Gallery Heading"
                value={content.galleryHeading || 'Captured Along the Trail'}
                className="font-headline-xl text-white tracking-tight block"
                as="h2"
              />
            </div>
            <VisualEditableText
              pageKey="home"
              path="galleryDescription"
              label="Gallery Description"
              value={
                content.galleryDescription ||
                'Snapshots from dawn rollouts, muddy escarpment gravel grinds, and sunset returns across the university grounds.'
              }
              isMultiline
              className="text-sm text-[#E2EFE7] max-w-md block"
              as="p"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(content.galleryItems || []).map((item, idx) => {
              const safeGalleryImg = sanitizeCmsImageUrl(item.image);
              return (
              <div
                key={item.id || idx}
                onClick={() => {
                  if (safeGalleryImg) {
                    setActivePhoto({ title: item.title, category: item.category, image: safeGalleryImg });
                  }
                }}
                className={`relative h-64 rounded-2xl overflow-hidden group shadow-lg ${
                  safeGalleryImg ? 'cursor-pointer' : ''
                } ${item.span || ''}`}
              >
                <VisualEditableImage
                  pageKey="home"
                  path={`galleryItems.${idx}.image`}
                  label={`Gallery Item ${idx + 1}`}
                  src={safeGalleryImg}
                  alt={item.title}
                  folder="gallery"
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex flex-col justify-end p-4 pointer-events-none">
                  <span className="text-[10px] uppercase font-bold text-[#F47A20] tracking-wider">
                    {item.category}
                  </span>
                  <span className="text-sm font-bold text-white">{item.title}</span>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      </VisualEditableSection>

      {/* =========================================================================
          SECTION 6: COMMUNITY DISPATCH CALLOUT
          ========================================================================= */}
      <VisualEditableSection
        pageKey="home"
        visiblePath="showCommunitySection"
        label="Community Dispatch"
        isVisible={content.showCommunitySection !== false}
        className="w-full py-16 px-margin-mobile lg:px-margin bg-[#174D3A] text-white"
      >
        <div className="max-w-[1240px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 flex flex-col gap-4">
            <VisualEditableText
              pageKey="home"
              path="dispatchHeading"
              label="Bottom Callout Heading"
              value={content.dispatchHeading || 'Ready to Roll With the Peloton?'}
              className="text-2xl sm:text-3xl font-bold tracking-tight text-white block"
              as="h2"
            />
            <VisualEditableText
              pageKey="home"
              path="dispatchQuote"
              label="Bottom Callout Description"
              value={
                content.dispatchQuote ||
                'Join over 180 student cyclists exploring Kenya’s Rift Valley. Smart QR unlocks, guided pelotons, and mechanical support await.'
              }
              isMultiline
              className="text-sm text-[#E2EFE7] max-w-2xl leading-relaxed block"
              as="p"
            />
            <div className="pt-2">
              <VisualEditableButton
                pageKey="home"
                textPath="dispatchCtaText"
                urlPath="dispatchCtaLink"
                label="Bottom Callout CTA Button"
                buttonText={content.dispatchCtaText || 'Unlock Your First Ride'}
                buttonUrl={content.dispatchCtaLink || '/portal/egerton'}
                className="btn-primary-adventure inline-flex items-center gap-2"
              >
                <span>{content.dispatchCtaText || 'Unlock Your First Ride'}</span>
                <ArrowRight className="w-4 h-4" />
              </VisualEditableButton>
            </div>
          </div>

          <div className="lg:col-span-4 bg-[#0F3628] p-6 rounded-2xl border border-white/15 flex flex-col gap-4 text-xs text-[#E2EFE7]">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider">
              <VisualEditableText
                pageKey="home"
                fieldPath="quickFactsTitle"
                label="Quick Facts Title"
                value={content.quickFactsTitle || 'Student Club Quick Facts'}
                className="text-white"
              />
            </h4>
            <div className="space-y-2">
              <div className="flex justify-between pb-2 border-b border-white/10">
                <VisualEditableText
                  pageKey="home"
                  fieldPath="quickFact1Label"
                  label="Quick Fact 1 Label"
                  value={content.quickFact1Label || 'Membership Fee'}
                  className="text-[#A5A89D]"
                />
                <VisualEditableText
                  pageKey="home"
                  fieldPath="quickFact1Value"
                  label="Quick Fact 1 Value"
                  value={content.quickFact1Value || '0 KES (Free)'}
                  className="font-bold text-white"
                />
              </div>
              <div className="flex justify-between pb-2 border-b border-white/10">
                <VisualEditableText
                  pageKey="home"
                  fieldPath="quickFact2Label"
                  label="Quick Fact 2 Label"
                  value={content.quickFact2Label || 'Standard Rental'}
                  className="text-[#A5A89D]"
                />
                <VisualEditableText
                  pageKey="home"
                  fieldPath="quickFact2Value"
                  label="Quick Fact 2 Value"
                  value={content.quickFact2Value || 'From 40 KES/hr'}
                  className="font-bold text-[#F47A20]"
                />
              </div>
              <div className="flex justify-between pb-2 border-b border-white/10">
                <VisualEditableText
                  pageKey="home"
                  fieldPath="quickFact3Label"
                  label="Quick Fact 3 Label"
                  value={content.quickFact3Label || 'Weekly Long Ride'}
                  className="text-[#A5A89D]"
                />
                <VisualEditableText
                  pageKey="home"
                  fieldPath="quickFact3Value"
                  label="Quick Fact 3 Value"
                  value={content.quickFact3Value || 'Saturday 06:30 AM'}
                  className="font-bold text-white"
                />
              </div>
              <div className="flex justify-between">
                <VisualEditableText
                  pageKey="home"
                  fieldPath="quickFact4Label"
                  label="Quick Fact 4 Label"
                  value={content.quickFact4Label || 'Station Location'}
                  className="text-[#A5A89D]"
                />
                <VisualEditableText
                  pageKey="home"
                  fieldPath="quickFact4Value"
                  label="Quick Fact 4 Value"
                  value={content.quickFact4Value || 'Kilimo Hall Veranda'}
                  className="font-bold text-[#7BAE72]"
                />
              </div>
            </div>
          </div>
        </div>
      </VisualEditableSection>

      {/* =========================================================================
          INTERACTIVE ROUTE DOSSIER MODAL
          ========================================================================= */}
      {selectedRoute && (
        <div
          className="fixed inset-0 z-50 bg-[#0F3628]/70 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 sm:p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto border border-[#E5D6C1]">
            <button
              type="button"
              onClick={() => setSelectedRoute(null)}
              className="absolute top-5 right-5 p-2 rounded-full bg-[#F1E6D5] hover:bg-[#E5D6C1] text-[#242821] transition-colors cursor-pointer"
              aria-label="Close route dossier"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex flex-col gap-4">
              <span className="text-xs font-bold px-3 py-1 rounded-full w-fit bg-[#174D3A] text-white">
                {selectedRoute.gradeBadge}
              </span>

              <h3 className="font-headline-lg text-[#242821]">{selectedRoute.title}</h3>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-[#FFF8EF] p-4 rounded-xl border border-[#E5D6C1] text-xs">
                <div>
                  <span className="text-[#77796F] block">Distance</span>
                  <span className="font-bold text-[#242821] text-sm">{selectedRoute.distance}</span>
                </div>
                <div>
                  <span className="text-[#77796F] block">Elevation Gain</span>
                  <span className="font-bold text-[#F47A20] text-sm">{selectedRoute.elevation}</span>
                </div>
                <div>
                  <span className="text-[#77796F] block">Surface</span>
                  <span className="font-bold text-[#174D3A] text-sm">{selectedRoute.surface}</span>
                </div>
              </div>

              <p className="text-sm text-[#77796F] leading-relaxed">{selectedRoute.description}</p>

              <div className="bg-[#EAF4EE] p-4 rounded-xl text-xs text-[#174D3A] space-y-1">
                <span className="font-bold uppercase tracking-wider block text-[#286B4B]">
                  Expedition Schedule &amp; Marshalling
                </span>
                <p>Rollout is organized from Main Gate A at 06:30 AM sharp. Escort sweepers accompany the pack.</p>
              </div>

              <div className="flex flex-wrap justify-end gap-3 pt-3 border-t border-[#E5D6C1]">
                <button
                  type="button"
                  onClick={() => setSelectedRoute(null)}
                  className="px-5 py-2.5 rounded-full text-xs font-semibold uppercase tracking-wider text-[#77796F] hover:text-[#242821] cursor-pointer"
                >
                  Dismiss
                </button>
                <Link
                  href="/portal/egerton"
                  className="btn-primary-adventure text-xs"
                >
                  <span>Reserve Bike for This Route</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          INTERACTIVE PHOTO LIGHTBOX MODAL
          ========================================================================= */}
      {activePhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 sm:p-6"
          onClick={() => setActivePhoto(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="relative max-w-4xl w-full bg-black rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setActivePhoto(null)}
              className="absolute top-4 right-4 z-10 p-2 rounded-full bg-black/60 hover:bg-black text-white transition-colors cursor-pointer"
              aria-label="Close photo preview"
            >
              <X className="w-5 h-5" />
            </button>
            {sanitizeCmsImageUrl(activePhoto.image) ? (
              <img
                src={sanitizeCmsImageUrl(activePhoto.image)}
                alt={activePhoto.title}
                className="w-full max-h-[75vh] object-contain mx-auto"
              />
            ) : null}
            <div className="p-4 bg-[#174D3A] text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-base font-bold text-white">{activePhoto.title}</h4>
                <p className="text-xs text-[#E2EFE7]">{activePhoto.category}</p>
              </div>
              <span className="text-[11px] font-mono text-[#F47A20] uppercase font-semibold">
                Egerton Campus Cruisers Photo Archive
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
