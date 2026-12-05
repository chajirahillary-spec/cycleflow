'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { Sparkles, Check, ArrowRight, HelpCircle } from 'lucide-react';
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
import {
  DEFAULT_PRICING_TIERS,
  DEFAULT_PRICING_FAQS,
} from '@/lib/cms/platformPricingDefaults';

const DEFAULT_SECTION_ORDER = ['hero', 'tiers', 'faqs'];

function PlatformPricingInner() {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('platform_pricing');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('platform_pricing');
  }, [setActivePageKey]);

  const orderedSections = resolveSectionOrder(DEFAULT_SECTION_ORDER, content.sectionOrder);
  const tiers = Array.isArray(content.tiers) && content.tiers.length > 0 ? content.tiers : DEFAULT_PRICING_TIERS;
  const faqs = Array.isArray(content.faqs) && content.faqs.length > 0 ? content.faqs : DEFAULT_PRICING_FAQS;
  const customSections = Array.isArray(content.customSections) ? content.customSections : [];

  const renderSection = (sectionId: string) => {
    switch (sectionId) {
      case 'hero':
        return (
          <VisualEditableSection
            key="hero"
            pageKey="platform_pricing"
            visiblePath="sectionConfigs.hero.visible"
            label="Pricing Hero"
            isVisible={content.sectionConfigs?.hero?.visible !== false}
            sectionId="hero"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            className="pt-12 pb-14 sm:pt-16 sm:pb-20 border-b border-[#E2E5E2] bg-white"
          >
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                <VisualEditableText
                  pageKey="platform_pricing"
                  path="heroBadge"
                  label="Hero Badge"
                  value={content.heroBadge || '0% Booking Fees • Flat Transparent Pricing'}
                />
              </div>
              <VisualEditableText
                pageKey="platform_pricing"
                path="heroHeadline"
                label="Hero Headline"
                value={content.heroHeadline || 'Predictable pricing that scales with your fleet'}
                as="h1"
                className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900"
              />
              <VisualEditableText
                pageKey="platform_pricing"
                path="heroDescription"
                label="Hero Description"
                value={
                  content.heroDescription ||
                  'No hidden cut of your rental turnover. Choose the plan matching your active bicycle count and upgrade as your fleet expands.'
                }
                isMultiline
                as="p"
                className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed"
              />
            </div>
          </VisualEditableSection>
        );

      case 'tiers':
        return (
          <VisualEditableSection
            key="tiers"
            pageKey="platform_pricing"
            visiblePath="sectionConfigs.tiers.visible"
            label="Pricing Tiers"
            isVisible={content.sectionConfigs?.tiers?.visible !== false}
            sectionId="tiers"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            collectionConfig={{
              path: 'tiers',
              label: 'Pricing Tiers',
              kind: 'platformTiers',
              items: tiers,
            }}
            className="py-16 sm:py-24"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
              <div className="flex justify-end">
                <VisualEditableCollectionTrigger
                  pageKey="platform_pricing"
                  path="tiers"
                  label="Pricing Tiers"
                  kind="platformTiers"
                  items={tiers}
                  buttonText="Manage Pricing Plans"
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-stretch">
                {tiers.map((tier, idx) => (
                  <div
                    key={tier.id || idx}
                    className={`rounded-3xl p-8 flex flex-col justify-between border transition-all ${
                      tier.highlighted
                        ? 'bg-stone-900 text-white border-stone-800 shadow-xl relative scale-100 lg:-translate-y-2'
                        : 'bg-white text-stone-900 border-stone-200 shadow-xs hover:border-emerald-600/40 relative'
                    }`}
                  >
                    {tier.badge && (
                      <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-emerald-500 text-stone-950 font-bold text-xs uppercase tracking-wider shadow-sm">
                        <VisualEditableText
                          pageKey="platform_pricing"
                          path={`tiers.${idx}.badge`}
                          label={`Plan ${idx + 1} Badge`}
                          value={tier.badge}
                        />
                      </div>
                    )}

                    <div>
                      <div className="flex justify-between items-baseline mb-2">
                        <VisualEditableText
                          pageKey="platform_pricing"
                          path={`tiers.${idx}.name`}
                          label={`Plan ${idx + 1} Name`}
                          value={tier.name}
                          as="h3"
                          className="text-xl font-bold"
                        />
                      </div>
                      <VisualEditableText
                        pageKey="platform_pricing"
                        path={`tiers.${idx}.description`}
                        label={`Plan ${idx + 1} Description`}
                        value={tier.description}
                        isMultiline
                        as="p"
                        className={`text-xs mb-6 leading-relaxed ${
                          tier.highlighted ? 'text-stone-400' : 'text-stone-500'
                        }`}
                      />

                      <div className="flex items-baseline gap-1 mb-8">
                        <VisualEditableText
                          pageKey="platform_pricing"
                          path={`tiers.${idx}.price`}
                          label={`Plan ${idx + 1} Price`}
                          value={tier.price}
                          className="text-4xl sm:text-5xl font-extrabold font-mono tracking-tight"
                        />
                        <VisualEditableText
                          pageKey="platform_pricing"
                          path={`tiers.${idx}.period`}
                          label={`Plan ${idx + 1} Period`}
                          value={tier.period}
                          className={`text-sm ${
                            tier.highlighted ? 'text-stone-400' : 'text-stone-500'
                          }`}
                        />
                      </div>

                      <ul className="space-y-3.5 text-sm mb-8">
                        {(tier.features || []).map((f, fi) => (
                          <li key={fi} className="flex items-start gap-2.5">
                            <Check
                              className={`w-4 h-4 shrink-0 mt-0.5 ${
                                tier.highlighted ? 'text-emerald-400' : 'text-emerald-700'
                              }`}
                            />
                            <VisualEditableText
                              pageKey="platform_pricing"
                              path={`tiers.${idx}.features.${fi}`}
                              label={`Plan ${idx + 1} Bullet ${fi + 1}`}
                              value={f}
                              className={tier.highlighted ? 'text-stone-300' : 'text-stone-700'}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <VisualEditableButton
                        pageKey="platform_pricing"
                        textPath={`tiers.${idx}.ctaText`}
                        urlPath={`tiers.${idx}.ctaHref`}
                        label={`Plan ${idx + 1} CTA`}
                        buttonText={tier.ctaText}
                        buttonUrl={tier.ctaHref}
                      >
                        <Link
                          href={tier.ctaHref || '/signup'}
                          className={`w-full py-3.5 px-4 rounded-xl font-bold text-sm text-center flex items-center justify-center gap-2 transition-all ${
                            tier.highlighted
                              ? 'bg-emerald-500 text-stone-950 hover:bg-emerald-400 shadow-md'
                              : 'bg-emerald-800 text-white hover:bg-emerald-900 shadow-xs'
                          }`}
                        >
                          <span>{tier.ctaText}</span>
                          <ArrowRight className="w-4 h-4" />
                        </Link>
                      </VisualEditableButton>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </VisualEditableSection>
        );

      case 'faqs':
        return (
          <VisualEditableSection
            key="faqs"
            pageKey="platform_pricing"
            visiblePath="sectionConfigs.faqs.visible"
            label="Pricing FAQs"
            isVisible={content.sectionConfigs?.faqs?.visible !== false}
            sectionId="faqs"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            collectionConfig={{
              path: 'faqs',
              label: 'Pricing FAQs',
              kind: 'platformFaqs',
              items: faqs,
            }}
            className="py-16 sm:py-20 bg-white border-t border-[#E2E5E2]"
          >
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
              <div className="text-center space-y-2">
                <VisualEditableText
                  pageKey="platform_pricing"
                  path="section1Heading"
                  label="FAQ Section Title"
                  value={content.section1Heading || 'Frequently Asked Questions'}
                  as="h2"
                  className="text-2xl sm:text-3xl font-extrabold text-stone-900"
                />
                <VisualEditableText
                  pageKey="platform_pricing"
                  path="section1Description"
                  label="FAQ Section Subtitle"
                  value={
                    content.section1Description ||
                    'Everything you need to know about billing, onboarding, and subscriptions.'
                  }
                  isMultiline
                  as="p"
                  className="text-sm text-stone-600"
                />
                <div className="pt-2 flex justify-center">
                  <VisualEditableCollectionTrigger
                    pageKey="platform_pricing"
                    path="faqs"
                    label="Pricing FAQs"
                    kind="platformFaqs"
                    items={faqs}
                    buttonText="Manage FAQs"
                  />
                </div>
              </div>

              <div className="space-y-6 divide-y divide-stone-100">
                {faqs.map((faq, idx) => (
                  <div key={faq.id || idx} className="pt-6 first:pt-0 space-y-2">
                    <h3 className="text-base font-bold text-stone-900 flex items-start gap-2.5">
                      <HelpCircle className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                      <VisualEditableText
                        pageKey="platform_pricing"
                        path={`faqs.${idx}.question`}
                        label={`FAQ ${idx + 1} Question`}
                        value={faq.question}
                      />
                    </h3>
                    <VisualEditableText
                      pageKey="platform_pricing"
                      path={`faqs.${idx}.answer`}
                      label={`FAQ ${idx + 1} Answer`}
                      value={faq.answer}
                      isMultiline
                      as="p"
                      className="text-sm text-stone-600 pl-7 leading-relaxed"
                    />
                  </div>
                ))}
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
            pageKey="platform_pricing"
            item={block}
            index={idx}
          />
        ))}
      </main>
      <PublicFooter />
    </div>
  );
}

export default function PlatformPricingView() {
  return (
    <PlatformCmsShell pageKey="platform_pricing">
      <PlatformPricingInner />
    </PlatformCmsShell>
  );
}
