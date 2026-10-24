import type { Metadata } from 'next';
import Link from 'next/link';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import JsonLd from '@/components/seo/JsonLd';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';
import {
  CalendarCheck,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  Clock,
  Sparkles,
  Smartphone,
  Lock,
  Layers,
  Users,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Bike Rental Booking Software — Online Reservations & Inventory Locks',
  description:
    'Cycleflow is bike rental booking software with real-time atomic inventory locks, automated turnaround buffers, and frictionless self-service customer portals.',
  alternates: {
    canonical: getCanonicalUrl('/bike-rental-booking-software'),
  },
  openGraph: {
    title: 'Bike Rental Booking Software — Cycleflow',
    description:
      'Eliminate double bookings forever with atomic reservation locks and real-time inventory synchronization for bike rentals.',
    url: getCanonicalUrl('/bike-rental-booking-software'),
  },
};

export default function BikeRentalBookingSoftwarePage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Solutions', url: '/features' },
    { name: 'Bike Rental Booking Software', url: '/bike-rental-booking-software' },
  ]);

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <JsonLd data={breadcrumbs} />
      <PublicNavbar />

      <main className="flex-1">
        {/* Booking Hero */}
        <section className="pt-12 pb-16 sm:pt-20 sm:pb-24 border-b border-[#E2E5E2] bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
              <CalendarCheck className="w-3.5 h-3.5" /> Conflict-Free Booking Engine
            </div>
            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-stone-900 leading-[1.15]">
              Bike Rental Booking Software with zero scheduling conflicts
            </h1>
            <p className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed">
              Give your riders a fast, responsive online reservation experience while protecting your counter staff from accidental double-bookings with atomic asset locks and automated turnaround buffers.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              <Link
                href="/signup"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-sm font-bold shadow-md transition-colors"
              >
                <span>Try Booking Engine Free</span>
                <ArrowRight className="w-4 h-4 text-emerald-200" />
              </Link>
              <Link
                href="/pricing"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-800 rounded-xl text-sm font-semibold transition-colors"
              >
                <span>View Pricing</span>
              </Link>
            </div>
          </div>
        </section>

        {/* How the Anti-Conflict Engine Works */}
        <section className="py-16 sm:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
            <div className="text-center max-w-3xl mx-auto space-y-3">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-stone-900">
                How Cycleflow eliminates booking collisions permanently
              </h2>
              <p className="text-sm text-stone-600">
                When two customers try to book the same bicycle at the exact same moment — one online, one at your counter — standard calendar plugins fail. Here is how Cycleflow guarantees zero conflicts:
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="bg-white p-7 rounded-2xl border border-stone-200 shadow-xs space-y-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-sm">
                  1
                </div>
                <h3 className="text-base font-bold text-stone-900">Atomic Hold Locks</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  As soon as an online visitor selects an available bike and enters their details, Cycleflow places an atomic temporary hold lock on that asset for 10 minutes. It disappears immediately from counter availability.
                </p>
              </div>

              <div className="bg-white p-7 rounded-2xl border border-stone-200 shadow-xs space-y-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center font-bold text-sm">
                  2
                </div>
                <h3 className="text-base font-bold text-stone-900">Automated Turnaround Buffers</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Bikes need cleaning, tire pressure checks, and saddle adjustments between riders. Cycleflow automatically inserts a configurable 15 or 30-minute buffer after every completed trip before the bike can be re-booked.
                </p>
              </div>

              <div className="bg-white p-7 rounded-2xl border border-stone-200 shadow-xs space-y-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-sm">
                  3
                </div>
                <h3 className="text-base font-bold text-stone-900">Real-Time Counter Sync</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  If counter staff rent a bike to a spontaneous walk-in, the system’s real-time engine updates the web portal within milliseconds. No manual refreshing or calendar blocking required.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Customer Self-Service Portal Features */}
        <section className="py-16 sm:py-24 bg-white border-t border-[#E2E5E2]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <h2 className="text-2xl sm:text-3xl font-bold text-stone-900">
                A frictionless booking experience for your riders
              </h2>
              <p className="text-sm text-stone-600">
                Delight tourists and local riders with a lightning-fast reservation portal accessible from any smartphone.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="p-6 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="flex items-center gap-2.5 font-bold text-stone-900 text-base">
                  <Smartphone className="w-5 h-5 text-emerald-700" />
                  Mobile-Optimized Booking Flow
                </div>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Over 75% of bike rentals are booked on mobile devices. Cycleflow’s customer portal loads in under 1 second, allows riders to filter by frame height (Small, Medium, Large) and rental duration, and confirms bookings with zero hassle.
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="flex items-center gap-2.5 font-bold text-stone-900 text-base">
                  <Users className="w-5 h-5 text-emerald-700" />
                  Phone Number & Registration Link
                </div>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Riders can log in with Google or look up past bookings simply by entering their phone number. Past rental records, loyalty points, and verified contact details appear automatically without repetitive forms.
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="flex items-center gap-2.5 font-bold text-stone-900 text-base">
                  <Lock className="w-5 h-5 text-emerald-700" />
                  Digital Liability Waivers
                </div>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Customers sign terms, safety guidelines, and damage agreements digitally before reaching your counter, eliminating paper clipboards and accelerating peak morning turnover.
                </p>
              </div>

              <div className="p-6 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="flex items-center gap-2.5 font-bold text-stone-900 text-base">
                  <Clock className="w-5 h-5 text-emerald-700" />
                  Live Trip Timers & Extension Requests
                </div>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  During an active ride, customers can view their elapsed duration and estimated fare directly on their phone, encouraging on-time returns and transparent billing.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="py-16 bg-emerald-900 text-white">
          <div className="max-w-4xl mx-auto px-4 text-center space-y-6">
            <h2 className="text-3xl font-extrabold">Ready to accept online reservations without stress?</h2>
            <p className="text-emerald-100 text-sm sm:text-base max-w-xl mx-auto">
              Start accepting conflict-free bike bookings with Cycleflow today. Full access free for 14 days.
            </p>
            <div className="pt-2">
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 px-8 py-3.5 bg-white text-emerald-950 font-bold rounded-xl text-sm shadow-md hover:bg-stone-100 transition-colors"
              >
                <span>Start Free Trial</span>
                <ArrowRight className="w-4 h-4 text-emerald-800" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
