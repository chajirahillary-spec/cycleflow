'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import StatusBadge from '@/components/ui/StatusBadge';
import { TableSkeleton } from '@/components/common/Skeleton';
import { useToast } from '@/context/ToastContext';
import {
  CURRENT_WALLET_TERMS_VERSION,
  getWalletTermsDocument,
  type WalletTermsDocument,
  type WalletTermsLegalReviewStatus,
  type WalletTermsSection,
} from '@/lib/wallet/terms';
import {
  FileText,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Eye,
  Pencil,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  History,
  Save,
  Loader2,
  Copy,
} from 'lucide-react';

interface TermsVersionItem {
  version: string;
  source: 'ORG_CUSTOM' | 'PLATFORM_ARCHIVE' | 'PLATFORM_DEFAULT';
  isActive: boolean;
  acceptanceCount: number;
  effectiveDate: string;
  legalReviewStatus: WalletTermsLegalReviewStatus;
  title: string;
  changeNote: string | null;
  updatedByEmail: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  document: WalletTermsDocument;
}

interface TermsApiPayload {
  success: boolean;
  walletEntitled: boolean;
  businessName: string;
  businessSlug: string;
  canEdit: boolean;
  activeVersion: string;
  suggestedNextVersion: string;
  activeDocument: WalletTermsDocument;
  versions: TermsVersionItem[];
}

interface SectionDraft {
  id: string;
  heading: string;
  summary: string;
  bodyText: string;
  requiresLegalReview: boolean;
  legalReviewNote: string;
}

interface TermsDraft {
  version: string;
  effectiveDate: string;
  legalReviewStatus: WalletTermsLegalReviewStatus;
  legalCounselNote: string;
  title: string;
  subtitle: string;
  sections: SectionDraft[];
}

function docToDraft(doc: WalletTermsDocument, overrideVersion?: string): TermsDraft {
  return {
    version: overrideVersion ?? doc.version,
    effectiveDate: doc.effectiveDate || new Date().toISOString().slice(0, 10),
    legalReviewStatus: doc.legalReviewStatus || 'DRAFT_PENDING_KENYAN_COUNSEL_REVIEW',
    legalCounselNote: doc.legalCounselNote || '',
    title: doc.title,
    subtitle: doc.subtitle,
    sections: doc.sections.map((s) => ({
      id: s.id,
      heading: s.heading,
      summary: s.summary,
      bodyText: s.body.join('\n\n'),
      requiresLegalReview: s.requiresLegalReview,
      legalReviewNote: s.legalReviewNote || '',
    })),
  };
}

function draftToPayload(draft: TermsDraft): WalletTermsDocument {
  const sections: WalletTermsSection[] = draft.sections.map((s, idx) => ({
    id: s.id || `section-${idx + 1}`,
    heading: s.heading.trim(),
    summary: s.summary.trim(),
    body: s.bodyText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean),
    requiresLegalReview: s.requiresLegalReview,
    ...(s.legalReviewNote.trim() ? { legalReviewNote: s.legalReviewNote.trim() } : {}),
  }));

  return {
    version: draft.version.trim(),
    effectiveDate: draft.effectiveDate.trim(),
    legalReviewStatus: draft.legalReviewStatus,
    ...(draft.legalCounselNote.trim() ? { legalCounselNote: draft.legalCounselNote.trim() } : {}),
    title: draft.title.trim(),
    subtitle: draft.subtitle.trim(),
    sections,
  };
}

export default function WalletTermsManager({
  authHeaders,
  walletEntitled,
  canManageSettings,
}: {
  authHeaders: () => Promise<Record<string, string>>;
  walletEntitled: boolean;
  canManageSettings: boolean;
}) {
  const { showSuccess, showError } = useToast();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<TermsApiPayload | null>(null);
  const [draft, setDraft] = useState<TermsDraft | null>(null);
  const [publishMode, setPublishMode] = useState<'PUBLISH_NEW_VERSION' | 'AMEND_DRAFT'>('PUBLISH_NEW_VERSION');
  const [changeNote, setChangeNote] = useState('');
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [saving, setSaving] = useState(false);
  const [activatingVersion, setActivatingVersion] = useState<string | null>(null);
  const [inspectHistoryItem, setInspectHistoryItem] = useState<TermsVersionItem | null>(null);

  const loadTerms = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/wallet/terms', { headers, cache: 'no-store' });
      const json = (await res.json()) as TermsApiPayload & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Failed to load Wallet Terms of Service.');
      setData(json);
      setDraft(docToDraft(json.activeDocument, json.suggestedNextVersion));
      setPublishMode('PUBLISH_NEW_VERSION');
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Unable to load Wallet Terms.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, showError]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTerms();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadTerms]);

  const activeVersionMeta = data?.versions.find((v) => v.version === data.activeVersion) || null;
  const canAmendInPlace = Boolean(
    activeVersionMeta &&
      activeVersionMeta.source === 'ORG_CUSTOM' &&
      activeVersionMeta.acceptanceCount === 0
  );

  const handleModeSwitch = (nextMode: 'PUBLISH_NEW_VERSION' | 'AMEND_DRAFT') => {
    setPublishMode(nextMode);
    if (!draft || !data) return;
    if (nextMode === 'AMEND_DRAFT') {
      setDraft({ ...draft, version: data.activeVersion });
    } else {
      setDraft({ ...draft, version: data.suggestedNextVersion });
    }
  };

  const handleSectionChange = (idx: number, patch: Partial<SectionDraft>) => {
    if (!draft) return;
    const nextSections = draft.sections.map((sec, i) => (i === idx ? { ...sec, ...patch } : sec));
    setDraft({ ...draft, sections: nextSections });
  };

  const handleMoveSection = (idx: number, delta: -1 | 1) => {
    if (!draft) return;
    const target = idx + delta;
    if (target < 0 || target >= draft.sections.length) return;
    const copy = [...draft.sections];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    setDraft({ ...draft, sections: copy });
  };

  const handleAddSection = () => {
    if (!draft) return;
    const letter = String.fromCharCode(65 + Math.min(draft.sections.length, 25));
    setDraft({
      ...draft,
      sections: [
        ...draft.sections,
        {
          id: `custom-section-${Date.now().toString(36)}`,
          heading: `${letter}. New Policy Clause`,
          summary: 'Brief plain-language summary for customers.',
          bodyText: 'Enter the full clause text here. Separate multiple paragraphs with a blank line.',
          requiresLegalReview: false,
          legalReviewNote: '',
        },
      ],
    });
  };

  const handleRemoveSection = (idx: number) => {
    if (!draft || draft.sections.length <= 1) {
      showError('At least one Terms of Service section is required.');
      return;
    }
    setDraft({
      ...draft,
      sections: draft.sections.filter((_, i) => i !== idx),
    });
  };

  const handleLoadTemplate = (sourceDoc: WalletTermsDocument, label: string) => {
    if (!data) return;
    const targetVer = publishMode === 'AMEND_DRAFT' && canAmendInPlace ? data.activeVersion : data.suggestedNextVersion;
    setDraft(docToDraft(sourceDoc, targetVer));
    setChangeNote(`Loaded text from ${label} into draft editor`);
    showSuccess(`Loaded "${label}" into the editor. Review and save when ready.`);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft || !data) return;
    setSaving(true);
    try {
      const headers = await authHeaders();
      const payload = draftToPayload(draft);
      const res = await fetch('/api/wallet/terms', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          action: 'SAVE_TERMS',
          mode: publishMode,
          changeNote,
          document: payload,
        }),
      });
      const json = (await res.json()) as TermsApiPayload & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not save Terms of Service.');
      setData(json);
      setDraft(docToDraft(json.activeDocument, json.suggestedNextVersion));
      setPublishMode('PUBLISH_NEW_VERSION');
      setChangeNote('');
      showSuccess(
        publishMode === 'AMEND_DRAFT'
          ? `Updated active draft Terms v${json.activeVersion}.`
          : `Published Digital Wallet Terms v${json.activeVersion}.`
      );
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to save Terms of Service.');
    } finally {
      setSaving(false);
    }
  };

  const handleActivateVersion = async (version: string) => {
    setActivatingVersion(version);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/wallet/terms', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          action: 'ACTIVATE_VERSION',
          version,
        }),
      });
      const json = (await res.json()) as TermsApiPayload & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Failed to switch active Terms version.');
      setData(json);
      setDraft(docToDraft(json.activeDocument, json.suggestedNextVersion));
      setPublishMode('PUBLISH_NEW_VERSION');
      showSuccess(`Switched active Digital Wallet Terms to v${version}.`);
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Unable to activate version.');
    } finally {
      setActivatingVersion(null);
    }
  };

  if (loading || !data || !draft) {
    return <TableSkeleton rows={6} cols={4} />;
  }

  const canEdit = canManageSettings && data.canEdit && walletEntitled;
  const previewDoc = draftToPayload(draft);
  const publicTermsHref = `/wallet-terms?org=${encodeURIComponent(data.businessSlug)}&version=${encodeURIComponent(
    data.activeVersion
  )}`;

  return (
    <div className="space-y-6">
      {/* Header Status Card */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EAF7F2] border border-[#087F5B]/20 text-[#087F5B] text-xs font-bold font-mono">
              <FileText className="w-3.5 h-3.5" /> Active: v{data.activeVersion}
            </span>
            <StatusBadge
              label={
                data.activeDocument.legalReviewStatus === 'COUNSEL_REVIEWED'
                  ? 'Counsel Reviewed'
                  : 'Pending Legal Counsel Review'
              }
              tone={data.activeDocument.legalReviewStatus === 'COUNSEL_REVIEWED' ? 'emerald' : 'amber'}
            />
            {activeVersionMeta && (
              <span className="text-xs font-mono text-[#68736F]">
                {activeVersionMeta.acceptanceCount} customer acceptance(s)
              </span>
            )}
          </div>
          <p className="text-xs text-[#68736F]">
            Customize the Digital Wallet Terms of Service shown to customers during onboarding and M-Pesa deposits.
            Previously accepted versions are preserved permanently for legal auditability.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href={publicTermsHref}
            target="_blank"
            className="px-3 py-2 rounded-xl border border-[#E2E5E2] bg-[#FDFBF7] hover:bg-stone-100 text-xs font-bold text-[#17201D] inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#087F5B]" /> View Live Page
          </Link>
          <div className="inline-flex rounded-xl border border-[#E2E5E2] overflow-hidden bg-[#FDFBF7]">
            <button
              type="button"
              onClick={() => setViewMode('edit')}
              className={`px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                viewMode === 'edit' ? 'bg-[#174A3A] text-white' : 'text-[#68736F] hover:text-[#17201D]'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" /> Edit
            </button>
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`px-3 py-2 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                viewMode === 'preview' ? 'bg-[#174A3A] text-white' : 'text-[#68736F] hover:text-[#17201D]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
          </div>
        </div>
      </div>

      {!walletEntitled && (
        <div className="p-4 rounded-xl bg-[#FFF6E3] border border-[#B7791F]/25 text-xs text-[#9C6514] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Editing custom Terms of Service becomes available once Digital Wallet access is approved for this
            organization.
          </span>
        </div>
      )}

      {viewMode === 'preview' ? (
        /* Live Customer Preview */
        <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-7 space-y-5 max-w-4xl">
          <div className="border-b border-[#E2E5E2] pb-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded-full bg-[#EAF7F2] text-[#087F5B] text-xs font-bold font-mono">
                Preview Draft • v{previewDoc.version}
              </span>
              <span className="text-xs font-mono text-[#68736F]">Effective: {previewDoc.effectiveDate}</span>
            </div>
            <h3 className="text-lg font-bold text-[#17201D]">{previewDoc.title}</h3>
            {previewDoc.subtitle && <p className="text-xs text-[#68736F] leading-relaxed">{previewDoc.subtitle}</p>}
          </div>

          <div className="space-y-4">
            {previewDoc.sections.map((sec) => (
              <div key={sec.id} className="p-4 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2] space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-[#17201D] text-sm">{sec.heading}</h4>
                  {sec.requiresLegalReview && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FFF6E3] text-[#B7791F] text-[10px] font-bold">
                      Requires Legal Review
                    </span>
                  )}
                </div>
                <p className="font-semibold text-[#087F5B]">{sec.summary}</p>
                {sec.body.map((para, pIdx) => (
                  <p key={pIdx} className="text-[#3E4A45] leading-relaxed">
                    {para}
                  </p>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* Interactive Terms Editor */
        <form onSubmit={handleSave} className="space-y-5">
          {/* Publishing & Versioning Controls */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E5E2] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#17201D]">Document Metadata &amp; Publishing</h3>
                <p className="text-[11px] text-[#68736F]">
                  Edit anytime. Publishing a new version preserves past customer acceptances and prompts customers to
                  accept the updated version on their next deposit.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    handleLoadTemplate(getWalletTermsDocument(CURRENT_WALLET_TERMS_VERSION), 'Platform Default Template')
                  }
                  className="px-3 py-1.5 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] hover:bg-stone-100 text-xs font-semibold text-[#17201D] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#68736F]" /> Reset Draft to Default Template
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-[#68736F] mb-1">Save Mode</label>
                <select
                  disabled={!canEdit}
                  value={publishMode}
                  onChange={(e) =>
                    handleModeSwitch(e.target.value as 'PUBLISH_NEW_VERSION' | 'AMEND_DRAFT')
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] font-semibold"
                >
                  <option value="PUBLISH_NEW_VERSION">Publish New Version (Recommended)</option>
                  <option value="AMEND_DRAFT" disabled={!canAmendInPlace}>
                    Amend Current Version in Place{!canAmendInPlace ? ' (Locked)' : ''}
                  </option>
                </select>
                {!canAmendInPlace && (
                  <p className="text-[10px] text-[#68736F] mt-1">
                    {activeVersionMeta?.source !== 'ORG_CUSTOM'
                      ? 'Baseline template cannot be overwritten; save creates your custom version.'
                      : 'Already accepted by customers — must publish a new version.'}
                  </p>
                )}
              </div>

              <div>
                <label className="block font-semibold text-[#68736F] mb-1">Version Identifier</label>
                <input
                  type="text"
                  required
                  disabled={!canEdit || publishMode === 'AMEND_DRAFT'}
                  value={draft.version}
                  onChange={(e) => setDraft({ ...draft, version: e.target.value })}
                  placeholder="2026.11-v2"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] font-mono bg-[#FDFBF7] disabled:opacity-60"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#68736F] mb-1">Effective Date</label>
                <input
                  type="date"
                  required
                  disabled={!canEdit}
                  value={draft.effectiveDate}
                  onChange={(e) => setDraft({ ...draft, effectiveDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] font-mono bg-[#FDFBF7]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#68736F] mb-1">Legal Review Status</label>
                <select
                  disabled={!canEdit}
                  value={draft.legalReviewStatus}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      legalReviewStatus: e.target.value as WalletTermsLegalReviewStatus,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] font-semibold"
                >
                  <option value="DRAFT_PENDING_KENYAN_COUNSEL_REVIEW">Pending Kenyan Counsel Review</option>
                  <option value="COUNSEL_REVIEWED">Counsel Reviewed &amp; Approved</option>
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-[#68736F] mb-1">Document Title</label>
                <input
                  type="text"
                  required
                  disabled={!canEdit}
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] font-semibold"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#68736F] mb-1">
                  Revision / Change Note (internal audit log)
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder="e.g., Updated refund turnaround & support hotline"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7]"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-[#68736F] mb-1">Subtitle / Overview</label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={draft.subtitle}
                  onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#68736F] mb-1">
                  Counsel Review Reference (optional)
                </label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={draft.legalCounselNote}
                  onChange={(e) => setDraft({ ...draft, legalCounselNote: e.target.value })}
                  placeholder="e.g., Reviewed by Wakili & Co Advocates on 2026-11-29"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7]"
                />
              </div>
            </div>
          </div>

          {/* Sections Editor */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#17201D]">
                Terms Clauses &amp; Sections ({draft.sections.length})
              </h3>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleAddSection}
                  className="px-3 py-1.5 rounded-xl bg-white border border-[#E2E5E2] hover:bg-stone-50 text-xs font-bold text-[#17201D] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#087F5B]" /> Add Section
                </button>
              )}
            </div>

            {draft.sections.map((sec, idx) => (
              <div
                key={sec.id}
                className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-5 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E5E2] pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-[#F4F6F4] font-mono text-[11px] font-bold text-[#17201D]">
                      #{idx + 1}
                    </span>
                    <span className="font-bold text-[#17201D] truncate max-w-md">{sec.heading || 'Untitled Section'}</span>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveSection(idx, -1)}
                        className="p-1.5 rounded-lg border border-[#E2E5E2] hover:bg-stone-50 disabled:opacity-40 cursor-pointer"
                        title="Move section up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.sections.length - 1}
                        onClick={() => handleMoveSection(idx, 1)}
                        className="p-1.5 rounded-lg border border-[#E2E5E2] hover:bg-stone-50 disabled:opacity-40 cursor-pointer"
                        title="Move section down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={draft.sections.length <= 1}
                        onClick={() => handleRemoveSection(idx)}
                        className="p-1.5 rounded-lg border border-[#E2E5E2] text-[#C24141] hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                        title="Remove section"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#68736F] mb-1">Section Heading</label>
                    <input
                      type="text"
                      required
                      disabled={!canEdit}
                      value={sec.heading}
                      onChange={(e) => handleSectionChange(idx, { heading: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#68736F] mb-1">Plain-Language Summary</label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={sec.summary}
                      onChange={(e) => handleSectionChange(idx, { summary: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#68736F] mb-1">
                    Clause Body Paragraphs (separate multiple paragraphs with a blank line)
                  </label>
                  <textarea
                    rows={4}
                    required
                    disabled={!canEdit}
                    value={sec.bodyText}
                    onChange={(e) => handleSectionChange(idx, { bodyText: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] leading-relaxed"
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-3 items-start pt-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-[#17201D] font-semibold">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={sec.requiresLegalReview}
                      onChange={(e) =>
                        handleSectionChange(idx, { requiresLegalReview: e.target.checked })
                      }
                      className="accent-[#087F5B]"
                    />
                    <span>Flag section as &ldquo;Requires Kenyan Legal Review&rdquo;</span>
                  </label>
                  {sec.requiresLegalReview && (
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={sec.legalReviewNote}
                      onChange={(e) => handleSectionChange(idx, { legalReviewNote: e.target.value })}
                      placeholder="Optional legal counsel scope note…"
                      className="w-full px-3 py-1.5 rounded-lg border border-[#E2E5E2] bg-[#FDFBF7] text-[11px]"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>

          {canEdit && (
            <div className="sticky bottom-4 z-10 bg-white/95 backdrop-blur border border-[#E2E5E2] rounded-xl p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#68736F]">
                Target version:{' '}
                <strong className="font-mono text-[#17201D]">v{draft.version || '—'}</strong> •{' '}
                <span>{draft.sections.length} section(s)</span>
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className="px-3.5 py-2 rounded-xl border border-[#E2E5E2] bg-white hover:bg-stone-50 text-xs font-bold text-[#17201D] cursor-pointer"
                >
                  Preview Customer View
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#174A3A] hover:bg-[#0E2E25] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  {saving
                    ? 'Saving…'
                    : publishMode === 'AMEND_DRAFT'
                    ? `Update Active v${draft.version}`
                    : `Publish Terms v${draft.version}`}
                </button>
              </div>
            </div>
          )}
        </form>
      )}

      {/* Version History Archive */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E5E2] bg-[#F8F9F8] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#17201D] inline-flex items-center gap-2">
            <History className="w-4 h-4 text-[#087F5B]" /> Version History &amp; Acceptance Audit
          </h3>
          <span className="text-xs text-[#68736F]">{data.versions.length} version(s)</span>
        </div>
        <div className="divide-y divide-[#E2E5E2]">
          {data.versions.map((ver) => (
            <div
              key={ver.version}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-[#17201D]">v{ver.version}</span>
                  {ver.isActive && <StatusBadge label="Active" tone="emerald" />}
                  <StatusBadge
                    label={ver.source === 'ORG_CUSTOM' ? 'Custom Org Version' : 'Platform Baseline'}
                    tone={ver.source === 'ORG_CUSTOM' ? 'blue' : 'slate'}
                  />
                  <span className="text-[11px] font-mono text-[#68736F]">
                    {ver.acceptanceCount} accepted
                  </span>
                </div>
                <p className="font-semibold text-[#17201D]">{ver.title}</p>
                <p className="text-[11px] text-[#68736F]">
                  Effective {ver.effectiveDate}
                  {ver.updatedByEmail ? ` • By ${ver.updatedByEmail}` : ''}
                  {ver.changeNote ? ` • ${ver.changeNote}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setInspectHistoryItem(inspectHistoryItem?.version === ver.version ? null : ver)
                  }
                  className="px-3 py-1.5 rounded-lg border border-[#E2E5E2] bg-white hover:bg-stone-50 font-semibold text-[#17201D] cursor-pointer"
                >
                  {inspectHistoryItem?.version === ver.version ? 'Hide Clauses' : 'Inspect'}
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleLoadTemplate(ver.document, `v${ver.version}`)}
                    className="px-3 py-1.5 rounded-lg border border-[#E2E5E2] bg-white hover:bg-stone-50 font-semibold text-[#17201D] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" /> Edit Copy
                  </button>
                )}
                {canEdit && !ver.isActive && (
                  <button
                    type="button"
                    disabled={activatingVersion === ver.version}
                    onClick={() => void handleActivateVersion(ver.version)}
                    className="px-3 py-1.5 rounded-lg bg-[#174A3A] hover:bg-[#0E2E25] text-white font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    {activatingVersion === ver.version ? 'Switching…' : 'Set Active'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {inspectHistoryItem && (
          <div className="p-4 bg-[#FDFBF7] border-t border-[#E2E5E2] space-y-2.5 text-xs">
            <div className="flex items-center justify-between font-bold text-[#17201D]">
              <span>Clauses in v{inspectHistoryItem.version}</span>
              <span className="font-mono text-[#68736F]">
                {inspectHistoryItem.document.sections.length} section(s)
              </span>
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              {inspectHistoryItem.document.sections.map((s) => (
                <div key={s.id} className="p-3 rounded-lg bg-white border border-[#E2E5E2] space-y-1">
                  <p className="font-bold text-[#17201D]">{s.heading}</p>
                  <p className="text-[11px] text-[#087F5B]">{s.summary}</p>
                  <p className="text-[11px] text-[#68736F] line-clamp-3">{s.body.join(' ')}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
