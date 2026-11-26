'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Compass,
  MapPin,
  Calendar,
  Clock,
  ArrowRight,
  ArrowDown,
  CheckCircle2,
  X,
  Sparkles,
  Mountain,
  Gauge,
  ShieldCheck,
  Bike,
  Activity,
} from 'lucide-react';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import { VisualEditableText, VisualEditableImage } from '@/components/cms/VisualEditable';
import { RideDossierItem } from '@/lib/cms/types';
import PageHero from '@/components/public/PageHero';
import { sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';

type GradeFilter = 'all' | 'grade-a' | 'grade-b' | 'grade-c';
const VALID_GRADES = new Set<GradeFilter>(['all', 'grade-a', 'grade-b', 'grade-c']);

export default function RidesAndAdventuresPage() {
  const { content } = useEgertonPageCms('rides');
  const { content: galleryContent } = useEgertonPageCms('gallery');
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const currentQuery = searchParams?.toString() || '';
  const [optimisticFilter, setOptimisticFilter] = useState<{
    query: string;
    grade: GradeFilter;
  } | null>(null);
  const [activeModalId, setActiveModalId] = useState<string | null>(null);
  const [notificationMsg, setNotificationMsg] = useState<string | null>(null);

  const paramGrade = searchParams?.get('grade')?.toLowerCase() as GradeFilter | undefined;
  const urlGrade: GradeFilter =
    paramGrade && VALID_GRADES.has(paramGrade) ? paramGrade : 'all';
  const filter: GradeFilter =
    optimisticFilter && optimisticFilter.query === currentQuery
      ? optimisticFilter.grade
      : urlGrade;

  const handleGradeChange = (nextGrade: GradeFilter) => {
    setOptimisticFilter({ query: currentQuery, grade: nextGrade });
    const params = new URLSearchParams(currentQuery);
    if (nextGrade === 'all') {
      params.delete('grade');
    } else {
      params.set('grade', nextGrade);
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const rides = content.rides && content.rides.length > 0 ? content.rides : [];

  const filteredRides = rides.filter((ride) => {
    if (filter === 'all') return true;
    return ride.gradeKey === filter;
  });

  const activeDossier = rides.find((r) => r.id === activeModalId);

  const handleConfirmPresence = () => {
    setActiveModalId(null);
    setNotificationMsg(
      'Rider presence confirmed! Check your student email for the GPX file, elevation guide, and safety pack.'
    );
    setTimeout(() => setNotificationMsg(null), 5000);
  };

  return (
    <div className="flex flex-col w-full bg-[#FFF8EF]">
      {/* Toast Notification Alert */}
      {notificationMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#174D3A] text-white px-5 py-3.5 rounded-2xl shadow-2xl border border-white/20 flex items-center gap-3 max-w-md animate-bounce">
          <CheckCircle2 className="w-5 h-5 text-[#F47A20] shrink-0" />
          <p className="text-xs sm:text-sm font-medium">{notificationMsg}</p>
        </div>
      )}

      {/* =========================================================================
          SECTION 1: HERO OVERLAY (Firebase Gallery + Adaptive Deep Jungle Scrim)
          ========================================================================= */}
      <PageHero
        directImageUrl={content.heroBackgroundImage}
        explicitSlides={content.heroSlides}
        placement="rides_hero"
        galleryItems={galleryContent.items}
        preferredContrastMode={content.heroContrastMode}
        preferredFocalPoint={content.heroFocalPoint}
        defaultTitle={content.heroHeadline || 'Trails, Ridges & Horizons.'}
        defaultSubtitle={content.heroDescription}
        fallbackAlt="Egerton Campus Cruisers graded trails and highland routes"
        breadcrumbs={[
          { label: 'Home', href: '/egerton' },
          { label: 'Rides & Trails' },
        ]}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Column: Hero Text */}
          <div className="lg:col-span-8 flex flex-col gap-4 sm:gap-5 text-white">
            {/* Pill Eyebrow Badge */}
            <div className="inline-flex items-center gap-2 bg-[#174D3A]/90 border border-white/20 backdrop-blur-md px-3.5 py-1.5 rounded-full w-fit shadow-md">
              <span className="w-2 h-2 rounded-full bg-[#F47A20] animate-pulse shrink-0" />
              <VisualEditableText
                pageKey="rides"
                path="heroBadge"
                label="Rides Hero Badge"
                value={content.heroBadge || 'Njoro Highlands Expedition Log • Vol. 14'}
                className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-[#E2EFE7]"
                as="span"
              />
            </div>

            {/* Main Headline */}
            <VisualEditableText
              pageKey="rides"
              path="heroHeadline"
              label="Rides Hero Headline"
              value={content.heroHeadline || 'Trails, Ridges & Horizons.'}
              className="text-2xl xs:text-3xl sm:text-4xl md:text-5xl lg:text-[3.5rem] font-extrabold text-white tracking-tight leading-[1.18] sm:leading-[1.12] drop-shadow-md max-w-3xl block"
              as="h1"
            />

            {/* Subtitle / Description */}
            <VisualEditableText
              pageKey="rides"
              path="heroDescription"
              label="Rides Hero Description"
              value={
                content.heroDescription ||
                'From gentle tarmac campus loops to thrilling gravel descents in Nakuru County — discover the untamed adventures waiting for your wheels.'
              }
              isMultiline
              className="text-xs sm:text-sm md:text-base text-[#E2EFE7] max-w-2xl leading-relaxed drop-shadow-sm block"
              as="p"
            />

            {/* Micro Quick-Action on Mobile */}
            <div className="pt-2 flex sm:hidden items-center gap-3">
              <a
                href="#featured-rides"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F47A20] text-white text-xs font-bold uppercase tracking-wider shadow-lg"
              >
                <span>Browse Routes</span>
                <ArrowDown className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Right Column: Tactical Dispatch Stat Stamp */}
          <div className="lg:col-span-4 w-full">
            <div className="bg-[#133D2F]/92 backdrop-blur-md border border-white/15 p-5 sm:p-6 rounded-2xl shadow-2xl text-white flex flex-col gap-4">
              <div className="flex items-center justify-between pb-3 border-b border-white/15">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#E2EFE7]">
                  <Activity className="w-4 h-4 text-[#F47A20]" />
                  <span>Live Field Status</span>
                </div>
                <VisualEditableText
                  pageKey="rides"
                  path="statusBadge"
                  label="Status Badge"
                  value={content.statusBadge || 'Dry Trails • Optimal Pacing'}
                  className="px-2.5 py-1 rounded-full bg-[#F47A20] text-white text-[10px] sm:text-xs font-bold uppercase tracking-wide"
                  as="span"
                />
              </div>

              <div className="grid grid-cols-2 gap-4 pt-1">
                <div className="flex flex-col">
                  <span className="text-[11px] text-[#A5C4B4] uppercase tracking-wider font-medium">
                    Weekend Group
                  </span>
                  <VisualEditableText
                    pageKey="rides"
                    path="weekendRidersCount"
                    label="Weekend Riders Count"
                    value={content.weekendRidersCount || '42 Riders Registered'}
                    className="text-sm sm:text-base font-extrabold text-white mt-0.5"
                    as="span"
                  />
                </div>
                <div className="flex flex-col">
                  <span className="text-[11px] text-[#A5C4B4] uppercase tracking-wider font-medium">
                    Rift Altitude
                  </span>
                  <VisualEditableText
                    pageKey="rides"
                    path="riftAltitude"
                    label="Rift Altitude"
                    value={content.riftAltitude || '2,230m Highland Base'}
                    className="text-sm sm:text-base font-extrabold text-[#F47A20] mt-0.5"
                    as="span"
                  />
                </div>
              </div>

              <a
                href="#featured-rides"
                className="mt-2 w-full inline-flex items-center justify-center gap-2 bg-[#F47A20] hover:bg-[#d96716] text-white font-bold text-xs sm:text-sm uppercase tracking-wider py-3 rounded-xl shadow-md transition-all cursor-pointer"
              >
                <span>View Route Registry</span>
                <ArrowDown className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>
      </PageHero>

      {/* =========================================================================
          SECTION 2: RIDING CULTURE & CLASSIFICATION TRACKS
          ========================================================================= */}
      <section className="w-full bg-[#FFF8EF] py-12 sm:py-16 lg:py-20 border-b border-[#E5D6C1]/60">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[#E5D6C1]">
            <div className="flex flex-col max-w-xl">
              <div className="flex items-center gap-2 text-[#174D3A] mb-2">
                <Compass className="w-4 h-4 text-[#F47A20]" />
                <span className="text-xs font-bold uppercase tracking-widest text-[#174D3A]">
                  Graded Topography
                </span>
              </div>
              <VisualEditableText
                pageKey="rides"
                path="cultureHeading"
                label="Culture Heading"
                value={content.cultureHeading || 'Riding Culture & Graded Topography'}
                className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#0F3628] tracking-tight uppercase block"
                as="h2"
              />
              <VisualEditableText
                pageKey="rides"
                path="cultureDescription"
                label="Culture Description"
                value={
                  content.cultureDescription ||
                  'Every peloton operates with calibrated pacing, sweepers, and safety marshals designed for varying student endurance levels.'
                }
                isMultiline
                className="text-xs sm:text-sm md:text-base text-[#555A50] mt-2 block leading-relaxed"
                as="p"
              />
            </div>

            {/* Grade Filter Chips (Horizontal Scroll on Mobile) */}
            <div className="w-full lg:w-auto overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
              <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl shadow-sm border border-[#E5D6C1] w-max">
                <button
                  type="button"
                  onClick={() => handleGradeChange('all')}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                    filter === 'all'
                      ? 'bg-[#174D3A] text-white shadow-md'
                      : 'text-[#555A50] hover:text-[#0F3628] hover:bg-[#F4F6F2]'
                  }`}
                >
                  All Rides
                </button>
                <button
                  type="button"
                  onClick={() => handleGradeChange('grade-a')}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                    filter === 'grade-a'
                      ? 'bg-[#174D3A] text-white shadow-md'
                      : 'text-[#555A50] hover:text-[#0F3628] hover:bg-[#F4F6F2]'
                  }`}
                >
                  Grade A • Campus
                </button>
                <button
                  type="button"
                  onClick={() => handleGradeChange('grade-b')}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                    filter === 'grade-b'
                      ? 'bg-[#174D3A] text-white shadow-md'
                      : 'text-[#555A50] hover:text-[#0F3628] hover:bg-[#F4F6F2]'
                  }`}
                >
                  Grade B • Escarpment
                </button>
                <button
                  type="button"
                  onClick={() => handleGradeChange('grade-c')}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                    filter === 'grade-c'
                      ? 'bg-[#174D3A] text-white shadow-md'
                      : 'text-[#555A50] hover:text-[#0F3628] hover:bg-[#F4F6F2]'
                  }`}
                >
                  Grade C • Endurance
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 3: FEATURED RIDE COLLECTION
          ========================================================================= */}
      <section className="w-full bg-[#FAF6EF] py-12 sm:py-16 lg:py-20" id="featured-rides">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col gap-8">
          {/* Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
            {filteredRides.map((ride, idx) => (
              <article
                key={ride.id || idx}
                className="bg-white rounded-2xl shadow-sm hover:shadow-xl transition-all duration-300 overflow-hidden flex flex-col border border-[#E5D6C1] group"
              >
                {/* Card Thumbnail */}
                <div className="relative h-56 sm:h-64 w-full overflow-hidden bg-[#0F3628]">
                  <VisualEditableImage
                    pageKey="rides"
                    path={`rides.${idx}.image`}
                    label={`${ride.title} Image`}
                    src={sanitizeCmsImageUrl(ride.image)}
                    alt={ride.alt || ride.title}
                    folder="rides"
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  {/* Badges on image */}
                  <div className="absolute top-3 left-3 flex items-center gap-2 pointer-events-none">
                    <span
                      className={`px-3 py-1 rounded-full ${
                        ride.gradeBadgeBg || 'bg-[#174D3A]'
                      } ${ride.gradeBadgeText || 'text-white'} text-[11px] font-bold uppercase shadow-md`}
                    >
                      {ride.gradeBadge}
                    </span>
                    <span className="px-3 py-1 rounded-full bg-black/60 backdrop-blur-md text-white text-[11px] font-semibold">
                      {ride.distance}
                    </span>
                  </div>
                  <div className="absolute bottom-3 right-3 bg-black/70 backdrop-blur-md px-2.5 py-1 rounded-lg text-white text-[11px] font-bold pointer-events-none flex items-center gap-1">
                    <Mountain className="w-3 h-3 text-[#F47A20]" />
                    <span>{ride.elevation}</span>
                  </div>
                </div>

                {/* Card Details */}
                <div className="p-5 sm:p-6 flex flex-col flex-1 justify-between gap-5">
                  <div>
                    <div className="flex items-center gap-1.5 text-[#77796F] text-xs font-semibold mb-2">
                      <MapPin className="w-3.5 h-3.5 text-[#F47A20]" />
                      <span>{ride.location}</span>
                    </div>

                    <VisualEditableText
                      pageKey="rides"
                      path={`rides.${idx}.title`}
                      label={`Ride ${idx + 1} Title`}
                      value={ride.title}
                      className="text-lg sm:text-xl font-bold text-[#0F3628] uppercase mb-2 group-hover:text-[#F47A20] transition-colors block"
                      as="h3"
                    />

                    <VisualEditableText
                      pageKey="rides"
                      path={`rides.${idx}.description`}
                      label={`Ride ${idx + 1} Description`}
                      value={ride.description}
                      isMultiline
                      className="text-xs sm:text-sm text-[#555A50] leading-relaxed line-clamp-3 block"
                      as="p"
                    />

                    {/* Trail Pace Bar */}
                    <div className="mt-4 bg-[#F4F6F2] p-3 rounded-xl border border-[#E5D6C1]/60">
                      <div className="flex justify-between text-xs mb-1.5 text-[#555A50]">
                        <span className="font-medium">Surface Mix</span>
                        <span className="font-bold text-[#0F3628]">{ride.surfaceSummary}</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#E5D6C1] flex overflow-hidden">
                        {(ride.surfacePcts || []).map((seg, sIdx) => (
                          <div
                            key={sIdx}
                            className={`h-full ${seg.colorClass}`}
                            style={{ width: `${seg.pct}%` }}
                            title={`${seg.label}: ${seg.pct}%`}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Gear checklist micro */}
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[#77796F] font-bold">Kit:</span>
                      {(ride.kit || []).map((item, kIdx) => (
                        <span
                          key={kIdx}
                          className="px-2 py-0.5 bg-[#FFF8EF] border border-[#E5D6C1] rounded-md text-[11px] text-[#4A4E46] font-medium"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Card Footer */}
                  <div className="pt-4 flex items-center justify-between border-t border-[#E5D6C1]">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#555A50]">
                      <Calendar className="w-3.5 h-3.5 text-[#174D3A]" />
                      <span>{ride.schedule}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveModalId(ride.id)}
                      className="px-3.5 py-1.5 rounded-xl bg-[#174D3A]/10 hover:bg-[#174D3A] text-[#174D3A] hover:text-white text-xs font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1"
                    >
                      <span>Dossier</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 4: INVITATION CTA (Deep Jungle Green Theme)
          ========================================================================= */}
      <section className="w-full bg-[#0F3628] py-14 sm:py-20 text-white relative overflow-hidden">
        {/* Subtle background glow */}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-[#F47A20]/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-[#174D3A]/60 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="rounded-3xl p-6 sm:p-10 lg:p-14 bg-gradient-to-br from-[#174D3A]/90 via-[#133D2F]/90 to-[#0F3628]/95 border border-white/15 shadow-2xl">
            <div className="max-w-3xl flex flex-col gap-4 sm:gap-6">
              <div className="inline-flex items-center gap-2 text-[#F47A20] text-xs font-bold uppercase tracking-widest">
                <Bike className="w-4 h-4" />
                <span>Chartered Student Collective</span>
              </div>

              <VisualEditableText
                pageKey="rides"
                path="dispatchHeading"
                label="Dispatch Heading"
                value={content.dispatchHeading || 'Don’t ride alone. Join the peloton this weekend.'}
                className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-extrabold text-white uppercase tracking-tight leading-tight block"
                as="h2"
              />

              <VisualEditableText
                pageKey="rides"
                path="dispatchDescription"
                label="Dispatch Description"
                value={
                  content.dispatchDescription ||
                  'Whether you just unpacked a commuter single-speed or you’re training for Rift Valley gravel events, you have a home in our slipstream. No membership fees. Just passion, grit, and the open road.'
                }
                isMultiline
                className="text-xs sm:text-sm md:text-base text-[#E2EFE7] max-w-2xl leading-relaxed block"
                as="p"
              />

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4 pt-2">
                <Link
                  className="px-6 py-3.5 rounded-xl bg-[#F47A20] hover:bg-[#d96716] text-white text-xs sm:text-sm font-bold uppercase tracking-wider shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer text-center"
                  href={content.dispatchCtaLink || '/portal/egerton'}
                >
                  <VisualEditableText
                    pageKey="rides"
                    path="dispatchCtaText"
                    label="Dispatch CTA Text"
                    value={content.dispatchCtaText || 'Sign Up for the Club'}
                    as="span"
                  />
                  <ArrowRight className="w-4 h-4" />
                </Link>

                <Link
                  className="px-6 py-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 border border-white/20 text-center"
                  href="/egerton/events"
                >
                  <Calendar className="w-4 h-4" />
                  <span>Full Semester Ride Calendar</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          DETAIL DRAWER / MODAL OVERLAY (Mobile Responsive & High Contrast)
          ========================================================================= */}
      {activeDossier && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-3xl p-6 sm:p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto border border-[#E5D6C1] animate-in fade-in zoom-in-95 duration-200">
            {/* Close Button */}
            <button
              type="button"
              className="absolute top-5 right-5 p-2 rounded-full bg-[#FAF6EF] hover:bg-[#E5D6C1] text-[#555A50] hover:text-[#0F3628] transition-colors cursor-pointer"
              onClick={() => setActiveModalId(null)}
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex flex-col gap-4">
              <span
                className={`px-3 py-1 rounded-full ${activeDossier.gradeBadgeBg || 'bg-[#174D3A]'} ${activeDossier.gradeBadgeText || 'text-white'} text-xs font-bold w-fit uppercase`}
              >
                {activeDossier.gradeBadge}
              </span>

              <h3 className="text-xl sm:text-2xl font-extrabold text-[#0F3628] uppercase tracking-tight">
                {activeDossier.title}
              </h3>

              <p className="text-xs sm:text-sm text-[#555A50] leading-relaxed">
                {activeDossier.description}
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 my-2">
                <div className="p-3 bg-[#FAF6EF] rounded-xl border border-[#E5D6C1]/60">
                  <span className="text-[10px] text-[#77796F] uppercase font-bold block">Distance</span>
                  <span className="text-sm font-bold text-[#0F3628]">{activeDossier.distance}</span>
                </div>
                <div className="p-3 bg-[#FAF6EF] rounded-xl border border-[#E5D6C1]/60">
                  <span className="text-[10px] text-[#77796F] uppercase font-bold block">Elevation</span>
                  <span className="text-sm font-bold text-[#F47A20]">{activeDossier.elevation}</span>
                </div>
                <div className="p-3 bg-[#FAF6EF] rounded-xl border border-[#E5D6C1]/60 col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-[#77796F] uppercase font-bold block">Location</span>
                  <span className="text-sm font-bold text-[#0F3628] truncate block">{activeDossier.location}</span>
                </div>
              </div>

              {/* Logistics and Safety Pack */}
              <div className="bg-[#FAF6EF] p-4 sm:p-5 rounded-2xl flex flex-col gap-2 border border-[#E5D6C1]">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#174D3A]">
                  <ShieldCheck className="w-4 h-4 text-[#F47A20]" />
                  <span>Logistics &amp; Safety Pack</span>
                </div>
                <ul className="text-xs sm:text-sm text-[#374151] flex flex-col gap-1.5 list-disc pl-5">
                  {(activeDossier.logistics || []).map((item, idx) => (
                    <li key={idx} className="leading-relaxed">{item}</li>
                  ))}
                </ul>
              </div>

              {/* Modal Actions */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-3 border-t border-[#E5D6C1]">
                <button
                  type="button"
                  className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold uppercase tracking-wider text-[#555A50] hover:text-[#0F3628] hover:bg-[#FAF6EF] transition-colors cursor-pointer text-center"
                  onClick={() => setActiveModalId(null)}
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  className="px-6 py-2.5 rounded-xl bg-[#F47A20] hover:bg-[#d96716] text-white text-xs sm:text-sm font-bold uppercase tracking-wider shadow-md transition-all cursor-pointer text-center"
                  onClick={handleConfirmPresence}
                >
                  Confirm Presence
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
