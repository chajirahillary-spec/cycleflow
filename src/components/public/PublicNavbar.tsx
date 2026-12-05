'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Menu, X, ChevronDown, Bike, ArrowRight } from 'lucide-react';
import { usePlatformBranding } from '@/context/PlatformBrandingContext';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import {
  VisualEditableText,
  VisualEditableImage,
  VisualEditableButton,
  VisualEditableCollectionTrigger,
} from '@/components/cms/VisualEditable';
import { sanitizeCmsHref } from '@/lib/cms/cmsUtils';

export default function PublicNavbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [solutionsDropdownOpen, setSolutionsDropdownOpen] = useState(false);
  const { logoUrl: platformLogoUrl, platformName } = usePlatformBranding();
  const { content } = useEgertonPageCms('platform_nav');

  const resolvedLogo = content.logoUrl || platformLogoUrl || '';
  const brandName = content.brandName || platformName || 'Cycleflow';
  const navLinks = (content.links || []).filter((l) => l.isVisible !== false);

  return (
    <header className="sticky top-0 z-50 bg-[#FDFBF7]/90 backdrop-blur-md border-b border-[#E2E5E2] transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 sm:h-20">
          {/* Logo & Brand */}
          <Link href="/" className="flex items-center gap-2.5 group">
            <VisualEditableImage
              pageKey="platform_nav"
              path="logoUrl"
              label="Platform Navbar Logo"
              src={resolvedLogo}
              alt={`${brandName} Logo`}
              folder="branding"
              className="w-10 h-10 rounded-xl bg-emerald-800 object-contain p-1"
            >
              <div className="w-10 h-10 rounded-xl bg-emerald-800 flex items-center justify-center text-white shadow-xs group-hover:bg-emerald-900 transition-colors overflow-hidden p-1">
                {resolvedLogo ? (
                  <img src={resolvedLogo} alt={brandName} className="w-full h-full object-contain" />
                ) : (
                  <Bike className="w-5 h-5 text-emerald-200" />
                )}
              </div>
            </VisualEditableImage>
            <div className="flex items-center">
              <VisualEditableText
                pageKey="platform_nav"
                path="brandName"
                label="Platform Brand Name"
                value={brandName}
                className="font-bold text-lg sm:text-xl text-[#17201D] tracking-tight"
                as="span"
              />
              <VisualEditableText
                pageKey="platform_nav"
                path="brandTag"
                label="Platform Brand Tag"
                value={content.brandTag || 'Rental OS'}
                className="hidden sm:inline-block ml-2 text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200"
                as="span"
              />
            </div>
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-1 lg:gap-2 text-sm font-medium text-stone-700">
            {navLinks.map((item) => {
              const subItems = Array.isArray(item.children)
                ? item.children.filter((c) => c.isVisible !== false)
                : [];
              if (subItems.length > 0) {
                return (
                  <div
                    key={item.label}
                    className="relative"
                    onMouseEnter={() => setSolutionsDropdownOpen(true)}
                    onMouseLeave={() => setSolutionsDropdownOpen(false)}
                  >
                    <button
                      type="button"
                      className="flex items-center gap-1 px-3 py-2 rounded-lg hover:text-emerald-900 hover:bg-stone-100/70 transition-colors cursor-pointer"
                    >
                      <span>{item.label}</span>
                      <ChevronDown className="w-4 h-4 text-stone-400" />
                    </button>

                    {solutionsDropdownOpen && (
                      <div className="absolute left-0 mt-1 w-72 rounded-2xl bg-white shadow-xl border border-stone-200 p-2 z-50">
                        {subItems.map((sub, sIdx) => (
                          <Link
                            key={sub.id || sIdx}
                            href={sanitizeCmsHref(sub.href, '/features')}
                            className="flex flex-col p-2.5 rounded-xl hover:bg-emerald-50 transition-colors"
                          >
                            <span className="font-semibold text-xs text-stone-900">{sub.label}</span>
                            {sub.description && (
                              <span className="text-[11px] text-stone-500 mt-0.5">{sub.description}</span>
                            )}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }
              return (
                <Link
                  key={item.href}
                  href={sanitizeCmsHref(item.href, '/')}
                  target={item.target || '_self'}
                  className="px-3 py-2 rounded-lg hover:text-emerald-900 hover:bg-stone-100/70 transition-colors"
                >
                  {item.label}
                </Link>
              );
            })}
            <VisualEditableCollectionTrigger
              pageKey="platform_nav"
              path="links"
              label="Platform Nav Links"
              kind="navLinks"
              items={content.links || []}
              buttonText="Edit Nav"
            />
          </nav>

          {/* Auth & CTA Buttons */}
          <div className="hidden md:flex items-center gap-3">
            <VisualEditableButton
              pageKey="platform_nav"
              textPath="loginText"
              urlPath="loginHref"
              label="Nav Login Link"
              buttonText={content.loginText || 'Log In'}
              buttonUrl={content.loginHref || '/login'}
              className="px-4 py-2 text-sm font-semibold text-stone-700 hover:text-stone-900 transition-colors inline-block"
            />
            <VisualEditableButton
              pageKey="platform_nav"
              textPath="ctaText"
              urlPath="ctaHref"
              label="Nav Primary CTA"
              buttonText={content.ctaText || 'Get Started'}
              buttonUrl={content.ctaHref || '/signup'}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-sm font-semibold shadow-xs transition-colors"
            >
              <span>{content.ctaText || 'Get Started'}</span>
              <ArrowRight className="w-4 h-4 text-emerald-200" />
            </VisualEditableButton>
          </div>

          {/* Mobile Menu Toggle Button */}
          <div className="flex md:hidden items-center gap-2">
            <Link
              href={sanitizeCmsHref(content.loginHref, '/login')}
              className="px-3 py-1.5 text-xs font-semibold text-stone-700 hover:text-stone-900"
            >
              {content.loginText || 'Log In'}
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
          {navLinks.map((item) => (
            <div key={item.label}>
              {Array.isArray(item.children) && item.children.length > 0 ? (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider px-2">
                    {item.label}
                  </div>
                  {item.children
                    .filter((c) => c.isVisible !== false)
                    .map((sub, sIdx) => (
                      <Link
                        key={sub.id || sIdx}
                        href={sanitizeCmsHref(sub.href, '/features')}
                        onClick={() => setMobileMenuOpen(false)}
                        className="block pl-4 py-1.5 text-xs font-medium text-stone-800"
                      >
                        • {sub.label}
                      </Link>
                    ))}
                </div>
              ) : (
                <Link
                  href={sanitizeCmsHref(item.href, '/')}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block px-2 py-2 text-sm font-medium text-stone-800 hover:bg-stone-50 rounded-lg"
                >
                  {item.label}
                </Link>
              )}
            </div>
          ))}
          <div className="pt-2">
            <Link
              href={sanitizeCmsHref(content.ctaHref, '/signup')}
              onClick={() => setMobileMenuOpen(false)}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-emerald-800 text-white rounded-xl text-sm font-semibold shadow-xs"
            >
              <span>{content.ctaText || 'Get Started'}</span>
              <ArrowRight className="w-4 h-4 text-emerald-200" />
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
