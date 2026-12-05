'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { Compass, ShieldCheck, Bike, BarChart3, ArrowRight } from 'lucide-react';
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

const DEFAULT_ABOUT_PILLARS: PlatformFeatureCard[] = [
  {
    id: 'pillar-1',
    title: 'Zero Allocation Conflicts',
    description: 'Real-time atomic locking guarantees your counter POS and web reservations never cross wires.',
    icon: 'shield',
  },
  {
    id: 'pillar-2',
    title: 'Protect Fleet Value',
    description: 'Proactive rotation recommendations balance wear across your entire fleet, extending operational lifespan.',
    icon: 'bike',
  },
  {
    id: 'pillar-3',
    title: 'Sub-20s Counter Flow',
    description: 'Fast QR dispatch, phone lookups, and clear duration fare calculations keep lines moving quickly.',
    icon: 'chart',
  },
];

const DEFAULT_BULLETS = [
  'They experience mechanical degradation with every kilometer ridden.',
  'They move dynamically across stations, trails, and multi-day routes.',
  'Walk-in counter guests compete for the exact same frame inventory as online visitors.',
];

const DEFAULT_SECTION_ORDER = ['hero', 'mission', 'pillars', 'callout'];

function PlatformAboutInner() {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('platform_about');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('platform_about');
  }, [setActivePageKey]);

  const orderedSections = resolveSectionOrder(DEFAULT_SECTION_ORDER, content.sectionOrder);
  const pillars = Array.isArray(content.cards) && content.cards.length > 0 ? content.cards : DEFAULT_ABOUT_PILLARS;
  const bullets =
    Array.isArray(content.section1Bullets) && content.section1Bullets.length > 0
      ? content.section1Bullets
      : DEFAULT_BULLETS;
  const customSections = Array.isArray(content.customSections) ? content.customSections : [];

  const renderIcon = (idx: number) => {
    if (idx === 0) return <ShieldCheck className="w-5 h-5 text-emerald-700" />;
    if (idx === 1) return <Bike className="w-5 h-5 text-blue-700" />;
    return <BarChart3 className="w-5 h-5 text-amber-700" />;
  };

  const renderSection = (sectionId: string) => {
    switch (sectionId) {
      case 'hero':
        return (
          <VisualEditableSection
            key="hero"
            pageKey="platform_about"
            visiblePath="sectionConfigs.hero.visible"
            label="About Hero"
            isVisible={content.sectionConfigs?.hero?.visible !== false}
            sectionId="hero"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            className="pt-12 pb-16 sm:pt-16 sm:pb-24 border-b border-[#E2E5E2] bg-white"
          >
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
                <Compass className="w-3.5 h-3.5" />
                <VisualEditableText
                  pageKey="platform_about"
                  path="heroBadge"
                  label="Hero Badge"
                  value={content.heroBadge || 'Our Purpose & Engineering Philosophy'}
                />
              </div>
              <VisualEditableText
                pageKey="platform_about"
                path="heroHeadline"
                label="Hero Headline"
                value={
                  content.heroHeadline ||
                  'Software built by people who have actually worked at the rental counter'
                }
                as="h1"
                className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900 leading-tight"
              />
              <VisualEditableText
                pageKey="platform_about"
                path="heroDescription"
                label="Hero Description"
                value={
                  content.heroDescription ||
                  'We founded Cycleflow because generic scheduling tools and messy spreadsheets fail the moment a bike gets a flat tire 5 miles away or 30 walk-in tourists arrive all at once.'
                }
                isMultiline
                as="p"
                className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed"
              />
            </div>
          </VisualEditableSection>
        );

      case 'mission':
        return (
          <VisualEditableSection
            key="mission"
            pageKey="platform_about"
            visiblePath="sectionConfigs.mission.visible"
            label="Mission & Philosophy"
            isVisible={content.sectionConfigs?.mission?.visible !== false}
            sectionId="mission"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            className="pt-16 sm:pt-24 pb-8"
          >
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
              <VisualEditableText
                pageKey="platform_about"
                path="section1Heading"
                label="Section Heading"
                value={content.section1Heading || 'Why Bike Rentals Deserve Dedicated Software'}
                as="h2"
                className="text-2xl font-bold text-stone-900"
              />
              <div className="text-sm sm:text-base text-stone-700 space-y-4 leading-relaxed">
                <VisualEditableText
                  pageKey="platform_about"
                  path="section1Description"
                  label="Lead Paragraph"
                  value={
                    content.section1Description ||
                    'Most rental software on the market was built for hotel rooms, conference halls, or hair salons and retrofitted for bikes. But bikes are fundamentally physical, mobile assets:'
                  }
                  isMultiline
                  as="p"
                />
                <ul className="list-disc pl-5 space-y-2 text-stone-600">
                  {bullets.map((bullet, bIdx) => (
                    <li key={bIdx}>
                      <VisualEditableText
                        pageKey="platform_about"
                        path={`section1Bullets.${bIdx}`}
                        label={`Mission Point ${bIdx + 1}`}
                        value={bullet}
                      />
                    </li>
                  ))}
                </ul>
                <VisualEditableText
                  pageKey="platform_about"
                  path="section1Body.0"
                  label="Philosophy Paragraph"
                  value={
                    content.section1Body?.[0] ||
                    'Cycleflow was architected from the ground up around these realities. We treat every bicycle as a unique mechanical asset with tracked operating hours, maintenance logs, and atomic reservation states.'
                  }
                  isMultiline
                  as="p"
                />
              </div>
            </div>
          </VisualEditableSection>
        );

      case 'pillars':
        return (
          <VisualEditableSection
            key="pillars"
            pageKey="platform_about"
            visiblePath="sectionConfigs.pillars.visible"
            label="Engineering Pillars"
            isVisible={content.sectionConfigs?.pillars?.visible !== false}
            sectionId="pillars"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            collectionConfig={{
              path: 'cards',
              label: 'About Pillars',
              kind: 'platformCards',
              items: pillars,
            }}
            className="py-8"
          >
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
              <div className="flex justify-end">
                <VisualEditableCollectionTrigger
                  pageKey="platform_about"
                  path="cards"
                  label="About Pillars"
                  kind="platformCards"
                  items={pillars}
                  buttonText="Manage Pillar Cards"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {pillars.map((pillar, idx) => (
                  <div
                    key={pillar.id || idx}
                    className="bg-white p-6 rounded-2xl border border-stone-200 shadow-xs space-y-3"
                  >
                    <div className="w-10 h-10 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-center">
                      {renderIcon(idx)}
                    </div>
                    <VisualEditableText
                      pageKey="platform_about"
                      path={`cards.${idx}.title`}
                      label={`Pillar ${idx + 1} Title`}
                      value={pillar.title}
                      as="h3"
                      className="text-base font-bold text-stone-900"
                    />
                    <VisualEditableText
                      pageKey="platform_about"
                      path={`cards.${idx}.description`}
                      label={`Pillar ${idx + 1} Description`}
                      value={pillar.description}
                      isMultiline
                      as="p"
                      className="text-xs text-stone-600 leading-relaxed"
                    />
                  </div>
                ))}
              </div>
            </div>
          </VisualEditableSection>
        );

      case 'callout':
        return (
          <VisualEditableSection
            key="callout"
            pageKey="platform_about"
            visiblePath="sectionConfigs.callout.visible"
            label="Global Operations Callout"
            isVisible={content.sectionConfigs?.callout?.visible !== false}
            sectionId="callout"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            className="pt-8 pb-16 sm:pb-24"
          >
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="bg-stone-100 p-8 rounded-2xl border border-stone-200 space-y-4">
                <VisualEditableText
                  pageKey="platform_about"
                  path="calloutHeading"
                  label="Callout Title"
                  value={content.calloutHeading || 'Built for Global Operations'}
                  as="h3"
                  className="text-lg font-bold text-stone-900"
                />
                <VisualEditableText
                  pageKey="platform_about"
                  path="calloutDescription"
                  label="Callout Description"
                  value={
                    content.calloutDescription ||
                    'Cycleflow powers active bike rental locations across multiple countries, supporting multi-currency pricing, mobile money integrations (like M-Pesa), and international card payments.'
                  }
                  isMultiline
                  as="p"
                  className="text-sm text-stone-600 leading-relaxed"
                />
                <div className="pt-2">
                  <VisualEditableButton
                    pageKey="platform_about"
                    textPath="calloutButtonText"
                    urlPath="calloutButtonLink"
                    label="About Callout CTA"
                    buttonText={content.calloutButtonText || 'Create Your Workspace'}
                    buttonUrl={content.calloutButtonLink || '/signup'}
                  >
                    <Link
                      href={content.calloutButtonLink || '/signup'}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white font-semibold rounded-xl text-xs transition-colors shadow-xs"
                    >
                      <span>{content.calloutButtonText || 'Create Your Workspace'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </VisualEditableButton>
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
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <PublicNavbar />
      <main className="flex-1">
        {orderedSections.map((id) => renderSection(id))}
        {customSections.map((block, idx) => (
          <CustomPromoSectionBlock
            key={block.id || idx}
            pageKey="platform_about"
            item={block}
            index={idx}
          />
        ))}
      </main>
      <PublicFooter />
    </div>
  );
}

export default function PlatformAboutView() {
  return (
    <PlatformCmsShell pageKey="platform_about">
      <PlatformAboutInner />
    </PlatformCmsShell>
  );
}
