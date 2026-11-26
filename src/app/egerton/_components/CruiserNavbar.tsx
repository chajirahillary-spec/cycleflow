'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Menu,
  X,
  Bike,
  Compass,
  Calendar,
  Info,
  ArrowRight,
  MapPin,
  Camera,
  BookOpen,
  Home,
  ChevronRight,
  Phone,
  Clock,
  Sparkles,
} from 'lucide-react';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import { VisualEditableText, VisualEditableImage, VisualEditableButton } from '@/components/cms/VisualEditable';
import BrandCrest from './BrandCrest';

export default function CruiserNavbar() {
  const pathname = usePathname();
  const { content } = useEgertonPageCms('navigation');
  const { content: settingsContent } = useEgertonPageCms('settings');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [desktopLogoFailed, setDesktopLogoFailed] = useState(false);
  const [mobileLogoFailed, setMobileLogoFailed] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Track window scroll for background opacity adjustment
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Close mobile drawer on Escape key
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    },
    [mobileMenuOpen]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // Lock body scroll strictly when mobile menu is open
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (mobileMenuOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      // Focus the close button for accessibility
      setTimeout(() => closeButtonRef.current?.focus(), 60);
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [mobileMenuOpen]);

  const links =
    content.links && content.links.length > 0
      ? content.links.filter((l) => l.isVisible !== false)
      : [
          { label: 'Home', href: '/egerton' },
          { label: 'About', href: '/egerton/about' },
          { label: 'Rides & Trails', href: '/egerton/rides' },
          { label: 'Activities & Events', href: '/egerton/events' },
          { label: 'Gallery', href: '/egerton/gallery' },
          { label: 'Stories & Blog', href: '/egerton/blog' },
        ];

  const isLinkActive = (href: string) => {
    if (href === '/egerton') {
      return pathname === '/egerton';
    }
    return pathname === href || pathname.startsWith(href + '/');
  };

  const desktopLogoSrc =
    settingsContent.primaryLogoUrl ||
    content.logoUrl ||
    '';
  const mobileLogoSrc =
    settingsContent.mobileLogoUrl ||
    settingsContent.primaryLogoUrl ||
    content.logoUrl ||
    '';

  useEffect(() => {
    setDesktopLogoFailed(false);
  }, [desktopLogoSrc]);

  useEffect(() => {
    setMobileLogoFailed(false);
  }, [mobileLogoSrc]);

  // Helper to pick iconography for mobile drawer
  const getLinkIcon = (href: string) => {
    if (href === '/egerton') return <Home className="w-4 h-4" />;
    if (href.includes('about')) return <Info className="w-4 h-4" />;
    if (href.includes('rides')) return <Compass className="w-4 h-4" />;
    if (href.includes('events')) return <Calendar className="w-4 h-4" />;
    if (href.includes('gallery')) return <Camera className="w-4 h-4" />;
    if (href.includes('blog')) return <BookOpen className="w-4 h-4" />;
    return <ChevronRight className="w-4 h-4" />;
  };

  return (
    <>
      {/* ── 1. DESKTOP FLOATING PILL NAVBAR ── */}
      <header
        role="banner"
        className="fixed top-3 sm:top-5 left-0 right-0 z-40 flex justify-center px-3 sm:px-6 pointer-events-none transition-all duration-300"
      >
        <div
          className={`pointer-events-auto w-full max-w-[1240px] h-16 sm:h-[4.25rem] rounded-full px-3.5 sm:px-6 flex items-center justify-between gap-3 transition-all duration-300 ${
            scrolled
              ? 'bg-[#10382B]/95 border border-white/20 shadow-[0_12px_36px_-6px_rgba(10,38,28,0.65)] backdrop-blur-xl'
              : 'bg-[#174D3A]/90 border border-white/15 shadow-[0_8px_30px_-6px_rgba(23,77,58,0.45)] backdrop-blur-lg'
          }`}
        >
          {/* Brand Logo & Title */}
          <Link
            href="/egerton"
            className="flex items-center gap-2.5 sm:gap-3 group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47A20] rounded-full pr-2 shrink-0"
            aria-label="Egerton Campus Cruisers Home"
          >
            <VisualEditableImage
              pageKey="navigation"
              path="logoUrl"
              label="Navbar Logo Crest"
              src={desktopLogoSrc}
              alt="Egerton Campus Cruisers Crest"
              folder="branding"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/10 border border-white/20 p-1 object-contain transition-transform duration-300 group-hover:scale-105 group-hover:border-[#F47A20]"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/10 border border-white/20 p-1 flex items-center justify-center overflow-hidden transition-transform duration-300 group-hover:scale-105 group-hover:border-[#F47A20]">
                {desktopLogoSrc && !desktopLogoFailed ? (
                  <img
                    src={desktopLogoSrc}
                    alt="Egerton Campus Cruisers Crest"
                    className="w-full h-full object-contain"
                    onError={() => setDesktopLogoFailed(true)}
                  />
                ) : (
                  <BrandCrest variant="light" title="Egerton Campus Cruisers Crest" />
                )}
              </div>
            </VisualEditableImage>
            <div className="flex flex-col">
              <VisualEditableText
                pageKey="navigation"
                path="brandTitle"
                label="Navbar Brand Title"
                value={content.brandTitle || 'Campus Cruisers'}
                className="text-sm sm:text-base font-bold text-white tracking-tight leading-tight group-hover:text-[#F47A20] transition-colors"
                as="span"
              />
              <VisualEditableText
                pageKey="navigation"
                path="brandSubtitle"
                label="Navbar Subtitle"
                value={content.brandSubtitle || 'Egerton University'}
                className="text-[10px] sm:text-[11px] font-medium text-[#7BAE72] tracking-wider uppercase leading-none hidden xs:inline-block"
                as="span"
              />
            </div>
          </Link>

          {/* Desktop Navigation Links */}
          <nav
            role="navigation"
            aria-label="Primary Navigation"
            className="hidden lg:flex items-center gap-1 xl:gap-2"
          >
            {links.map((link) => {
              const active = isLinkActive(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  target={link.target || '_self'}
                  className={`text-xs xl:text-sm font-medium px-3.5 xl:px-4 py-2 rounded-full transition-all duration-200 whitespace-nowrap ${
                    active
                      ? 'bg-[#F47A20] text-white font-semibold shadow-md shadow-[#F47A20]/30'
                      : 'text-[#E2EFE7] hover:text-white hover:bg-white/10'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <span>{link.label}</span>
                  {link.badge && (
                    <span className="ml-1.5 text-[10px] px-1.5 py-0.2 rounded-full bg-white/20 text-white font-bold">
                      {link.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Right Action: Rent a Bike / Explore Bikes CTA + Mobile Hamburger */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {content.primaryCtaVisible !== false && (
              <div className="inline-block">
                <VisualEditableButton
                  pageKey="navigation"
                  textPath="primaryCtaText"
                  urlPath="primaryCtaLink"
                  visiblePath="primaryCtaVisible"
                  isVisible={true}
                  label="Navigation CTA Button"
                  buttonText={content.primaryCtaText || 'Rent a Bike'}
                  buttonUrl={content.primaryCtaLink || '/portal/egerton'}
                  className="inline-flex items-center gap-1.5 sm:gap-2 bg-[#F47A20] hover:bg-[#E06810] text-white text-[11px] sm:text-sm font-semibold px-3 sm:px-5 py-2 sm:py-2.5 rounded-full shadow-md shadow-[#F47A20]/30 hover:shadow-lg hover:shadow-[#F47A20]/40 transition-all duration-200 uppercase tracking-wide group"
                >
                  <span className="sm:hidden">Rent</span>
                  <span className="hidden sm:inline">{content.primaryCtaText || 'Explore Bikes'}</span>
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 group-hover:translate-x-0.5 transition-transform" />
                </VisualEditableButton>
              </div>
            )}

            {/* Mobile Hamburger Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden flex items-center justify-center w-11 h-11 rounded-full text-white bg-white/10 hover:bg-white/20 active:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F47A20] transition-colors cursor-pointer"
              aria-label="Open mobile navigation drawer"
              aria-expanded={mobileMenuOpen}
            >
              <Menu className="w-6 h-6" />
            </button>
          </div>
        </div>
      </header>

      {/* ── 2. POLISHED MOBILE SIDEBAR DRAWER ── */}
      {/* Backdrop Overlay with Smooth Fade Transition */}
      <div
        className={`fixed inset-0 z-50 bg-[#071D15]/75 backdrop-blur-sm transition-opacity duration-300 ease-in-out lg:hidden ${
          mobileMenuOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden="true"
      />

      {/* Slide-out Sidebar Drawer from the Right Edge */}
      <aside
        id="mobile-navigation-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Mobile Navigation Drawer"
        className={`fixed top-0 right-0 bottom-0 z-50 w-[86vw] max-w-[340px] h-full bg-[#174D3A] text-white shadow-[-8px_0_36px_rgba(0,0,0,0.6)] flex flex-col justify-between overflow-y-auto overscroll-contain transition-transform duration-300 ease-out border-l border-white/15 lg:hidden ${
          mobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Drawer Header with Brand Crest & Close Button */}
        <div className="p-5 sm:p-6 border-b border-white/10">
          <div className="flex items-center justify-between">
            <Link
              href="/egerton"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center gap-3 group"
            >
              <div className="w-10 h-10 rounded-full bg-white/10 border border-white/20 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                {mobileLogoSrc && !mobileLogoFailed ? (
                  <img
                    src={mobileLogoSrc}
                    alt="Egerton Campus Cruisers"
                    className="w-full h-full object-contain"
                    onError={() => setMobileLogoFailed(true)}
                  />
                ) : (
                  <BrandCrest variant="light" title="Egerton Campus Cruisers Crest" />
                )}
              </div>
              <div className="flex flex-col">
                <span className="text-base font-bold text-white leading-tight tracking-tight">
                  {content.brandTitle || 'Campus Cruisers'}
                </span>
                <span className="text-[11px] text-[#7BAE72] font-semibold uppercase tracking-wider">
                  {content.brandSubtitle || 'Egerton University'}
                </span>
              </div>
            </Link>

            {/* Clear Close Button (min 44px tap target) */}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="w-11 h-11 rounded-full flex items-center justify-center text-white/80 hover:text-white bg-white/10 hover:bg-[#F47A20] active:scale-95 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Expedition Status Pill */}
          <div className="mt-4 flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/10 text-xs text-[#E2EFE7]">
            <span className="w-2 h-2 rounded-full bg-[#F47A20] animate-pulse shrink-0" />
            <span className="font-semibold text-white">
              {content.announcementText || 'Rides Active This Weekend'}
            </span>
            <span className="text-white/60">&bull; 06:30 AM</span>
          </div>
        </div>

        {/* Vertical Navigation Links */}
        <nav
          className="flex-1 px-4 py-4 space-y-1.5 overflow-y-auto"
          aria-label="Mobile Navigation"
        >
          {links.map((link) => {
            const active = isLinkActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                target={link.target || '_self'}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center justify-between px-4 py-3 rounded-2xl text-sm font-semibold tracking-wide transition-all ${
                  active
                    ? 'bg-[#F47A20] text-white shadow-md shadow-[#F47A20]/30'
                    : 'text-[#E2EFE7] hover:bg-white/10 hover:text-white'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <div className="flex items-center gap-3">
                  <span className={active ? 'text-white' : 'text-[#7BAE72]'}>
                    {getLinkIcon(link.href)}
                  </span>
                  <span>{link.label}</span>
                </div>

                <div className="flex items-center gap-2">
                  {link.badge && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 text-white font-bold uppercase">
                      {link.badge}
                    </span>
                  )}
                  <ChevronRight
                    className={`w-4 h-4 ${active ? 'text-white' : 'text-white/30'}`}
                  />
                </div>
              </Link>
            );
          })}
        </nav>

        {/* Drawer Footer Actions & Station Info */}
        <div className="p-5 sm:p-6 border-t border-white/10 bg-[#0F3628]/60 space-y-3 shrink-0">
          {/* Primary Action Button */}
          {content.primaryCtaVisible !== false && (
            <Link
              href={content.primaryCtaLink || '/portal/egerton'}
              onClick={() => setMobileMenuOpen(false)}
              className="w-full flex items-center justify-center gap-2 bg-[#F47A20] hover:bg-[#E06810] active:scale-98 text-white font-bold py-3.5 px-6 rounded-2xl shadow-lg shadow-[#F47A20]/30 text-center uppercase tracking-wider text-xs sm:text-sm transition-all"
            >
              <span>{content.primaryCtaText || 'Explore Bikes'}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}

          {/* Secondary Action: Member Portal */}
          <Link
            href={content.secondaryCtaLink || '/portal/egerton'}
            onClick={() => setMobileMenuOpen(false)}
            className="w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/20 text-white font-semibold py-3 px-5 rounded-2xl border border-white/20 text-xs uppercase tracking-wider transition-all"
          >
            <span>{content.secondaryCtaText || 'Rider Portal & Bookings'}</span>
          </Link>

          {/* Station Operating Info */}
          <div className="rounded-2xl bg-black/25 p-3.5 text-xs text-[#E2EFE7]/80 space-y-1">
            <div className="flex items-center gap-1.5 text-white font-bold">
              <MapPin className="w-3.5 h-3.5 text-[#F47A20]" />
              <span>Campus Station Hubs</span>
            </div>
            <p className="text-[11px] text-white/70">
              {content.stationHoursText || 'Kilimo Hall & Gate A Archways &bull; 07:00 – 19:30'}
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}
