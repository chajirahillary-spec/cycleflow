'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Menu, X, ChevronDown, Bike, ShieldCheck, ArrowRight } from 'lucide-react';

export default function PublicNavbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [solutionsDropdownOpen, setSolutionsDropdownOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 bg-[#FDFBF7]/90 backdrop-blur-md border-b border-[#E2E5E2] transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 sm:h-20">
          {/* Logo & Brand */}
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-10 h-10 rounded-xl bg-emerald-800 flex items-center justify-center text-white shadow-xs group-hover:bg-emerald-900 transition-colors">
              <Bike className="w-5 h-5 text-emerald-200" />
            </div>
            <div>
              <span className="font-bold text-lg sm:text-xl text-[#17201D] tracking-tight">Cycleflow</span>
              <span className="hidden sm:inline-block ml-2 text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                Rental OS
              </span>
            </div>
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-1 lg:gap-2 text-sm font-medium text-stone-700">
            {/* Solutions Dropdown */}
            <div
              className="relative"
              onMouseEnter={() => setSolutionsDropdownOpen(true)}
              onMouseLeave={() => setSolutionsDropdownOpen(false)}
            >
              <button
                type="button"
                className="flex items-center gap-1 px-3 py-2 rounded-lg hover:text-emerald-900 hover:bg-stone-100/70 transition-colors"
              >
                <span>Solutions</span>
                <ChevronDown className="w-4 h-4 text-stone-400 group-hover:text-stone-600" />
              </button>

              {solutionsDropdownOpen && (
                <div className="absolute left-0 mt-1 w-72 rounded-2xl bg-white shadow-xl border border-stone-200 p-2 z-50 animate-in fade-in slide-in-from-top-1 duration-150">
                  <Link
                    href="/bike-rental-management-software"
                    className="flex flex-col p-2.5 rounded-xl hover:bg-emerald-50 transition-colors"
                  >
                    <span className="font-semibold text-xs text-stone-900">Rental Management Software</span>
                    <span className="text-[11px] text-stone-500 mt-0.5">
                      All-in-one operations, bookings, fleet, and counter POS
                    </span>
                  </Link>
                  <Link
                    href="/bike-fleet-management"
                    className="flex flex-col p-2.5 rounded-xl hover:bg-emerald-50 transition-colors"
                  >
                    <span className="font-semibold text-xs text-stone-900">Bike Fleet Management</span>
                    <span className="text-[11px] text-stone-500 mt-0.5">
                      Wear tracking, rotation logic, and maintenance work orders
                    </span>
                  </Link>
                  <Link
                    href="/bike-rental-booking-software"
                    className="flex flex-col p-2.5 rounded-xl hover:bg-emerald-50 transition-colors"
                  >
                    <span className="font-semibold text-xs text-stone-900">Online Booking Engine</span>
                    <span className="text-[11px] text-stone-500 mt-0.5">
                      Real-time inventory locks and self-service rider portals
                    </span>
                  </Link>
                </div>
              )}
            </div>

            <Link
              href="/features"
              className="px-3 py-2 rounded-lg hover:text-emerald-900 hover:bg-stone-100/70 transition-colors"
            >
              Features
            </Link>
            <Link
              href="/pricing"
              className="px-3 py-2 rounded-lg hover:text-emerald-900 hover:bg-stone-100/70 transition-colors"
            >
              Pricing
            </Link>
            <Link
              href="/blog"
              className="px-3 py-2 rounded-lg hover:text-emerald-900 hover:bg-stone-100/70 transition-colors"
            >
              Guides & Blog
            </Link>
            <Link
              href="/about"
              className="px-3 py-2 rounded-lg hover:text-emerald-900 hover:bg-stone-100/70 transition-colors"
            >
              About
            </Link>
            <Link
              href="/contact"
              className="px-3 py-2 rounded-lg hover:text-emerald-900 hover:bg-stone-100/70 transition-colors"
            >
              Contact
            </Link>
          </nav>

          {/* Auth & CTA Buttons */}
          <div className="hidden md:flex items-center gap-3">
            <Link
              href="/login"
              className="px-4 py-2 text-sm font-semibold text-stone-700 hover:text-stone-900 transition-colors"
            >
              Log In
            </Link>
            <Link
              href="/signup"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-sm font-semibold shadow-xs transition-colors"
            >
              <span>Get Started</span>
              <ArrowRight className="w-4 h-4 text-emerald-200" />
            </Link>
          </div>

          {/* Mobile Menu Toggle Button */}
          <div className="flex md:hidden items-center gap-2">
            <Link
              href="/login"
              className="px-3 py-1.5 text-xs font-semibold text-stone-700 hover:text-stone-900"
            >
              Log In
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-xl text-stone-600 hover:text-stone-900 hover:bg-stone-100 focus:outline-none"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden border-b border-stone-200 bg-white px-4 pt-3 pb-6 space-y-3">
          <div className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider px-2">
            Solutions
          </div>
          <div className="grid grid-cols-1 gap-1 pl-2">
            <Link
              href="/bike-rental-management-software"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 text-xs font-medium text-stone-800"
            >
              • Bike Rental Management Software
            </Link>
            <Link
              href="/bike-fleet-management"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 text-xs font-medium text-stone-800"
            >
              • Bike Fleet Management
            </Link>
            <Link
              href="/bike-rental-booking-software"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1.5 text-xs font-medium text-stone-800"
            >
              • Bike Rental Booking Software
            </Link>
          </div>

          <div className="border-t border-stone-100 pt-2 space-y-1">
            <Link
              href="/features"
              onClick={() => setMobileMenuOpen(false)}
              className="block px-2 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50 rounded-lg"
            >
              Features
            </Link>
            <Link
              href="/pricing"
              onClick={() => setMobileMenuOpen(false)}
              className="block px-2 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50 rounded-lg"
            >
              Pricing
            </Link>
            <Link
              href="/blog"
              onClick={() => setMobileMenuOpen(false)}
              className="block px-2 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50 rounded-lg"
            >
              Guides & Blog
            </Link>
            <Link
              href="/about"
              onClick={() => setMobileMenuOpen(false)}
              className="block px-2 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50 rounded-lg"
            >
              About
            </Link>
            <Link
              href="/contact"
              onClick={() => setMobileMenuOpen(false)}
              className="block px-2 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50 rounded-lg"
            >
              Contact
            </Link>
          </div>

          <div className="pt-2">
            <Link
              href="/signup"
              onClick={() => setMobileMenuOpen(false)}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-emerald-800 text-white rounded-xl text-sm font-semibold shadow-xs"
            >
              <span>Get Started Free</span>
              <ArrowRight className="w-4 h-4 text-emerald-200" />
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
