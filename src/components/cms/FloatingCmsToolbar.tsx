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
} from 'lucide-react';
import {
  CmsTextModal,
  CmsImageModal,
  CmsLinkModal,
  CmsSectionModal,
} from './CmsModals';

export function FloatingCmsToolbar() {
  const {
    isSuperAdmin,
    isOrgOwner,
    canEdit,
    isEditMode,
    toggleEditMode,
    isPreviewDraft,
    togglePreviewDraft,
    toastMsg,
  } = useEgertonCmsGlobal();

  if (!canEdit && !isSuperAdmin) {
    return null;
  }

  return (
    <>
      {/* Floating Toolbar Container */}
      <aside
        aria-label="CMS Admin Controls"
        className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 max-w-[95vw]"
      >
        {/* Toast Notification Alert */}
        {toastMsg && (
          <div className="bg-white text-[#17201D] border border-emerald-500/40 px-4 py-2 rounded-xl shadow-xl text-xs font-semibold flex items-center gap-2 animate-in slide-in-from-bottom-2 duration-200">
            <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0" />
            <span>{toastMsg}</span>
          </div>
        )}

        {/* Action Pill */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 bg-white/95 backdrop-blur-md border border-[#E2E5E2] text-[#17201D] px-3 sm:px-4 py-2 rounded-2xl sm:rounded-full shadow-xl">
          <div className="flex items-center gap-1.5 pr-2 border-r border-[#E2E5E2]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#087F5B] animate-pulse"></span>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#087F5B]">
              {isOrgOwner ? 'Owner CMS' : 'CMS Admin'}
            </span>
          </div>

          {/* Toggle Edit Mode Switch */}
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

          {/* Toggle Draft / Live Preview Switch */}
          <button
            type="button"
            onClick={togglePreviewDraft}
            title={
              isPreviewDraft
                ? 'Currently displaying unpublished drafts. Click to switch to Live.'
                : 'Currently displaying published live content. Click to switch to Drafts.'
            }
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
            <span>Preview: {isPreviewDraft ? 'Draft' : 'Live'}</span>
          </button>

          {/* Link to Full CMS Dashboard */}
          <Link
            href="/admin/website/cms"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200 text-xs font-semibold uppercase tracking-wider transition-all"
          >
            <Sliders className="w-3.5 h-3.5 text-[#087F5B]" />
            <span className="hidden sm:inline">CMS Dashboard</span>
            <span className="sm:hidden">Dashboard</span>
          </Link>
        </div>
      </aside>

      {/* Global In-Page Modals for Visual Editing */}
      <CmsTextModal />
      <CmsImageModal />
      <CmsLinkModal />
      <CmsSectionModal />
    </>
  );
}
