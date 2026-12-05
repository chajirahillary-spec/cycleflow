'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import ModalShell from '@/components/ui/ModalShell';
import { getWalletTermsDocument, type WalletTermsDocument } from '@/lib/wallet/terms';
import { AlertTriangle, CheckCircle2, FileText, Loader2 } from 'lucide-react';

export default function WalletTermsModal({
  isOpen,
  onClose,
  version,
  termsDocument,
  organizationName,
  organizationSlug,
  supportPhone,
  supportEmail,
  alreadyAccepted,
  acceptedAt,
  onAccept,
}: {
  isOpen: boolean;
  onClose: () => void;
  version: string;
  termsDocument?: WalletTermsDocument | null;
  organizationName: string;
  organizationSlug?: string | null;
  supportPhone?: string | null;
  supportEmail?: string | null;
  alreadyAccepted: boolean;
  acceptedAt?: string | null;
  onAccept: (version: string) => Promise<void>;
}) {
  const doc = termsDocument && termsDocument.sections?.length ? termsDocument : getWalletTermsDocument(version);
  const fullTermsHref = `/wallet-terms?${new URLSearchParams({
    ...(organizationSlug ? { org: organizationSlug } : {}),
    version: doc.version,
  }).toString()}`;
  const [checked, setChecked] = useState(alreadyAccepted);
  const [submitting, setSubmitting] = useState(false);

  const handleAccept = async () => {
    setSubmitting(true);
    try {
      await onAccept(doc.version);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={() => !submitting && onClose()}
      title={doc.title}
      subtitle={`${organizationName} • Version ${doc.version} (Effective ${doc.effectiveDate})`}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4 text-xs">
        {doc.legalReviewStatus === 'COUNSEL_REVIEWED' ? (
          <div className="p-3 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/25 text-[#087F5B] flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Prepaid Credit Terms (v{doc.version}) — marked as reviewed by legal counsel
              {doc.legalCounselNote ? `: ${doc.legalCounselNote}` : '.'}
            </span>
          </div>
        ) : (
          <div className="p-3 rounded-xl bg-[#FFF6E3] border border-[#B7791F]/25 text-[#9C6514] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Operational Prepaid Credit Terms (v{doc.version}) — sections marked &ldquo;Legal Review&rdquo; remain
              subject to formal verification by a qualified Kenyan legal practitioner.
            </span>
          </div>
        )}

        {(supportPhone || supportEmail) && (
          <div className="p-3 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-[#17201D]">
              {organizationName} Wallet Support Contact:
            </span>
            <span className="font-mono text-[#087F5B]">
              {[supportPhone, supportEmail].filter(Boolean).join(' • ')}
            </span>
          </div>
        )}

        <div className="max-h-72 overflow-y-auto pr-1 space-y-3">
          {doc.sections.map((section) => (
            <div key={section.id} className="p-3.5 rounded-xl bg-white border border-[#E2E5E2] space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-bold text-[#17201D]">{section.heading}</h4>
                {section.requiresLegalReview && (
                  <span className="px-2 py-0.5 rounded-full bg-[#FFF6E3] text-[#B7791F] text-[10px] font-bold">
                    Legal Review Pending
                  </span>
                )}
              </div>
              <p className="text-[11px] font-semibold text-[#087F5B]">{section.summary}</p>
              {section.body.map((p, i) => (
                <p key={i} className="text-[#3E4A45] leading-relaxed">
                  {p}
                </p>
              ))}
            </div>
          ))}
        </div>

        {alreadyAccepted ? (
          <div className="p-3 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/20 text-[#087F5B] flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="w-4 h-4" />
              Accepted v{doc.version}
              {acceptedAt ? ` on ${new Date(acceptedAt).toLocaleString('en-KE')}` : ''}
            </span>
            <Link href={fullTermsHref} target="_blank" className="underline font-bold">
              Open Full Page
            </Link>
          </div>
        ) : (
          <div className="space-y-3 pt-1 border-t border-[#E2E5E2]">
            <label className="flex items-start gap-2 cursor-pointer text-[#17201D]">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="mt-0.5 accent-[#087F5B]"
              />
              <span>
                I have read and accept the <strong>Digital Wallet Terms of Service (v{doc.version})</strong> for{' '}
                <strong>{organizationName}</strong> and acknowledge the{' '}
                <Link href="/privacy" target="_blank" className="text-[#087F5B] underline font-semibold">
                  Cycleflow Privacy Policy
                </Link>
                .
              </span>
            </label>

            <div className="flex items-center justify-between gap-2">
              <Link
                href={fullTermsHref}
                target="_blank"
                className="inline-flex items-center gap-1 text-[#087F5B] font-semibold hover:underline"
              >
                <FileText className="w-3.5 h-3.5" /> Printable Terms Page
              </Link>
              <button
                type="button"
                disabled={!checked || submitting}
                onClick={() => void handleAccept()}
                className="px-4 py-2 rounded-xl bg-[#174A3A] hover:bg-[#0E2E25] text-white font-bold disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Accept Wallet Terms (v{doc.version})
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
