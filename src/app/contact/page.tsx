'use client';

import { useState } from 'react';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import JsonLd from '@/components/seo/JsonLd';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';
import { Mail, MessageSquare, Send, CheckCircle2, PhoneCall, Sparkles } from 'lucide-react';

export default function ContactPage() {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    businessName: '',
    fleetSize: '1-15 bikes',
    message: '',
  });

  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Contact', url: '/contact' },
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    // Simulate swift submission acknowledgement
    setTimeout(() => {
      setSubmitting(false);
      setSubmitted(true);
    }, 800);
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <JsonLd data={breadcrumbs} />
      <PublicNavbar />

      <main className="flex-1">
        {/* Header */}
        <section className="pt-12 pb-14 sm:pt-16 sm:pb-20 border-b border-[#E2E5E2] bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
              <Mail className="w-3.5 h-3.5" /> Direct Support & Inquiries
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900">
              Get in touch with the Cycleflow team
            </h1>
            <p className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed">
              Have questions about onboarding your fleet, custom hardware integrations, or enterprise multi-station deployments? We're here to help.
            </p>
          </div>
        </section>

        {/* Form and Contact Cards */}
        <section className="py-16 sm:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
              {/* Contact Info Column */}
              <div className="lg:col-span-5 space-y-6">
                <div className="bg-white p-7 rounded-2xl border border-stone-200 shadow-xs space-y-4">
                  <h2 className="text-lg font-bold text-stone-900">Direct Support Channels</h2>
                  <div className="space-y-4 text-sm text-stone-600">
                    <div className="flex items-start gap-3">
                      <div className="p-2 rounded-lg bg-emerald-50 text-emerald-800 shrink-0">
                        <Mail className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="font-semibold text-stone-900">Customer & Technical Support</p>
                        <a
                          href="mailto:support@cycleflow.site"
                          className="text-emerald-800 hover:underline font-mono text-xs"
                        >
                          support@cycleflow.site
                        </a>
                        <p className="text-[11px] text-stone-500 mt-0.5">Average reply time under 2 hours</p>
                      </div>
                    </div>

                    <div className="flex items-start gap-3 pt-3 border-t border-stone-100">
                      <div className="p-2 rounded-lg bg-blue-50 text-blue-800 shrink-0">
                        <MessageSquare className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="font-semibold text-stone-900">Fleet Sales & Multi-Location Inquiries</p>
                        <a
                          href="mailto:sales@cycleflow.site"
                          className="text-emerald-800 hover:underline font-mono text-xs"
                        >
                          sales@cycleflow.site
                        </a>
                        <p className="text-[11px] text-stone-500 mt-0.5">Custom quotation & hardware advice</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-emerald-900 text-white p-7 rounded-2xl space-y-3">
                  <h3 className="text-base font-bold text-emerald-100">Looking for a live demo?</h3>
                  <p className="text-xs text-emerald-200 leading-relaxed">
                    Leave your organization name and estimated fleet size in the form. Our onboarding team can prepare a pre-configured sandbox tailored to your rental shop.
                  </p>
                </div>
              </div>

              {/* Form Column */}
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
                            <span>Send Message</span>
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
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
