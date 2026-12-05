import React from 'react';
import Link from 'next/link';
import { getWalletTermsDocument, CURRENT_WALLET_TERMS_VERSION } from '@/lib/wallet/terms';
import { getOrgWalletConfigBundle } from '@/lib/wallet/config';
import { resolveOrgWalletTermsDocument } from '@/lib/wallet/termsServer';
import { resolvePortalBusiness } from '@/lib/mpesa/business';
import { ShieldCheck, AlertTriangle, FileText, CheckCircle2 } from 'lucide-react';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Digital Wallet Terms of Service | Cycleflow',
  description: 'Cycleflow Digital Wallet Terms of Service covering prepaid rental credit, M-Pesa deposits, refunds, and governance.',
};

export default async function WalletTermsPage({
  searchParams,
}: {
  searchParams: Promise<{ version?: string; org?: string }>;
}) {
  const sp = await searchParams;
  const orgSlug = String(sp?.org || '').trim();
  const orgBusiness = orgSlug ? await resolvePortalBusiness(orgSlug).catch(() => null) : null;
  let doc = getWalletTermsDocument(sp?.version || CURRENT_WALLET_TERMS_VERSION);
  if (orgBusiness) {
    const requestedVersion = sp?.version?.trim()
      ? sp.version.trim()
      : (await getOrgWalletConfigBundle(orgBusiness.id).catch(() => null))?.orgSettings.termsVersion ||
        CURRENT_WALLET_TERMS_VERSION;
    doc = await resolveOrgWalletTermsDocument(orgBusiness.id, requestedVersion);
  }

  return (
    <main className="min-h-screen bg-[#FDFBF7] text-[#17201D] py-10 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-white border border-[#E2E5E2] rounded-2xl p-6 sm:p-8 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF7F2] border border-[#087F5B]/20 text-[#087F5B] text-xs font-bold">
                <FileText className="w-3.5 h-3.5" /> Version {doc.version}
              </span>
              {orgBusiness?.name && (
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#F4F6F4] border border-[#E2E5E2] text-[#17201D] text-xs font-semibold">
                  {orgBusiness.name}
                </span>
              )}
            </div>
            <span className="text-xs font-mono text-[#68736F]">Effective: {doc.effectiveDate}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#17201D]">{doc.title}</h1>
          <p className="text-sm text-[#68736F] leading-relaxed">{doc.subtitle}</p>

          {doc.legalReviewStatus === 'COUNSEL_REVIEWED' ? (
            <div className="bg-[#EAF7F2] border border-[#087F5B]/25 rounded-xl p-4 text-xs text-[#087F5B] flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Legal Counsel Reviewed:</strong> Marked as reviewed by organization legal counsel.
                {'legalCounselNote' in doc && doc.legalCounselNote ? ` (${doc.legalCounselNote})` : ''}
              </div>
            </div>
          ) : (
            <div className="bg-[#FFF6E3] border border-[#B7791F]/25 rounded-xl p-4 text-xs text-[#9C6514] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Legal Review Notice ({doc.legalReviewStatus}):</strong> Sections marked with a review badge
                must be vetted and formally approved by a qualified Kenyan legal practitioner (covering CBK NPS
                classification, Consumer Protection Act refund rights, organization wind-down balances, and Data
                Protection Act compliance) before production legal reliance.
              </div>
            </div>
          )}
        </div>

        <div className="space-y-4">
          {doc.sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-base font-bold text-[#17201D]">{section.heading}</h2>
                {section.requiresLegalReview && (
                  <span className="px-2 py-0.5 rounded-full bg-[#FFF6E3] border border-[#B7791F]/25 text-[#B7791F] text-[10px] font-bold uppercase tracking-wide">
                    Requires Kenyan Legal Review
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold text-[#087F5B]">{section.summary}</p>
              <div className="space-y-2 text-xs sm:text-sm text-[#3E4A45] leading-relaxed">
                {section.body.map((para, i) => (
                  <p key={i}>{para}</p>
                ))}
              </div>
              {section.legalReviewNote && (
                <p className="text-[11px] bg-[#FDFBF7] border border-[#E2E5E2] rounded-lg px-3 py-2 text-[#68736F]">
                  <strong>Counsel Scope:</strong> {section.legalReviewNote}
                </p>
              )}
            </section>
          ))}
        </div>

        <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#68736F]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#087F5B]" /> Historical versions remain preserved immutably.
          </span>
          <div className="flex items-center gap-4 font-semibold text-[#087F5B]">
            <Link href="/privacy" className="hover:underline">
              Cycleflow Privacy Policy
            </Link>
            <Link href="/" className="hover:underline">
              Back to Cycleflow
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
