import Link from 'next/link';
import { Bike, Mail, MapPin, ShieldCheck, Heart } from 'lucide-react';
import { SITE_URL } from '@/lib/seo';

export default function PublicFooter() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="bg-stone-900 text-stone-300 border-t border-stone-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8 lg:gap-12">
          {/* Brand & Mission */}
          <div className="lg:col-span-2 space-y-4">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-700 flex items-center justify-center text-white shadow-xs">
                <Bike className="w-5 h-5 text-emerald-200" />
              </div>
              <span className="font-bold text-xl text-white tracking-tight">Cycleflow</span>
            </Link>
            <p className="text-sm text-stone-400 max-w-sm leading-relaxed">
              Cycleflow is modern bike rental management software engineered for fleet operators, rental shops, and community mobility hubs. Streamline bookings, maintain bikes, and run your counter point of sale from one unified platform.
            </p>
            <div className="space-y-1.5 text-xs text-stone-400 pt-2">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-emerald-400 shrink-0" />
                <a href="mailto:support@cycleflow.site" className="hover:text-emerald-300 transition-colors">
                  support@cycleflow.site
                </a>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Global Cloud Infrastructure • East Africa Operations</span>
              </div>
            </div>
          </div>

          {/* Solutions */}
          <div className="space-y-3">
            <p className="text-xs font-bold text-stone-100 uppercase tracking-wider font-mono">
              Solutions
            </p>
            <ul className="space-y-2 text-sm">
              <li>
                <Link
                  href="/bike-rental-management-software"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Bike Rental Management
                </Link>
              </li>
              <li>
                <Link
                  href="/bike-fleet-management"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Bike Fleet Management
                </Link>
              </li>
              <li>
                <Link
                  href="/bike-rental-booking-software"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Online Booking Software
                </Link>
              </li>
              <li>
                <Link href="/features" className="hover:text-emerald-400 transition-colors">
                  Full Feature Index
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="hover:text-emerald-400 transition-colors">
                  Pricing & Plans
                </Link>
              </li>
            </ul>
          </div>

          {/* Guides & Editorial */}
          <div className="space-y-3">
            <p className="text-xs font-bold text-stone-100 uppercase tracking-wider font-mono">
              Rental Guides
            </p>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/blog" className="hover:text-emerald-400 transition-colors">
                  All Guides & Articles
                </Link>
              </li>
              <li>
                <Link
                  href="/blog/how-to-manage-a-bike-rental-business"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Managing a Rental Business
                </Link>
              </li>
              <li>
                <Link
                  href="/blog/how-to-prevent-double-bookings-in-bike-rentals"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Preventing Double Bookings
                </Link>
              </li>
              <li>
                <Link
                  href="/blog/bike-rental-pricing-strategies"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Rental Pricing Strategies
                </Link>
              </li>
            </ul>
          </div>

          {/* Company & Access */}
          <div className="space-y-3">
            <p className="text-xs font-bold text-stone-100 uppercase tracking-wider font-mono">
              Company
            </p>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/about" className="hover:text-emerald-400 transition-colors">
                  About Cycleflow
                </Link>
              </li>
              <li>
                <Link href="/contact" className="hover:text-emerald-400 transition-colors">
                  Contact Us
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-emerald-400 transition-colors">
                  Operator Login
                </Link>
              </li>
              <li>
                <Link href="/signup" className="hover:text-emerald-400 transition-colors">
                  Create Account
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-12 pt-8 border-t border-stone-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-400">
          <p>
            © {currentYear}{' '}
            <Link href={SITE_URL} className="text-stone-300 hover:text-emerald-400 font-medium">
              Cycleflow
            </Link>
            . All rights reserved.
          </p>
          <div className="flex items-center gap-6">
            <span className="flex items-center gap-1.5 text-stone-400">
              <ShieldCheck className="w-4 h-4 text-emerald-500" /> Production Verified
            </span>
            <span className="font-mono text-stone-400">https://cycleflow.site</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
