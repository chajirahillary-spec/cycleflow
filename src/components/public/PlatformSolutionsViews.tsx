'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import {
  Bike,
  CheckCircle2,
  XCircle,
  CalendarCheck,
  Store,
  Wrench,
  BarChart3,
  ArrowRight,
  ClipboardList,
  Layers,
  Smartphone,
  Lock,
  Clock,
  Users,
} from 'lucide-react';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import PlatformCmsShell from '@/components/cms/PlatformCmsShell';
import { useEgertonPageCms, useOptionalEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import {
  VisualEditableText,
  VisualEditableButton,
  VisualEditableSection,
  CustomPromoSectionBlock,
} from '@/components/cms/VisualEditable';
import { resolveSectionOrder } from '@/lib/cms/cmsUtils';

export type SolutionPageSlug = 'management' | 'fleet' | 'booking';

const DEFAULT_MANAGEMENT_ROWS = [
  {
    req: 'Walk-in vs. Online Conflicts',
    legacy: 'Manual calendar blocking; frequent double bookings',
    cycleflow: 'Atomic real-time inventory locking across all channels',
  },
  {
    req: 'Fleet Wear & Depreciation',
    legacy: 'Front-row bikes get overused; back bikes sit idle',
    cycleflow: 'Algorithmic rotation suggests lowest-usage bikes',
  },
  {
    req: 'Maintenance Triggers',
    legacy: 'Reactive repairs after parts snap on customer rides',
    cycleflow: 'Automated 50h & 100h service tickets & spare parts logs',
  },
  {
    req: 'Counter Checkout Speed',
    legacy: '3-5 minutes per customer entering paper forms',
    cycleflow: 'Under 20 seconds via QR scan & phone lookup',
  },
  {
    req: 'Shift Drawer Reconciliation',
    legacy: 'Manual receipt counting; frequent cashier discrepancies',
    cycleflow: 'One-click shift closeout comparing cash vs recorded rides',
  },
];

const DEFAULT_MANAGEMENT_PILLARS = [
  {
    title: '1. Real-Time Reservation Management',
    desc: 'Provide your customers with a smooth online portal where they can browse available models, pick frame sizes, and book by the hour or day. As soon as a date and time are selected, the asset is held securely to prevent double bookings.',
    icon: CalendarCheck,
    tone: 'bg-emerald-100 text-emerald-800',
  },
  {
    title: '2. Counter Point-of-Sale (POS)',
    desc: 'Handle spontaneous walk-in guests with zero friction. Scan frame QR codes, look up existing customer accounts by phone or student ID, and attach refreshments, helmets, or repair parts to the final rental bill.',
    icon: Store,
    tone: 'bg-blue-100 text-blue-800',
  },
  {
    title: '3. Proactive Workshop Maintenance',
    desc: 'Keep your entire fleet in top mechanical shape. Track cumulative riding hours, record pre-trip and post-trip damage inspections, and log mechanic labor and spare parts usage on dedicated work tickets.',
    icon: Wrench,
    tone: 'bg-amber-100 text-amber-800',
  },
  {
    title: '4. Cashier Shift Auditing & Reporting',
    desc: 'Never wonder whether all cash was accounted for. At the end of every operating shift, cashiers complete a guided shift closeout matching collected cash and mobile payments against recorded ride fares.',
    icon: BarChart3,
    tone: 'bg-stone-200 text-stone-800',
  },
];

function ManagementSolutionInner() {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('platform_landing');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('platform_landing');
  }, [setActivePageKey]);

  const ov = ((content as any).solutions?.management || {}) as Record<string, any>;
  const p = (sub: string) => `solutions.management.${sub}`;
  const defaultOrder = ['hero', 'comparison', 'pillars', 'cta'];
  const orderedSections = resolveSectionOrder(defaultOrder, ov.sectionOrder);
  const customSections = Array.isArray(content.customSections) ? content.customSections : [];

  const renderSection = (id: string) => {
    switch (id) {
      case 'hero':
        return (
          <VisualEditableSection
            key="hero"
            pageKey="platform_landing"
            visiblePath={p('sectionConfigs.hero.visible')}
            label="Management Solution Hero"
            isVisible={ov.sectionConfigs?.hero?.visible !== false}
            className="pt-12 pb-16 sm:pt-20 sm:pb-24 border-b border-[#E2E5E2] bg-white"
          >
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
                <Bike className="w-3.5 h-3.5" />
                <VisualEditableText
                  pageKey="platform_landing"
                  path={p('heroBadge')}
                  label="Hero Badge"
                  value={ov.heroBadge || 'All-in-One Rental Operating System'}
                />
              </div>
              <VisualEditableText
                pageKey="platform_landing"
                path={p('heroHeadline')}
                label="Hero Headline"
                value={ov.heroHeadline || 'Bike Rental Management Software built for real shop operations'}
                as="h1"
                className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-stone-900 leading-[1.15]"
              />
              <VisualEditableText
                pageKey="platform_landing"
                path={p('heroDescription')}
                label="Hero Description"
                value={
                  ov.heroDescription ||
                  'Stop juggling paper logbooks, disconnected calendar plugins, and manual cash registers. Cycleflow connects every part of your bicycle rental business in one reliable cloud workspace.'
                }
                isMultiline
                as="p"
                className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed"
              />
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
                <VisualEditableButton
                  pageKey="platform_landing"
                  textPath={p('primaryCtaText')}
                  urlPath={p('primaryCtaLink')}
                  label="Primary CTA"
                  buttonText={ov.primaryCtaText || 'Start Free 14-Day Trial'}
                  buttonUrl={ov.primaryCtaLink || '/signup'}
                >
                  <Link
                    href={ov.primaryCtaLink || '/signup'}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-sm font-bold shadow-md transition-colors"
                  >
                    <span>{ov.primaryCtaText || 'Start Free 14-Day Trial'}</span>
                    <ArrowRight className="w-4 h-4 text-emerald-200" />
                  </Link>
                </VisualEditableButton>
                <VisualEditableButton
                  pageKey="platform_landing"
                  textPath={p('secondaryCtaText')}
                  urlPath={p('secondaryCtaLink')}
                  label="Secondary CTA"
                  buttonText={ov.secondaryCtaText || 'View Pricing Plans'}
                  buttonUrl={ov.secondaryCtaLink || '/pricing'}
                >
                  <Link
                    href={ov.secondaryCtaLink || '/pricing'}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-800 rounded-xl text-sm font-semibold transition-colors"
                  >
                    <span>{ov.secondaryCtaText || 'View Pricing Plans'}</span>
                  </Link>
                </VisualEditableButton>
              </div>
            </div>
          </VisualEditableSection>
        );

      case 'comparison':
        return (
          <VisualEditableSection
            key="comparison"
            pageKey="platform_landing"
            visiblePath={p('sectionConfigs.comparison.visible')}
            label="Comparison Matrix"
            isVisible={ov.sectionConfigs?.comparison?.visible !== false}
            className="py-16 sm:py-24"
          >
            <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
              <div className="text-center max-w-2xl mx-auto space-y-3">
                <VisualEditableText
                  pageKey="platform_landing"
                  path={p('comparisonHeading')}
                  label="Comparison Heading"
                  value={ov.comparisonHeading || 'Why generic booking tools fall short in bike rentals'}
                  as="h2"
                  className="text-2xl sm:text-3xl font-bold text-stone-900"
                />
                <VisualEditableText
                  pageKey="platform_landing"
                  path={p('comparisonDescription')}
                  label="Comparison Subtitle"
                  value={
                    ov.comparisonDescription ||
                    'Most reservation platforms were created for salons or tour guides. When applied to physical bicycle fleets, critical gaps quickly appear.'
                  }
                  isMultiline
                  as="p"
                  className="text-sm text-stone-600"
                />
              </div>

              <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-stone-200 text-sm">
                    <thead className="bg-stone-50 text-xs font-bold text-stone-500 uppercase tracking-wider font-mono">
                      <tr>
                        <th className="px-6 py-4 text-left">Operational Requirement</th>
                        <th className="px-6 py-4 text-left text-rose-800">Spreadsheets &amp; Generic Tools</th>
                        <th className="px-6 py-4 text-left text-emerald-900 bg-emerald-50/60">Cycleflow Platform</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-stone-700">
                      {DEFAULT_MANAGEMENT_ROWS.map((row, idx) => {
                        const rowOv = ov.rows?.[idx];
                        return (
                          <tr key={idx}>
                            <td className="px-6 py-4 font-semibold">
                              <VisualEditableText
                                pageKey="platform_landing"
                                path={p(`rows.${idx}.req`)}
                                label={`Requirement ${idx + 1}`}
                                value={rowOv?.req || row.req}
                              />
                            </td>
                            <td className="px-6 py-4 text-stone-500">
                              <div className="flex items-center gap-2 text-rose-700">
                                <XCircle className="w-4 h-4 shrink-0" />
                                <VisualEditableText
                                  pageKey="platform_landing"
                                  path={p(`rows.${idx}.legacy`)}
                                  label={`Legacy ${idx + 1}`}
                                  value={rowOv?.legacy || row.legacy}
                                />
                              </div>
                            </td>
                            <td className="px-6 py-4 bg-emerald-50/30">
                              <div className="flex items-center gap-2 text-emerald-900 font-medium">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <VisualEditableText
                                  pageKey="platform_landing"
                                  path={p(`rows.${idx}.cycleflow`)}
                                  label={`Cycleflow ${idx + 1}`}
                                  value={rowOv?.cycleflow || row.cycleflow}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </VisualEditableSection>
        );

      case 'pillars':
        return (
          <VisualEditableSection
            key="pillars"
            pageKey="platform_landing"
            visiblePath={p('sectionConfigs.pillars.visible')}
            label="Four Pillars Breakdown"
            isVisible={ov.sectionConfigs?.pillars?.visible !== false}
            className="py-16 sm:py-24 bg-white border-t border-[#E2E5E2]"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
              <div className="text-center max-w-2xl mx-auto space-y-2">
                <VisualEditableText
                  pageKey="platform_landing"
                  path={p('pillarsHeading')}
                  label="Pillars Heading"
                  value={ov.pillarsHeading || 'Four Pillars of the Cycleflow Rental Platform'}
                  as="h2"
                  className="text-2xl sm:text-3xl font-bold text-stone-900"
                />
                <VisualEditableText
                  pageKey="platform_landing"
                  path={p('pillarsDescription')}
                  label="Pillars Subtitle"
                  value={
                    ov.pillarsDescription ||
                    'Engineered to handle your rental shop from the first morning reservation to the evening shift closeout.'
                  }
                  isMultiline
                  as="p"
                  className="text-sm text-stone-600"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {DEFAULT_MANAGEMENT_PILLARS.map((pillar, idx) => {
                  const IconComp = pillar.icon;
                  const pOv = ov.pillars?.[idx];
                  return (
                    <div key={idx} className="p-7 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                      <div className={`w-10 h-10 rounded-xl ${pillar.tone} flex items-center justify-center`}>
                        <IconComp className="w-5 h-5" />
                      </div>
                      <VisualEditableText
                        pageKey="platform_landing"
                        path={p(`pillars.${idx}.title`)}
                        label={`Pillar ${idx + 1} Title`}
                        value={pOv?.title || pillar.title}
                        as="h3"
                        className="text-lg font-bold text-stone-900"
                      />
                      <VisualEditableText
                        pageKey="platform_landing"
                        path={p(`pillars.${idx}.desc`)}
                        label={`Pillar ${idx + 1} Description`}
                        value={pOv?.desc || pillar.desc}
                        isMultiline
                        as="p"
                        className="text-sm text-stone-600 leading-relaxed"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </VisualEditableSection>
        );

      case 'cta':
        return (
          <VisualEditableSection
            key="cta"
            pageKey="platform_landing"
            visiblePath={p('sectionConfigs.cta.visible')}
            label="Management CTA"
            isVisible={ov.sectionConfigs?.cta?.visible !== false}
            className="py-16 bg-emerald-950 text-white"
          >
            <div className="max-w-4xl mx-auto px-4 text-center space-y-6">
              <VisualEditableText
                pageKey="platform_landing"
                path={p('ctaHeading')}
                label="CTA Headline"
                value={ov.ctaHeading || 'Ready to upgrade your rental operations?'}
                as="h2"
                className="text-3xl font-extrabold"
              />
              <VisualEditableText
                pageKey="platform_landing"
                path={p('ctaDescription')}
                label="CTA Description"
                value={
                  ov.ctaDescription ||
                  'Deploy Cycleflow for your rental fleet in under 15 minutes. Try all features free for 14 days without a credit card.'
                }
                isMultiline
                as="p"
                className="text-emerald-200 text-sm sm:text-base max-w-xl mx-auto"
              />
              <div className="pt-2">
                <VisualEditableButton
                  pageKey="platform_landing"
                  textPath={p('ctaButtonText')}
                  urlPath={p('ctaButtonLink')}
                  label="CTA Button"
                  buttonText={ov.ctaButtonText || 'Get Started Now'}
                  buttonUrl={ov.ctaButtonLink || '/signup'}
                >
                  <Link
                    href={ov.ctaButtonLink || '/signup'}
                    className="inline-flex items-center gap-2 px-8 py-3.5 bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold rounded-xl text-sm shadow-md transition-colors"
                  >
                    <span>{ov.ctaButtonText || 'Get Started Now'}</span>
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
          <CustomPromoSectionBlock key={block.id || idx} pageKey="platform_landing" item={block} index={idx} />
        ))}
      </main>
      <PublicFooter />
    </div>
  );
}

function FleetSolutionInner() {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('platform_landing');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('platform_landing');
  }, [setActivePageKey]);

  const ov = ((content as any).solutions?.fleet || {}) as Record<string, any>;
  const p = (sub: string) => `solutions.fleet.${sub}`;

  const rotationPoints = [
    {
      strong: 'Automated Rotation Recommendations:',
      body: 'Cycleflow prompts dispatchers to choose available units with the fewest total rental hours.',
    },
    {
      strong: 'Hour & Kilometer Tracking:',
      body: 'Real-time duration logging per individual serial number and frame ID.',
    },
    {
      strong: 'Higher Resale Value:',
      body: 'Balanced utilization ensures your fleet depreciates evenly, preserving maximum asset value when cycling in new inventory.',
    },
  ];

  const workshopCards = [
    {
      icon: ClipboardList,
      tone: 'bg-emerald-100 text-emerald-800',
      title: 'Return Checklists',
      desc: 'Counter staff quickly inspect bikes on return: tires, brakes, derailleurs, and frame condition. Flag issues for the workshop in one click.',
    },
    {
      icon: Wrench,
      tone: 'bg-blue-100 text-blue-800',
      title: 'Maintenance Work Tickets',
      desc: 'Assign work orders to in-house mechanics. Record labor notes, turnaround times, and completed checklists before returning bikes to AVAILABLE status.',
    },
    {
      icon: Layers,
      tone: 'bg-amber-100 text-amber-800',
      title: 'Spare Parts Depletion',
      desc: 'Track inner tubes, brake pads, chains, and cables. Automatically decrement workshop inventory when parts are used on repair tickets.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <PublicNavbar />
      <main className="flex-1">
        <VisualEditableSection
          pageKey="platform_landing"
          visiblePath={p('sectionConfigs.hero.visible')}
          label="Fleet Solution Hero"
          isVisible={ov.sectionConfigs?.hero?.visible !== false}
          className="pt-12 pb-16 sm:pt-20 sm:pb-24 border-b border-[#E2E5E2] bg-white"
        >
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-900 text-xs font-mono font-semibold">
              <Wrench className="w-3.5 h-3.5" />
              <VisualEditableText
                pageKey="platform_landing"
                path={p('heroBadge')}
                label="Hero Badge"
                value={ov.heroBadge || 'Fleet Lifecycle & Workshop Management'}
              />
            </div>
            <VisualEditableText
              pageKey="platform_landing"
              path={p('heroHeadline')}
              label="Hero Headline"
              value={ov.heroHeadline || 'Intelligent Bike Fleet Management for commercial rental operators'}
              as="h1"
              className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-stone-900 leading-[1.15]"
            />
            <VisualEditableText
              pageKey="platform_landing"
              path={p('heroDescription')}
              label="Hero Description"
              value={
                ov.heroDescription ||
                'Your bicycle fleet is your most valuable capital investment. Cycleflow monitors operating hours, balances rental wear across all units, and schedules preventive maintenance before breakdowns happen on the road.'
              }
              isMultiline
              as="p"
              className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed"
            />
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              <VisualEditableButton
                pageKey="platform_landing"
                textPath={p('primaryCtaText')}
                urlPath={p('primaryCtaLink')}
                label="Primary CTA"
                buttonText={ov.primaryCtaText || 'Manage Your Fleet Free'}
                buttonUrl={ov.primaryCtaLink || '/signup'}
              >
                <Link
                  href={ov.primaryCtaLink || '/signup'}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-sm font-bold shadow-md transition-colors"
                >
                  <span>{ov.primaryCtaText || 'Manage Your Fleet Free'}</span>
                  <ArrowRight className="w-4 h-4 text-emerald-200" />
                </Link>
              </VisualEditableButton>
              <VisualEditableButton
                pageKey="platform_landing"
                textPath={p('secondaryCtaText')}
                urlPath={p('secondaryCtaLink')}
                label="Secondary CTA"
                buttonText={ov.secondaryCtaText || 'View All Features'}
                buttonUrl={ov.secondaryCtaLink || '/features'}
              >
                <Link
                  href={ov.secondaryCtaLink || '/features'}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-800 rounded-xl text-sm font-semibold transition-colors"
                >
                  <span>{ov.secondaryCtaText || 'View All Features'}</span>
                </Link>
              </VisualEditableButton>
            </div>
          </div>
        </VisualEditableSection>

        <VisualEditableSection
          pageKey="platform_landing"
          visiblePath={p('sectionConfigs.wear.visible')}
          label="Wear Balancing Section"
          isVisible={ov.sectionConfigs?.wear?.visible !== false}
          className="py-16 sm:py-24"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <div className="space-y-4">
                <VisualEditableText
                  pageKey="platform_landing"
                  path={p('wearEyebrow')}
                  label="Wear Eyebrow"
                  value={ov.wearEyebrow || 'The Uneven Depreciation Trap'}
                  as="span"
                  className="text-xs font-mono font-bold uppercase text-emerald-800 tracking-wider block"
                />
                <VisualEditableText
                  pageKey="platform_landing"
                  path={p('wearHeading')}
                  label="Wear Heading"
                  value={ov.wearHeading || 'Stop overusing your front-row bikes while others sit in the corner'}
                  as="h2"
                  className="text-2xl sm:text-3xl font-extrabold text-stone-900"
                />
                <VisualEditableText
                  pageKey="platform_landing"
                  path={p('wearDescription')}
                  label="Wear Description"
                  value={
                    ov.wearDescription ||
                    'In almost every rental shop, staff naturally grab the nearest bike by the door. Over six months, a small handful of bikes log hundreds of punishing hours, developing loose headsets, worn chains, and bald tires, while identical bikes in the back rack sit untouched.'
                  }
                  isMultiline
                  as="p"
                  className="text-sm text-stone-600 leading-relaxed"
                />
                <div className="space-y-3 pt-2">
                  {rotationPoints.map((pt, idx) => (
                    <div key={idx} className="flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                      <p className="text-xs sm:text-sm text-stone-700">
                        <strong>
                          <VisualEditableText
                            pageKey="platform_landing"
                            path={p(`rotationPoints.${idx}.strong`)}
                            label={`Rotation Point ${idx + 1} Title`}
                            value={ov.rotationPoints?.[idx]?.strong || pt.strong}
                          />
                        </strong>{' '}
                        <VisualEditableText
                          pageKey="platform_landing"
                          path={p(`rotationPoints.${idx}.body`)}
                          label={`Rotation Point ${idx + 1} Body`}
                          value={ov.rotationPoints?.[idx]?.body || pt.body}
                        />
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-stone-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl border border-stone-800 space-y-6">
                <div className="flex justify-between items-center border-b border-stone-800 pb-3">
                  <span className="text-xs font-mono text-emerald-400 font-bold uppercase">
                    Fleet Wear Audit
                  </span>
                  <span className="text-xs font-mono text-stone-400">Status: Optimized</span>
                </div>
                <div className="space-y-4 text-xs">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="font-mono text-stone-300">TRK-01 (Trek Marlin)</span>
                      <span className="font-mono text-stone-400">48h (Balanced)</span>
                    </div>
                    <div className="w-full bg-stone-800 rounded-full h-2">
                      <div className="bg-emerald-500 h-2 rounded-full w-[48%]" />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="font-mono text-stone-300">TRK-02 (Trek Marlin)</span>
                      <span className="font-mono text-stone-400">46h (Balanced)</span>
                    </div>
                    <div className="w-full bg-stone-800 rounded-full h-2">
                      <div className="bg-emerald-500 h-2 rounded-full w-[46%]" />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="font-mono text-stone-300">SCT-01 (Scott Aspect)</span>
                      <span className="font-mono text-stone-400">52h (Service Due)</span>
                    </div>
                    <div className="w-full bg-stone-800 rounded-full h-2">
                      <div className="bg-amber-500 h-2 rounded-full w-[52%]" />
                    </div>
                  </div>
                </div>
                <div className="bg-emerald-950/70 border border-emerald-800/80 rounded-xl p-3 text-xs text-emerald-200">
                  <strong>Next Rotation Suggestion:</strong> Dispatch <code className="text-white font-bold">TRK-02</code> first to maintain perfect wear distribution across the fleet.
                </div>
              </div>
            </div>
          </div>
        </VisualEditableSection>

        <VisualEditableSection
          pageKey="platform_landing"
          visiblePath={p('sectionConfigs.workshop.visible')}
          label="Workshop Cards Section"
          isVisible={ov.sectionConfigs?.workshop?.visible !== false}
          className="py-16 sm:py-24 bg-white border-t border-[#E2E5E2]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <VisualEditableText
                pageKey="platform_landing"
                path={p('workshopHeading')}
                label="Workshop Heading"
                value={ov.workshopHeading || 'End-to-End Workshop Work Orders & Checklists'}
                as="h2"
                className="text-2xl sm:text-3xl font-bold text-stone-900"
              />
              <VisualEditableText
                pageKey="platform_landing"
                path={p('workshopDescription')}
                label="Workshop Subtitle"
                value={
                  ov.workshopDescription ||
                  'Give your mechanics and counter staff a streamlined maintenance process that tracks every repair and spare part.'
                }
                isMultiline
                as="p"
                className="text-sm text-stone-600"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {workshopCards.map((card, idx) => {
                const IconComp = card.icon;
                const cOv = ov.workshopCards?.[idx];
                return (
                  <div key={idx} className="p-7 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                    <div className={`w-10 h-10 rounded-xl ${card.tone} flex items-center justify-center`}>
                      <IconComp className="w-5 h-5" />
                    </div>
                    <VisualEditableText
                      pageKey="platform_landing"
                      path={p(`workshopCards.${idx}.title`)}
                      label={`Workshop Card ${idx + 1} Title`}
                      value={cOv?.title || card.title}
                      as="h3"
                      className="text-base font-bold text-stone-900"
                    />
                    <VisualEditableText
                      pageKey="platform_landing"
                      path={p(`workshopCards.${idx}.desc`)}
                      label={`Workshop Card ${idx + 1} Description`}
                      value={cOv?.desc || card.desc}
                      isMultiline
                      as="p"
                      className="text-xs text-stone-600 leading-relaxed"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </VisualEditableSection>

        <VisualEditableSection
          pageKey="platform_landing"
          visiblePath={p('sectionConfigs.cta.visible')}
          label="Fleet Solution CTA"
          isVisible={ov.sectionConfigs?.cta?.visible !== false}
          className="py-16 bg-stone-900 text-white"
        >
          <div className="max-w-4xl mx-auto px-4 text-center space-y-6">
            <VisualEditableText
              pageKey="platform_landing"
              path={p('ctaHeading')}
              label="CTA Headline"
              value={ov.ctaHeading || 'Ready to take control of your fleet?'}
              as="h2"
              className="text-3xl font-extrabold"
            />
            <VisualEditableText
              pageKey="platform_landing"
              path={p('ctaDescription')}
              label="CTA Description"
              value={
                ov.ctaDescription ||
                'Join rental shops that extend bike lifespans and cut mechanical downtime with Cycleflow.'
              }
              isMultiline
              as="p"
              className="text-stone-300 text-sm sm:text-base max-w-xl mx-auto"
            />
            <div className="pt-2">
              <VisualEditableButton
                pageKey="platform_landing"
                textPath={p('ctaButtonText')}
                urlPath={p('ctaButtonLink')}
                label="CTA Button"
                buttonText={ov.ctaButtonText || 'Start Free 14-Day Trial'}
                buttonUrl={ov.ctaButtonLink || '/signup'}
              >
                <Link
                  href={ov.ctaButtonLink || '/signup'}
                  className="inline-flex items-center gap-2 px-8 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-sm shadow-md transition-colors"
                >
                  <span>{ov.ctaButtonText || 'Start Free 14-Day Trial'}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </VisualEditableButton>
            </div>
          </div>
        </VisualEditableSection>
      </main>
      <PublicFooter />
    </div>
  );
}

function BookingSolutionInner() {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('platform_landing');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('platform_landing');
  }, [setActivePageKey]);

  const ov = ((content as any).solutions?.booking || {}) as Record<string, any>;
  const p = (sub: string) => `solutions.booking.${sub}`;

  const steps = [
    {
      num: '1',
      tone: 'bg-emerald-100 text-emerald-800',
      title: 'Atomic Hold Locks',
      desc: 'As soon as an online visitor selects an available bike and enters their details, Cycleflow places an atomic temporary hold lock on that asset for 10 minutes. It disappears immediately from counter availability.',
    },
    {
      num: '2',
      tone: 'bg-blue-100 text-blue-800',
      title: 'Automated Turnaround Buffers',
      desc: 'Bikes need cleaning, tire pressure checks, and saddle adjustments between riders. Cycleflow automatically inserts a configurable 15 or 30-minute buffer after every completed trip before the bike can be re-booked.',
    },
    {
      num: '3',
      tone: 'bg-amber-100 text-amber-800',
      title: 'Real-Time Counter Sync',
      desc: 'If counter staff rent a bike to a spontaneous walk-in, the system’s real-time engine updates the web portal within milliseconds. No manual refreshing or calendar blocking required.',
    },
  ];

  const portalFeatures = [
    {
      icon: Smartphone,
      title: 'Mobile-Optimized Booking Flow',
      desc: 'Over 75% of bike rentals are booked on mobile devices. Cycleflow’s customer portal loads in under 1 second, allows riders to filter by frame height (Small, Medium, Large) and rental duration, and confirms bookings with zero hassle.',
    },
    {
      icon: Users,
      title: 'Phone Number & Registration Link',
      desc: 'Riders can log in with Google or look up past bookings simply by entering their phone number. Past rental records, loyalty points, and verified contact details appear automatically without repetitive forms.',
    },
    {
      icon: Lock,
      title: 'Digital Liability Waivers',
      desc: 'Customers sign terms, safety guidelines, and damage agreements digitally before reaching your counter, eliminating paper clipboards and accelerating peak morning turnover.',
    },
    {
      icon: Clock,
      title: 'Live Trip Timers & Extension Requests',
      desc: 'During an active ride, customers can view their elapsed duration and estimated fare directly on their phone, encouraging on-time returns and transparent billing.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <PublicNavbar />
      <main className="flex-1">
        <VisualEditableSection
          pageKey="platform_landing"
          visiblePath={p('sectionConfigs.hero.visible')}
          label="Booking Solution Hero"
          isVisible={ov.sectionConfigs?.hero?.visible !== false}
          className="pt-12 pb-16 sm:pt-20 sm:pb-24 border-b border-[#E2E5E2] bg-white"
        >
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
              <CalendarCheck className="w-3.5 h-3.5" />
              <VisualEditableText
                pageKey="platform_landing"
                path={p('heroBadge')}
                label="Hero Badge"
                value={ov.heroBadge || 'Conflict-Free Booking Engine'}
              />
            </div>
            <VisualEditableText
              pageKey="platform_landing"
              path={p('heroHeadline')}
              label="Hero Headline"
              value={ov.heroHeadline || 'Bike Rental Booking Software with zero scheduling conflicts'}
              as="h1"
              className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-stone-900 leading-[1.15]"
            />
            <VisualEditableText
              pageKey="platform_landing"
              path={p('heroDescription')}
              label="Hero Description"
              value={
                ov.heroDescription ||
                'Give your riders a fast, responsive online reservation experience while protecting your counter staff from accidental double-bookings with atomic asset locks and automated turnaround buffers.'
              }
              isMultiline
              as="p"
              className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed"
            />
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              <VisualEditableButton
                pageKey="platform_landing"
                textPath={p('primaryCtaText')}
                urlPath={p('primaryCtaLink')}
                label="Primary CTA"
                buttonText={ov.primaryCtaText || 'Try Booking Engine Free'}
                buttonUrl={ov.primaryCtaLink || '/signup'}
              >
                <Link
                  href={ov.primaryCtaLink || '/signup'}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-sm font-bold shadow-md transition-colors"
                >
                  <span>{ov.primaryCtaText || 'Try Booking Engine Free'}</span>
                  <ArrowRight className="w-4 h-4 text-emerald-200" />
                </Link>
              </VisualEditableButton>
              <VisualEditableButton
                pageKey="platform_landing"
                textPath={p('secondaryCtaText')}
                urlPath={p('secondaryCtaLink')}
                label="Secondary CTA"
                buttonText={ov.secondaryCtaText || 'View Pricing'}
                buttonUrl={ov.secondaryCtaLink || '/pricing'}
              >
                <Link
                  href={ov.secondaryCtaLink || '/pricing'}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-800 rounded-xl text-sm font-semibold transition-colors"
                >
                  <span>{ov.secondaryCtaText || 'View Pricing'}</span>
                </Link>
              </VisualEditableButton>
            </div>
          </div>
        </VisualEditableSection>

        <VisualEditableSection
          pageKey="platform_landing"
          visiblePath={p('sectionConfigs.engine.visible')}
          label="Anti-Conflict Engine Section"
          isVisible={ov.sectionConfigs?.engine?.visible !== false}
          className="py-16 sm:py-24"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
            <div className="text-center max-w-3xl mx-auto space-y-3">
              <VisualEditableText
                pageKey="platform_landing"
                path={p('engineHeading')}
                label="Engine Heading"
                value={ov.engineHeading || 'How Cycleflow eliminates booking collisions permanently'}
                as="h2"
                className="text-2xl sm:text-3xl font-extrabold text-stone-900"
              />
              <VisualEditableText
                pageKey="platform_landing"
                path={p('engineDescription')}
                label="Engine Subtitle"
                value={
                  ov.engineDescription ||
                  'When two customers try to book the same bicycle at the exact same moment — one online, one at your counter — standard calendar plugins fail. Here is how Cycleflow guarantees zero conflicts:'
                }
                isMultiline
                as="p"
                className="text-sm text-stone-600"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {steps.map((step, idx) => (
                <div key={idx} className="bg-white p-7 rounded-2xl border border-stone-200 shadow-xs space-y-3">
                  <div className={`w-10 h-10 rounded-xl ${step.tone} flex items-center justify-center font-bold text-sm`}>
                    {step.num}
                  </div>
                  <VisualEditableText
                    pageKey="platform_landing"
                    path={p(`steps.${idx}.title`)}
                    label={`Step ${idx + 1} Title`}
                    value={ov.steps?.[idx]?.title || step.title}
                    as="h3"
                    className="text-base font-bold text-stone-900"
                  />
                  <VisualEditableText
                    pageKey="platform_landing"
                    path={p(`steps.${idx}.desc`)}
                    label={`Step ${idx + 1} Description`}
                    value={ov.steps?.[idx]?.desc || step.desc}
                    isMultiline
                    as="p"
                    className="text-xs text-stone-600 leading-relaxed"
                  />
                </div>
              ))}
            </div>
          </div>
        </VisualEditableSection>

        <VisualEditableSection
          pageKey="platform_landing"
          visiblePath={p('sectionConfigs.portal.visible')}
          label="Customer Portal Features"
          isVisible={ov.sectionConfigs?.portal?.visible !== false}
          className="py-16 sm:py-24 bg-white border-t border-[#E2E5E2]"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <VisualEditableText
                pageKey="platform_landing"
                path={p('portalHeading')}
                label="Portal Heading"
                value={ov.portalHeading || 'A frictionless booking experience for your riders'}
                as="h2"
                className="text-2xl sm:text-3xl font-bold text-stone-900"
              />
              <VisualEditableText
                pageKey="platform_landing"
                path={p('portalDescription')}
                label="Portal Subtitle"
                value={
                  ov.portalDescription ||
                  'Delight tourists and local riders with a lightning-fast reservation portal accessible from any smartphone.'
                }
                isMultiline
                as="p"
                className="text-sm text-stone-600"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {portalFeatures.map((pf, idx) => {
                const IconComp = pf.icon;
                return (
                  <div key={idx} className="p-6 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                    <div className="flex items-center gap-2.5 font-bold text-stone-900 text-base">
                      <IconComp className="w-5 h-5 text-emerald-700" />
                      <VisualEditableText
                        pageKey="platform_landing"
                        path={p(`portalFeatures.${idx}.title`)}
                        label={`Portal Feature ${idx + 1} Title`}
                        value={ov.portalFeatures?.[idx]?.title || pf.title}
                      />
                    </div>
                    <VisualEditableText
                      pageKey="platform_landing"
                      path={p(`portalFeatures.${idx}.desc`)}
                      label={`Portal Feature ${idx + 1} Description`}
                      value={ov.portalFeatures?.[idx]?.desc || pf.desc}
                      isMultiline
                      as="p"
                      className="text-xs sm:text-sm text-stone-600 leading-relaxed"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </VisualEditableSection>

        <VisualEditableSection
          pageKey="platform_landing"
          visiblePath={p('sectionConfigs.cta.visible')}
          label="Booking Solution CTA"
          isVisible={ov.sectionConfigs?.cta?.visible !== false}
          className="py-16 bg-emerald-900 text-white"
        >
          <div className="max-w-4xl mx-auto px-4 text-center space-y-6">
            <VisualEditableText
              pageKey="platform_landing"
              path={p('ctaHeading')}
              label="CTA Headline"
              value={ov.ctaHeading || 'Ready to accept online reservations without stress?'}
              as="h2"
              className="text-3xl font-extrabold"
            />
            <VisualEditableText
              pageKey="platform_landing"
              path={p('ctaDescription')}
              label="CTA Description"
              value={
                ov.ctaDescription ||
                'Start accepting conflict-free bike bookings with Cycleflow today. Full access free for 14 days.'
              }
              isMultiline
              as="p"
              className="text-emerald-100 text-sm sm:text-base max-w-xl mx-auto"
            />
            <div className="pt-2">
              <VisualEditableButton
                pageKey="platform_landing"
                textPath={p('ctaButtonText')}
                urlPath={p('ctaButtonLink')}
                label="CTA Button"
                buttonText={ov.ctaButtonText || 'Start Free Trial'}
                buttonUrl={ov.ctaButtonLink || '/signup'}
              >
                <Link
                  href={ov.ctaButtonLink || '/signup'}
                  className="inline-flex items-center gap-2 px-8 py-3.5 bg-white text-emerald-950 font-bold rounded-xl text-sm shadow-md hover:bg-stone-100 transition-colors"
                >
                  <span>{ov.ctaButtonText || 'Start Free Trial'}</span>
                  <ArrowRight className="w-4 h-4 text-emerald-800" />
                </Link>
              </VisualEditableButton>
            </div>
          </div>
        </VisualEditableSection>
      </main>
      <PublicFooter />
    </div>
  );
}

export function PlatformSolutionsView({ slug }: { slug: SolutionPageSlug }) {
  return (
    <PlatformCmsShell pageKey="platform_landing">
      {slug === 'management' && <ManagementSolutionInner />}
      {slug === 'fleet' && <FleetSolutionInner />}
      {slug === 'booking' && <BookingSolutionInner />}
    </PlatformCmsShell>
  );
}
