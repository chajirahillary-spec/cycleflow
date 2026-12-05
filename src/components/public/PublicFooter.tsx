'use client';

import Link from 'next/link';
import { Bike, Mail, MapPin, ShieldCheck } from 'lucide-react';
import { SITE_URL } from '@/lib/seo';
import { usePlatformBranding } from '@/context/PlatformBrandingContext';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import {
  VisualEditableText,
  VisualEditableImage,
  VisualEditableCollectionTrigger,
} from '@/components/cms/VisualEditable';
import { sanitizeCmsHref } from '@/lib/cms/cmsUtils';

export default function PublicFooter() {
  const currentYear = new Date().getFullYear();
  const { logoUrl: platformLogoUrl, platformName } = usePlatformBranding();
  const { content } = useEgertonPageCms('platform_footer');

  const resolvedLogo = content.logoUrl || platformLogoUrl || '';
  const brandName = content.brandName || platformName || 'Cycleflow';
  const columns = content.columns || [];

  return (
    <footer className="bg-stone-900 text-stone-300 border-t border-stone-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8 lg:gap-12">
          {/* Brand & Mission */}
          <div className="lg:col-span-2 space-y-4">
            <Link href="/" className="flex items-center gap-2.5 w-fit">
              <VisualEditableImage
                pageKey="platform_footer"
                path="logoUrl"
                label="Platform Footer Logo"
                src={resolvedLogo}
                alt={brandName}
                folder="branding"
                className="w-10 h-10 rounded-xl bg-emerald-700 object-contain p-1"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-700 flex items-center justify-center text-white shadow-xs overflow-hidden p-1">
                  {resolvedLogo ? (
                    <img src={resolvedLogo} alt={brandName} className="w-full h-full object-contain" />
                  ) : (
                    <Bike className="w-5 h-5 text-emerald-200" />
                  )}
                </div>
              </VisualEditableImage>
              <VisualEditableText
                pageKey="platform_footer"
                path="brandName"
                label="Footer Brand Name"
                value={brandName}
                className="font-bold text-xl text-white tracking-tight"
                as="span"
              />
            </Link>
            <VisualEditableText
              pageKey="platform_footer"
              path="description"
              label="Platform Footer Description"
              value={
                content.description ||
                'Cycleflow is modern bike rental management software engineered for fleet operators, rental shops, and community mobility hubs.'
              }
              isMultiline
              className="text-sm text-stone-400 max-w-sm leading-relaxed block"
              as="p"
            />
            <div className="space-y-1.5 text-xs text-stone-400 pt-2">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-emerald-400 shrink-0" />
                <VisualEditableText
                  pageKey="platform_footer"
                  path="contactEmail"
                  label="Support Email"
                  value={content.contactEmail || 'support@cycleflow.site'}
                  className="hover:text-emerald-300 transition-colors"
                  as="span"
                />
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                <VisualEditableText
                  pageKey="platform_footer"
                  path="locationText"
                  label="Operations Location"
                  value={content.locationText || 'Global Cloud Infrastructure • East Africa Operations'}
                  as="span"
                />
              </div>
            </div>
            <VisualEditableCollectionTrigger
              pageKey="platform_footer"
              path="columns"
              label="Platform Footer Columns"
              kind="footerColumns"
              items={columns}
              buttonText="Edit Footer Columns"
            />
          </div>

          {columns.map((col, idx) => (
            <div key={idx} className="space-y-3">
              <VisualEditableText
                pageKey="platform_footer"
                path={`columns.${idx}.title`}
                label={`Footer Column ${idx + 1} Title`}
                value={col.title}
                className="text-xs font-bold text-stone-100 uppercase tracking-wider font-mono block"
                as="p"
              />
              <ul className="space-y-2 text-sm">
                {col.links.map((lnk, lIdx) => (
                  <li key={lIdx}>
                    <Link
                      href={sanitizeCmsHref(lnk.href, '/')}
                      className="hover:text-emerald-400 transition-colors"
                    >
                      {lnk.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Bottom Bar */}
        <div className="mt-12 pt-8 border-t border-stone-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-400">
          <VisualEditableText
            pageKey="platform_footer"
            path="copyrightText"
            label="Copyright Text"
            value={content.copyrightText || `© ${currentYear} Cycleflow. All rights reserved.`}
            as="p"
          />
          <div className="flex items-center gap-6">
            <span className="flex items-center gap-1.5 text-stone-400">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <VisualEditableText
                pageKey="platform_footer"
                path="bottomNote"
                label="Bottom Badge Note"
                value={content.bottomNote || 'Production Verified'}
                as="span"
              />
            </span>
            <Link href={SITE_URL} className="font-mono text-stone-400 hover:text-emerald-400">
              {SITE_URL}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
