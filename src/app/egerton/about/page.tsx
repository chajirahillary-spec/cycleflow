'use client';

import React from 'react';
import Link from 'next/link';
import {
  Bike,
  Shield,
  MapPin,
  Calendar,
  Heart,
  Award,
  Users,
  Wrench,
  ArrowRight,
  CheckCircle2,
  Compass,
  Mountain,
  History,
  Leaf,
  Brain,
  Sparkles,
  PhoneCall,
  Flame,
} from 'lucide-react';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import { VisualEditableText, VisualEditableImage, VisualEditableButton } from '@/components/cms/VisualEditable';
import PageHero from '@/components/public/PageHero';
import { resolveBanner, sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';

export default function EgertonAboutPage() {
  const { content } = useEgertonPageCms('about');
  const { content: galleryContent } = useEgertonPageCms('gallery');

  const teamMembers = content.teamMembers && content.teamMembers.length > 0 ? content.teamMembers : [];
  const pillars = content.pillars && content.pillars.length > 0 ? content.pillars : [];
  const resolvedOriginBanner = resolveBanner({
    directImageUrl: content.originImage,
    placement: 'about_hero',
    galleryItems: galleryContent.items,
    fallbackAlt: 'Student mechanics tuning up bikes',
  });

  return (
    <div className="flex flex-col w-full bg-[#FFF8EF]">
      {/* =========================================================================
          SECTION 1: HERO (Firebase Gallery + Adaptive Deep Jungle Scrim)
          ========================================================================= */}
      <PageHero
        directImageUrl={content.heroBackgroundImage}
        explicitSlides={content.heroSlides}
        placement="about_hero"
        galleryItems={galleryContent.items}
        preferredContrastMode={content.heroContrastMode}
        preferredFocalPoint={content.heroFocalPoint}
        defaultTitle={content.heroHeadline || 'The people behind the pedals.'}
        defaultSubtitle={content.heroSubtitle}
        fallbackAlt="Egerton Campus Cruisers riders and trail leadership"
        breadcrumbs={[
          { label: 'Home', href: '/egerton' },
          { label: 'About Us' },
        ]}
      >
        <div className="flex flex-col justify-end">
          {/* Eyebrows */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-4 sm:mb-5">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-[#174D3A]/90 border border-white/20 backdrop-blur-md rounded-full shadow-md">
              <span className="w-2 h-2 rounded-full bg-[#F47A20] animate-pulse shrink-0" />
              <VisualEditableText
                pageKey="about"
                path="heroBadge"
                label="About Hero Badge"
                value={content.heroBadge || 'Field Dossier • About Us'}
                className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-[#E2EFE7]"
                as="span"
              />
            </span>
            <span className="text-[11px] sm:text-xs text-[#E2EFE7]/90 tracking-widest uppercase hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/30 backdrop-blur-md border border-white/10">
              <Sparkles className="w-3.5 h-3.5 text-[#F47A20]" />
              <VisualEditableText
                pageKey="about"
                path="estBadge"
                label="Established Badge"
                value={content.estBadge || 'EST. 2018 / NJORO, KENYA'}
                as="span"
              />
            </span>
          </div>

          {/* Titles */}
          <div className="max-w-4xl">
            <VisualEditableText
              pageKey="about"
              path="heroHeadline"
              label="About Main Headline"
              value={content.heroHeadline || 'The people behind the pedals.'}
              className="text-2xl xs:text-3xl sm:text-4xl md:text-5xl lg:text-[3.5rem] font-extrabold text-white tracking-tight leading-[1.18] sm:leading-[1.12] drop-shadow-md mb-3 sm:mb-4 capitalize block"
              as="h1"
            />
            <VisualEditableText
              pageKey="about"
              path="heroSubtitle"
              label="About Hero Subtitle"
              value={
                content.heroSubtitle ||
                'How a passionate group of university students turned a love for two wheels into Egerton’s premier outdoor adventure community.'
              }
              isMultiline
              className="text-xs sm:text-sm md:text-base text-[#E2EFE7] max-w-2xl leading-relaxed drop-shadow-sm block"
              as="p"
            />
          </div>

          {/* Tactical Hero Barometer (Mobile Stacking & Clean Tablet/Desktop Wrap) */}
          <div className="mt-6 sm:mt-8 pt-5 sm:pt-6 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-4 text-[#E2EFE7] text-xs sm:text-sm border-t border-white/15">
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-black/30 backdrop-blur-md border border-white/10">
              <Compass className="w-4 h-4 text-[#F47A20] shrink-0" />
              <VisualEditableText
                pageKey="about"
                path="heroStats.stat1"
                label="Stat 1"
                value={content.heroStats?.stat1 || 'Njoro • Mau Escarpment • Lake Nakuru'}
                as="span"
              />
            </div>
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-black/30 backdrop-blur-md border border-white/10">
              <span className="relative flex h-2.5 w-2.5 mr-0.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
              </span>
              <Users className="w-4 h-4 text-[#A5C4B4] shrink-0" />
              <VisualEditableText
                pageKey="about"
                path="heroStats.stat2"
                label="Stat 2"
                value={content.heroStats?.stat2 || '180+ Active Student Cruisers'}
                className="font-bold text-white"
                as="span"
              />
            </div>
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-black/30 backdrop-blur-md border border-white/10">
              <Mountain className="w-4 h-4 text-[#F47A20] shrink-0" />
              <VisualEditableText
                pageKey="about"
                path="heroStats.stat3"
                label="Stat 3"
                value={content.heroStats?.stat3 || '2,250m Highland Base Altitude'}
                as="span"
              />
            </div>
          </div>
        </div>
      </PageHero>

      {/* =========================================================================
          SECTION 2: ORIGIN & OUR PURPOSE
          ========================================================================= */}
      <section className="w-full max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          {/* Left Narrative Column */}
          <div className="lg:col-span-7 flex flex-col space-y-4 sm:space-y-6">
            <div className="flex items-center gap-2 text-[#174D3A] text-xs font-bold uppercase tracking-widest">
              <History className="w-4 h-4 text-[#F47A20]" />
              <VisualEditableText
                pageKey="about"
                path="originTag"
                label="Origin Tag"
                value={content.originTag || 'Origin Dispatches'}
                className="font-bold"
                as="span"
              />
            </div>

            <VisualEditableText
              pageKey="about"
              path="originHeading"
              label="Origin Heading"
              value={content.originHeading || 'Born from dusty farm tracks and the wild air of Njoro.'}
              className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#0F3628] leading-tight tracking-tight block"
              as="h2"
            />

            <div className="border-l-4 border-[#F47A20] bg-white/70 p-4 sm:p-5 rounded-r-2xl shadow-sm border-y border-r border-[#E5D6C1]">
              <VisualEditableText
                pageKey="about"
                path="originQuote"
                label="Origin Quote"
                value={
                  content.originQuote ||
                  '“What began with five engineering and agriculture undergrads swapping inner tubes outside Ruwenzori Hall has grown into an enduring expeditionary family across Nakuru county.”'
                }
                isMultiline
                className="text-sm sm:text-base italic text-[#4A4E46] leading-relaxed block"
                as="p"
              />
            </div>

            <VisualEditableText
              pageKey="about"
              path="originParagraph1"
              label="Origin Paragraph 1"
              value={
                content.originParagraph1 ||
                'In early 2018, Egerton’s vast agricultural research fields and surrounding pine belts called for something quicker than walking and more grounded than a matatu ride. Equipped with vintage single-speed steel frames, second-hand Japanese mountain bikes, and boundless curiosity, our founders began mapping the unpaved feeder roads linking Njoro town to the foot of the Mau Forest complex.'
              }
              isMultiline
              className="text-xs sm:text-sm md:text-base text-[#555A50] leading-relaxed block"
              as="p"
            />

            <VisualEditableText
              pageKey="about"
              path="originParagraph2"
              label="Origin Paragraph 2"
              value={
                content.originParagraph2 ||
                'Today, Egerton Campus Cruisers is chartered as the university’s vanguard outdoor club. We treat the bicycle not as mere hardware, but as an instrument of egalitarian self-discovery, ecological vigilance, and radical friendship that breaks through faculty silos and semester fatigue.'
              }
              isMultiline
              className="text-xs sm:text-sm md:text-base text-[#555A50] leading-relaxed block"
              as="p"
            />

            <VisualEditableText
              pageKey="about"
              path="originParagraph3"
              label="Origin Paragraph 3"
              value={
                content.originParagraph3 ||
                'With university administrative support and our modern digital fleet management powered by Swift Pedals, any registered student can check out an adventure-ready bicycle within seconds using their student ID or phone.'
              }
              isMultiline
              className="text-xs sm:text-sm md:text-base text-[#555A50] leading-relaxed block"
              as="p"
            />

            {/* Pillar badges row */}
            <div className="pt-2 flex flex-wrap gap-2 sm:gap-3">
              <div className="flex items-center gap-2 px-3.5 py-2 bg-white rounded-xl border border-[#E5D6C1] shadow-sm">
                <Leaf className="w-4 h-4 text-[#174D3A]" />
                <VisualEditableText
                  pageKey="about"
                  path="pillarPill1"
                  label="Pillar Pill 1"
                  value={content.pillarPill1 || 'Zero-Emission Commuting'}
                  className="text-xs uppercase text-[#0F3628] font-bold tracking-wide"
                  as="span"
                />
              </div>
              <div className="flex items-center gap-2 px-3.5 py-2 bg-white rounded-xl border border-[#E5D6C1] shadow-sm">
                <Brain className="w-4 h-4 text-[#F47A20]" />
                <VisualEditableText
                  pageKey="about"
                  path="pillarPill2"
                  label="Pillar Pill 2"
                  value={content.pillarPill2 || 'Mental Resilience'}
                  className="text-xs uppercase text-[#0F3628] font-bold tracking-wide"
                  as="span"
                />
              </div>
              <div className="flex items-center gap-2 px-3.5 py-2 bg-white rounded-xl border border-[#E5D6C1] shadow-sm">
                <Users className="w-4 h-4 text-[#174D3A]" />
                <VisualEditableText
                  pageKey="about"
                  path="pillarPill3"
                  label="Pillar Pill 3"
                  value={content.pillarPill3 || 'Campus Wellbeing'}
                  className="text-xs uppercase text-[#0F3628] font-bold tracking-wide"
                  as="span"
                />
              </div>
            </div>
          </div>

          {/* Right Column: Tactile Mission Manifesto & Photo */}
          <div className="lg:col-span-5 flex flex-col gap-6 mt-4 lg:mt-0">
            {/* Four Club Pillars Card */}
            <div className="bg-white p-5 sm:p-7 rounded-2xl shadow-sm border border-[#E5D6C1] flex flex-col gap-5">
              <div className="flex items-center justify-between pb-3 border-b border-[#E5D6C1]">
                <VisualEditableText
                  pageKey="about"
                  path="pillarsHeading"
                  label="Pillars Heading"
                  value={content.pillarsHeading || 'The Four Club Pillars'}
                  className="text-xs font-bold uppercase tracking-wider text-[#174D3A]"
                  as="span"
                />
                <span className="text-[11px] font-bold text-[#77796F] bg-[#FAF6EF] px-2.5 py-1 rounded-lg border border-[#E5D6C1]">
                  <VisualEditableText
                    pageKey="about"
                    path="pillarsRefBadge"
                    label="Pillars Reference Badge"
                    value={content.pillarsRefBadge || 'EDN • REF 01'}
                    as="span"
                  />
                </span>
              </div>

              <div className="space-y-4">
                {pillars.map((pillar, idx) => (
                  <div key={pillar.id || idx} className="p-3.5 rounded-xl border-l-4 border-[#174D3A] bg-[#FAF6EF] border-y border-r border-[#E5D6C1]/60">
                    <div className="flex items-start gap-3">
                      <span className="shrink-0 w-7 h-7 rounded-lg bg-[#174D3A] text-white flex items-center justify-center text-xs font-bold">
                        0{idx + 1}
                      </span>
                      <div>
                        <VisualEditableText
                          pageKey="about"
                          path={`pillars.${idx}.title`}
                          label={`Pillar ${idx + 1} Title`}
                          value={pillar.title}
                          className="text-sm font-bold text-[#0F3628] block"
                          as="h3"
                        />
                        <VisualEditableText
                          pageKey="about"
                          path={`pillars.${idx}.description`}
                          label={`Pillar ${idx + 1} Description`}
                          value={pillar.description}
                          isMultiline
                          className="text-xs text-[#555A50] mt-1 leading-relaxed block"
                          as="p"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Inset Field Photo */}
            <div className="relative rounded-2xl overflow-hidden shadow-sm h-60 sm:h-64 border border-[#E5D6C1] group">
              <VisualEditableImage
                pageKey="about"
                path="originImage"
                label="Origin Field Photo"
                src={resolvedOriginBanner?.url || ''}
                alt={resolvedOriginBanner?.alt || 'Student mechanics tuning up bikes'}
                folder="about"
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent pointer-events-none" />
              <div className="absolute bottom-3 left-3 right-3 px-3 py-2 bg-black/60 backdrop-blur-md rounded-xl text-white flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 truncate">
                  <span className="w-2 h-2 rounded-full bg-[#F47A20] animate-pulse shrink-0" />
                  <VisualEditableText
                    pageKey="about"
                    path="originImageCaption"
                    label="Field Photo Caption"
                    value={content.originImageCaption || 'WEEKLY CLINIC • NJORO RUWENZORI QUAD'}
                    className="text-white truncate font-medium text-[11px]"
                    as="span"
                  />
                </span>
                <span className="text-[#F47A20] font-bold bg-white/10 px-2 py-0.5 rounded text-[10px] shrink-0 ml-2">
                  <VisualEditableText
                    pageKey="about"
                    path="originImageBadge"
                    label="Field Photo Badge"
                    value={content.originImageBadge || 'FREE TUNE-UPS'}
                    as="span"
                  />
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 3: LEADERSHIP CABINET
          ========================================================================= */}
      <section className="w-full bg-[#FAF6EF] py-12 sm:py-16 lg:py-24 border-t border-[#E5D6C1]" id="team">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10 sm:mb-12">
            <div>
              <span className="text-xs uppercase tracking-widest text-[#174D3A] mb-2 block font-bold">
                Cabinet &bull; Student Leaders
              </span>
              <VisualEditableText
                pageKey="about"
                path="teamHeading"
                label="Team Heading"
                value={content.teamHeading || 'Club Structure & Leadership'}
                className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#0F3628] leading-tight tracking-tight block"
                as="h2"
              />
            </div>
            <VisualEditableText
              pageKey="about"
              path="teamDescription"
              label="Team Description"
              value={
                content.teamDescription ||
                'Elected annually by active members, our leadership squad ensures every expedition is logistically sound, mechanically supported, and community-rooted.'
              }
              isMultiline
              className="text-xs sm:text-sm text-[#555A50] max-w-md block leading-relaxed"
              as="p"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
            {teamMembers.map((leader, idx) => {
              const safeLeaderImg = sanitizeCmsImageUrl(leader.image);
              const initials = (leader.name || 'EC')
                .split(/\s+/)
                .filter(Boolean)
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();

              return (
              <div
                key={leader.id || leader.name || idx}
                className="group bg-white rounded-2xl overflow-hidden shadow-sm flex flex-col border border-[#E5D6C1] hover:shadow-xl transition-all duration-300 hover:-translate-y-1"
              >
                <div className="h-60 sm:h-64 w-full relative bg-[#0F3628] overflow-hidden">
                  <VisualEditableImage
                    pageKey="about"
                    path={`teamMembers.${idx}.image`}
                    label={`${leader.name} Portrait`}
                    src={safeLeaderImg}
                    alt={leader.name}
                    folder="team"
                    className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                  >
                    {!safeLeaderImg ? (
                      <div className="w-full h-full bg-gradient-to-br from-[#0F3628] via-[#174D3A] to-[#236B52] flex flex-col items-center justify-center gap-2 text-white">
                        <span className="w-16 h-16 rounded-full bg-[#F47A20] text-white font-extrabold text-xl flex items-center justify-center shadow-lg">
                          {initials}
                        </span>
                        <span className="text-xs text-[#E2EFE7]/85 font-medium px-4 text-center line-clamp-1">
                          {leader.name}
                        </span>
                      </div>
                    ) : undefined}
                  </VisualEditableImage>
                  <span
                    className={`absolute top-3 left-3 text-white text-[11px] font-bold uppercase px-2.5 py-1 rounded-md shadow-md ${
                      leader.badgeColor || 'bg-[#174D3A]'
                    }`}
                  >
                    {leader.role}
                  </span>
                </div>
                <div className="p-5 flex flex-col flex-1 justify-between">
                  <div>
                    <VisualEditableText
                      pageKey="about"
                      path={`teamMembers.${idx}.name`}
                      label={`Leader ${idx + 1} Name`}
                      value={leader.name}
                      className="text-base sm:text-lg font-bold text-[#0F3628] group-hover:text-[#F47A20] transition-colors block"
                      as="h3"
                    />
                    <VisualEditableText
                      pageKey="about"
                      path={`teamMembers.${idx}.course`}
                      label={`Leader ${idx + 1} Course`}
                      value={leader.course}
                      className="text-xs text-[#174D3A] font-bold uppercase tracking-wider block mt-1"
                      as="span"
                    />
                    <VisualEditableText
                      pageKey="about"
                      path={`teamMembers.${idx}.desc`}
                      label={`Leader ${idx + 1} Bio`}
                      value={leader.desc}
                      isMultiline
                      className="text-xs text-[#555A50] mt-2.5 leading-relaxed block"
                      as="p"
                    />
                  </div>
                  <div className="mt-4 pt-3 flex items-center gap-2 text-[#77796F] text-xs border-t border-[#E5D6C1]">
                    <Bike className="w-3.5 h-3.5 text-[#174D3A]" />
                    <VisualEditableText
                      pageKey="about"
                      path={`teamMembers.${idx}.focus`}
                      label={`Leader ${idx + 1} Focus`}
                      value={leader.focus}
                      as="span"
                    />
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 4: SAFETY CODE & ETHICS
          ========================================================================= */}
      <section className="w-full max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-24" id="safety">
        <div className="bg-[#0F3628] text-white rounded-3xl p-6 sm:p-10 lg:p-14 relative overflow-hidden shadow-2xl border border-white/10">
          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-7 flex flex-col space-y-4 sm:space-y-6">
              <div className="flex items-center gap-2">
                <span className="px-3.5 py-1.5 rounded-full bg-[#174D3A] border border-white/20 text-[#E2EFE7] text-xs uppercase tracking-widest font-bold flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#F47A20] animate-pulse" />
                  Highland Ethics &amp; Safety
                </span>
              </div>

              <VisualEditableText
                pageKey="about"
                path="safetyHeading"
                label="Safety Section Heading"
                value={content.safetyHeading || 'Fleet Standards & Safety Code'}
                className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-white leading-tight tracking-tight block"
                as="h2"
              />

              <VisualEditableText
                pageKey="about"
                path="safetyDescription"
                label="Safety Description"
                value={
                  content.safetyDescription ||
                  'We operate with strict safety standards to keep every student safe on campus and on the open road.'
                }
                isMultiline
                className="text-xs sm:text-sm md:text-base text-[#E2EFE7] leading-relaxed block"
                as="p"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 pt-2">
                {(content.safetyPoints || []).map((point, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl bg-white/[0.06] border border-white/10 flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#F47A20] shrink-0 mt-0.5" />
                    <span className="text-xs text-[#E2EFE7] leading-relaxed">{point}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-black/40 backdrop-blur-md p-6 sm:p-8 rounded-2xl border border-white/15 space-y-4">
              <div className="flex items-center gap-2 text-[#F47A20] font-bold text-xs uppercase tracking-wider">
                <Shield className="w-4 h-4" />
                <VisualEditableText
                  pageKey="about"
                  path="safetyDispatchTitle"
                  label="Safety Standby Title"
                  value={content.safetyDispatchTitle || 'Student Safety Standby Dispatch'}
                  as="span"
                />
              </div>

              <VisualEditableText
                pageKey="about"
                path="safetyDispatchText"
                label="Safety Standby Description"
                value={
                  content.safetyDispatchText ||
                  'St. John Ambulance and Egerton University Campus Security numbers are synchronized directly with all registered ride marshals.'
                }
                isMultiline
                className="text-xs text-[#E2EFE7]/90 leading-relaxed block"
                as="p"
              />

              <div className="p-4 bg-[#174D3A] rounded-xl text-xs space-y-1.5 border border-white/15">
                <VisualEditableText
                  pageKey="about"
                  path="safetyDeskTitle"
                  label="Safety Desk Label"
                  value={content.safetyDeskTitle || 'Incident Escalation Desk'}
                  className="text-[#A5C4B4] font-bold block uppercase tracking-wider text-[11px]"
                  as="span"
                />
                <VisualEditableText
                  pageKey="about"
                  path="safetyDeskPhone"
                  label="Safety Desk Phone"
                  value={content.safetyDeskPhone || '+254 51 2217781 (Ext. 303)'}
                  className="text-white font-mono font-bold text-sm block"
                  as="span"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 5: NEXT STEP CTA
          ========================================================================= */}
      <section className="w-full bg-[#FFF8EF] py-12 sm:py-16 lg:py-20 border-t border-[#E5D6C1]">
        <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-white p-6 sm:p-10 lg:p-12 rounded-3xl shadow-sm border border-[#E5D6C1] flex flex-col lg:flex-row items-center justify-between gap-8">
            <div className="max-w-xl text-center lg:text-left">
              <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-widest text-[#174D3A] mb-2 font-bold">
                <span className="w-2 h-2 rounded-full bg-[#F47A20] animate-pulse" />
                Start Your Trail Chapter
              </span>
              <VisualEditableText
                pageKey="about"
                path="ctaHeading"
                label="CTA Heading"
                value={content.ctaHeading || 'Ready to ride with us?'}
                className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#0F3628] leading-tight tracking-tight mb-3 block"
                as="h2"
              />
              <VisualEditableText
                pageKey="about"
                path="ctaDescription"
                label="CTA Description"
                value={
                  content.ctaDescription ||
                  'Whether you are picking up cycling for the first time or training for a Rift Valley gravel century, there is a warm saddle and an open lane waiting for you.'
                }
                isMultiline
                className="text-xs sm:text-sm md:text-base text-[#555A50] leading-relaxed block"
                as="p"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4 w-full lg:w-auto">
              <VisualEditableButton
                pageKey="about"
                textPath="ctaButtonText"
                urlPath="ctaButtonLink"
                label="Primary About CTA"
                buttonText={content.ctaButtonText || 'Join via Rider Portal'}
                buttonUrl={content.ctaButtonLink || '/portal/egerton'}
                className="w-full sm:w-auto text-center bg-[#F47A20] hover:bg-[#d96716] text-white font-bold text-xs sm:text-sm uppercase tracking-wider px-6 py-3.5 rounded-xl shadow-md transition-all cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <span>{content.ctaButtonText || 'Join via Rider Portal'}</span>
                <ArrowRight className="w-4 h-4" />
              </VisualEditableButton>

              <VisualEditableButton
                pageKey="about"
                textPath="ctaSecondaryButtonText"
                urlPath="ctaSecondaryButtonLink"
                label="Secondary About CTA"
                buttonText={content.ctaSecondaryButtonText || 'Explore Routes'}
                buttonUrl={content.ctaSecondaryButtonLink || '/egerton/rides'}
                className="w-full sm:w-auto text-center bg-[#FAF6EF] hover:bg-[#E5D6C1] text-[#0F3628] font-bold text-xs sm:text-sm uppercase tracking-wider px-6 py-3.5 rounded-xl transition-all border border-[#E5D6C1] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{content.ctaSecondaryButtonText || 'Explore Routes'}</span>
                <Compass className="w-4 h-4" />
              </VisualEditableButton>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
