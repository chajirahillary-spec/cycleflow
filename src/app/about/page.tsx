import type { Metadata } from 'next';
import Link from 'next/link';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import JsonLd from '@/components/seo/JsonLd';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';
import { Bike, ShieldCheck, Heart, Sparkles, Target, Users, ArrowRight } from 'lucide-react';

export const metadata: Metadata = {
  title: 'About Cycleflow — Built for Modern Bike Rental Operators',
  description:
    'Learn about Cycleflow’s mission to equip bike rental shops, campus mobility hubs, and outdoor tourism outfitters with modern, conflict-free management software.',
  alternates: {
    canonical: getCanonicalUrl('/about'),
  },
  openGraph: {
    title: 'About Cycleflow — The Bike Rental Operating System',
    description:
      'We build purpose-driven software for bike rental operators. Discover our mission, architectural philosophy, and team commitment.',
    url: getCanonicalUrl('/about'),
  },
};

export default function AboutPage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'About', url: '/about' },
  ]);

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <JsonLd data={breadcrumbs} />
      <PublicNavbar />

      <main className="flex-1">
        {/* Hero */}
        <section className="pt-12 pb-16 sm:pt-16 sm:pb-24 border-b border-[#E2E5E2] bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
              <Target className="w-3.5 h-3.5" /> Our Purpose & Engineering Philosophy
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900 leading-tight">
              Software built by people who have actually worked at the rental counter
            </h1>
            <p className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed">
              We founded Cycleflow because generic scheduling tools and messy spreadsheets fail the moment a bike gets a flat tire 5 miles away or 30 walk-in tourists arrive all at once.
            </p>
          </div>
        </section>

        {/* Narrative & Values */}
        <section className="py-16 sm:py-24">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
            <div className="space-y-6">
              <h2 className="text-2xl font-bold text-stone-900">Why Bike Rentals Deserve Dedicated Software</h2>
              <div className="text-sm sm:text-base text-stone-700 space-y-4 leading-relaxed">
                <p>
                  Most rental software on the market was built for hotel rooms, conference halls, or hair salons and retrofitted for bikes. But bikes are fundamentally physical, mobile assets:
                </p>
                <ul className="list-disc pl-5 space-y-2 text-stone-600">
                  <li>They experience mechanical degradation with every kilometer ridden.</li>
                  <li>They come in distinct frame sizes (S, M, L, XL) and battery capacities.</li>
                  <li>Customers frequently return them late, request mid-ride swaps, or return with minor damage.</li>
                  <li>Counter staff need to process checkouts in seconds, not navigate a 12-step eCommerce cart.</li>
                </ul>
                <p>
                  Cycleflow was architected from the ground up around these realities. We treat every bicycle as a unique mechanical asset with tracked operating hours, maintenance logs, and atomic reservation states.
                </p>
              </div>
            </div>

            {/* Core Principles Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4">
              <div className="bg-white p-6 rounded-2xl border border-stone-200 shadow-xs space-y-2">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-800 mb-3">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-stone-900">Zero Allocation Conflicts</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Real-time atomic locking guarantees your counter POS and web reservations never cross wires.
                </p>
              </div>

              <div className="bg-white p-6 rounded-2xl border border-stone-200 shadow-xs space-y-2">
                <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center text-blue-800 mb-3">
                  <Bike className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-stone-900">Protect Fleet Value</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Proactive rotation recommendations balance wear across your entire fleet, extending operational lifespan.
                </p>
              </div>

              <div className="bg-white p-6 rounded-2xl border border-stone-200 shadow-xs space-y-2">
                <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-800 mb-3">
                  <Sparkles className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-stone-900">Sub-20s Counter Flow</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Fast QR dispatch, phone lookups, and clear duration fare calculations keep lines moving quickly.
                </p>
              </div>
            </div>

            {/* Location & Team Note */}
            <div className="bg-stone-100 p-8 rounded-2xl border border-stone-200 space-y-4">
              <h3 className="text-lg font-bold text-stone-900">Built for Global Operations</h3>
              <p className="text-sm text-stone-600 leading-relaxed">
                Cycleflow powers active bike rental locations across multiple countries, supporting multi-currency pricing, mobile money integrations (like M-Pesa), and international card payments.
              </p>
              <div className="pt-2">
                <Link
                  href="/contact"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 hover:text-emerald-950"
                >
                  <span>Connect with our team</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
