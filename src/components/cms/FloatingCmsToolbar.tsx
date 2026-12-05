'use client';

import React from 'react';
import Link from 'next/link';
import { useEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import {
  Edit3,
  CheckCircle2,
  Sliders,
  Globe,
  FileText,
  Palette,
  History,
  UploadCloud,
} from 'lucide-react';
import {
  CmsTextModal,
  CmsImageModal,
  CmsLinkModal,
  CmsSectionModal,
} from './CmsModals';
import { CmsCollectionModal } from './CmsCollectionModal';
import { CmsBrandingModal, CmsHistoryDrawer } from './CmsExtrasModals';

export function FloatingCmsToolbar() {
  const {
    organisationId,
    isSuperAdmin,
    isOrgOwner,
    canEdit,
    canPublish,
    isEditMode,
    toggleEditMode,
    isPreviewDraft,
    togglePreviewDraft,
    activePageKey,
    draftPageMap,
    publishPageDraft,
    openBrandingEditor,
    openHistoryDrawer,
    saving,
    toastMsg,
  } = useEgertonCmsGlobal();

  if (!canEdit && !isSuperAdmin) {
    return null;
  }

  const hasCurrentDraft = Boolean(draftPageMap[activePageKey]?.hasDraft);

  return (
    <>
      <aside
        aria-label="CMS Admin Controls"
        className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 max-w-[96vw]"
      >
        {toastMsg && (
          <div className="bg-white text-[#17201D] border border-emerald-500/40 px-4 py-2 rounded-xl shadow-xl text-xs font-semibold flex items-center gap-2 animate-in slide-in-from-bottom-2 duration-200">
            <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0" />
            <span>{toastMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 bg-white/95 backdrop-blur-md border border-[#E2E5E2] text-[#17201D] px-3 sm:px-4 py-2 rounded-2xl sm:rounded-full shadow-2xl">
          <div className="flex items-center gap-1.5 pr-2 border-r border-[#E2E5E2]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#087F5B] animate-pulse" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#087F5B]">
              {organisationId === 'platform' ? 'Platform CMS' : isOrgOwner ? 'Owner CMS' : 'Staff CMS'}
            </span>
          </div>

          {/* Toggle Visual Edit Mode */}
          <button
            type="button"
            onClick={toggleEditMode}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer ${
              isEditMode
                ? 'bg-[#087F5B] text-white shadow-xs'
                : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>Visual Edit: {isEditMode ? 'ON' : 'OFF'}</span>
          </button>

          {/* Toggle Draft / Live Preview */}
          <button
            type="button"
            onClick={togglePreviewDraft}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer ${
              isPreviewDraft
                ? 'bg-sky-600 text-white shadow-xs'
                : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
            }`}
          >
            {isPreviewDraft ? (
              <FileText className="w-3.5 h-3.5" />
            ) : (
              <Globe className="w-3.5 h-3.5 text-[#087F5B]" />
            )}
            <span>{isPreviewDraft ? 'Draft Preview' : 'Live View'}</span>
            {hasCurrentDraft && (
              <span className="w-2 h-2 rounded-full bg-amber-400" title="Pending unpublished draft" />
            )}
          </button>

          {/* Quick Publish Pending Drafts */}
          {hasCurrentDraft && canPublish && (
            <button
              type="button"
              disabled={saving}
              onClick={() => publishPageDraft(activePageKey)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold uppercase tracking-wider cursor-pointer shadow-xs"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Publish Draft</span>
            </button>
          )}

          {/* Global Branding / Logos */}
          {organisationId !== 'platform' && (
            <button
              type="button"
              onClick={() => openBrandingEditor('settings')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5 text-[#087F5B]" />
              <span className="hidden md:inline">Logos</span>
            </button>
          )}

          {/* Version History & Drafts */}
          <button
            type="button"
            onClick={() => openHistoryDrawer(activePageKey)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-[#087F5B]" />
            <span className="hidden md:inline">History</span>
          </button>

          {/* CMS Dashboard Link */}
          {organisationId !== 'platform' && (
            <Link
              href="/admin/website/cms"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200 text-xs font-semibold uppercase tracking-wider transition-all"
            >
              <Sliders className="w-3.5 h-3.5 text-[#087F5B]" />
              <span className="hidden sm:inline">CMS Studio</span>
            </Link>
          )}
        </div>
      </aside>

      {/* Modals & Drawers */}
      <CmsTextModal />
      <CmsImageModal />
      <CmsLinkModal />
      <CmsSectionModal />
      <CmsCollectionModal />
      <CmsBrandingModal />
      <CmsHistoryDrawer />
    </>
  );
}
