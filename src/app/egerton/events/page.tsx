'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar,
  Clock,
  MapPin,
  ArrowRight,
  CheckCircle2,
  Compass,
  X,
  PlusCircle,
  ChevronRight,
  Download,
} from 'lucide-react';
import { useEgertonPageCms, useOptionalEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import {
  VisualEditableText,
  VisualEditableImage,
  VisualEditableSection,
  VisualEditableCollectionTrigger,
  CustomPromoSectionBlock,
} from '@/components/cms/VisualEditable';
import PageHero from '@/components/public/PageHero';
import { resolveBanner, sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';
import { downloadEventIcs } from '@/lib/events/ics';
import { resolveSectionOrder } from '@/lib/cms/cmsUtils';

type EventCategory = 'all' | 'Group Rides' | 'Workshops' | 'Social & Outreach';
type TimeframeFilter = 'all' | 'upcoming' | 'past';
const DEFAULT_EVENTS_SECTIONS = ['hero', 'marquee', 'events', 'cadence', 'pitch'];

function isPastEventDate(dateStr?: string): boolean {
  if (!dateStr) return false;
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return false;
  return parsed + 24 * 60 * 60 * 1000 < Date.now();
}

export default function ActivitiesAndEventsPage() {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('events');
  const { content: galleryContent } = useEgertonPageCms('gallery');
  const isEditorActive = Boolean(cmsCtx?.canEdit && cmsCtx?.isEditMode);

  useEffect(() => {
    cmsCtx?.setActivePageKey('events');
  }, [cmsCtx]);

  const [filter, setFilter] = useState<EventCategory>('all');
  const [timeframeFilter, setTimeframeFilter] = useState<TimeframeFilter>('all');
  const [isRsvpOpen, setIsRsvpOpen] = useState(false);
  const [isProposalOpen, setIsProposalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [rsvpName, setRsvpName] = useState('');
  const [rsvpRegNo, setRsvpRegNo] = useState('');
  const [rsvpPhone, setRsvpPhone] = useState('');
  const [rsvpNeedBike, setRsvpNeedBike] = useState(false);

  const [propTitle, setPropTitle] = useState('');
  const [propDistance, setPropDistance] = useState('');
  const [propSurface, setPropSurface] = useState('Gravel');
  const [propDesc, setPropDesc] = useState('');

  const rawEvents = (content.events || []).filter((e) => e.visible !== false || isEditorActive);
  const weeklyCadence = content.weeklyCadence || [];

  const filteredEvents = rawEvents.filter((evt) => {
    const matchesCat = filter === 'all' || evt.category === filter;
    if (!matchesCat) return false;
    if (timeframeFilter === 'upcoming') return !isPastEventDate(evt.date);
    if (timeframeFilter === 'past') return isPastEventDate(evt.date);
    return true;
  });

  const eventsCfg = content.sectionConfigs?.events;
  const displayedEvents = eventsCfg?.displayCount
    ? filteredEvents.slice(0, eventsCfg.displayCount)
    : filteredEvents;

  const resolvedMarqueeBanner = resolveBanner({
    directImageUrl: content.marqueeImage,
    placement: 'events_hero',
    galleryItems: galleryContent.items,
    fallbackAlt: content.marqueeTitle || 'Cyclo Festival',
  });

  const orderedSections = useMemo(
    () => resolveSectionOrder(DEFAULT_EVENTS_SECTIONS, content.sectionOrder),
    [content.sectionOrder]
  );

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 5000);
  };

  const handleRSVPSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsRsvpOpen(false);
    showToast(`RSVP Confirmed for ${rsvpName}! Check your phone for safety clearance.`);
    setRsvpName('');
    setRsvpRegNo('');
    setRsvpPhone('');
    setRsvpNeedBike(false);
  };

  const handleProposalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIsProposalOpen(false);
    showToast(`Route proposal "${propTitle}" dispatched to Club Ride Marshals!`);
    setPropTitle('');
    setPropDistance('');
    setPropDesc('');
  };

  const protocolSteps =
    content.protocolSteps && content.protocolSteps.length > 0
      ? content.protocolSteps
      : [
          {
            title: 'Online RSVP:',
            description: 'Book ahead so marshals can plan hydration checkpoints.',
          },
          {
            title: 'Digital Waiver:',
            description: 'Quick safety sign-off once per semester.',
          },
          {
            title: 'M-Check:',
            description: '3-minute bike assessment 15 mins before rollout.',
          },
        ];

  const renderSection = (secId: string): React.ReactNode => {
    if (secId.startsWith('custom_')) {
      const idx = (content.customSections || []).findIndex((c) => c.id === secId);
      if (idx === -1) return null;
      return (
        <CustomPromoSectionBlock
          key={secId}
          pageKey="events"
          item={content.customSections![idx]}
          index={idx}
        />
      );
    }

    switch (secId) {
      case 'hero':
        return (
          <VisualEditableSection
            key="hero"
            pageKey="events"
            visiblePath="sectionConfigs.hero.visible"
            label="Events Hero"
            sectionId="hero"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_EVENTS_SECTIONS}
            className="w-full"
          >
            <PageHero
              directImageUrl={content.heroBackgroundImage}
              explicitSlides={content.heroSlides}
              placement="events_hero"
              galleryItems={galleryContent.items}
              preferredContrastMode={content.heroContrastMode}
              preferredFocalPoint={content.heroFocalPoint}
              defaultTitle={content.heroHeadline || 'Activities, Rides & Gatherings.'}
              defaultSubtitle={content.heroDescription}
              fallbackAlt="Egerton Campus Cruisers cycling festival and peloton events"
              cmsPageKey="events"
              cmsImagePath="heroBackgroundImage"
              cmsSlidesPath="heroSlides"
              breadcrumbs={[
                { label: 'Home', href: '/egerton' },
                { label: 'Activities & Events' },
              ]}
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-8 flex flex-col gap-3.5 sm:gap-5 text-white">
                  <div className="inline-flex items-center gap-2 bg-[#174D3A]/90 border border-white/20 backdrop-blur-md px-3.5 py-1.5 rounded-full w-fit shadow-md">
                    <span className="w-2 h-2 rounded-full bg-[#F47A20] animate-pulse" />
                    <VisualEditableText
                      pageKey="events"
                      path="heroBadge"
                      label="Events Hero Badge"
                      value={content.heroBadge || 'Rift Valley Pelotons & Meetups • 2026 Season'}
                      className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-[#E2EFE7]"
                      as="span"
                    />
                  </div>

                  <VisualEditableText
                    pageKey="events"
                    path="heroHeadline"
                    label="Events Hero Headline"
                    value={content.heroHeadline || 'Activities, Rides & Gatherings.'}
                    className="text-2xl xs:text-3xl sm:text-4xl md:text-5xl lg:text-[3.5rem] font-bold text-white tracking-tight leading-[1.2] sm:leading-[1.12] drop-shadow-md max-w-3xl block"
                    as="h1"
                  />

                  <VisualEditableText
                    pageKey="events"
                    path="heroDescription"
                    label="Events Hero Description"
                    value={
                      content.heroDescription ||
                      'From weekly social twilight spins across university pastures to full-day escarpment expeditions — explore what is on the club calendar and RSVP your wheels.'
                    }
                    isMultiline
                    className="text-xs sm:text-sm md:text-base text-[#E2EFE7] max-w-2xl leading-relaxed drop-shadow-sm block"
                    as="p"
                  />

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => !isEditorActive && setIsRsvpOpen(true)}
                      className="btn-primary-adventure text-xs sm:text-sm py-2.5 sm:py-3.5 px-6 sm:px-7 cursor-pointer"
                    >
                      <Calendar className="w-4 h-4" />
                      <VisualEditableText
                        pageKey="events"
                        path="heroPrimaryBtnText"
                        label="RSVP Hero Button Text"
                        value={content.heroPrimaryBtnText || 'RSVP for Next Event'}
                        as="span"
                      />
                      <ArrowRight className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => !isEditorActive && setIsProposalOpen(true)}
                      className="btn-secondary-jungle text-xs sm:text-sm py-2.5 sm:py-3.5 px-6 sm:px-7 cursor-pointer"
                    >
                      <VisualEditableText
                        pageKey="events"
                        path="heroSecondaryBtnText"
                        label="Pitch Route Hero Button Text"
                        value={content.heroSecondaryBtnText || 'Pitch a Route / Event'}
                        as="span"
                      />
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-4 bg-[#0F3628]/95 border border-white/15 backdrop-blur-xl p-5 sm:p-6 rounded-2xl shadow-2xl text-white flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-[#F47A20] text-white flex items-center justify-center shrink-0 shadow-lg shadow-[#F47A20]/30">
                    <Calendar className="w-6 h-6" />
                  </div>
                  <div>
                    <VisualEditableText
                      pageKey="events"
                      path="nextRideStatus"
                      label="Next Ride Status"
                      value={content.nextRideStatus || 'Next Ride In: 2 Days'}
                      className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-[#7BAE72] block"
                      as="span"
                    />
                    <VisualEditableText
                      pageKey="events"
                      path="nextRideDate"
                      label="Next Ride Date & Time"
                      value={content.nextRideDate || 'Saturday • 06:30 AM'}
                      className="text-base sm:text-lg font-bold text-white block mt-0.5"
                      as="span"
                    />
                    <VisualEditableText
                      pageKey="events"
                      path="registeredCount"
                      label="Registered Count"
                      value={content.registeredCount || '34 Cruisers Confirmed'}
                      className="text-xs text-[#E2EFE7] block mt-0.5"
                      as="span"
                    />
                  </div>
                </div>
              </div>
            </PageHero>
          </VisualEditableSection>
        );

      case 'marquee':
        return (
          <VisualEditableSection
            key="marquee"
            pageKey="events"
            visiblePath="sectionConfigs.marquee.visible"
            label="Flagship Festival Card"
            sectionId="marquee"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_EVENTS_SECTIONS}
            className="w-full -mt-8 px-margin-mobile lg:px-margin z-20"
            id="festival"
          >
            <div className="max-w-[1240px] mx-auto">
              <div className="bg-[#174D3A] rounded-3xl p-6 sm:p-10 border border-white/15 shadow-2xl text-white grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 relative h-64 sm:h-80 rounded-2xl overflow-hidden">
                  <VisualEditableImage
                    pageKey="events"
                    path="marqueeImage"
                    label="Flagship Festival Image"
                    src={resolvedMarqueeBanner?.url || ''}
                    alt={resolvedMarqueeBanner?.alt || 'Cyclo Festival'}
                    folder="events"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-4 left-4 z-10">
                    <VisualEditableText
                      pageKey="events"
                      path="marqueeBadge"
                      label="Festival Eyebrow Badge"
                      value={content.marqueeBadge || 'Flagship Annual Gathering'}
                      className="bg-[#F47A20] text-white text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wider shadow-md"
                      as="span"
                    />
                  </div>
                </div>

                <div className="lg:col-span-7 flex flex-col gap-4">
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[#7BAE72] font-semibold">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-[#F47A20]" />
                      <VisualEditableText
                        pageKey="events"
                        path="marqueeDate"
                        label="Festival Date"
                        value={content.marqueeDate || 'Saturday, Nov 14, 2026'}
                        as="span"
                      />
                    </span>
                    <span>&bull;</span>
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#F47A20]" />
                      <VisualEditableText
                        pageKey="events"
                        path="marqueeLocation"
                        label="Festival Location"
                        value={content.marqueeLocation || 'Egerton University Sports Pavilion'}
                        as="span"
                      />
                    </span>
                  </div>

                  <VisualEditableText
                    pageKey="events"
                    path="marqueeTitle"
                    label="Festival Title"
                    value={content.marqueeTitle || 'The 3rd Annual Campus Cyclo-Festival'}
                    className="text-2xl sm:text-3xl font-bold text-white tracking-tight block"
                    as="h2"
                  />

                  <VisualEditableText
                    pageKey="events"
                    path="marqueeDescription"
                    label="Festival Description"
                    value={
                      content.marqueeDescription ||
                      'Our biggest campus cycling celebration of the academic year.'
                    }
                    isMultiline
                    className="text-sm text-[#E2EFE7] leading-relaxed block"
                    as="p"
                  />

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(content.marqueeActivities || []).map((act, aIdx) => (
                      <span
                        key={aIdx}
                        className="px-3 py-1 rounded-lg bg-black/25 text-xs text-white border border-white/10"
                      >
                        {act}
                      </span>
                    ))}
                    <VisualEditableCollectionTrigger
                      pageKey="events"
                      path="marqueeActivities"
                      label="Festival Highlight Tags"
                      kind="marqueeActivities"
                      items={content.marqueeActivities || []}
                      buttonText="Edit Tags"
                    />
                  </div>

                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => !isEditorActive && setIsRsvpOpen(true)}
                      className="btn-primary-adventure inline-flex items-center gap-2 cursor-pointer"
                    >
                      <VisualEditableText
                        pageKey="events"
                        path="marqueeRsvpText"
                        label="Festival RSVP Button Text"
                        value={content.marqueeRsvpText || 'RSVP for Cyclo-Festival Pass'}
                        as="span"
                      />
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditorActive) return;
                        downloadEventIcs({
                          id: 'marquee-cyclo-festival',
                          title: content.marqueeTitle || 'The 3rd Annual Campus Cyclo-Festival',
                          description: content.marqueeDescription,
                          date: content.marqueeDate || 'November 14, 2026',
                          time: '07:00 AM',
                          location: content.marqueeLocation || 'Egerton University Sports Pavilion, Njoro',
                        });
                        showToast('Calendar invite (.ics) downloaded!');
                      }}
                      className="px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#F47A20]" />
                      <VisualEditableText
                        pageKey="events"
                        path="marqueeCalendarText"
                        label="Calendar Button Text"
                        value={content.marqueeCalendarText || 'Add to Calendar (.ics)'}
                        as="span"
                      />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </VisualEditableSection>
        );

      case 'events':
        return (
          <VisualEditableSection
            key="events"
            pageKey="events"
            visiblePath="sectionConfigs.events.visible"
            label="Upcoming Events Calendar"
            sectionId="events"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_EVENTS_SECTIONS}
            supportsLayout
            supportsDisplayCount
            collectionConfig={{
              path: 'events',
              label: 'Scheduled Events',
              kind: 'events',
              items: content.events || [],
            }}
            className="w-full py-14 sm:py-20 px-margin-mobile lg:px-margin bg-[#FFF8EF]"
          >
            <div className="max-w-[1240px] mx-auto flex flex-col gap-8 sm:gap-10">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-[#F47A20] flex items-center gap-1.5 mb-1">
                    <Compass className="w-4 h-4" />
                    <VisualEditableText
                      pageKey="events"
                      path="eventsListBadge"
                      label="Events List Eyebrow"
                      value={content.eventsListBadge || 'Semester Calendar'}
                      as="span"
                    />
                  </span>
                  <VisualEditableText
                    pageKey="events"
                    path="eventsListHeading"
                    label="Events Section Heading"
                    value={content.eventsListHeading || 'Upcoming Expeditions & Clinics'}
                    className="font-headline-xl text-[#242821] tracking-tight block"
                    as="h2"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1 bg-white p-1 rounded-full border border-[#E5D6C1]">
                    {(['all', 'upcoming', 'past'] as TimeframeFilter[]).map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setTimeframeFilter(tf)}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider transition-all cursor-pointer ${
                          timeframeFilter === tf
                            ? 'bg-[#F47A20] text-white shadow-xs'
                            : 'text-[#77796F] hover:text-[#242821]'
                        }`}
                      >
                        {tf === 'all' ? 'All Dates' : tf}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 bg-[#F1E6D5] p-1.5 rounded-full border border-[#E5D6C1] w-fit">
                    {(['all', 'Group Rides', 'Workshops', 'Social & Outreach'] as EventCategory[]).map(
                      (cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setFilter(cat)}
                          className={`px-4 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer ${
                            filter === cat
                              ? 'bg-[#174D3A] text-white shadow-md'
                              : 'text-[#77796F] hover:text-[#242821]'
                          }`}
                        >
                          {cat === 'all' ? 'All Events' : cat}
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>

              {displayedEvents.length === 0 ? (
                <div className="bg-white rounded-3xl border border-dashed border-[#E5D6C1] p-10 text-center max-w-lg mx-auto">
                  <Calendar className="w-10 h-10 text-[#174D3A]/60 mx-auto mb-3" />
                  <h3 className="text-base font-bold text-[#0F3628] mb-1">No matching events</h3>
                  <p className="text-xs text-[#77796F] mb-4">
                    Try switching the date filter or selecting a different club category.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setFilter('all');
                      setTimeframeFilter('all');
                    }}
                    className="px-4 py-2 rounded-full bg-[#174D3A] text-white text-xs font-semibold cursor-pointer"
                  >
                    Show All Scheduled Events
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
                  {displayedEvents.map((evt) => {
                    const realIdx = (content.events || []).findIndex(
                      (e) => (evt.id && e.id === evt.id) || e.title === evt.title
                    );
                    const editIdx = realIdx >= 0 ? realIdx : 0;

                    return (
                      <div
                        key={evt.id || editIdx}
                        className={`adventure-card flex flex-col justify-between overflow-hidden group border border-[#E5D6C1] ${
                          evt.visible === false ? 'opacity-50' : ''
                        }`}
                      >
                        <div>
                          <div className="relative h-48 w-full overflow-hidden bg-black/10">
                            <VisualEditableImage
                              pageKey="events"
                              path={`events.${editIdx}.image`}
                              label={`${evt.title} Cover`}
                              src={sanitizeCmsImageUrl(evt.image)}
                              alt={evt.title}
                              folder="events"
                              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                            <div className="absolute top-4 left-4 z-10">
                              <VisualEditableText
                                pageKey="events"
                                path={`events.${editIdx}.category`}
                                label={`${evt.title} Category`}
                                value={evt.category}
                                className="text-[11px] font-bold uppercase px-3 py-1 rounded-full bg-[#174D3A] text-white shadow-sm"
                                as="span"
                              />
                            </div>
                          </div>

                          <div className="p-6">
                            <div className="flex items-center gap-2 text-xs text-[#F47A20] font-bold mb-2 flex-wrap">
                              <Clock className="w-3.5 h-3.5" />
                              <VisualEditableText
                                pageKey="events"
                                path={`events.${editIdx}.date`}
                                label={`${evt.title} Date`}
                                value={evt.date}
                                as="span"
                              />
                              <span>&bull;</span>
                              <VisualEditableText
                                pageKey="events"
                                path={`events.${editIdx}.time`}
                                label={`${evt.title} Time`}
                                value={evt.time}
                                as="span"
                              />
                            </div>
                            <VisualEditableText
                              pageKey="events"
                              path={`events.${editIdx}.title`}
                              label={`Event ${editIdx + 1} Title`}
                              value={evt.title}
                              className="font-headline-sm text-[#242821] mb-2 block"
                              as="h3"
                            />
                            <VisualEditableText
                              pageKey="events"
                              path={`events.${editIdx}.description`}
                              label={`Event ${editIdx + 1} Description`}
                              value={evt.description}
                              isMultiline
                              className="text-xs text-[#77796F] leading-relaxed mb-4 block"
                              as="p"
                            />
                            <div className="text-xs text-[#286B4B] font-semibold bg-[#EAF4EE] p-2.5 rounded-xl">
                              <VisualEditableText
                                pageKey="events"
                                path={`events.${editIdx}.logistics`}
                                label={`${evt.title} Logistics`}
                                value={evt.logistics}
                                isMultiline
                                as="span"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="px-6 pb-6 pt-3 border-t border-[#E5D6C1] flex items-center justify-between gap-2">
                          <span className="text-xs text-[#77796F] font-medium">
                            {evt.spotsLeft} Spots Open
                          </span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                downloadEventIcs(evt);
                                showToast(`Saved "${evt.title}" to your calendar!`);
                              }}
                              title="Download .ics calendar invite"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#174D3A] hover:text-[#0F3628] px-2.5 py-1 rounded-full bg-[#F1E6D5]/70 hover:bg-[#F1E6D5] transition-colors cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>.ICS</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsRsvpOpen(true)}
                              className="text-xs font-bold text-[#F47A20] hover:text-[#E06810] uppercase tracking-wider inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <span>Reserve RSVP</span>
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </VisualEditableSection>
        );

      case 'cadence':
        return (
          <VisualEditableSection
            key="cadence"
            pageKey="events"
            visiblePath="sectionConfigs.cadence.visible"
            label="Weekly Club Cadence"
            sectionId="cadence"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_EVENTS_SECTIONS}
            collectionConfig={{
              path: 'weeklyCadence',
              label: 'Weekly Cadence Timetable',
              kind: 'weeklyCadence',
              items: weeklyCadence,
            }}
            className="w-full py-14 sm:py-20 px-margin-mobile lg:px-margin bg-[#F1E6D5] border-y border-[#E5D6C1]"
            id="cadence"
          >
            <div className="max-w-[1240px] mx-auto flex flex-col gap-10">
              <div className="text-center max-w-2xl mx-auto space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#174D3A] flex items-center justify-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#F47A20]" />
                  <VisualEditableText
                    pageKey="events"
                    path="weeklyCadenceBadge"
                    label="Cadence Section Eyebrow"
                    value={content.weeklyCadenceBadge || 'Regular Timetable'}
                    as="span"
                  />
                </span>
                <VisualEditableText
                  pageKey="events"
                  path="weeklyCadenceHeading"
                  label="Cadence Heading"
                  value={content.weeklyCadenceHeading || 'Weekly Club Cadence'}
                  className="font-headline-xl text-[#242821] tracking-tight block"
                  as="h2"
                />
                <VisualEditableText
                  pageKey="events"
                  path="weeklyCadenceDescription"
                  label="Cadence Description"
                  value={
                    content.weeklyCadenceDescription ||
                    'Our regular recurring rhythms throughout the semester.'
                  }
                  isMultiline
                  className="text-sm text-[#77796F] block"
                  as="p"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {weeklyCadence.map((cad, idx) => (
                  <div
                    key={cad.id || idx}
                    className="bg-white p-6 rounded-2xl border border-[#E5D6C1] shadow-sm flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-3 gap-2">
                        <VisualEditableText
                          pageKey="events"
                          path={`weeklyCadence.${idx}.day`}
                          label={`Cadence ${idx + 1} Day`}
                          value={cad.day}
                          className="text-xs font-bold uppercase bg-[#EAF4EE] text-[#174D3A] px-3 py-1 rounded-full"
                          as="span"
                        />
                        <VisualEditableText
                          pageKey="events"
                          path={`weeklyCadence.${idx}.time`}
                          label={`Cadence ${idx + 1} Time`}
                          value={cad.time}
                          className="text-xs font-bold text-[#F47A20]"
                          as="span"
                        />
                      </div>
                      <VisualEditableText
                        pageKey="events"
                        path={`weeklyCadence.${idx}.title`}
                        label={`Cadence ${idx + 1} Title`}
                        value={cad.title}
                        className="font-headline-sm text-[#242821] mb-2 text-base block"
                        as="h3"
                      />
                      <VisualEditableText
                        pageKey="events"
                        path={`weeklyCadence.${idx}.description`}
                        label={`Cadence ${idx + 1} Description`}
                        value={cad.description}
                        isMultiline
                        className="text-xs text-[#77796F] leading-relaxed block"
                        as="p"
                      />
                    </div>
                    <div className="pt-4 mt-4 border-t border-[#E5D6C1] text-xs text-[#77796F] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#174D3A] shrink-0" />
                      <VisualEditableText
                        pageKey="events"
                        path={`weeklyCadence.${idx}.location`}
                        label={`Cadence ${idx + 1} Location`}
                        value={cad.location}
                        as="span"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </VisualEditableSection>
        );

      case 'pitch':
        return (
          <VisualEditableSection
            key="pitch"
            pageKey="events"
            visiblePath="sectionConfigs.pitch.visible"
            label="Pitch a Ride CTA"
            sectionId="pitch"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_EVENTS_SECTIONS}
            className="w-full py-14 sm:py-20 px-margin-mobile lg:px-margin bg-[#0F3628] text-white relative overflow-hidden"
            id="pitch"
          >
            <div className="max-w-[1240px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center relative z-10">
              <div className="lg:col-span-8 flex flex-col gap-4">
                <VisualEditableText
                  pageKey="events"
                  path="pitchRideHeading"
                  label="Pitch Ride Heading"
                  value={content.pitchRideHeading || 'Have an Idea for a Trail or Meetup?'}
                  className="text-2xl sm:text-4xl font-bold text-white tracking-tight block"
                  as="h2"
                />
                <VisualEditableText
                  pageKey="events"
                  path="pitchRideDescription"
                  label="Pitch Ride Description"
                  value={
                    content.pitchRideDescription ||
                    'Are you a student club, hostel wing, or faculty team wanting a custom group ride? Talk to our ride directors and we will help organize routes, bikes, and marshals.'
                  }
                  isMultiline
                  className="text-sm sm:text-base text-[#E2EFE7] max-w-2xl leading-relaxed block"
                  as="p"
                />
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => !isEditorActive && setIsProposalOpen(true)}
                    className="btn-primary-adventure text-xs sm:text-sm py-3 px-6 cursor-pointer"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <VisualEditableText
                      pageKey="events"
                      path="pitchRideButtonText"
                      label="Pitch Button Text"
                      value={content.pitchRideButtonText || 'Pitch a Ride to Marshals'}
                      as="span"
                    />
                  </button>
                </div>
              </div>

              <div className="lg:col-span-4 bg-[#174D3A] p-6 rounded-2xl border border-white/15 flex flex-col gap-3 text-xs text-[#E2EFE7]">
                <VisualEditableText
                  pageKey="events"
                  path="protocolHeading"
                  label="Protocol Card Heading"
                  value={content.protocolHeading || 'Event Participation Protocol'}
                  className="text-xs font-bold uppercase tracking-wider text-[#F47A20] block"
                  as="span"
                />
                <div className="space-y-3 pt-1">
                  {protocolSteps.map((step, sIdx) => (
                    <div key={sIdx} className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-[#F47A20] text-white flex items-center justify-center font-bold text-[10px] shrink-0 mt-0.5">
                        {sIdx + 1}
                      </span>
                      <span>
                        <VisualEditableText
                          pageKey="events"
                          path={`protocolSteps.${sIdx}.title`}
                          label={`Step ${sIdx + 1} Title`}
                          value={step.title}
                          className="font-bold mr-1"
                          as="span"
                        />
                        <VisualEditableText
                          pageKey="events"
                          path={`protocolSteps.${sIdx}.description`}
                          label={`Step ${sIdx + 1} Description`}
                          value={step.description}
                          as="span"
                        />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </VisualEditableSection>
        );

      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col w-full bg-[#FFF8EF]">
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#174D3A] text-white px-5 py-3.5 rounded-2xl shadow-2xl border border-white/20 flex items-center gap-3 max-w-md animate-bounce">
          <CheckCircle2 className="w-5 h-5 text-[#F47A20] shrink-0" />
          <p className="text-xs sm:text-sm font-medium">{toastMessage}</p>
        </div>
      )}

      {orderedSections.map((id) => renderSection(id))}

      {/* Interactive RSVP Modal */}
      {isRsvpOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F3628]/70 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 sm:p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto border border-[#E5D6C1]">
            <div className="flex items-center justify-between pb-4 border-b border-[#E5D6C1]">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#F47A20]">
                  Rider Entry
                </span>
                <h3 className="font-headline-sm text-[#242821]">Confirm Event RSVP</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsRsvpOpen(false)}
                className="p-2 rounded-full bg-[#F1E6D5] hover:bg-[#E5D6C1] text-[#242821] transition-colors cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRSVPSubmit} className="space-y-4 pt-4">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[#242821] block mb-1">
                  Full Student Name
                </label>
                <input
                  type="text"
                  required
                  value={rsvpName}
                  onChange={(e) => setRsvpName(e.target.value)}
                  placeholder="e.g. Kiprono Koech"
                  className="w-full bg-[#FFF8EF] border border-[#E5D6C1] rounded-xl px-4 py-2.5 text-sm text-[#242821] focus:outline-none focus:ring-2 focus:ring-[#F47A20]"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[#242821] block mb-1">
                  Registration Number
                </label>
                <input
                  type="text"
                  required
                  value={rsvpRegNo}
                  onChange={(e) => setRsvpRegNo(e.target.value)}
                  placeholder="e.g. AG12/03421/22"
                  className="w-full bg-[#FFF8EF] border border-[#E5D6C1] rounded-xl px-4 py-2.5 text-sm text-[#242821] focus:outline-none focus:ring-2 focus:ring-[#F47A20]"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[#242821] block mb-1">
                  M-Pesa / WhatsApp Phone Number
                </label>
                <input
                  type="tel"
                  required
                  value={rsvpPhone}
                  onChange={(e) => setRsvpPhone(e.target.value)}
                  placeholder="e.g. 0712 345 678"
                  className="w-full bg-[#FFF8EF] border border-[#E5D6C1] rounded-xl px-4 py-2.5 text-sm text-[#242821] focus:outline-none focus:ring-2 focus:ring-[#F47A20]"
                />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="rsvpNeedBike"
                  checked={rsvpNeedBike}
                  onChange={(e) => setRsvpNeedBike(e.target.checked)}
                  className="w-4 h-4 rounded text-[#F47A20] focus:ring-[#F47A20]"
                />
                <label htmlFor="rsvpNeedBike" className="text-xs text-[#242821] font-medium cursor-pointer">
                  I will need to reserve a club loaner bike for this event
                </label>
              </div>
              <div className="flex justify-end gap-3 pt-3 border-t border-[#E5D6C1]">
                <button
                  type="button"
                  onClick={() => setIsRsvpOpen(false)}
                  className="px-5 py-2.5 rounded-full text-xs font-semibold uppercase tracking-wider text-[#77796F] hover:text-[#242821] cursor-pointer"
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary-adventure text-xs cursor-pointer">
                  <span>Confirm RSVP</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Interactive Proposal Modal */}
      {isProposalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F3628]/70 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 sm:p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto border border-[#E5D6C1]">
            <div className="flex items-center justify-between pb-4 border-b border-[#E5D6C1]">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#174D3A]">
                  Route Scouting
                </span>
                <h3 className="font-headline-sm text-[#242821]">Pitch a Ride or Expedition</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsProposalOpen(false)}
                className="p-2 rounded-full bg-[#F1E6D5] hover:bg-[#E5D6C1] text-[#242821] transition-colors cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleProposalSubmit} className="space-y-4 pt-4">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[#242821] block mb-1">
                  Proposed Ride / Route Title
                </label>
                <input
                  type="text"
                  required
                  value={propTitle}
                  onChange={(e) => setPropTitle(e.target.value)}
                  placeholder="e.g. Rongai Farm Gravel Circuit"
                  className="w-full bg-[#FFF8EF] border border-[#E5D6C1] rounded-xl px-4 py-2.5 text-sm text-[#242821] focus:outline-none focus:ring-2 focus:ring-[#F47A20]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-[#242821] block mb-1">
                    Approx Distance
                  </label>
                  <input
                    type="text"
                    required
                    value={propDistance}
                    onChange={(e) => setPropDistance(e.target.value)}
                    placeholder="e.g. 25 KM"
                    className="w-full bg-[#FFF8EF] border border-[#E5D6C1] rounded-xl px-4 py-2.5 text-sm text-[#242821] focus:outline-none focus:ring-2 focus:ring-[#F47A20]"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-[#242821] block mb-1">
                    Primary Surface
                  </label>
                  <select
                    value={propSurface}
                    onChange={(e) => setPropSurface(e.target.value)}
                    className="w-full bg-[#FFF8EF] border border-[#E5D6C1] rounded-xl px-4 py-2.5 text-sm text-[#242821] focus:outline-none focus:ring-2 focus:ring-[#F47A20]"
                  >
                    <option value="Gravel">Gravel &amp; Dirt</option>
                    <option value="Tarmac">Paved / Tarmac</option>
                    <option value="Technical Trail">Technical Singletrack</option>
                    <option value="Mixed">Mixed Surfaces</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[#242821] block mb-1">
                  Why Should We Ride This?
                </label>
                <textarea
                  rows={3}
                  required
                  value={propDesc}
                  onChange={(e) => setPropDesc(e.target.value)}
                  placeholder="Scenic highlights, road conditions, water points..."
                  className="w-full bg-[#FFF8EF] border border-[#E5D6C1] rounded-xl px-4 py-2.5 text-sm text-[#242821] focus:outline-none focus:ring-2 focus:ring-[#F47A20]"
                />
              </div>
              <div className="flex justify-end gap-3 pt-3 border-t border-[#E5D6C1]">
                <button
                  type="button"
                  onClick={() => setIsProposalOpen(false)}
                  className="px-5 py-2.5 rounded-full text-xs font-semibold uppercase tracking-wider text-[#77796F] hover:text-[#242821] cursor-pointer"
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary-adventure text-xs cursor-pointer">
                  <span>Submit to Marshals</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
