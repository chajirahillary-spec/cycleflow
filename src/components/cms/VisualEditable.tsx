'use client';

import React from 'react';
import Link from 'next/link';
import {
  CollectionKind,
  useEgertonCmsGlobal,
  useEgertonPageCms,
  useOptionalEgertonCmsGlobal,
} from '@/context/EgertonCmsContext';
import {
  ButtonStyleOverride,
  CmsPageKey,
  CustomPromoSectionItem,
  ElementStyleOverride,
  ImageDisplayMeta,
  SectionLayoutConfig,
} from '@/lib/cms/types';
import { isDisallowedImageHost, sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';
import { reorderListItem, sanitizeCmsHref } from '@/lib/cms/cmsUtils';
import {
  Edit3,
  Camera,
  Link2,
  Layers,
  Sliders,
  ArrowUp,
  ArrowDown,
  EyeOff,
  ListPlus,
} from 'lucide-react';

function dotKeyFromPath(path: string): string {
  return path.replace(/\./g, '__');
}

const FONT_SIZE_CLASS: Record<string, string> = {
  xs: '!text-xs',
  sm: '!text-sm',
  base: '!text-base',
  lg: '!text-lg',
  xl: '!text-xl sm:!text-2xl',
  '2xl': '!text-2xl sm:!text-3xl',
  '3xl': '!text-3xl sm:!text-4xl lg:!text-5xl',
  hero: '!text-3xl sm:!text-5xl lg:!text-6xl',
};

const FONT_WEIGHT_CLASS: Record<string, string> = {
  normal: '!font-normal',
  medium: '!font-medium',
  semibold: '!font-semibold',
  bold: '!font-bold',
  extrabold: '!font-extrabold',
};

const TEXT_ALIGN_CLASS: Record<string, string> = {
  left: '!text-left',
  center: '!text-center',
  right: '!text-right',
};

const LINE_HEIGHT_CLASS: Record<string, string> = {
  tight: '!leading-tight',
  snug: '!leading-snug',
  normal: '!leading-normal',
  relaxed: '!leading-relaxed',
};

const SECTION_PADDING_CLASS: Record<string, string> = {
  compact: '!py-8 sm:!py-10',
  standard: '!py-12 sm:!py-16 lg:!py-20',
  spacious: '!py-16 sm:!py-24 lg:!py-28',
};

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
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms(pageKey);
  const effectivePath = path || fieldPath || '';
  const styleKey = dotKeyFromPath(effectivePath);
  const styleOverride: ElementStyleOverride | undefined = (content as any)?.styles?.[styleKey];

  const isEditorActive = Boolean(cmsCtx?.canEdit && cmsCtx?.isEditMode);
  const isHidden = styleOverride?.visible === false;

  if (isHidden && !isEditorActive) {
    return null;
  }

  const displayText = children !== undefined ? children : value;
  const resolvedTag =
    styleOverride?.headingTag && styleOverride.headingTag !== 'default'
      ? styleOverride.headingTag
      : as;

  const overrideClasses = [
    styleOverride?.fontSize && FONT_SIZE_CLASS[styleOverride.fontSize],
    styleOverride?.fontWeight && FONT_WEIGHT_CLASS[styleOverride.fontWeight],
    styleOverride?.textAlign && TEXT_ALIGN_CLASS[styleOverride.textAlign],
    styleOverride?.lineHeight && LINE_HEIGHT_CLASS[styleOverride.lineHeight],
  ]
    .filter(Boolean)
    .join(' ');

  const inlineStyle: React.CSSProperties | undefined =
    styleOverride?.color && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(styleOverride.color)
      ? { color: styleOverride.color }
      : undefined;

  const Component = resolvedTag;

  if (!isEditorActive || !cmsCtx) {
    return (
      <Component className={`${className} ${overrideClasses}`.trim()} style={inlineStyle}>
        {displayText}
      </Component>
    );
  }

  return (
    <Component
      onClick={(e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        cmsCtx.openTextEditor(pageKey, effectivePath, label, value, {
          isMultiline,
          stylePath: `styles.${styleKey}`,
          currentStyle: styleOverride,
        });
      }}
      title={`Click to edit: ${label}`}
      style={inlineStyle}
      className={`relative group cursor-pointer transition-all duration-150 rounded outline-dashed outline-2 outline-[#087F5B]/70 hover:outline-[#087F5B] hover:bg-[#087F5B]/10 p-0.5 inline-block ${
        isHidden ? 'opacity-45 grayscale' : ''
      } ${className} ${overrideClasses}`.trim()}
    >
      {displayText}
      <span className="absolute -top-3 -right-2 hidden group-hover:flex items-center gap-1 bg-[#087F5B] text-white font-semibold text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded shadow-md z-30 pointer-events-none whitespace-nowrap">
        <Edit3 className="w-2.5 h-2.5" />
        <span>{isHidden ? 'Hidden • Edit' : 'Edit'}</span>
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
  altPath?: string;
  captionPath?: string;
  captionText?: string;
  className?: string;
  folder?: string;
  children?: React.ReactNode;
  aspectClass?: string;
  allowRemove?: boolean;
}

const ASPECT_CLASS_MAP: Record<string, string> = {
  video: 'aspect-video',
  wide: 'aspect-[16/10]',
  standard: 'aspect-[4/3]',
  square: 'aspect-square',
  portrait: 'aspect-[4/5]',
};

export function VisualEditableImage({
  pageKey,
  path,
  label,
  src,
  alt,
  altPath,
  captionPath,
  captionText,
  className = '',
  folder = 'general',
  children,
  aspectClass,
  allowRemove = true,
}: VisualEditableImageProps) {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms(pageKey);
  const metaKey = dotKeyFromPath(path);
  const imageMeta: ImageDisplayMeta | undefined = (content as any)?.imageMeta?.[metaKey];

  const isEditorActive = Boolean(cmsCtx?.canEdit && cmsCtx?.isEditMode);
  const safeSrc = src && !isDisallowedImageHost(src) ? src.trim() : '';
  const resolvedAlt = imageMeta?.alt || alt;
  const resolvedCaption = captionText || imageMeta?.caption || '';
  const resolvedFitClass =
    imageMeta?.objectFit === 'contain' ? '!object-contain bg-black/20' : '';
  const resolvedAspect =
    (imageMeta?.aspectRatio && ASPECT_CLASS_MAP[imageMeta.aspectRatio]) || aspectClass || '';
  const focalStyle: React.CSSProperties | undefined = imageMeta?.focalPoint
    ? { objectPosition: imageMeta.focalPoint }
    : undefined;

  const handleEdit = (e: React.MouseEvent) => {
    if (!cmsCtx) return;
    e.preventDefault();
    e.stopPropagation();
    cmsCtx.openImageEditor(pageKey, path, label, safeSrc, {
      folder,
      metaPath: `imageMeta.${metaKey}`,
      altPath,
      captionPath,
      currentMeta: {
        ...imageMeta,
        alt: resolvedAlt,
        caption: resolvedCaption,
      },
      allowRemove,
    });
  };

  const renderFallback = () => (
    <div
      role="img"
      aria-label={resolvedAlt || label}
      className={`bg-gradient-to-br from-[#0F3628] via-[#174D3A] to-[#236B52] flex flex-col items-center justify-center gap-2 text-white/80 p-4 text-center ${className}`}
    >
      <Camera className="w-6 h-6 text-[#F47A20]/90" />
      <span className="text-[11px] font-semibold tracking-wide text-white/85 line-clamp-2 max-w-[220px]">
        {resolvedAlt || label}
      </span>
    </div>
  );

  if (!isEditorActive) {
    if (children) {
      return <>{children}</>;
    }
    if (!safeSrc) {
      return renderFallback();
    }
    return (
      <div className={`relative w-full h-full ${resolvedAspect}`}>
        <img
          src={safeSrc}
          alt={resolvedAlt}
          style={focalStyle}
          className={`${className} ${resolvedFitClass}`.trim()}
          loading="lazy"
        />
        {resolvedCaption && !captionPath && (
          <div className="mt-1.5 text-xs text-[#68736F] italic">{resolvedCaption}</div>
        )}
      </div>
    );
  }

  return (
    <div
      onClick={handleEdit}
      title={`Click to replace or configure image: ${label}`}
      className={`relative group cursor-pointer overflow-hidden rounded-xl transition-all duration-200 outline-dashed outline-2 outline-[#087F5B]/80 hover:outline-[#087F5B] w-full h-full ${resolvedAspect}`}
    >
      {children ? (
        children
      ) : safeSrc ? (
        <img
          src={safeSrc}
          alt={resolvedAlt}
          style={focalStyle}
          className={`transition-transform duration-300 group-hover:scale-105 ${className} ${resolvedFitClass}`.trim()}
          loading="lazy"
        />
      ) : (
        renderFallback()
      )}

      <div className="absolute inset-0 bg-stone-900/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5 text-white p-3 text-center z-20 backdrop-blur-xs">
        <div className="w-9 h-9 rounded-full bg-[#087F5B] text-white flex items-center justify-center shadow-md">
          <Camera className="w-4 h-4" />
        </div>
        <span className="text-[11px] font-semibold uppercase tracking-wider text-white">
          Edit Image &amp; Fit
        </span>
        <span className="text-[10px] text-stone-200 max-w-[190px] truncate">{label}</span>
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
  onPublicClick?: () => void;
}

const BUTTON_VARIANT_CLASS: Record<string, string> = {
  primary: '!bg-[#F47A20] hover:!bg-[#E06810] !text-white !border-transparent',
  secondary: '!bg-[#174D3A] hover:!bg-[#0F3628] !text-white !border-transparent',
  outline: '!bg-transparent hover:!bg-white/10 !border-2 !border-current',
  ghost: '!bg-white/10 hover:!bg-white/20',
};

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
  onPublicClick,
}: VisualEditableButtonProps) {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms(pageKey);
  const styleKey = dotKeyFromPath(textPath);
  const btnStyle: ButtonStyleOverride | undefined = (content as any)?.buttonStyles?.[styleKey];

  const isEditorActive = Boolean(cmsCtx?.canEdit && cmsCtx?.isEditMode);
  const effectiveVisible = isVisible !== false && btnStyle?.visible !== false;

  if (!effectiveVisible && !isEditorActive) {
    return null;
  }

  const variantCls =
    btnStyle?.variant && btnStyle.variant !== 'default'
      ? BUTTON_VARIANT_CLASS[btnStyle.variant] || ''
      : '';
  const safeHref = sanitizeCmsHref(buttonUrl, '#');
  const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://');
  const openInNewTab = btnStyle?.target === '_blank' || isExternal;

  if (!isEditorActive || !cmsCtx) {
    if (onPublicClick && !buttonUrl) {
      return (
        <button type="button" onClick={onPublicClick} className={`${className} ${variantCls}`.trim()}>
          {children || buttonText}
        </button>
      );
    }
    if (isExternal || openInNewTab) {
      return (
        <a
          href={safeHref}
          target={openInNewTab ? '_blank' : undefined}
          rel={openInNewTab ? 'noopener noreferrer' : undefined}
          className={`${className} ${variantCls}`.trim()}
        >
          {children || buttonText}
        </a>
      );
    }
    return (
      <Link href={safeHref} className={`${className} ${variantCls}`.trim()}>
        {children || buttonText}
      </Link>
    );
  }

  return (
    <div
      onClick={(e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        cmsCtx.openLinkEditor(pageKey, textPath, urlPath, label, buttonText, buttonUrl, {
          visiblePath,
          currentVisible: effectiveVisible,
          stylePath: `buttonStyles.${styleKey}`,
          currentButtonStyle: btnStyle,
        });
      }}
      title={`Click to edit button & link: ${label}`}
      className={`relative group cursor-pointer inline-block rounded-full outline-dashed outline-2 outline-[#087F5B]/80 hover:outline-[#087F5B] hover:bg-[#087F5B]/10 p-0.5 ${
        !effectiveVisible ? 'opacity-45 grayscale' : ''
      }`}
    >
      <div className={`${className} ${variantCls}`.trim()}>{children || buttonText}</div>
      <span className="absolute -top-3 -right-2 hidden group-hover:flex items-center gap-1 bg-[#087F5B] text-white font-semibold text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded shadow-md z-30 pointer-events-none whitespace-nowrap">
        <Link2 className="w-2.5 h-2.5" />
        <span>{!effectiveVisible ? 'Hidden • Link' : 'Edit Link'}</span>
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
  sectionId?: string;
  sectionOrder?: string[];
  defaultSectionOrder?: string[];
  supportsLayout?: boolean;
  supportsDisplayCount?: boolean;
  supportsDuplicate?: boolean;
  collectionConfig?: {
    path: string;
    label: string;
    kind: CollectionKind;
    items: any[];
  };
  className?: string;
  id?: string;
  children: React.ReactNode;
}

export function VisualEditableSection({
  pageKey,
  visiblePath,
  label,
  isVisible = true,
  sectionId,
  sectionOrder,
  defaultSectionOrder,
  supportsLayout = false,
  supportsDisplayCount = false,
  supportsDuplicate = true,
  collectionConfig,
  className = '',
  id,
  children,
}: VisualEditableSectionProps) {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const { content } = useEgertonPageCms(pageKey);
  const resolvedId = sectionId || id || dotKeyFromPath(visiblePath);
  const sectionConfig: SectionLayoutConfig | undefined =
    (content as any)?.sectionConfigs?.[resolvedId];

  const isEditorActive = Boolean(cmsCtx?.canEdit && cmsCtx?.isEditMode);
  const effectiveVisible = isVisible !== false && sectionConfig?.visible !== false;

  if (!effectiveVisible && !isEditorActive) {
    return null;
  }

  const paddingCls =
    sectionConfig?.paddingY && sectionConfig.paddingY !== 'default'
      ? SECTION_PADDING_CLASS[sectionConfig.paddingY] || ''
      : '';
  const alignCls =
    sectionConfig?.textAlign && sectionConfig.textAlign !== 'default'
      ? TEXT_ALIGN_CLASS[sectionConfig.textAlign] || ''
      : '';

  const sectionBgStyle: React.CSSProperties = {};
  if (
    sectionConfig?.backgroundColor &&
    /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(sectionConfig.backgroundColor)
  ) {
    sectionBgStyle.backgroundColor = sectionConfig.backgroundColor;
  }
  const bgImg = sanitizeCmsImageUrl(sectionConfig?.backgroundImage);
  if (bgImg) {
    const overlayAlpha =
      typeof sectionConfig?.backgroundOverlayOpacity === 'number'
        ? sectionConfig.backgroundOverlayOpacity
        : 0.65;
    sectionBgStyle.backgroundImage = `linear-gradient(rgba(15,54,40,${overlayAlpha}), rgba(15,54,40,${overlayAlpha})), url(${bgImg})`;
    sectionBgStyle.backgroundSize = 'cover';
    sectionBgStyle.backgroundPosition = 'center';
  }

  if (!isEditorActive || !cmsCtx) {
    return (
      <section
        id={id}
        style={Object.keys(sectionBgStyle).length > 0 ? sectionBgStyle : undefined}
        className={`${className} ${paddingCls} ${alignCls}`.trim()}
      >
        {children}
      </section>
    );
  }

  const activeOrder =
    Array.isArray(sectionOrder) && sectionOrder.length > 0
      ? sectionOrder
      : Array.isArray((content as any)?.sectionOrder) && (content as any).sectionOrder.length > 0
      ? ((content as any).sectionOrder as string[])
      : defaultSectionOrder || [];
  const currentIdx = activeOrder.indexOf(resolvedId);

  const handleMove = async (dir: -1 | 1) => {
    if (currentIdx === -1) return;
    const nextIdx = currentIdx + dir;
    if (nextIdx < 0 || nextIdx >= activeOrder.length) return;
    const updatedOrder = reorderListItem(activeOrder, currentIdx, nextIdx);
    await cmsCtx.patchFieldsDirectly(pageKey, { sectionOrder: updatedOrder });
  };

  return (
    <section
      id={id}
      style={Object.keys(sectionBgStyle).length > 0 ? sectionBgStyle : undefined}
      className={`relative group/section transition-all duration-200 ${
        !effectiveVisible ? 'opacity-45 border-2 border-dashed border-red-500/50' : ''
      } ${className} ${paddingCls} ${alignCls}`.trim()}
    >
      {/* Editor Section Control Strip */}
      <div className="sticky top-20 z-30 flex flex-wrap items-center justify-between gap-2 bg-white/95 border border-[#E2E5E2] text-[#17201D] px-3.5 py-2 rounded-xl text-xs font-medium shadow-md backdrop-blur-md mx-4 my-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
          <span className="text-[#17201D] uppercase tracking-wider text-[11px] font-semibold truncate">
            Section: {label}
          </span>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded font-semibold shrink-0 flex items-center gap-1 ${
              effectiveVisible
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            {!effectiveVisible && <EyeOff className="w-2.5 h-2.5" />}
            <span>{effectiveVisible ? 'Visible' : 'Hidden'}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {currentIdx > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleMove(-1);
              }}
              title="Move Section Up"
              className="p-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 transition-colors cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
          )}
          {currentIdx !== -1 && currentIdx < activeOrder.length - 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleMove(1);
              }}
              title="Move Section Down"
              className="p-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 transition-colors cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
          )}

          {collectionConfig && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                cmsCtx.openCollectionEditor(
                  pageKey,
                  collectionConfig.path,
                  collectionConfig.label,
                  collectionConfig.kind,
                  collectionConfig.items
                );
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-semibold uppercase tracking-wider cursor-pointer transition-colors"
            >
              <ListPlus className="w-3 h-3" />
              <span>Manage Cards ({collectionConfig.items.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              cmsCtx.openSectionEditor(pageKey, visiblePath, label, effectiveVisible, {
                sectionId: resolvedId,
                configPath: `sectionConfigs.${resolvedId}`,
                currentConfig: sectionConfig,
                sectionOrder: activeOrder,
                defaultSectionOrder,
                supportsLayout,
                supportsDisplayCount,
                supportsDuplicate,
              });
            }}
            className="flex items-center gap-1 px-3 py-1 rounded-lg bg-[#087F5B] hover:bg-[#075E4A] text-white text-[11px] font-semibold uppercase tracking-wider cursor-pointer shadow-xs transition-colors"
          >
            <Sliders className="w-3 h-3" />
            <span>Section Settings</span>
          </button>
        </div>
      </div>

      {children}
    </section>
  );
}

// ── 5. INLINE COLLECTION MANAGER TRIGGER BUTTON ───────────────────────────────

interface VisualEditableCollectionTriggerProps {
  pageKey: CmsPageKey;
  path: string;
  label: string;
  kind: CollectionKind;
  items: any[];
  className?: string;
  buttonText?: string;
}

export function VisualEditableCollectionTrigger({
  pageKey,
  path,
  label,
  kind,
  items,
  className = '',
  buttonText,
}: VisualEditableCollectionTriggerProps) {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  if (!cmsCtx?.canEdit || !cmsCtx?.isEditMode) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        cmsCtx.openCollectionEditor(pageKey, path, label, kind, items);
      }}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#087F5B] hover:bg-[#075E4A] text-white text-[11px] font-semibold uppercase tracking-wider shadow-md cursor-pointer transition-all ${className}`}
    >
      <ListPlus className="w-3.5 h-3.5" />
      <span>{buttonText || `Manage ${label} (${items.length})`}</span>
    </button>
  );
}

// ── 6. DUPLICATED CUSTOM PROMO SECTION RENDERER ───────────────────────────────

export function CustomPromoSectionBlock({
  pageKey,
  item,
  index,
}: {
  pageKey: CmsPageKey;
  item: CustomPromoSectionItem;
  index: number;
}) {
  const cmsCtx = useOptionalEgertonCmsGlobal();
  const isEditorActive = Boolean(cmsCtx?.canEdit && cmsCtx?.isEditMode);
  if (item.visible === false && !isEditorActive) return null;

  const safeImg = sanitizeCmsImageUrl(item.image);

  return (
    <VisualEditableSection
      pageKey={pageKey}
      visiblePath={`customSections.${index}.visible`}
      label={item.heading || `Custom Section #${index + 1}`}
      isVisible={item.visible !== false}
      sectionId={item.id}
      supportsDuplicate={false}
      className="w-full py-12 sm:py-16 px-4 sm:px-6 lg:px-12 bg-[#174D3A] text-white"
    >
      <div
        className="max-w-[1240px] mx-auto rounded-3xl p-6 sm:p-10 border border-white/15 bg-black/15 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"
        style={
          item.backgroundColor && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(item.backgroundColor)
            ? { backgroundColor: item.backgroundColor }
            : undefined
        }
      >
        <div className={safeImg || isEditorActive ? 'lg:col-span-7 space-y-3' : 'lg:col-span-12 space-y-3'}>
          {(item.badge || isEditorActive) && (
            <VisualEditableText
              pageKey={pageKey}
              path={`customSections.${index}.badge`}
              label="Custom Section Badge"
              value={item.badge || 'Featured Highlight'}
              className="text-xs font-bold uppercase tracking-wider text-[#F47A20] block"
              as="span"
            />
          )}
          <VisualEditableText
            pageKey={pageKey}
            path={`customSections.${index}.heading`}
            label="Custom Section Heading"
            value={item.heading || 'Custom Section Heading'}
            className="text-2xl sm:text-3xl font-bold text-white tracking-tight block"
            as="h2"
          />
          <VisualEditableText
            pageKey={pageKey}
            path={`customSections.${index}.description`}
            label="Custom Section Description"
            value={item.description || 'Edit this section description directly in Visual Edit.'}
            isMultiline
            className="text-sm text-[#E2EFE7] leading-relaxed block"
            as="p"
          />
          {(item.ctaText || isEditorActive) && (
            <div className="pt-2">
              <VisualEditableButton
                pageKey={pageKey}
                textPath={`customSections.${index}.ctaText`}
                urlPath={`customSections.${index}.ctaLink`}
                label="Custom Section CTA"
                buttonText={item.ctaText || 'Learn More'}
                buttonUrl={item.ctaLink || '/egerton/rides'}
                className="btn-primary-adventure inline-flex items-center gap-2 text-xs sm:text-sm"
              />
            </div>
          )}
        </div>
        {(safeImg || isEditorActive) && (
          <div className="lg:col-span-5 h-56 sm:h-64 rounded-2xl overflow-hidden">
            <VisualEditableImage
              pageKey={pageKey}
              path={`customSections.${index}.image`}
              label="Custom Section Image"
              src={safeImg}
              alt={item.heading || 'Section visual'}
              folder="sections"
              className="w-full h-full object-cover"
            />
          </div>
        )}
      </div>
    </VisualEditableSection>
  );
}
