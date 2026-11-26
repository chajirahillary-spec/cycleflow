'use client';

import React from 'react';
import Link from 'next/link';
import { useEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import { CmsPageKey } from '@/lib/cms/types';
import { isDisallowedImageHost } from '@/lib/cms/imagePolicy';
import { Edit3, Camera, Link2, Layers, Sliders } from 'lucide-react';

// ── 1. VISUAL EDITABLE TEXT COMPONENT ─────────────────────────────────────────

interface VisualEditableTextProps {
  pageKey: CmsPageKey;
  path?: string;
  fieldPath?: string;
  label: string;
  value: string;
  isMultiline?: boolean;
  className?: string;
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'span' | 'div';
  children?: React.ReactNode;
}

export function VisualEditableText({
  pageKey,
  path,
  fieldPath,
  label,
  value,
  isMultiline = false,
  className = '',
  as = 'span',
  children,
}: VisualEditableTextProps) {
  const { isSuperAdmin, isEditMode, openTextEditor } = useEgertonCmsGlobal();
  const effectivePath = path || fieldPath || '';

  const displayText = children !== undefined ? children : value;

  if (!isSuperAdmin || !isEditMode) {
    const Component = as;
    return <Component className={className}>{displayText}</Component>;
  }

  const Component = as;

  return (
    <Component
      onClick={(e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        openTextEditor(pageKey, effectivePath, label, value, isMultiline);
      }}
      title={`Click to edit: ${label}`}
      className={`relative group cursor-pointer transition-all duration-150 rounded outline-dashed outline-2 outline-[#087F5B]/70 hover:outline-[#087F5B] hover:bg-[#087F5B]/10 p-0.5 inline-block ${className}`}
    >
      {displayText}
      <span className="absolute -top-3 -right-2 hidden group-hover:flex items-center gap-1 bg-[#087F5B] text-white font-semibold text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded shadow-md z-30 pointer-events-none">
        <Edit3 className="w-2.5 h-2.5" />
        <span>Edit</span>
      </span>
    </Component>
  );
}

// ── 2. VISUAL EDITABLE IMAGE COMPONENT ─────────────────────────────────────────

interface VisualEditableImageProps {
  pageKey: CmsPageKey;
  path: string;
  label: string;
  src: string;
  alt: string;
  className?: string;
  folder?: string;
  children?: React.ReactNode;
  aspectClass?: string;
}

export function VisualEditableImage({
  pageKey,
  path,
  label,
  src,
  alt,
  className = '',
  folder = 'general',
  children,
  aspectClass,
}: VisualEditableImageProps) {
  const { isSuperAdmin, isEditMode, openImageEditor } = useEgertonCmsGlobal();
  const safeSrc = src && !isDisallowedImageHost(src) ? src.trim() : '';

  const handleEdit = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openImageEditor(pageKey, path, label, safeSrc, folder);
  };

  const renderFallback = () => (
    <div
      role="img"
      aria-label={alt || label}
      className={`bg-gradient-to-br from-[#0F3628] via-[#174D3A] to-[#236B52] flex flex-col items-center justify-center gap-2 text-white/80 p-4 text-center ${className}`}
    >
      <Camera className="w-6 h-6 text-[#F47A20]/90" />
      <span className="text-[11px] font-semibold tracking-wide text-white/85 line-clamp-2 max-w-[220px]">
        {alt || label}
      </span>
    </div>
  );

  if (!isSuperAdmin || !isEditMode) {
    if (children) {
      return <>{children}</>;
    }
    if (!safeSrc) {
      return renderFallback();
    }
    return (
      <img
        src={safeSrc}
        alt={alt}
        className={className}
        loading="lazy"
      />
    );
  }

  return (
    <div
      onClick={handleEdit}
      title={`Click to replace image: ${label}`}
      className={`relative group cursor-pointer overflow-hidden rounded-xl transition-all duration-200 outline-dashed outline-2 outline-[#087F5B]/80 hover:outline-[#087F5B] ${
        aspectClass || ''
      }`}
    >
      {children ? (
        children
      ) : safeSrc ? (
        <img
          src={safeSrc}
          alt={alt}
          className={`transition-transform duration-300 group-hover:scale-105 ${className}`}
          loading="lazy"
        />
      ) : (
        renderFallback()
      )}

      {/* Super Admin Hover Overlay */}
      <div className="absolute inset-0 bg-stone-900/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2 text-white p-4 text-center z-20 backdrop-blur-xs">
        <div className="w-10 h-10 rounded-full bg-[#087F5B] text-white flex items-center justify-center shadow-md">
          <Camera className="w-5 h-5" />
        </div>
        <span className="text-xs font-semibold uppercase tracking-wider text-white">
          Replace Image
        </span>
        <span className="text-[11px] text-stone-200 max-w-[200px] truncate">{label}</span>
      </div>
    </div>
  );
}

// ── 3. VISUAL EDITABLE BUTTON / LINK COMPONENT ────────────────────────────────

interface VisualEditableButtonProps {
  pageKey: CmsPageKey;
  textPath: string;
  urlPath: string;
  label: string;
  buttonText: string;
  buttonUrl: string;
  visiblePath?: string;
  isVisible?: boolean;
  className?: string;
  children?: React.ReactNode;
}

export function VisualEditableButton({
  pageKey,
  textPath,
  urlPath,
  label,
  buttonText,
  buttonUrl,
  visiblePath,
  isVisible = true,
  className = '',
  children,
}: VisualEditableButtonProps) {
  const { isSuperAdmin, isEditMode, openLinkEditor } = useEgertonCmsGlobal();

  if (isVisible === false && (!isSuperAdmin || !isEditMode)) {
    return null;
  }

  if (!isSuperAdmin || !isEditMode) {
    return (
      <Link href={buttonUrl} className={className}>
        {children || buttonText}
      </Link>
    );
  }

  return (
    <div
      onClick={(e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        openLinkEditor(pageKey, textPath, urlPath, label, buttonText, buttonUrl, visiblePath, isVisible);
      }}
      title={`Click to edit button & link: ${label}`}
      className={`relative group cursor-pointer inline-block rounded-full outline-dashed outline-2 outline-[#087F5B]/80 hover:outline-[#087F5B] hover:bg-[#087F5B]/10 p-0.5 ${
        isVisible === false ? 'opacity-50 grayscale' : ''
      }`}
    >
      <div className={className}>
        {children || buttonText}
      </div>
      <span className="absolute -top-3 -right-2 hidden group-hover:flex items-center gap-1 bg-[#087F5B] text-white font-semibold text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded shadow-md z-30 pointer-events-none">
        <Link2 className="w-2.5 h-2.5" />
        <span>Edit Link</span>
      </span>
    </div>
  );
}

// ── 4. VISUAL EDITABLE SECTION WRAPPER ────────────────────────────────────────

interface VisualEditableSectionProps {
  pageKey: CmsPageKey;
  visiblePath: string;
  label: string;
  isVisible?: boolean;
  className?: string;
  id?: string;
  children: React.ReactNode;
}

export function VisualEditableSection({
  pageKey,
  visiblePath,
  label,
  isVisible = true,
  className = '',
  id,
  children,
}: VisualEditableSectionProps) {
  const { isSuperAdmin, isEditMode, openSectionEditor } = useEgertonCmsGlobal();

  if (isVisible === false && (!isSuperAdmin || !isEditMode)) {
    return null;
  }

  if (!isSuperAdmin || !isEditMode) {
    return (
      <section id={id} className={className}>
        {children}
      </section>
    );
  }

  return (
    <section
      id={id}
      className={`relative group/section transition-all duration-200 ${
        isVisible === false ? 'opacity-40 border-2 border-dashed border-red-500/50' : ''
      } ${className}`}
    >
      {/* Super Admin Section Control Strip */}
      <div className="sticky top-20 z-30 flex items-center justify-between bg-white/95 border border-[#E2E5E2] text-[#17201D] px-3.5 py-1.5 rounded-xl text-xs font-medium shadow-md backdrop-blur-md mx-4 my-2">
        <div className="flex items-center gap-2">
          <Layers className="w-3.5 h-3.5 text-[#087F5B]" />
          <span className="text-[#17201D] uppercase tracking-wider text-[11px] font-semibold">
            Section: {label}
          </span>
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${isVisible ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
            {isVisible ? 'Visible' : 'Hidden from Public'}
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openSectionEditor(pageKey, visiblePath, label, isVisible);
          }}
          className="flex items-center gap-1 px-3 py-1 rounded-lg bg-[#087F5B] hover:bg-[#075E4A] text-white text-[11px] font-semibold uppercase tracking-wider cursor-pointer shadow-xs transition-colors"
        >
          <Sliders className="w-3 h-3" />
          <span>Configure Section</span>
        </button>
      </div>

      {children}
    </section>
  );
}
