import type { Metadata } from 'next';
import Link from 'next/link';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import JsonLd from '@/components/seo/JsonLd';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';
import {
  Bike,
  CheckCircle2,
  XCircle,
  CalendarCheck,
  Store,
  Wrench,
  BarChart3,
  QrCode,
  ArrowRight,
  ShieldCheck,
  Clock,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Bike Rental Management Software — All-in-One Operations',
  description:
    'Cycleflow is cloud bike rental management software. Unify online reservations, walk-in counter dispatch, fleet maintenance, and daily shift reconciliation.',
  alternates: {
    canonical: getCanonicalUrl('/bike-rental-management-software'),
  },
  openGraph: {
    title: 'Bike Rental Management Software — Cycleflow',
    description:
      'The modern operating system for bike rental shops. Eliminate double bookings, track fleet wear, and process walk-ins in seconds.',
    url: getCanonicalUrl('/bike-rental-management-software'),
  },
};

export default function BikeRentalManagementSoftwarePage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Solutions', url: '/features' },
    { name: 'Bike Rental Management Software', url: '/bike-rental-management-software' },
  ]);

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <JsonLd data={breadcrumbs} />
      <PublicNavbar />

      <main className="flex-1">
        {/* Solution Hero */}
        <section className="pt-12 pb-16 sm:pt-20 sm:pb-24 border-b border-[#E2E5E2] bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
              <Bike className="w-3.5 h-3.5" /> All-in-One Rental Operating System
            </div>
            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-stone-900 leading-[1.15]">
              Bike Rental Management Software built for real shop operations
            </h1>
            <p className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed">
              Stop juggling paper logbooks, disconnected calendar plugins, and manual cash registers. Cycleflow connects every part of your bicycle rental business in one reliable cloud workspace.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              <Link
                href="/signup"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-sm font-bold shadow-md transition-colors"
              >
                <span>Start Free 14-Day Trial</span>
                <ArrowRight className="w-4 h-4 text-emerald-200" />
              </Link>
              <Link
                href="/pricing"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-800 rounded-xl text-sm font-semibold transition-colors"
              >
                <span>View Pricing Plans</span>
              </Link>
            </div>
          </div>
        </section>

        {/* The Operational Challenge */}
        <section className="py-16 sm:py-24">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="text-center max-w-2xl mx-auto space-y-3">
              <h2 className="text-2xl sm:text-3xl font-bold text-stone-900">
                Why generic booking tools fall short in bike rentals
              </h2>
              <p className="text-sm text-stone-600">
                Most reservation platforms were created for salons or tour guides. When applied to physical bicycle fleets, critical gaps quickly appear.
              </p>
            </div>

            {/* Comparison Matrix */}
            <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-stone-200 text-sm">
                  <thead className="bg-stone-50 text-xs font-bold text-stone-500 uppercase tracking-wider font-mono">
                    <tr>
                      <th className="px-6 py-4 text-left">Operational Requirement</th>
                      <th className="px-6 py-4 text-left text-rose-800">Spreadsheets & Generic Tools</th>
                      <th className="px-6 py-4 text-left text-emerald-900 bg-emerald-50/60">Cycleflow Platform</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-stone-700">
                    <tr>
                      <td className="px-6 py-4 font-semibold">Walk-in vs. Online Conflicts</td>
                      <td className="px-6 py-4 text-stone-500">
                        <div className="flex items-center gap-2 text-rose-700">
                          <XCircle className="w-4 h-4 shrink-0" /> Manual calendar blocking; frequent double bookings
                        </div>
                      </td>
                      <td className="px-6 py-4 bg-emerald-50/30">
                        <div className="flex items-center gap-2 text-emerald-900 font-medium">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> Atomic real-time inventory locking across all channels
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td className="px-6 py-4 font-semibold">Fleet Wear & Depreciation</td>
                      <td className="px-6 py-4 text-stone-500">
                        <div className="flex items-center gap-2 text-rose-700">
                          <XCircle className="w-4 h-4 shrink-0" /> Front-row bikes get overused; back bikes sit idle
                        </div>
                      </td>
                      <td className="px-6 py-4 bg-emerald-50/30">
                        <div className="flex items-center gap-2 text-emerald-900 font-medium">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> Algorithmic rotation suggests lowest-usage bikes
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td className="px-6 py-4 font-semibold">Maintenance Triggers</td>
                      <td className="px-6 py-4 text-stone-500">
                        <div className="flex items-center gap-2 text-rose-700">
                          <XCircle className="w-4 h-4 shrink-0" /> Reactive repairs after parts snap on customer rides
                        </div>
                      </td>
                      <td className="px-6 py-4 bg-emerald-50/30">
                        <div className="flex items-center gap-2 text-emerald-900 font-medium">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> Automated 50h & 100h service tickets & spare parts logs
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td className="px-6 py-4 font-semibold">Counter Checkout Speed</td>
                      <td className="px-6 py-4 text-stone-500">
                        <div className="flex items-center gap-2 text-rose-700">
                          <XCircle className="w-4 h-4 shrink-0" /> 3-5 minutes per customer entering paper forms
                        </div>
                      </td>
                      <td className="px-6 py-4 bg-emerald-50/30">
                        <div className="flex items-center gap-2 text-emerald-900 font-medium">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> Under 20 seconds via QR scan & phone lookup
                        </div>
                      </td>
                    </tr>
                    <tr>
                      <td className="px-6 py-4 font-semibold">Shift Drawer Reconciliation</td>
                      <td className="px-6 py-4 text-stone-500">
                        <div className="flex items-center gap-2 text-rose-700">
                          <XCircle className="w-4 h-4 shrink-0" /> Manual receipt counting; frequent cashier discrepancies
                        </div>
                      </td>
                      <td className="px-6 py-4 bg-emerald-50/30">
                        <div className="flex items-center gap-2 text-emerald-900 font-medium">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> One-click shift closeout comparing cash vs recorded rides
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* Core Modules Breakdown */}
        <section className="py-16 sm:py-24 bg-white border-t border-[#E2E5E2]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <h2 className="text-2xl sm:text-3xl font-bold text-stone-900">
                Four Pillars of the Cycleflow Rental Platform
              </h2>
              <p className="text-sm text-stone-600">
                Engineered to handle your rental shop from the first morning reservation to the evening shift closeout.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="p-7 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center">
                  <CalendarCheck className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-bold text-stone-900">1. Real-Time Reservation Management</h3>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Provide your customers with a smooth online portal where they can browse available models, pick frame sizes, and book by the hour or day. As soon as a date and time are selected, the asset is held securely to prevent double bookings.
                </p>
              </div>

              <div className="p-7 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center">
                  <Store className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-bold text-stone-900">2. Counter Point-of-Sale (POS)</h3>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Handle spontaneous walk-in guests with zero friction. Scan frame QR codes, look up existing customer accounts by phone or student ID, and attach refreshments, helmets, or repair parts to the final rental bill.
                </p>
              </div>

              <div className="p-7 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                  <Wrench className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-bold text-stone-900">3. Proactive Workshop Maintenance</h3>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Keep your entire fleet in top mechanical shape. Track cumulative riding hours, record pre-trip and post-trip damage inspections, and log mechanic labor and spare parts usage on dedicated work tickets.
                </p>
              </div>

              <div className="p-7 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-stone-200 text-stone-800 flex items-center justify-center">
                  <BarChart3 className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-bold text-stone-900">4. Cashier Shift Auditing & Reporting</h3>
                <p className="text-sm text-stone-600 leading-relaxed">
                  Never wonder whether all cash was accounted for. At the end of every operating shift, cashiers complete a guided shift closeout matching collected cash and mobile payments against recorded ride fares.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="py-16 bg-emerald-950 text-white">
          <div className="max-w-4xl mx-auto px-4 text-center space-y-6">
            <h2 className="text-3xl font-extrabold">Ready to upgrade your rental operations?</h2>
            <p className="text-emerald-200 text-sm sm:text-base max-w-xl mx-auto">
              Deploy Cycleflow for your rental fleet in under 15 minutes. Try all features free for 14 days without a credit card.
            </p>
            <div className="pt-2">
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 px-8 py-3.5 bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold rounded-xl text-sm shadow-md transition-colors"
              >
                <span>Get Started Now</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
