'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import {
  Zap,
  CalendarCheck,
  Store,
  Wrench,
  BarChart3,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import PlatformCmsShell from '@/components/cms/PlatformCmsShell';
import { useEgertonPageCms, useOptionalEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import {
  VisualEditableText,
  VisualEditableButton,
  VisualEditableSection,
  VisualEditableCollectionTrigger,
  CustomPromoSectionBlock,
} from '@/components/cms/VisualEditable';
import { resolveSectionOrder } from '@/lib/cms/cmsUtils';
import { PlatformFeatureCard } from '@/lib/cms/types';

const DEFAULT_FEATURE_GROUPS = [
  {
    id: 'group-reservations',
    category: 'Online Reservations & Booking Engine',
    icon: CalendarCheck,
    description: 'Real-time availability, automatic holds, and zero double bookings.',
    items: [
      {
        title: '10-Minute Atomic Asset Holds',
        desc: 'Prevents online and walk-in counter staff from booking the same bicycle simultaneously during active checkout.',
      },
      {
        title: 'Automated Turnaround Buffers',
        desc: 'Inserts configurable cleaning and safety inspection buffers between returning trips and next online reservations.',
      },
      {
        title: 'Self-Service Customer Booking Portal',
        desc: 'Branded portal where customers select date, frame size, view pricing, and track past and upcoming reservations.',
      },
      {
        title: 'Mid-Ride Bike Swaps',
        desc: 'Transfer ongoing rental timers seamlessly if a customer requests a different model or experiences a mechanical issue on the road.',
      },
    ],
  },
  {
    id: 'group-pos',
    category: 'Counter POS & Walk-In Operations',
    icon: Store,
    description: 'Rapid dispatch and return workflows engineered for peak weekend queues.',
    items: [
      {
        title: 'Minute-by-Minute Duration Calculation',
        desc: 'Accurately calculates rental fares from exact start and return timestamps, supporting hourly step-downs and daily flat caps.',
      },
      {
        title: 'Configurable Grace Periods',
        desc: 'Forgive 5 to 15-minute return delays automatically to eliminate counter arguments and reward customer goodwill.',
      },
      {
        title: 'QR Code Quick Dispatch',
        desc: 'Scan bike QR codes with any smartphone or counter tablet to start or complete rentals in under 10 seconds.',
      },
      {
        title: 'Ancillary Refreshments & Repairs',
        desc: 'Attach cold drinks, energy bars, helmet rentals, and workshop repair fees to the same customer checkout invoice.',
      },
    ],
  },
  {
    id: 'group-maintenance',
    category: 'Fleet Health & Workshop Maintenance',
    icon: Wrench,
    description: 'Protect capital investment and maximize fleet lifespan with data-driven service cycles.',
    items: [
      {
        title: 'Wear-Balancing Rotation Engine',
        desc: 'Staff receive proactive recommendations to dispatch available bikes with the lowest total rental hours first.',
      },
      {
        title: 'Automatic Service Triggers',
        desc: 'Generate workshop inspection work orders automatically every 50 or 100 rental hours for brake, chain, and tire checks.',
      },
      {
        title: 'Return Condition Checklists',
        desc: 'Inspect bikes upon return, record condition notes, and log pre-existing or new damage with optional damage fee assessment.',
      },
      {
        title: 'Spare Parts Inventory Tracking',
        desc: 'Track tubes, brake pads, chains, and cables in stock with consumption records linked to repair work orders.',
      },
    ],
  },
  {
    id: 'group-finance',
    category: 'Finance, Reconciliation & Control',
    icon: BarChart3,
    description: 'Bulletproof financial auditing and shift closeouts for rental managers.',
    items: [
      {
        title: 'Daily Cashier Shift Closeout',
        desc: 'Reconcile physical cash drawer balances, mobile money statements, and outstanding unpaid balances at every shift handover.',
      },
      {
        title: 'Role-Based Permissions (RBAC)',
        desc: 'Granular access controls for Super-Admins, Business Owners, Station Managers, Cashiers, and Workshop Mechanics.',
      },
      {
        title: 'Financial Privacy Masking',
        desc: 'One-click sensitive revenue masking mode keeps financial figures private on counter screens in view of walk-in customers.',
      },
      {
        title: 'Multi-Station & Multi-Tenant Support',
        desc: 'Manage multiple rental branch locations, hubs, or separate business entities under a single unified login.',
      },
    ],
  },
];

const DEFAULT_SECTION_ORDER = ['hero', 'groups', 'extra_cards', 'cta'];

function PlatformFeaturesInner() {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('platform_features');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('platform_features');
  }, [setActivePageKey]);

  const orderedSections = resolveSectionOrder(DEFAULT_SECTION_ORDER, content.sectionOrder);
  const customCards: PlatformFeatureCard[] = Array.isArray(content.cards) ? content.cards : [];
  const customSections = Array.isArray(content.customSections) ? content.customSections : [];
  const isEditorActive = Boolean(cmsCtx?.canEdit && cmsCtx?.isEditMode);

  const renderSection = (sectionId: string) => {
    switch (sectionId) {
      case 'hero':
        return (
          <VisualEditableSection
            key="hero"
            pageKey="platform_features"
            visiblePath="sectionConfigs.hero.visible"
            label="Features Hero"
            isVisible={content.sectionConfigs?.hero?.visible !== false}
            sectionId="hero"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            className="pt-12 pb-16 sm:pt-16 sm:pb-20 border-b border-[#E2E5E2] bg-white"
          >
            <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
                <Zap className="w-3.5 h-3.5" />
                <VisualEditableText
                  pageKey="platform_features"
                  path="heroBadge"
                  label="Hero Badge"
                  value={content.heroBadge || 'Complete Platform Capabilities'}
                />
              </div>
              <VisualEditableText
                pageKey="platform_features"
                path="heroHeadline"
                label="Hero Headline"
                value={content.heroHeadline || 'Purpose-built tools for modern bike rental operations'}
                as="h1"
                className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900"
              />
              <VisualEditableText
                pageKey="platform_features"
                path="heroDescription"
                label="Hero Description"
                value={
                  content.heroDescription ||
                  'Every feature in Cycleflow was engineered to solve a specific, high-friction operational reality in bicycle rentals, fleets, and tourism hubs.'
                }
                isMultiline
                as="p"
                className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed"
              />
            </div>
          </VisualEditableSection>
        );

      case 'groups':
        return (
          <VisualEditableSection
            key="groups"
            pageKey="platform_features"
            visiblePath="sectionConfigs.groups.visible"
            label="Feature Groups"
            isVisible={content.sectionConfigs?.groups?.visible !== false}
            sectionId="groups"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            className="py-16 sm:py-24"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
              {DEFAULT_FEATURE_GROUPS.map((group, idx) => {
                const IconComp = group.icon;
                const overrideGroup = (content as any).featureGroups?.[idx];
                return (
                  <div key={group.id} className="space-y-6">
                    <div className="flex items-center gap-3 border-b border-stone-200 pb-4">
                      <div className="w-10 h-10 rounded-xl bg-emerald-800 text-white flex items-center justify-center shrink-0">
                        <IconComp className="w-5 h-5" />
                      </div>
                      <div>
                        <VisualEditableText
                          pageKey="platform_features"
                          path={`featureGroups.${idx}.category`}
                          label={`Category ${idx + 1} Title`}
                          value={overrideGroup?.category || group.category}
                          as="h2"
                          className="text-xl sm:text-2xl font-bold text-stone-900"
                        />
                        <VisualEditableText
                          pageKey="platform_features"
                          path={`featureGroups.${idx}.description`}
                          label={`Category ${idx + 1} Description`}
                          value={overrideGroup?.description || group.description}
                          isMultiline
                          as="p"
                          className="text-xs sm:text-sm text-stone-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {group.items.map((item, i) => {
                        const ovItem = overrideGroup?.items?.[i];
                        return (
                          <div
                            key={i}
                            className="bg-white p-6 rounded-2xl border border-stone-200 shadow-xs hover:border-emerald-600/40 transition-colors space-y-2"
                          >
                            <h3 className="text-base font-bold text-stone-900 flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                              <VisualEditableText
                                pageKey="platform_features"
                                path={`featureGroups.${idx}.items.${i}.title`}
                                label={`Feature ${idx + 1}.${i + 1} Title`}
                                value={ovItem?.title || item.title}
                              />
                            </h3>
                            <VisualEditableText
                              pageKey="platform_features"
                              path={`featureGroups.${idx}.items.${i}.desc`}
                              label={`Feature ${idx + 1}.${i + 1} Description`}
                              value={ovItem?.desc || item.desc}
                              isMultiline
                              as="p"
                              className="text-sm text-stone-600 leading-relaxed pl-6"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </VisualEditableSection>
        );

      case 'extra_cards':
        if (customCards.length === 0 && !isEditorActive) return null;
        return (
          <VisualEditableSection
            key="extra_cards"
            pageKey="platform_features"
            visiblePath="sectionConfigs.extra_cards.visible"
            label="Additional Feature Highlights"
            isVisible={content.sectionConfigs?.extra_cards?.visible !== false}
            sectionId="extra_cards"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            collectionConfig={{
              path: 'cards',
              label: 'Extra Feature Cards',
              kind: 'platformCards',
              items: customCards,
            }}
            className="pb-16"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <VisualEditableText
                  pageKey="platform_features"
                  path="section1Heading"
                  label="Extra Highlights Heading"
                  value={content.section1Heading || 'Additional Platform Modules'}
                  as="h2"
                  className="text-xl sm:text-2xl font-bold text-stone-900"
                />
                <VisualEditableCollectionTrigger
                  pageKey="platform_features"
                  path="cards"
                  label="Extra Feature Cards"
                  kind="platformCards"
                  items={customCards}
                  buttonText="Manage Feature Cards"
                />
              </div>

              {customCards.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {customCards.map((card, idx) => (
                    <div
                      key={card.id || idx}
                      className="bg-white p-6 rounded-2xl border border-stone-200 shadow-xs space-y-2"
                    >
                      {card.category && (
                        <span className="inline-block text-[11px] font-mono font-bold uppercase text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                          {card.category}
                        </span>
                      )}
                      <VisualEditableText
                        pageKey="platform_features"
                        path={`cards.${idx}.title`}
                        label={`Card ${idx + 1} Title`}
                        value={card.title}
                        as="h3"
                        className="text-base font-bold text-stone-900"
                      />
                      <VisualEditableText
                        pageKey="platform_features"
                        path={`cards.${idx}.description`}
                        label={`Card ${idx + 1} Description`}
                        value={card.description}
                        isMultiline
                        as="p"
                        className="text-sm text-stone-600 leading-relaxed"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </VisualEditableSection>
        );

      case 'cta':
        return (
          <VisualEditableSection
            key="cta"
            pageKey="platform_features"
            visiblePath="sectionConfigs.cta.visible"
            label="Features Bottom CTA"
            isVisible={content.sectionConfigs?.cta?.visible !== false}
            sectionId="cta"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            className="py-16 bg-stone-900 text-white border-t border-stone-800"
          >
            <div className="max-w-4xl mx-auto px-4 text-center space-y-6">
              <VisualEditableText
                pageKey="platform_features"
                path="calloutHeading"
                label="CTA Headline"
                value={content.calloutHeading || 'See these features in action with your own fleet'}
                as="h2"
                className="text-2xl sm:text-3xl font-extrabold"
              />
              <VisualEditableText
                pageKey="platform_features"
                path="calloutDescription"
                label="CTA Description"
                value={
                  content.calloutDescription ||
                  'Start your free 14-day trial now. Create your operator organization, register your bikes, and experience effortless rental management.'
                }
                isMultiline
                as="p"
                className="text-stone-300 text-sm sm:text-base max-w-xl mx-auto"
              />
              <div className="pt-2">
                <VisualEditableButton
                  pageKey="platform_features"
                  textPath="calloutButtonText"
                  urlPath="calloutButtonLink"
                  label="Features CTA Button"
                  buttonText={content.calloutButtonText || 'Get Started Free'}
                  buttonUrl={content.calloutButtonLink || '/signup'}
                >
                  <Link
                    href={content.calloutButtonLink || '/signup'}
                    className="inline-flex items-center gap-2 px-7 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-sm shadow-md transition-colors"
                  >
                    <span>{content.calloutButtonText || 'Get Started Free'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </VisualEditableButton>
              </div>
            </div>
          </VisualEditableSection>
        );

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <PublicNavbar />
      <main className="flex-1">
        {orderedSections.map((id) => renderSection(id))}
        {customSections.map((block, idx) => (
          <CustomPromoSectionBlock
            key={block.id || idx}
            pageKey="platform_features"
            item={block}
            index={idx}
          />
        ))}
      </main>
      <PublicFooter />
    </div>
  );
}

export default function PlatformFeaturesView() {
  return (
    <PlatformCmsShell pageKey="platform_features">
      <PlatformFeaturesInner />
    </PlatformCmsShell>
  );
}
