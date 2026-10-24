import type { Metadata } from 'next';
import Link from 'next/link';
import PublicNavbar from '@/components/public/PublicNavbar';
import PublicFooter from '@/components/public/PublicFooter';
import JsonLd from '@/components/seo/JsonLd';
import { getBreadcrumbSchema, getCanonicalUrl } from '@/lib/seo';
import {
  Bike,
  CalendarCheck,
  Wrench,
  CreditCard,
  Users,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  BarChart3,
  QrCode,
  Clock,
  Compass,
  Layers,
  Store,
  FileSpreadsheet,
  Lock,
  Zap,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Features — Bike Rental Management & Fleet Software',
  description:
    'Explore the complete feature set of Cycleflow: real-time fleet inventory, anti-conflict reservations, counter POS, maintenance tracking, and shift closeouts.',
  alternates: {
    canonical: getCanonicalUrl('/features'),
  },
  openGraph: {
    title: 'Cycleflow Features — Bike Rental Management & Fleet Software',
    description:
      'Everything you need to manage a modern bike rental operation: online bookings, fleet wear balancing, maintenance logs, and counter point-of-sale.',
    url: getCanonicalUrl('/features'),
  },
};

export default function FeaturesPage() {
  const breadcrumbs = getBreadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Features', url: '/features' },
  ]);

  const featureGroups = [
    {
      category: 'Reservations & Booking Engine',
      icon: CalendarCheck,
      description: 'Zero-conflict scheduling across online visitors and counter walk-in riders.',
      items: [
        {
          title: 'Atomic Inventory Locks',
          desc: 'When a customer starts checkout online, the bike is placed on a temporary hold lock, preventing walk-in or simultaneous collision.',
        },
        {
          title: 'Customizable Turnaround Buffers',
          desc: 'Configure 15 to 30-minute automated post-rental inspection buffers so bikes are cleaned, checked, and ready for the next rider.',
        },
        {
          title: 'Self-Service Customer Booking Portal',
          desc: 'Branded portal where customers select date, frame size, view pricing, and track past and upcoming reservations.',
        },
        {
          title: 'Mid-Ride Bike Swaps',
          desc: 'Transfer ongoing rental timers seamlessly if a customer requests a different model or experiences a mechanical issue on the road.',
        },
      ],
    },
    {
      category: 'Counter POS & Walk-In Operations',
      icon: Store,
      description: 'Rapid dispatch and return workflows engineered for peak weekend queues.',
      items: [
        {
          title: 'Minute-by-Minute Duration Calculation',
          desc: 'Accurately calculates rental fares from exact start and return timestamps, supporting hourly step-downs and daily flat caps.',
        },
        {
          title: 'Configurable Grace Periods',
          desc: 'Forgive 5 to 15-minute return delays automatically to eliminate counter arguments and reward customer goodwill.',
        },
        {
          title: 'QR Code Quick Dispatch',
          desc: 'Scan bike QR codes with any smartphone or counter tablet to start or complete rentals in under 10 seconds.',
        },
        {
          title: 'Ancillary Refreshments & Repairs',
          desc: 'Attach cold drinks, energy bars, helmet rentals, and workshop repair fees to the same customer checkout invoice.',
        },
      ],
    },
    {
      category: 'Fleet Health & Workshop Maintenance',
      icon: Wrench,
      description: 'Protect capital investment and maximize fleet lifespan with data-driven service cycles.',
      items: [
        {
          title: 'Wear-Balancing Rotation Engine',
          desc: 'Staff receive proactive recommendations to dispatch available bikes with the lowest total rental hours first.',
        },
        {
          title: 'Automatic Service Triggers',
          desc: 'Generate workshop inspection work orders automatically every 50 or 100 rental hours for brake, chain, and tire checks.',
        },
        {
          title: 'Return Condition Checklists',
          desc: 'Inspect bikes upon return, record condition notes, and log pre-existing or new damage with optional damage fee assessment.',
        },
        {
          title: 'Spare Parts Inventory Tracking',
          desc: 'Track tubes, brake pads, chains, and cables in stock with consumption records linked to repair work orders.',
        },
      ],
    },
    {
      category: 'Finance, Reconciliation & Control',
      icon: BarChart3,
      description: 'Bulletproof financial auditing and shift closeouts for rental managers.',
      items: [
        {
          title: 'Daily Cashier Shift Closeout',
          desc: 'Reconcile physical cash drawer balances, mobile money statements, and outstanding unpaid balances at every shift handover.',
        },
        {
          title: 'Role-Based Permissions (RBAC)',
          desc: 'Granular access controls for Super-Admins, Business Owners, Station Managers, Cashiers, and Workshop Mechanics.',
        },
        {
          title: 'Financial Privacy Masking',
          desc: 'One-click sensitive revenue masking mode keeps financial figures private on counter screens in view of walk-in customers.',
        },
        {
          title: 'Multi-Station & Multi-Tenant Support',
          desc: 'Manage multiple rental branch locations, hubs, or separate business entities under a single unified login.',
        },
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col font-sans">
      <JsonLd data={breadcrumbs} />
      <PublicNavbar />

      <main className="flex-1">
        {/* Header */}
        <section className="pt-12 pb-16 sm:pt-16 sm:pb-20 border-b border-[#E2E5E2] bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
              <Zap className="w-3.5 h-3.5" /> Complete Platform Capabilities
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-stone-900">
              Purpose-built tools for modern bike rental operations
            </h1>
            <p className="text-base sm:text-lg text-stone-600 max-w-2xl mx-auto leading-relaxed">
              Every feature in Cycleflow was engineered to solve a specific, high-friction operational reality in bicycle rentals, fleets, and tourism hubs.
            </p>
          </div>
        </section>

        {/* Feature Groups */}
        <section className="py-16 sm:py-24">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
            {featureGroups.map((group, idx) => {
              const IconComp = group.icon;
              return (
                <div key={idx} className="space-y-6">
                  <div className="flex items-center gap-3 border-b border-stone-200 pb-4">
                    <div className="w-10 h-10 rounded-xl bg-emerald-800 text-white flex items-center justify-center shrink-0">
                      <IconComp className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-xl sm:text-2xl font-bold text-stone-900">{group.category}</h2>
                      <p className="text-xs sm:text-sm text-stone-500">{group.description}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {group.items.map((item, i) => (
                      <div
                        key={i}
                        className="bg-white p-6 rounded-2xl border border-stone-200 shadow-xs hover:border-emerald-600/40 transition-colors space-y-2"
                      >
                        <h3 className="text-base font-bold text-stone-900 flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                          {item.title}
                        </h3>
                        <p className="text-sm text-stone-600 leading-relaxed pl-6">{item.desc}</p>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Call to Action */}
        <section className="py-16 bg-stone-900 text-white border-t border-stone-800">
          <div className="max-w-4xl mx-auto px-4 text-center space-y-6">
            <h2 className="text-2xl sm:text-3xl font-extrabold">
              See these features in action with your own fleet
            </h2>
            <p className="text-stone-300 text-sm sm:text-base max-w-xl mx-auto">
              Start your free 14-day trial now. Create your operator organization, register your bikes, and experience effortless rental management.
            </p>
            <div className="pt-2">
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 px-7 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-sm shadow-md transition-colors"
              >
                <span>Get Started Free</span>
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
