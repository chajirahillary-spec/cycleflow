import type { Metadata } from 'next';
import Link from 'next/link';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import JsonLd from '@/components/seo/JsonLd';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';
import {
  Bike,
  Wrench,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  TrendingDown,
  RotateCcw,
  Sparkles,
  ClipboardList,
  Layers,
  BatteryCharging,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Bike Fleet Management Software — Maintain & Track Your Fleet',
  description:
    'Cycleflow helps rental operators track bike fleet inventory, automate maintenance work orders, balance rental wear, and protect resale value.',
  alternates: {
    canonical: getCanonicalUrl('/bike-fleet-management'),
  },
  openGraph: {
    title: 'Bike Fleet Management Software — Cycleflow',
    description:
      'Keep your entire bicycle fleet in peak condition. Proactive wear balancing, maintenance intervals, and workshop parts tracking.',
    url: getCanonicalUrl('/bike-fleet-management'),
  },
};

export default function BikeFleetManagementPage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Solutions', url: '/features' },
    { name: 'Bike Fleet Management', url: '/bike-fleet-management' },
  ]);

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <JsonLd data={breadcrumbs} />
      <PublicNavbar />

      <main className="flex-1">
        {/* Fleet Hero */}
        <section className="pt-12 pb-16 sm:pt-20 sm:pb-24 border-b border-[#E2E5E2] bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-900 text-xs font-mono font-semibold">
              <Wrench className="w-3.5 h-3.5" /> Fleet Lifecycle & Workshop Management
            </div>
            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-stone-900 leading-[1.15]">
              Intelligent Bike Fleet Management for commercial rental operators
            </h1>
            <p className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed">
              Your bicycle fleet is your most valuable capital investment. Cycleflow monitors operating hours, balances rental wear across all units, and schedules preventive maintenance before breakdowns happen on the road.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
              <Link
                href="/signup"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-sm font-bold shadow-md transition-colors"
              >
                <span>Manage Your Fleet Free</span>
                <ArrowRight className="w-4 h-4 text-emerald-200" />
              </Link>
              <Link
                href="/features"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-800 rounded-xl text-sm font-semibold transition-colors"
              >
                <span>View All Features</span>
              </Link>
            </div>
          </div>
        </section>

        {/* The Wear Balancing Problem */}
        <section className="py-16 sm:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <div className="space-y-4">
                <span className="text-xs font-mono font-bold uppercase text-emerald-800 tracking-wider">
                  The Uneven Depreciation Trap
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-stone-900">
                  Stop overusing your front-row bikes while others sit in the corner
                </h2>
                <p className="text-sm text-stone-600 leading-relaxed">
                  In almost every rental shop, staff naturally grab the nearest bike by the door. Over six months, a small handful of bikes log hundreds of punishing hours, developing loose headsets, worn chains, and bald tires, while identical bikes in the back rack sit untouched.
                </p>
                <div className="space-y-3 pt-2">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <p className="text-xs sm:text-sm text-stone-700">
                      <strong>Automated Rotation Recommendations:</strong> Cycleflow prompts dispatchers to choose available units with the fewest total rental hours.
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <p className="text-xs sm:text-sm text-stone-700">
                      <strong>Hour & Kilometer Tracking:</strong> Real-time duration logging per individual serial number and frame ID.
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <p className="text-xs sm:text-sm text-stone-700">
                      <strong>Higher Resale Value:</strong> Balanced utilization ensures your fleet depreciates evenly, preserving maximum asset value when cycling in new inventory.
                    </p>
                  </div>
                </div>
              </div>

              {/* Graphical illustration card */}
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
                  💡 <strong>Next Rotation Suggestion:</strong> Dispatch <code className="text-white font-bold">TRK-02</code> first to maintain perfect wear distribution across the fleet.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Maintenance Work Orders & Inspections */}
        <section className="py-16 sm:py-24 bg-white border-t border-[#E2E5E2]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <h2 className="text-2xl sm:text-3xl font-bold text-stone-900">
                End-to-End Workshop Work Orders & Checklists
              </h2>
              <p className="text-sm text-stone-600">
                Give your mechanics and counter staff a streamlined maintenance process that tracks every repair and spare part.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="p-7 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center">
                  <ClipboardList className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-stone-900">Return Checklists</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Counter staff quickly inspect bikes on return: tires, brakes, derailleurs, and frame condition. Flag issues for the workshop in one click.
                </p>
              </div>

              <div className="p-7 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center">
                  <Wrench className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-stone-900">Maintenance Work Tickets</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Assign work orders to in-house mechanics. Record labor notes, turnaround times, and completed checklists before returning bikes to AVAILABLE status.
                </p>
              </div>

              <div className="p-7 rounded-2xl bg-[#FDFBF7] border border-stone-200 space-y-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                  <Layers className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-stone-900">Spare Parts Depletion</h3>
                <p className="text-xs text-stone-600 leading-relaxed">
                  Track inner tubes, brake pads, chains, and cables. Automatically decrement workshop inventory when parts are used on repair tickets.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="py-16 bg-stone-900 text-white">
          <div className="max-w-4xl mx-auto px-4 text-center space-y-6">
            <h2 className="text-3xl font-extrabold">Ready to take control of your fleet?</h2>
            <p className="text-stone-300 text-sm sm:text-base max-w-xl mx-auto">
              Join rental shops that extend bike lifespans and cut mechanical downtime with Cycleflow.
            </p>
            <div className="pt-2">
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 px-8 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-sm shadow-md transition-colors"
              >
                <span>Start Free 14-Day Trial</span>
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
