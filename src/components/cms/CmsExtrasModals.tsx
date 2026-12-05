'use client';

import React, { useState, useEffect } from 'react';
import { useEgertonCmsGlobal, useEgertonPageCms } from '@/context/EgertonCmsContext';
import {
  CmsAuditLog,
  CmsRevision,
  fetchCmsAuditLogs,
  fetchCmsRevisions,
} from '@/lib/cms/egertonCmsService';
import GalleryPickerModal from '@/components/cms/gallery/GalleryPickerModal';
import {
  X,
  Upload,
  Save,
  History,
  RotateCcw,
  FileText,
  CheckCircle2,
  Trash2,
  Palette,
  Image as GalleryPhotoIcon,
} from 'lucide-react';

// ── GLOBAL BRANDING & LOGO SYNCHRONIZATION MODAL ─────────────────────────────

export function CmsBrandingModal() {
  const {
    organisationId,
    activeModal,
    closeModal,
    patchFieldsDirectly,
    uploadImageFile,
    canPublish,
    saving,
  } = useEgertonCmsGlobal();

  const { content: settings } = useEgertonPageCms('settings');
  const [form, setForm] = useState({
    brandTitle: '',
    brandSubtitle: '',
    primaryLogoUrl: '',
    mobileLogoUrl: '',
    alternateLogoUrl: '',
    faviconUrl: '',
    ogImageUrl: '',
    primaryColor: '#F47A20',
    secondaryColor: '#174D3A',
  });
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [galleryField, setGalleryField] = useState<keyof typeof form | null>(null);

  useEffect(() => {
    if (activeModal?.type === 'branding') {
      setForm({
        brandTitle: settings.brandTitle || 'Egerton Campus Cruisers',
        brandSubtitle: settings.brandSubtitle || 'Egerton University',
        primaryLogoUrl: settings.primaryLogoUrl || '',
        mobileLogoUrl: settings.mobileLogoUrl || '',
        alternateLogoUrl: settings.alternateLogoUrl || '',
        faviconUrl: settings.faviconUrl || '/favicon.ico',
        ogImageUrl: settings.ogImageUrl || '',
        primaryColor: settings.primaryColor || '#F47A20',
        secondaryColor: settings.secondaryColor || '#174D3A',
      });
    }
  }, [activeModal, settings]);

  if (!activeModal || activeModal.type !== 'branding') return null;

  const handleUpload = async (field: keyof typeof form, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingField(field);
      const url = await uploadImageFile(file, 'branding');
      setForm((prev) => ({ ...prev, [field]: url }));
    } finally {
      setUploadingField(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    // 1. Update central settings doc
    await patchFieldsDirectly('settings', form);
    // 2. Sync navigation & footer mirrors atomically so all locations stay consistent
    await patchFieldsDirectly('navigation', {
      brandTitle: form.brandTitle,
      brandSubtitle: form.brandSubtitle,
      logoUrl: form.primaryLogoUrl,
      mobileLogoUrl: form.mobileLogoUrl || form.primaryLogoUrl,
      alternateLogoUrl: form.alternateLogoUrl || form.primaryLogoUrl,
    });
    await patchFieldsDirectly('footer', {
      brandTitle: form.brandTitle,
      brandSubtitle: form.brandSubtitle,
      footerLogoUrl: form.alternateLogoUrl || form.primaryLogoUrl,
    });
  };

  const logoSlots: Array<{ key: keyof typeof form; label: string; hint: string }> = [
    {
      key: 'primaryLogoUrl',
      label: 'Main Website Logo (Desktop Navbar & Fallback)',
      hint: 'Replaces Navbar desktop logo and serves as fallback across all branding surfaces.',
    },
    {
      key: 'mobileLogoUrl',
      label: 'Mobile Logo (Mobile Drawer)',
      hint: 'Optional mobile-optimized variant. Leaves blank to automatically mirror Main Logo.',
    },
    {
      key: 'alternateLogoUrl',
      label: 'Footer & Dark Surface Logo',
      hint: 'Displayed in Footer and dark Staging Gate header. Falls back to Main Logo if blank.',
    },
    {
      key: 'faviconUrl',
      label: 'Browser Tab Favicon (.ico / .png / .svg)',
      hint: 'Updates browser tab icon live.',
    },
    {
      key: 'ogImageUrl',
      label: 'Social Share / OpenGraph Banner',
      hint: 'Shown when sharing links on WhatsApp, X/Twitter, and LinkedIn.',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs">
      <div className="relative w-full max-w-2xl bg-white border border-[#E2E5E2] rounded-2xl shadow-2xl p-6 text-[#17201D] space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#087F5B]" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
              Global Brand Identity, Logos &amp; Favicon
            </h3>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-[#68736F] uppercase block mb-1">
                Brand Name
              </label>
              <input
                type="text"
                value={form.brandTitle}
                onChange={(e) => setForm((p) => ({ ...p, brandTitle: e.target.value }))}
                className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-semibold text-[#68736F] uppercase block mb-1">
                Brand Tagline / Subtitle
              </label>
              <input
                type="text"
                value={form.brandSubtitle}
                onChange={(e) => setForm((p) => ({ ...p, brandSubtitle: e.target.value }))}
                className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="space-y-3">
            {logoSlots.map((slot) => {
              const currentVal = form[slot.key] || '';
              return (
                <div
                  key={slot.key}
                  className="p-3 rounded-xl bg-stone-50 border border-[#E2E5E2] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-[#0F3628] border border-stone-200 flex items-center justify-center overflow-hidden shrink-0 p-1">
                      {currentVal ? (
                        <img
                          src={currentVal}
                          alt={slot.label}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <span className="text-[10px] text-white/60">Default</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-[#17201D] truncate">{slot.label}</p>
                      <p className="text-[11px] text-[#68736F]">{slot.hint}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <label className="px-2.5 py-1.5 rounded-lg bg-[#087F5B] text-white font-semibold inline-flex items-center gap-1 cursor-pointer">
                      <Upload className="w-3 h-3" />
                      <span>{uploadingField === slot.key ? 'Uploading...' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleUpload(slot.key, e)}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setGalleryField(slot.key)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-stone-200 text-stone-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <GalleryPhotoIcon className="w-3 h-3 text-[#087F5B]" />
                      <span>Gallery</span>
                    </button>
                    {currentVal && (
                      <button
                        type="button"
                        onClick={() => setForm((p) => ({ ...p, [slot.key]: '' }))}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Clear asset"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E5E2]">
            <button
              type="button"
              onClick={closeModal}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer"
            >
              Cancel
            </button>
            {canPublish && (
              <button
                type="submit"
                disabled={saving || Boolean(uploadingField)}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Syncing Logos...' : 'Save & Sync Branding Live'}</span>
              </button>
            )}
          </div>
        </form>
      </div>

      <GalleryPickerModal
        isOpen={Boolean(galleryField)}
        onClose={() => setGalleryField(null)}
        orgId={organisationId === 'platform' ? 'egerton' : organisationId}
        selectedUrl={galleryField ? form[galleryField] : ''}
        onSelect={(picked) => {
          if (galleryField) {
            setForm((p) => ({ ...p, [galleryField]: picked.imageUrl }));
            setGalleryField(null);
          }
        }}
      />
    </div>
  );
}

// ── DRAFTS, REVISIONS & ROLLBACK HISTORY DRAWER ────────────────────────────────

export function CmsHistoryDrawer() {
  const {
    organisationId,
    activeModal,
    closeModal,
    draftPageMap,
    publishPageDraft,
    discardPageDraft,
    restorePageRevision,
    canPublish,
    saving,
  } = useEgertonCmsGlobal();

  const [revisions, setRevisions] = useState<CmsRevision[]>([]);
  const [auditLogs, setAuditLogs] = useState<CmsAuditLog[]>([]);
  const [loading, setLoading] = useState(false);

  const pageKey = activeModal?.type === 'history' ? activeModal.pageKey : 'home';

  useEffect(() => {
    if (activeModal?.type !== 'history') return;
    let active = true;
    setLoading(true);
    const targetOrg = pageKey.startsWith('platform_') ? 'platform' : organisationId;
    Promise.all([
      fetchCmsRevisions(pageKey, targetOrg, 15),
      fetchCmsAuditLogs(targetOrg, 15),
    ])
      .then(([revs, logs]) => {
        if (!active) return;
        setRevisions(revs);
        setAuditLogs(logs);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeModal, pageKey, organisationId]);

  if (!activeModal || activeModal.type !== 'history') return null;

  const draftMeta = draftPageMap[pageKey];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end bg-stone-900/45 backdrop-blur-xs">
      <div className="w-full max-w-md h-full bg-white border-l border-[#E2E5E2] shadow-2xl p-6 flex flex-col justify-between overflow-y-auto text-[#17201D]">
        <div className="space-y-5">
          <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#087F5B]" />
              <h3 className="text-sm font-semibold uppercase tracking-wider">
                Drafts &amp; Version History ({pageKey})
              </h3>
            </div>
            <button
              type="button"
              onClick={closeModal}
              className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Pending Draft Box */}
          <div
            className={`p-4 rounded-xl border text-xs space-y-3 ${
              draftMeta?.hasDraft
                ? 'bg-sky-50 border-sky-200 text-sky-950'
                : 'bg-stone-50 border-stone-200 text-stone-600'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold flex items-center gap-1.5">
                {draftMeta?.hasDraft ? (
                  <FileText className="w-4 h-4 text-sky-600" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                )}
                <span>
                  {draftMeta?.hasDraft
                    ? 'Unpublished Draft Changes Waiting'
                    : 'Live & Drafts Synchronized'}
                </span>
              </span>
            </div>
            {draftMeta?.hasDraft && (
              <>
                <p className="text-[11px] opacity-80">
                  Last saved {draftMeta.updatedAt ? new Date(draftMeta.updatedAt).toLocaleString() : 'recently'}
                  {draftMeta.updatedBy ? ` by ${draftMeta.updatedBy}` : ''}.
                </p>
                <div className="flex items-center gap-2">
                  {canPublish && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => publishPageDraft(pageKey)}
                      className="px-3 py-1.5 rounded-lg bg-[#087F5B] hover:bg-[#075E4A] text-white font-semibold cursor-pointer"
                    >
                      Publish Draft Live
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => discardPageDraft(pageKey)}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-semibold cursor-pointer"
                  >
                    Discard Draft
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Version Snapshots */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#68736F]">
              Published Revisions ({revisions.length})
            </h4>
            {loading ? (
              <p className="text-xs text-stone-400 py-4">Loading snapshots...</p>
            ) : revisions.length === 0 ? (
              <p className="text-xs text-stone-400 py-3 border border-dashed border-stone-200 rounded-xl text-center">
                No previous snapshots recorded yet for this page.
              </p>
            ) : (
              <div className="space-y-2 max-h-[38vh] overflow-y-auto pr-1">
                {revisions.map((rev) => (
                  <div
                    key={rev.id}
                    className="p-3 rounded-xl border border-[#E2E5E2] bg-white space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#17201D] truncate">{rev.summary}</span>
                      {canPublish && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            if (window.confirm(`Restore "${pageKey}" back to this snapshot from ${new Date(rev.publishedAt).toLocaleString()}?`)) {
                              restorePageRevision(pageKey, rev.id);
                            }
                          }}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-[#087F5B] hover:text-white text-stone-700 text-[11px] font-semibold cursor-pointer transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore</span>
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-[#68736F]">
                      {new Date(rev.publishedAt).toLocaleString()} • By {rev.publishedBy}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Audit Logs */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#68736F]">
              Recent Website Audit Trail
            </h4>
            <div className="space-y-1.5 max-h-[24vh] overflow-y-auto pr-1 text-[11px]">
              {auditLogs.map((log) => (
                <div key={log.id} className="px-3 py-2 rounded-lg bg-stone-50 border border-stone-200">
                  <div className="flex justify-between font-semibold text-[#17201D]">
                    <span className="uppercase">{log.action.replace('_', ' ')}</span>
                    <span className="font-mono text-[#087F5B]">{log.pageKey}</span>
                  </div>
                  <div className="text-[#68736F] truncate">
                    {log.performedBy} • {new Date(log.timestamp).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
