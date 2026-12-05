'use client';

import React, { useEffect, useState } from 'react';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import PlatformCmsShell from '@/components/cms/PlatformCmsShell';
import { useEgertonPageCms, useOptionalEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import {
  VisualEditableText,
  VisualEditableSection,
  CustomPromoSectionBlock,
} from '@/components/cms/VisualEditable';
import { Mail, MessageSquare, Send, CheckCircle2, HelpCircle } from 'lucide-react';
import { resolveSectionOrder } from '@/lib/cms/cmsUtils';

const DEFAULT_SECTION_ORDER = ['hero', 'channels_and_form'];

function PlatformContactInner() {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms('platform_contact');
  const setActivePageKey = cmsCtx?.setActivePageKey;

  useEffect(() => {
    setActivePageKey?.('platform_contact');
  }, [setActivePageKey]);

  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    businessName: '',
    fleetSize: '1-15 bikes',
    message: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Could not send message. Please try again.');
      }
      setSubmitted(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const orderedSections = resolveSectionOrder(DEFAULT_SECTION_ORDER, content.sectionOrder);
  const customSections = Array.isArray(content.customSections) ? content.customSections : [];
  const supportEmail = content.contactEmail || 'support@cycleflow.site';
  const salesEmail = content.contactPhone || 'sales@cycleflow.site';

  const renderSection = (sectionId: string) => {
    switch (sectionId) {
      case 'hero':
        return (
          <VisualEditableSection
            key="hero"
            pageKey="platform_contact"
            visiblePath="sectionConfigs.hero.visible"
            label="Contact Hero"
            isVisible={content.sectionConfigs?.hero?.visible !== false}
            sectionId="hero"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            className="pt-12 pb-14 sm:pt-16 sm:pb-16 border-b border-[#E2E5E2] bg-white"
          >
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
                <HelpCircle className="w-3.5 h-3.5" />
                <VisualEditableText
                  pageKey="platform_contact"
                  path="heroBadge"
                  label="Hero Badge"
                  value={content.heroBadge || 'Direct Support & Inquiries'}
                />
              </div>
              <VisualEditableText
                pageKey="platform_contact"
                path="heroHeadline"
                label="Hero Headline"
                value={content.heroHeadline || 'Get in touch with our team'}
                as="h1"
                className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900"
              />
              <VisualEditableText
                pageKey="platform_contact"
                path="heroDescription"
                label="Hero Description"
                value={
                  content.heroDescription ||
                  'Questions about multi-station deployments, enterprise plans, or importing your fleet? Send us a message directly.'
                }
                isMultiline
                as="p"
                className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed"
              />
            </div>
          </VisualEditableSection>
        );

      case 'channels_and_form':
        return (
          <VisualEditableSection
            key="channels_and_form"
            pageKey="platform_contact"
            visiblePath="sectionConfigs.channels_and_form.visible"
            label="Support Channels & Contact Form"
            isVisible={content.sectionConfigs?.channels_and_form?.visible !== false}
            sectionId="channels_and_form"
            sectionOrder={orderedSections}
            defaultSectionOrder={DEFAULT_SECTION_ORDER}
            className="py-16 sm:py-24"
          >
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
                <div className="lg:col-span-5 space-y-6">
                  <div className="bg-white p-7 rounded-2xl border border-stone-200 shadow-xs space-y-4">
                    <VisualEditableText
                      pageKey="platform_contact"
                      path="section1Heading"
                      label="Channels Card Title"
                      value={content.section1Heading || 'Direct Support Channels'}
                      as="h2"
                      className="text-lg font-bold text-stone-900"
                    />
                    <div className="space-y-4 text-sm text-stone-600">
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-lg bg-emerald-50 text-emerald-800 shrink-0">
                          <Mail className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="font-semibold text-stone-900">Customer & Technical Support</p>
                          <a
                            href={`mailto:${supportEmail}`}
                            className="text-emerald-800 hover:underline font-mono text-xs"
                          >
                            <VisualEditableText
                              pageKey="platform_contact"
                              path="contactEmail"
                              label="Support Email"
                              value={supportEmail}
                            />
                          </a>
                          <VisualEditableText
                            pageKey="platform_contact"
                            path="contactHours"
                            label="Support Response Time"
                            value={content.contactHours || 'Average reply time under 2 hours'}
                            as="p"
                            className="text-[11px] text-stone-500 mt-0.5"
                          />
                        </div>
                      </div>

                      <div className="flex items-start gap-3 pt-3 border-t border-stone-100">
                        <div className="p-2 rounded-lg bg-blue-50 text-blue-800 shrink-0">
                          <MessageSquare className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="font-semibold text-stone-900">Fleet Sales & Multi-Location Inquiries</p>
                          <a
                            href={`mailto:${salesEmail}`}
                            className="text-emerald-800 hover:underline font-mono text-xs"
                          >
                            <VisualEditableText
                              pageKey="platform_contact"
                              path="contactPhone"
                              label="Sales Email"
                              value={salesEmail}
                            />
                          </a>
                          <VisualEditableText
                            pageKey="platform_contact"
                            path="contactLocation"
                            label="Sales Description"
                            value={content.contactLocation || 'Custom quotation & hardware advice'}
                            as="p"
                            className="text-[11px] text-stone-500 mt-0.5"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="bg-emerald-900 text-white p-7 rounded-2xl space-y-3">
                    <VisualEditableText
                      pageKey="platform_contact"
                      path="calloutHeading"
                      label="Demo Box Title"
                      value={content.calloutHeading || 'Looking for a live demo?'}
                      as="h3"
                      className="text-base font-bold text-emerald-100"
                    />
                    <VisualEditableText
                      pageKey="platform_contact"
                      path="calloutDescription"
                      label="Demo Box Copy"
                      value={
                        content.calloutDescription ||
                        'Leave your organization name and estimated fleet size in the form. Our onboarding team can prepare a pre-configured sandbox tailored to your rental shop.'
                      }
                      isMultiline
                      as="p"
                      className="text-xs text-emerald-200 leading-relaxed"
                    />
                  </div>
                </div>

                <div className="lg:col-span-7">
                  <div className="bg-white p-8 sm:p-10 rounded-3xl border border-stone-200 shadow-sm">
                    {submitted ? (
                      <div className="py-12 text-center space-y-4">
                        <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto">
                          <CheckCircle2 className="w-8 h-8" />
                        </div>
                        <h3 className="text-2xl font-bold text-stone-900">Message Received!</h3>
                        <p className="text-sm text-stone-600 max-w-md mx-auto">
                          Thank you for reaching out. A Cycleflow rental specialist will review your details and reply to{' '}
                          <strong className="text-stone-900">{formData.email}</strong> shortly.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSubmitted(false);
                            setFormData({ name: '', email: '', businessName: '', fleetSize: '1-15 bikes', message: '' });
                          }}
                          className="mt-4 px-5 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                        >
                          Send another message
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleSubmit} className="space-y-5">
                        <h2 className="text-xl font-bold text-stone-900">Send us a message</h2>

                        {errorMsg && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                            {errorMsg}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-stone-700 mb-1">
                              Your Name *
                            </label>
                            <input
                              type="text"
                              required
                              value={formData.name}
                              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
                              placeholder="Alex Morgan"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-stone-700 mb-1">
                              Work Email *
                            </label>
                            <input
                              type="email"
                              required
                              value={formData.email}
                              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
                              placeholder="alex@rentals.com"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-stone-700 mb-1">
                              Rental Business / Organization Name
                            </label>
                            <input
                              type="text"
                              value={formData.businessName}
                              onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
                              placeholder="Coastal Trails Rentals"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-stone-700 mb-1">
                              Estimated Fleet Size
                            </label>
                            <select
                              value={formData.fleetSize}
                              onChange={(e) => setFormData({ ...formData, fleetSize: e.target.value })}
                              className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700 bg-white"
                            >
                              <option>1-15 bikes</option>
                              <option>16-50 bikes</option>
                              <option>51-150 bikes</option>
                              <option>150+ bikes (Multi-station network)</option>
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-stone-700 mb-1">
                            How can we help? *
                          </label>
                          <textarea
                            required
                            rows={4}
                            value={formData.message}
                            onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                            className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700/20 focus:border-emerald-700"
                            placeholder="Tell us about your current rental operations and any specific workflows you need to solve..."
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={submitting}
                          className="w-full py-3 px-6 bg-emerald-800 hover:bg-emerald-900 text-white font-bold rounded-xl text-sm shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          {submitting ? (
                            <span>Sending message...</span>
                          ) : (
                            <>
                              <span>{content.calloutButtonText || 'Send Message'}</span>
                              <Send className="w-4 h-4" />
                            </>
                          )}
                        </button>
                      </form>
                    )}
                  </div>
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
            pageKey="platform_contact"
            item={block}
            index={idx}
          />
        ))}
      </main>
      <PublicFooter />
    </div>
  );
}

export default function PlatformContactView() {
  return (
    <PlatformCmsShell pageKey="platform_contact">
      <PlatformContactInner />
    </PlatformCmsShell>
  );
}
