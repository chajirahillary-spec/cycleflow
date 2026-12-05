'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Bike, ArrowRight, Eye, Calendar, MapPin, Sparkles, ShieldCheck } from 'lucide-react';
import { PublicWebsiteSettings } from '@/lib/cms/types';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import BrandCrest from './BrandCrest';

interface WebsiteInactiveStateProps {
  settings: PublicWebsiteSettings;
  onBypassPreview?: () => void;
}

export default function WebsiteInactiveState({
  settings,
  onBypassPreview,
}: WebsiteInactiveStateProps) {
  const { content: settingsContent } = useEgertonPageCms('settings');
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  const brandTitle = settingsContent.brandTitle || 'Egerton Campus Cruisers';

  const crestSrc =
    settingsContent.alternateLogoUrl ||
    settingsContent.primaryLogoUrl ||
    '';

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [crestSrc]);

  return (
    <div className="min-h-screen bg-[#174D3A] text-white flex flex-col justify-between selection:bg-[#F47A20] selection:text-white relative overflow-hidden font-sans">
      {/* Subtle Background Glows */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] bg-[#F47A20]/15 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-[500px] h-[500px] bg-[#7BAE72]/20 rounded-full blur-[130px] pointer-events-none" />

      {/* Top Header */}
      <header className="relative z-10 max-w-6xl mx-auto w-full px-6 py-8 flex items-center justify-between border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#F47A20] flex items-center justify-center shadow-lg shadow-[#F47A20]/30 p-1.5 overflow-hidden">
            {crestSrc && !logoLoadFailed ? (
              <img
                src={crestSrc}
                alt={`${brandTitle} Logo`}
                className="w-full h-full object-contain"
                onError={() => setLogoLoadFailed(true)}
              />
            ) : (
              <BrandCrest variant="light" title={`${brandTitle} Crest`} />
            )}
          </div>
          <div>
            <div className="font-bold text-base tracking-tight text-white flex items-center gap-2">
              {brandTitle}
              <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                Staging
              </span>
            </div>
            <div className="text-xs text-[#E2EFE7]">
              {settingsContent.brandSubtitle || 'Njoro Main Campus, Nakuru County'}
            </div>
          </div>
        </div>

        <Link
          href="/portal/egerton"
          className="text-xs font-semibold px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-[#E2EFE7] hover:text-white border border-white/15 transition-colors flex items-center gap-1.5"
        >
          <span>Rider Portal</span>
          <ArrowRight className="w-3.5 h-3.5 text-[#F47A20]" />
        </Link>
      </header>

      {/* Main Content */}
      <main className="relative z-10 max-w-3xl mx-auto w-full px-6 py-16 text-center flex flex-col items-center">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F47A20]/20 text-[#FFEDE0] border border-[#F47A20]/40 text-xs font-medium mb-6">
          <Sparkles className="w-3.5 h-3.5 text-[#F47A20]" />
          <span>Launch Calibration In Progress</span>
        </div>

        <h1 className="text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-white leading-[1.15] mb-6">
          {settings.comingSoonTitle || 'Riding into the Great Rift Valley Soon.'}
        </h1>

        <p className="text-base sm:text-lg text-[#E2EFE7] leading-relaxed max-w-2xl mb-10">
          {settings.comingSoonMessage ||
            'The official public showcase for Egerton Campus Cruisers is undergoing final calibration by our student collective. High-speed bike rentals and station operations remain active.'}
        </p>

        {/* Feature Grid / Portal Access Card */}
        <div className="w-full bg-[#0F3628]/95 backdrop-blur-xl border border-white/15 rounded-2xl p-6 sm:p-8 mb-10 text-left shadow-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/10">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#F47A20]">
                Student Notice
              </span>
              <h3 className="text-lg font-bold text-white mt-0.5">Need a Bike on Campus Today?</h3>
              <p className="text-xs text-[#E2EFE7] mt-1">
                Student rentals, smart QR unlocks, and M-Pesa top-ups are operational on the Rider Portal.
              </p>
            </div>
            <Link
              href="/portal/egerton"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#F47A20] hover:bg-[#E06810] text-white font-semibold text-sm shadow-lg shadow-[#F47A20]/30 hover:scale-[1.02] active:scale-[0.98] transition-all whitespace-nowrap uppercase tracking-wider"
            >
              <Bike className="w-4 h-4" />
              <span>Open Rider Portal</span>
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-6">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-[#F47A20] shrink-0">
                <MapPin className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-white">Active Stations</div>
                <div className="text-[11px] text-[#A5A89D]">Kilimo Hall &amp; Gate A</div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-[#7BAE72] shrink-0">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-white">Operating Hours</div>
                <div className="text-[11px] text-[#A5A89D]">Daily 07:00 – 19:30 EAT</div>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-[#F47A20] shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-white">Rates</div>
                <div className="text-[11px] text-[#A5A89D]">From 50 KES/hr • Free Helmets</div>
              </div>
            </div>
          </div>
        </div>

        {/* Admin Preview Bypass Link */}
        {onBypassPreview && (
          <button
            type="button"
            onClick={onBypassPreview}
            className="inline-flex items-center gap-2 text-xs text-[#A5A89D] hover:text-white transition-colors underline underline-offset-4"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Authorized Administrator? Click to Preview Staged Website</span>
          </button>
        )}
      </main>

      {/* Footer */}
      <footer className="relative z-10 max-w-6xl mx-auto w-full px-6 py-6 text-center border-t border-white/10 text-xs text-[#A5A89D]">
        <p>&copy; 2025 Egerton Campus Cruisers. Chartered Student Club of Egerton University, Njoro, Kenya.</p>
      </footer>
    </div>
  );
}
