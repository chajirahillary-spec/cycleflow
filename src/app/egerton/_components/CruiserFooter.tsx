'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { MapPin, Shield, Clock, ArrowRight, Phone, Globe } from 'lucide-react';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import {
  VisualEditableText,
  VisualEditableImage,
  VisualEditableButton,
  VisualEditableCollectionTrigger,
} from '@/components/cms/VisualEditable';
import { sanitizeCmsHref } from '@/lib/cms/cmsUtils';
import BrandCrest from './BrandCrest';

export default function CruiserFooter() {
  const { content } = useEgertonPageCms('footer');
  const { content: settingsContent } = useEgertonPageCms('settings');
  const { content: navContent } = useEgertonPageCms('navigation');
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  const footerLogoSrc =
    settingsContent.alternateLogoUrl ||
    settingsContent.primaryLogoUrl ||
    content.footerLogoUrl ||
    navContent.logoUrl ||
    '';

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [footerLogoSrc]);

  const columns =
    content.columns && content.columns.length > 0
      ? content.columns
      : [
          {
            title: 'Club & Community',
            links: [
              { label: 'About the Club', href: '/egerton/about' },
              { label: 'Leadership & Marshals', href: '/egerton/about#team' },
              { label: 'Photo Chronicles', href: '/egerton/gallery' },
              { label: 'Stories & News', href: '/egerton/blog' },
              { label: 'Student Membership', href: '/egerton/about#membership' },
            ],
          },
          {
            title: 'Trails & Fleet',
            links: [
              { label: 'Rift Valley Routes', href: '/egerton/rides' },
              { label: 'Graded Topography', href: '/egerton/rides#culture' },
              { label: 'Bike Fleet & Rates', href: '/egerton#fleet' },
              { label: 'Student Rental Portal', href: '/portal/egerton' },
            ],
          },
          {
            title: 'Activities & Events',
            links: [
              { label: 'Calendar & Meetups', href: '/egerton/events' },
              { label: 'Campus Cyclo-Festival', href: '/egerton/events#festival' },
              { label: 'Weekly Club Cadence', href: '/egerton/events#cadence' },
              { label: 'Propose a Route', href: '/egerton/events#pitch' },
            ],
          },
        ];

  const bottomLinks =
    content.bottomLinks && content.bottomLinks.length > 0
      ? content.bottomLinks
      : [
          { label: 'Constitution', href: '/egerton/about' },
          { label: 'Ride Safety Waiver', href: '/egerton/rides' },
          { label: 'Student Rider Portal', href: '/portal/egerton' },
        ];

  const socialLinks = (content.socialLinks || []).filter((s) => s.isVisible !== false);
  const brandTitle =
    content.brandTitle || settingsContent.brandTitle || navContent.brandTitle || 'Campus Cruisers';
  const brandSubtitle =
    content.brandSubtitle ||
    settingsContent.brandSubtitle ||
    navContent.brandSubtitle ||
    'Egerton University • Rift Valley';

  return (
    <footer
      className="w-full bg-[#0F3628] text-white selection:bg-[#F47A20] selection:text-white border-t border-white/10"
      id="footer"
    >
      {/* Top Banner */}
      {content.topBannerVisible !== false && (
        <div className="bg-[#174D3A] border-b border-white/10 px-margin-mobile lg:px-margin py-5">
          <div className="max-w-[1240px] mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-sm">
            <div className="flex items-center gap-3 text-[#E2EFE7]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F47A20] animate-pulse shrink-0" />
              <VisualEditableText
                pageKey="footer"
                path="topBannerBadge"
                label="Top Banner Badge"
                value={content.topBannerBadge || 'Next Group Expedition:'}
                className="font-bold text-white"
                as="span"
              />
              <VisualEditableText
                pageKey="footer"
                path="topBannerNotice"
                label="Top Banner Notice"
                value={
                  content.topBannerNotice ||
                  'Saturday 06:30 AM at Gate A Archways • Escort Marshals & Sweep Support Provided'
                }
                className="text-[#E2EFE7]"
                as="span"
              />
            </div>
            <VisualEditableButton
              pageKey="footer"
              textPath="topBannerButtonText"
              urlPath="topBannerButtonLink"
              visiblePath="topBannerVisible"
              isVisible={(content.topBannerVisible as boolean | undefined) !== false}
              label="Top Banner Action Button"
              buttonText={content.topBannerButtonText || 'Book Loaner Bike'}
              buttonUrl={content.topBannerButtonLink || '/portal/egerton'}
              className="inline-flex items-center gap-2 bg-[#F47A20] hover:bg-[#E06810] text-white font-semibold text-xs uppercase tracking-wider px-5 py-2 rounded-full shadow-md shadow-[#F47A20]/25 transition-all"
            >
              <span>{content.topBannerButtonText || 'Book Loaner Bike'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </VisualEditableButton>
          </div>
        </div>
      )}

      {/* Main Footer Body */}
      <div className="max-w-[1240px] mx-auto px-margin-mobile lg:px-margin pt-20 lg:pt-28 pb-16 lg:pb-20">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-12 lg:gap-16">
          {/* Column 1: Brand Identity & Location */}
          <div className="lg:col-span-4 flex flex-col gap-6">
            <div className="flex items-center gap-3.5 group w-fit">
              <VisualEditableImage
                pageKey="settings"
                path="alternateLogoUrl"
                label="Footer Logo"
                src={footerLogoSrc}
                alt={`${brandTitle} Logo`}
                folder="branding"
                className="w-12 h-12 rounded-full bg-white/10 border border-white/20 p-1.5 object-contain"
              >
                <Link
                  href="/egerton"
                  className="w-12 h-12 rounded-full bg-white/10 border border-white/20 p-1.5 flex items-center justify-center transition-transform duration-300 group-hover:scale-105 group-hover:border-[#F47A20] overflow-hidden"
                >
                  {footerLogoSrc && !logoLoadFailed ? (
                    <img
                      src={footerLogoSrc}
                      alt={`${brandTitle} Logo`}
                      className="w-full h-full object-contain"
                      onError={() => setLogoLoadFailed(true)}
                    />
                  ) : (
                    <BrandCrest variant="light" title={`${brandTitle} Crest`} />
                  )}
                </Link>
              </VisualEditableImage>
              <div className="flex flex-col">
                <VisualEditableText
                  pageKey="footer"
                  path="brandTitle"
                  label="Footer Brand Title"
                  value={brandTitle}
                  className="text-xl font-bold text-white tracking-tight leading-none group-hover:text-[#F47A20] transition-colors"
                  as="span"
                />
                <VisualEditableText
                  pageKey="footer"
                  path="brandSubtitle"
                  label="Footer Brand Subtitle"
                  value={brandSubtitle}
                  className="text-xs font-semibold text-[#7BAE72] tracking-wider uppercase mt-1.5"
                  as="span"
                />
              </div>
            </div>

            <VisualEditableText
              pageKey="footer"
              path="brandQuote"
              label="Footer Mission Statement"
              value={
                content.brandQuote ||
                'Dedicated to sustainable student mobility, highland trail adventures, and fostering an active cycling culture across Egerton University and the Great Rift Valley.'
              }
              isMultiline
              className="text-sm text-[#E2EFE7] leading-relaxed max-w-sm"
              as="p"
            />

            <div className="space-y-3 pt-2 text-xs text-[#E2EFE7]/90">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#F47A20] shrink-0 mt-0.5" />
                <div>
                  <VisualEditableText
                    pageKey="footer"
                    path="locationAddress"
                    label="Station Location Address"
                    value={content.locationAddress || 'Njoro Main Campus, Nakuru County, Kenya'}
                    className="block font-medium"
                    as="span"
                  />
                  <VisualEditableText
                    pageKey="footer"
                    path="locationCoordinates"
                    label="Station Coordinates & Elevation"
                    value={content.locationCoordinates || '(0.3689° S, 35.9324° E • Elevation 2,238m ASL)'}
                    className="block text-[#E2EFE7]/70 text-[11px]"
                    as="span"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-[#7BAE72] shrink-0" />
                <VisualEditableText
                  pageKey="footer"
                  path="stationHours"
                  label="Station Operating Hours"
                  value={content.stationHours || 'Station Hours: Daily 07:00 – 19:30 EAT'}
                  as="span"
                />
              </div>
            </div>

            {/* Social Links */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {socialLinks.map((soc) => (
                <a
                  key={soc.id}
                  href={sanitizeCmsHref(soc.href, '#')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-[#F47A20] text-xs font-medium text-white transition-colors"
                >
                  <Globe className="w-3 h-3" />
                  <span>{soc.label}</span>
                </a>
              ))}
              <VisualEditableCollectionTrigger
                pageKey="footer"
                path="socialLinks"
                label="Social Links"
                kind="socialLinks"
                items={content.socialLinks || []}
                buttonText="Social Links"
              />
            </div>
          </div>

          {/* Dynamic Link Columns */}
          <div className="lg:col-span-4 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-2 gap-8">
            <div className="sm:col-span-3 lg:col-span-2 -mb-4">
              <VisualEditableCollectionTrigger
                pageKey="footer"
                path="columns"
                label="Footer Columns & Links"
                kind="footerColumns"
                items={columns}
                buttonText="Edit Footer Columns"
              />
            </div>
            {columns.map((col, idx) => (
              <div key={idx} className="flex flex-col gap-4">
                <div>
                  <VisualEditableText
                    pageKey="footer"
                    path={`columns.${idx}.title`}
                    label={`Footer Column ${idx + 1} Heading`}
                    value={col.title}
                    className="text-xs font-bold text-[#F47A20] uppercase tracking-widest block"
                    as="h4"
                  />
                  <div className="w-8 h-0.5 bg-[#F47A20] mt-2 rounded-full" />
                </div>
                <ul className="space-y-2.5 text-sm text-[#E2EFE7] pt-1">
                  {col.links.map((link, lIdx) => (
                    <li key={lIdx}>
                      <Link
                        href={sanitizeCmsHref(link.href, '/egerton')}
                        target={link.target || '_self'}
                        className="hover:text-white hover:translate-x-1 inline-flex items-center gap-2 transition-all py-1"
                      >
                        <span>{link.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {/* Emergency Dispatch Card */}
          <div className="lg:col-span-4 flex flex-col gap-5 bg-[#174D3A] p-6 lg:p-7 rounded-3xl border border-white/10 shadow-lg h-fit">
            <div>
              <VisualEditableText
                pageKey="footer"
                path="dispatchEyebrow"
                label="Dispatch Card Eyebrow"
                value={content.dispatchEyebrow || 'Emergency & Standby'}
                className="text-[10px] font-bold uppercase tracking-wider text-[#7BAE72] block mb-1"
                as="span"
              />
              <VisualEditableText
                pageKey="footer"
                path="dispatchTitle"
                label="Footer Dispatch Card Title"
                value={content.dispatchTitle || 'Student Safety & Emergency Contacts'}
                className="text-base font-bold text-white leading-snug block"
                as="h4"
              />
              <VisualEditableText
                pageKey="footer"
                path="dispatchDescription"
                label="Footer Dispatch Card Description"
                value={
                  content.dispatchDescription ||
                  'Immediate radio dispatch for mechanical sweepers, roadside first-aid marshals, or campus security escort during trail rides.'
                }
                isMultiline
                className="text-xs text-[#E2EFE7] mt-1.5 leading-relaxed block"
                as="p"
              />
            </div>

            <VisualEditableButton
              pageKey="footer"
              textPath="dispatchButtonText"
              urlPath="dispatchButtonLink"
              label="Footer Dispatch Button"
              buttonText={content.dispatchButtonText || 'Student Sign Up & Rentals'}
              buttonUrl={content.dispatchButtonLink || '/portal/egerton'}
              className="w-full bg-[#F47A20] hover:bg-[#E06810] text-white text-xs font-semibold py-3 px-5 rounded-full flex items-center justify-center gap-2 shadow-md shadow-[#F47A20]/30 transition-all uppercase tracking-wide text-center"
            >
              <span>{content.dispatchButtonText || 'Student Sign Up & Rentals'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </VisualEditableButton>

            <div className="pt-3 border-t border-white/10 flex flex-col gap-2.5 text-xs text-[#E2EFE7]">
              <div className="flex items-center gap-2 flex-wrap">
                <Shield className="w-3.5 h-3.5 text-[#F47A20] shrink-0" />
                <VisualEditableText
                  pageKey="footer"
                  path="emergencyCampusLabel"
                  label="Campus Security Label"
                  value={content.emergencyCampusLabel || 'Campus Security:'}
                  as="span"
                />
                <VisualEditableText
                  pageKey="footer"
                  path="emergencyContactCampus"
                  label="Campus Security Phone"
                  value={content.emergencyContactCampus || '+254 51 2217781 (Ext. 303)'}
                  className="text-white font-mono"
                  as="span"
                />
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <Phone className="w-3.5 h-3.5 text-[#7BAE72] shrink-0" />
                <VisualEditableText
                  pageKey="footer"
                  path="emergencyMedicalLabel"
                  label="Medical Standby Label"
                  value={content.emergencyMedicalLabel || 'Medical Standby:'}
                  as="span"
                />
                <VisualEditableText
                  pageKey="footer"
                  path="emergencyContactMedical"
                  label="Medical Standby Phone"
                  value={content.emergencyContactMedical || '+254 711 000 999'}
                  className="text-white font-mono"
                  as="span"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-12 mt-16 border-t border-white/15 flex flex-col sm:flex-row items-center justify-between gap-6 text-xs text-[#A5A89D]">
          <VisualEditableText
            pageKey="footer"
            path="copyrightText"
            label="Footer Copyright Text"
            value={
              content.copyrightText ||
              '© 2026 Egerton Campus Cruisers. Chartered Registered Student Club of Egerton University, Njoro, Kenya. Powered by Swift Pedals.'
            }
            className="text-center sm:text-left leading-relaxed"
            as="p"
          />

          <div className="flex flex-wrap items-center justify-center gap-6 font-medium text-[#E2EFE7]">
            {bottomLinks.map((link, idx) => (
              <Link
                key={idx}
                href={sanitizeCmsHref(link.href, '/egerton')}
                target={link.target || '_self'}
                className="hover:text-white transition-colors"
              >
                {link.label}
              </Link>
            ))}
            <VisualEditableCollectionTrigger
              pageKey="footer"
              path="bottomLinks"
              label="Legal & Bottom Links"
              kind="bottomLinks"
              items={bottomLinks}
              buttonText="Edit Legal Links"
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
