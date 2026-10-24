import type { Metadata } from 'next';
import Link from 'next/link';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import JsonLd from '@/components/seo/JsonLd';
import { getBreadcrumbSchema, getCanonicalUrl, getFaqPageSchema } from '@/lib/seo';
import { Check, ArrowRight, HelpCircle, ShieldCheck, Sparkles } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Pricing Plans — Transparent Software for Bike Rentals',
  description:
    'Simple, predictable subscription pricing for bike rental businesses. 0% booking fees, unlimited reservations, and 14-day free trial on all plans.',
  alternates: {
    canonical: getCanonicalUrl('/pricing'),
  },
  openGraph: {
    title: 'Cycleflow Pricing — 0% Commission Bike Rental Software',
    description:
      'Predictable pricing for bike rental shops. No booking commission cuts. Includes counter POS, online reservations, and fleet maintenance.',
    url: getCanonicalUrl('/pricing'),
  },
};

export default function PricingPage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Pricing', url: '/pricing' },
  ]);

  const tiers = [
    {
      name: 'Starter',
      price: '$29',
      period: '/month',
      description: 'Ideal for boutique rental shops, beach stands, and independent operators.',
      badge: null,
      features: [
        'Up to 15 active bicycles',
        'Online reservation portal',
        'Walk-in counter POS dispatch & returns',
        'Automated minute-by-minute rate tiers',
        'Customer phone & registration lookup',
        'Standard email support',
      ],
      ctaText: 'Start Free 14-Day Trial',
      ctaHref: '/signup',
      highlighted: false,
    },
    {
      name: 'Professional',
      price: '$79',
      period: '/month',
      description: 'Engineered for busy rental stations, multi-staff shops, and campus mobility fleets.',
      badge: 'Most Popular',
      features: [
        'Up to 60 active bicycles',
        'Anti-conflict atomic reservation locks',
        'Wear-balancing rotation engine',
        'Workshop maintenance tickets & checklists',
        'Spare parts & refreshment inventory POS',
        'Daily cashier shift closeout & drawer audit',
        'Role-based staff permissions (RBAC)',
        'Priority support',
      ],
      ctaText: 'Start Free 14-Day Trial',
      ctaHref: '/signup',
      highlighted: true,
    },
    {
      name: 'Fleet & Multi-Station',
      price: '$179',
      period: '/month',
      description: 'For large commercial fleets, municipal networks, and multi-location operators.',
      badge: 'High Capacity',
      features: [
        'Unlimited active bicycles',
        'Multi-station branch inventory transfers',
        'Custom safety guideline waivers',
        'Advanced financial reporting & exports',
        'Financial privacy cashier masking mode',
        'Custom domain setup support',
        'Dedicated onboarding specialist',
        '99.9% uptime SLA',
      ],
      ctaText: 'Contact Fleet Sales',
      ctaHref: '/contact',
      highlighted: false,
    },
  ];

  const faqs = [
    {
      q: 'Does Cycleflow charge a percentage commission on my rentals?',
      a: 'Never. Unlike travel booking marketplaces that take 15% to 25% of your rental gross, Cycleflow is 100% flat subscription software. You keep every single dollar or shilling your fleet earns.',
    },
    {
      q: 'Can I change my plan during seasonal high or low periods?',
      a: 'Yes. You can upgrade or downgrade your subscription at any time directly from your organization settings. Your billing automatically prorates without penalties.',
    },
    {
      q: 'What specialized hardware do I need to purchase?',
      a: 'None! Cycleflow is cloud-native and responsive. You can run counter checkouts on an iPad, Android tablet, laptop, or smartphone using any standard web browser.',
    },
    {
      q: 'How does the 14-day free trial work?',
      a: 'You get full access to all features for 14 days without entering a credit card. You can register your fleet, test online bookings, and train your staff before deciding on a plan.',
    },
    {
      q: 'Can I import my existing bikes and customer database?',
      a: 'Yes. Our team can help you batch import your fleet serial numbers, frame specifications, and customer phone records seamlessly.',
    },
  ];

  const faqSchema = getFaqPageSchema(
    faqs.map((f) => ({ question: f.q, answer: f.a }))
  );

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <JsonLd data={[breadcrumbs, faqSchema]} />
      <PublicNavbar />

      <main className="flex-1">
        {/* Pricing Header */}
        <section className="pt-12 pb-14 sm:pt-16 sm:pb-20 border-b border-[#E2E5E2] bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
              <Sparkles className="w-3.5 h-3.5" /> 0% Booking Fees • Flat Transparent Pricing
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900">
              Predictable pricing that scales with your fleet
            </h1>
            <p className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed">
              No hidden cut of your rental turnover. Choose the plan matching your active bicycle count and upgrade as your fleet expands.
            </p>
          </div>
        </section>

        {/* Pricing Cards Grid */}
        <section className="py-16 sm:py-24">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-stretch">
              {tiers.map((tier, idx) => (
                <div
                  key={idx}
                  className={`rounded-3xl p-8 flex flex-col justify-between border transition-all ${
                    tier.highlighted
                      ? 'bg-stone-900 text-white border-stone-800 shadow-xl relative scale-100 lg:-translate-y-2'
                      : 'bg-white text-stone-900 border-stone-200 shadow-xs hover:border-emerald-600/40'
                  }`}
                >
                  {tier.badge && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-3.5 py-1 rounded-full bg-emerald-500 text-stone-950 font-bold text-xs uppercase tracking-wider shadow-sm">
                      {tier.badge}
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between items-baseline mb-2">
                      <h3 className="text-xl font-bold">{tier.name}</h3>
                    </div>
                    <p
                      className={`text-xs mb-6 leading-relaxed ${
                        tier.highlighted ? 'text-stone-400' : 'text-stone-500'
                      }`}
                    >
                      {tier.description}
                    </p>

                    <div className="flex items-baseline gap-1 mb-8">
                      <span className="text-4xl sm:text-5xl font-extrabold font-mono tracking-tight">
                        {tier.price}
                      </span>
                      <span
                        className={`text-sm ${
                          tier.highlighted ? 'text-stone-400' : 'text-stone-500'
                        }`}
                      >
                        {tier.period}
                      </span>
                    </div>

                    <ul className="space-y-3.5 text-sm mb-8">
                      {tier.features.map((f, fi) => (
                        <li key={fi} className="flex items-start gap-2.5">
                          <Check
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              tier.highlighted ? 'text-emerald-400' : 'text-emerald-700'
                            }`}
                          />
                          <span
                            className={tier.highlighted ? 'text-stone-300' : 'text-stone-700'}
                          >
                            {f}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <Link
                      href={tier.ctaHref}
                      className={`w-full py-3.5 px-4 rounded-xl font-bold text-sm text-center flex items-center justify-center gap-2 transition-all ${
                        tier.highlighted
                          ? 'bg-emerald-500 text-stone-950 hover:bg-emerald-400 shadow-md'
                          : 'bg-emerald-800 text-white hover:bg-emerald-900 shadow-xs'
                      }`}
                    >
                      <span>{tier.ctaText}</span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing FAQs */}
        <section className="py-16 sm:py-20 bg-white border-t border-[#E2E5E2]">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="text-center space-y-2">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-stone-900">
                Frequently Asked Questions
              </h2>
              <p className="text-sm text-stone-600">
                Everything you need to know about billing, onboarding, and subscriptions.
              </p>
            </div>

            <div className="space-y-6 divide-y divide-stone-100">
              {faqs.map((faq, idx) => (
                <div key={idx} className="pt-6 first:pt-0 space-y-2">
                  <h3 className="text-base font-bold text-stone-900 flex items-start gap-2.5">
                    <HelpCircle className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{faq.q}</span>
                  </h3>
                  <p className="text-sm text-stone-600 pl-7 leading-relaxed">{faq.a}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
