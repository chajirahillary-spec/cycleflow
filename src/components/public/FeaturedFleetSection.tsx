'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Bike as BikeIcon,
  ArrowRight,
  CheckCircle2,
  Star,
  Clock,
  Sparkles,
  ShieldCheck,
  AlertCircle,
  Layers,
  Gauge,
  Compass,
} from 'lucide-react';
import { RankedBikeItem, FeaturedFleetResult } from '@/lib/cms/featuredFleetService';
import { FeaturedFleetConfig, BikeSpecField } from '@/lib/cms/types';
import { sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';
import { VisualEditableText } from '@/components/cms/VisualEditable';

interface FeaturedFleetSectionProps {
  orgSlug?: string;
  cmsConfig?: FeaturedFleetConfig;
  previewMode?: boolean;
}

export default function FeaturedFleetSection({
  orgSlug = 'egerton',
  cmsConfig,
  previewMode = false,
}: FeaturedFleetSectionProps) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<FeaturedFleetResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function loadFeaturedBikes() {
      try {
        setLoading(true);
        const url = `/api/portal/${orgSlug}/featured-bikes${previewMode ? '?preview=true' : ''}`;
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error('Failed to load featured bikes');
        }
        const json: FeaturedFleetResult = await res.json();
        if (isMounted) {
          setData(json);
          setError(null);
        }
      } catch (err: any) {
        if (isMounted) {
          console.error('[FeaturedFleetSection] Error loading bikes:', err);
          setError('Unable to load current fleet rankings.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    loadFeaturedBikes();

    return () => {
      isMounted = false;
    };
  }, [orgSlug, previewMode]);

  // Use props CMS config if provided, otherwise API returned config
  const activeConfig = cmsConfig || data?.config || {
    enabled: true,
    heading: 'Top-Performing Campus & Trail Fleet',
    badge: 'Ranked by Real Cruiser Popularity',
    description:
      'Explore the most-rented, highest-rated cruisers across Kilimo Hall and Gate A stations. Verified by genuine rider mileage and community reviews.',
    selectionStrategy: 'automatic',
    displayCount: 3,
    manualBikeIds: [],
    visibleSpecs: ['gears', 'suspension', 'wheelSize', 'brakeType', 'rate', 'status'],
    cardCtaText: 'Rent This Bike',
    cardCtaTarget: 'details',
    layoutVariant: 'grid',
    imageAspectRatio: 'standard',
  };

  if (activeConfig.enabled === false) {
    return null;
  }

  const bikes = data?.bikes || [];
  const visibleSpecs = new Set<BikeSpecField>(activeConfig.visibleSpecs || ['gears', 'suspension', 'wheelSize', 'brakeType', 'rate', 'status']);

  return (
    <section id="fleet" className="w-full py-14 sm:py-20 px-margin-mobile lg:px-margin bg-[#FFF8EF]">
      <div className="max-w-[1240px] mx-auto flex flex-col gap-8 sm:gap-10">
        {/* Header Block */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#174D3A]/10 text-[#174D3A] text-xs font-bold uppercase tracking-wider mb-2">
              <BikeIcon className="w-3.5 h-3.5 text-[#F47A20]" />
              <VisualEditableText
                pageKey="home"
                path="featuredFleet.badge"
                label="Featured Fleet Badge"
                value={activeConfig.badge}
                as="span"
              />
            </div>
            <VisualEditableText
              pageKey="home"
              path="featuredFleet.heading"
              label="Featured Fleet Heading"
              value={activeConfig.heading}
              className="font-headline-xl text-[#242821] tracking-tight block"
              as="h2"
            />
          </div>

          <VisualEditableText
            pageKey="home"
            path="featuredFleet.description"
            label="Featured Fleet Description"
            value={activeConfig.description}
            isMultiline
            className="text-sm text-[#77796F] max-w-md"
            as="p"
          />
        </div>

        {/* Loading Skeletons */}
        {loading && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
            {[1, 2, 3].map((n) => (
              <div key={n} className="adventure-card p-6 flex flex-col justify-between animate-pulse">
                <div>
                  <div className="h-44 bg-stone-200 rounded-xl mb-4" />
                  <div className="h-4 bg-stone-200 rounded w-1/3 mb-3" />
                  <div className="h-6 bg-stone-200 rounded w-3/4 mb-4" />
                  <div className="space-y-2">
                    <div className="h-3 bg-stone-200 rounded w-full" />
                    <div className="h-3 bg-stone-200 rounded w-5/6" />
                  </div>
                </div>
                <div className="pt-6 mt-6 border-t border-[#E5D6C1]">
                  <div className="h-10 bg-stone-200 rounded-full w-full" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Empty State */}
        {!loading && bikes.length === 0 && (
          <div className="p-10 sm:p-14 text-center bg-white/70 border border-[#E5D6C1] rounded-3xl max-w-xl mx-auto space-y-4">
            <div className="w-12 h-12 rounded-full bg-[#E2EFE7] text-[#174D3A] flex items-center justify-center mx-auto">
              <BikeIcon className="w-6 h-6" />
            </div>
            <VisualEditableText
              pageKey="home"
              path="featuredFleet.emptyHeading"
              label="Empty Fleet Heading"
              value={(activeConfig as any).emptyHeading || 'Campus Fleet Being Prepped'}
              className="font-headline-sm text-[#242821] block"
              as="h3"
            />
            <VisualEditableText
              pageKey="home"
              path="featuredFleet.emptyDescription"
              label="Empty Fleet Description"
              value={
                (activeConfig as any).emptyDescription ||
                'Our cruisers are currently undergoing routine safety checks and maintenance before trail deployment. Explore our signature routes or check back shortly.'
              }
              isMultiline
              className="text-sm text-[#77796F] leading-relaxed block"
              as="p"
            />
            <div className="pt-2">
              <Link
                href="/egerton/rides"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#174D3A] text-white text-xs font-semibold uppercase tracking-wider hover:bg-[#0F3628] transition-colors"
              >
                <span>View Route Registry</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        )}

        {/* Active Cards Grid or Carousel */}
        {!loading && bikes.length > 0 && (
          <div
            className={
              activeConfig.layoutVariant === 'carousel'
                ? 'flex gap-6 overflow-x-auto pb-4 snap-x'
                : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8'
            }
          >
            {bikes.slice(0, activeConfig.displayCount || bikes.length).map((bike, idx) => {
              const isAvailable = bike.availability === 'AVAILABLE';
              const isRented = bike.availability === 'RENTED';
              const isReserved = bike.availability === 'RESERVED';

              const detailsUrl = `/portal/${orgSlug}/bikes/${bike.id}`;
              const reserveUrl = isAvailable
                ? `/portal/${orgSlug}/bikes/${bike.id}/reserve`
                : detailsUrl;

              return (
                <div
                  key={bike.id}
                  className={`adventure-card p-6 flex flex-col justify-between group hover:border-[#F47A20]/40 transition-all duration-300 ${
                    activeConfig.layoutVariant === 'carousel'
                      ? 'min-w-[290px] sm:min-w-[340px] snap-start shrink-0'
                      : ''
                  }`}
                >
                  <div>
                    {/* Image Container with Badges */}
                    <div className="relative h-48 w-full rounded-2xl overflow-hidden mb-4 bg-stone-100 border border-[#E5D6C1]/60">
                      {sanitizeCmsImageUrl(bike.imageUrl) ? (
                        <img
                          src={sanitizeCmsImageUrl(bike.imageUrl)}
                          alt={bike.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-[#0F3628] via-[#174D3A] to-[#236B52] flex flex-col items-center justify-center gap-2 text-white/85">
                          <BikeIcon className="w-8 h-8 text-[#F47A20]" />
                          <span className="text-[11px] font-semibold tracking-wide px-3 text-center line-clamp-1">
                            {bike.name}
                          </span>
                        </div>
                      )}

                      {/* Top Overlay Badges */}
                      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                        {/* Popularity Badge */}
                        {bike.popularityBadge ? (
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide uppercase bg-[#174D3A]/90 text-white backdrop-blur-md shadow-xs flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-[#F47A20]" />
                            <span>{bike.popularityBadge}</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide uppercase bg-[#242821]/80 text-white backdrop-blur-md shadow-xs">
                            {bike.category}
                          </span>
                        )}

                        {/* Authoritative Availability Pill */}
                        {visibleSpecs.has('status') && (
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide uppercase shadow-xs flex items-center gap-1.5 backdrop-blur-md ${
                              isAvailable
                                ? 'bg-emerald-600/90 text-white'
                                : isRented
                                ? 'bg-amber-600/90 text-white'
                                : 'bg-blue-600/90 text-white'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isAvailable
                                  ? 'bg-white animate-pulse'
                                  : 'bg-white/80'
                              }`}
                            />
                            <span>
                              {isAvailable ? 'Available Now' : isRented ? 'On Ride' : 'Reserved Today'}
                            </span>
                          </span>
                        )}
                      </div>

                      {/* Station Location Pill (Bottom Left) */}
                      <div className="absolute bottom-2.5 left-3 pointer-events-none">
                        <span className="text-[10px] font-semibold text-white bg-black/55 backdrop-blur-xs px-2 py-0.5 rounded-md">
                          Station: {bike.location}
                        </span>
                      </div>
                    </div>

                    {/* Rates & Type Strip */}
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#174D3A] bg-[#E2EFE7] px-3 py-1 rounded-full">
                        {bike.type || bike.category}
                      </span>
                      {visibleSpecs.has('rate') && (
                        <div className="text-right">
                          <span className="text-sm font-extrabold text-[#F47A20]">
                            KES {bike.hourlyRate}
                          </span>
                          <span className="text-[11px] font-medium text-[#77796F]">/hr</span>
                        </div>
                      )}
                    </div>

                    {/* Bike Name */}
                    <Link href={detailsUrl} className="block group-hover:text-[#F47A20] transition-colors">
                      <h3 className="font-headline-sm text-[#242821] mb-2 line-clamp-1">
                        {bike.name}
                      </h3>
                    </Link>

                    {/* Community Rating & Rides Count */}
                    <div className="flex items-center gap-2 mb-3 text-xs text-[#77796F]">
                      <div className="flex items-center gap-1 text-[#F47A20]">
                        <Star className="w-3.5 h-3.5 fill-[#F47A20]" />
                        <span className="font-bold text-[#242821]">{bike.ratingAverage.toFixed(1)}</span>
                      </div>
                      <span>•</span>
                      <span>{bike.reviewCount} {bike.reviewCount === 1 ? 'review' : 'reviews'}</span>
                      <span>•</span>
                      <span>{bike.totalRentals} completed rides</span>
                    </div>

                    {/* Authoritative Bike Specifications */}
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E5D6C1]/50 text-[11px]">
                      {visibleSpecs.has('gears') && bike.specifications.gears && (
                        <div className="flex items-center gap-1.5 text-[#242821]">
                          <Gauge className="w-3.5 h-3.5 text-[#174D3A] shrink-0" />
                          <span className="truncate">{bike.specifications.gears}</span>
                        </div>
                      )}

                      {visibleSpecs.has('suspension') && bike.specifications.suspension && (
                        <div className="flex items-center gap-1.5 text-[#242821]">
                          <Layers className="w-3.5 h-3.5 text-[#174D3A] shrink-0" />
                          <span className="truncate">{bike.specifications.suspension}</span>
                        </div>
                      )}

                      {visibleSpecs.has('wheelSize') && bike.specifications.wheelSize && (
                        <div className="flex items-center gap-1.5 text-[#242821]">
                          <Compass className="w-3.5 h-3.5 text-[#174D3A] shrink-0" />
                          <span className="truncate">{bike.specifications.wheelSize} Wheels</span>
                        </div>
                      )}

                      {visibleSpecs.has('brakeType') && bike.specifications.brakeType && (
                        <div className="flex items-center gap-1.5 text-[#242821]">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#174D3A] shrink-0" />
                          <span className="truncate">{bike.specifications.brakeType}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Action Button Strip */}
                  <div className="pt-5 mt-5 border-t border-[#E5D6C1] flex flex-col gap-2">
                    <Link
                      href={activeConfig.cardCtaTarget === 'reserve' ? reserveUrl : detailsUrl}
                      className={`w-full text-xs font-bold py-3 px-4 rounded-full flex items-center justify-center gap-2 transition-all uppercase tracking-wider cursor-pointer shadow-xs ${
                        isAvailable
                          ? 'bg-[#174D3A] hover:bg-[#0F3628] text-white hover:shadow-md'
                          : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                      }`}
                    >
                      <span>
                        {isAvailable
                          ? activeConfig.cardCtaText || 'Rent This Bike'
                          : isRented
                          ? 'View Ride Schedule'
                          : 'Check Availability'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>

                    <Link
                      href={detailsUrl}
                      className="text-[11px] font-semibold text-center text-[#77796F] hover:text-[#174D3A] transition-colors py-0.5"
                    >
                      View Full Specifications & Reviews
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
