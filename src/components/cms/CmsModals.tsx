'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useEgertonCmsGlobal, useEgertonPageCms } from '@/context/EgertonCmsContext';
import GalleryPickerModal from '@/components/cms/gallery/GalleryPickerModal';
import { isDisallowedImageHost } from '@/lib/cms/imagePolicy';
import {
  ButtonStyleOverride,
  ElementStyleOverride,
  FontSizeToken,
  FontWeightToken,
  HeadingTagToken,
  ImageAspectToken,
  ImageDisplayMeta,
  LineHeightToken,
  ObjectFitToken,
  PaddingToken,
  SectionLayoutConfig,
  TextAlignToken,
} from '@/lib/cms/types';
import { reorderListItem } from '@/lib/cms/cmsUtils';
import {
  X,
  Upload,
  Link as LinkIcon,
  AlertCircle,
  Save,
  Camera,
  Layers,
  FileText,
  Image as GalleryPhotoIcon,
  Type,
  Trash2,
  CopyPlus,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

const TEXT_COLOR_SWATCHES = [
  { label: 'Default', value: '' },
  { label: 'White', value: '#FFFFFF' },
  { label: 'Ivory Cream', value: '#FFF8EF' },
  { label: 'Deep Jungle', value: '#0F3628' },
  { label: 'Jungle Green', value: '#174D3A' },
  { label: 'Adventure Orange', value: '#F47A20' },
  { label: 'Leaf Green', value: '#7BAE72' },
  { label: 'Charcoal', value: '#242821' },
  { label: 'Muted Stone', value: '#555A50' },
];

const SECTION_BG_SWATCHES = [
  { label: 'Default Theme', value: '' },
  { label: 'Warm Ivory', value: '#FFF8EF' },
  { label: 'Soft Sand', value: '#F1E6D5' },
  { label: 'Pure White', value: '#FFFFFF' },
  { label: 'Jungle Green', value: '#174D3A' },
  { label: 'Deep Jungle', value: '#0F3628' },
  { label: 'Slate Stone', value: '#FAF6EF' },
];

const FOCAL_PRESETS = [
  { label: 'Top Left', value: 'left top' },
  { label: 'Top Center', value: 'center top' },
  { label: 'Top Right', value: 'right top' },
  { label: 'Center Left', value: 'left center' },
  { label: 'Center', value: 'center center' },
  { label: 'Center Right', value: 'right center' },
  { label: 'Bottom Left', value: 'left bottom' },
  { label: 'Bottom Center', value: 'center bottom' },
  { label: 'Bottom Right', value: 'right bottom' },
];

// ── 1. CMS TEXT + TYPOGRAPHY MODAL ───────────────────────────────────────────

export function CmsTextModal() {
  const {
    activeModal,
    closeModal,
    patchFieldsDirectly,
    patchFieldsAsDraft,
    canPublish,
    saving,
  } = useEgertonCmsGlobal();

  const [value, setValue] = useState('');
  const [style, setStyle] = useState<ElementStyleOverride>({});
  const [showStylePanel, setShowStylePanel] = useState(false);

  useEffect(() => {
    if (activeModal && activeModal.type === 'text') {
      setValue(activeModal.currentValue || '');
      setStyle(activeModal.currentStyle || {});
      setShowStylePanel(false);
    }
  }, [activeModal]);

  if (!activeModal || activeModal.type !== 'text') return null;

  const isDirty =
    value !== (activeModal.currentValue || '') ||
    JSON.stringify(style) !== JSON.stringify(activeModal.currentStyle || {});

  const buildPatches = () => {
    const patches: Record<string, unknown> = { [activeModal.path]: value };
    if (activeModal.stylePath) {
      patches[activeModal.stylePath] = style;
    }
    return patches;
  };

  const handleSaveLive = async (e: React.FormEvent) => {
    e.preventDefault();
    await patchFieldsDirectly(activeModal.pageKey, buildPatches());
  };

  const handleSaveDraft = async (e: React.MouseEvent) => {
    e.preventDefault();
    await patchFieldsAsDraft(activeModal.pageKey, buildPatches());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/45 backdrop-blur-xs">
      <div className="relative w-full max-w-lg bg-white border border-[#E2E5E2] rounded-2xl shadow-xl p-6 text-[#17201D] space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#087F5B] shrink-0" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] truncate">
              Edit Text: {activeModal.label}
            </h3>
            {isDirty && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                Unsaved
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveLive} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#68736F] uppercase tracking-wider">
              Content Copy
            </label>
            {activeModal.isMultiline ? (
              <textarea
                value={value}
                onChange={(e) => setValue(e.target.value)}
                rows={5}
                className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-3 text-sm text-[#17201D] outline-none"
                placeholder="Enter description or narrative copy..."
              />
            ) : (
              <input
                type="text"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-3 text-sm text-[#17201D] outline-none"
                placeholder="Enter headline or label..."
              />
            )}
            <p className="text-[11px] text-[#68736F] flex items-center justify-between">
              <span className="truncate">
                Path: <code className="text-[#087F5B] font-mono">{activeModal.path}</code>
              </span>
              <span>{value.length} chars</span>
            </p>
          </div>

          {/* Collapsible Typography & Visibility Panel */}
          <div className="rounded-xl border border-[#E2E5E2] bg-stone-50/70">
            <button
              type="button"
              onClick={() => setShowStylePanel((p) => !p)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-[#17201D] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Type className="w-3.5 h-3.5 text-[#087F5B]" />
                <span>Typography, Color &amp; Visibility</span>
              </span>
              {showStylePanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showStylePanel && (
              <div className="px-3.5 pb-3.5 pt-2 border-t border-[#E2E5E2] space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-semibold text-[#68736F] block mb-1">
                      Font Size
                    </label>
                    <select
                      value={style.fontSize || 'default'}
                      onChange={(e) =>
                        setStyle((prev) => ({ ...prev, fontSize: e.target.value as FontSizeToken }))
                      }
                      className="w-full bg-white border border-[#E2E5E2] rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="default">Theme Default</option>
                      <option value="xs">Extra Small</option>
                      <option value="sm">Small</option>
                      <option value="base">Body Regular</option>
                      <option value="lg">Large</option>
                      <option value="xl">Subheading XL</option>
                      <option value="2xl">Title 2XL</option>
                      <option value="3xl">Headline 3XL</option>
                      <option value="hero">Hero Display</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#68736F] block mb-1">
                      Font Weight
                    </label>
                    <select
                      value={style.fontWeight || 'default'}
                      onChange={(e) =>
                        setStyle((prev) => ({
                          ...prev,
                          fontWeight: e.target.value as FontWeightToken,
                        }))
                      }
                      className="w-full bg-white border border-[#E2E5E2] rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="default">Theme Default</option>
                      <option value="normal">Normal</option>
                      <option value="medium">Medium</option>
                      <option value="semibold">Semibold</option>
                      <option value="bold">Bold</option>
                      <option value="extrabold">Extra Bold</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#68736F] block mb-1">
                      Alignment
                    </label>
                    <select
                      value={style.textAlign || 'default'}
                      onChange={(e) =>
                        setStyle((prev) => ({ ...prev, textAlign: e.target.value as TextAlignToken }))
                      }
                      className="w-full bg-white border border-[#E2E5E2] rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="default">Theme Default</option>
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#68736F] block mb-1">
                      Line Spacing
                    </label>
                    <select
                      value={style.lineHeight || 'default'}
                      onChange={(e) =>
                        setStyle((prev) => ({
                          ...prev,
                          lineHeight: e.target.value as LineHeightToken,
                        }))
                      }
                      className="w-full bg-white border border-[#E2E5E2] rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="default">Theme Default</option>
                      <option value="tight">Tight</option>
                      <option value="snug">Snug</option>
                      <option value="normal">Normal</option>
                      <option value="relaxed">Relaxed</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#68736F] block mb-1">
                    Semantic Tag / Level
                  </label>
                  <select
                    value={style.headingTag || 'default'}
                    onChange={(e) =>
                      setStyle((prev) => ({
                        ...prev,
                        headingTag: e.target.value as HeadingTagToken,
                      }))
                    }
                    className="w-full bg-white border border-[#E2E5E2] rounded-lg px-2.5 py-1.5 text-xs"
                  >
                    <option value="default">Keep Component Default</option>
                    <option value="h1">H1 (Main Heading)</option>
                    <option value="h2">H2 (Section Heading)</option>
                    <option value="h3">H3 (Card Title)</option>
                    <option value="h4">H4 (Subheading)</option>
                    <option value="p">Paragraph</option>
                    <option value="span">Inline Text</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#68736F] block mb-1.5">
                    Text Color
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {TEXT_COLOR_SWATCHES.map((swatch) => {
                      const active = (style.color || '') === swatch.value;
                      return (
                        <button
                          key={swatch.label}
                          type="button"
                          title={swatch.label}
                          onClick={() => setStyle((prev) => ({ ...prev, color: swatch.value }))}
                          className={`px-2 py-1 rounded-lg border text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                            active
                              ? 'border-[#087F5B] bg-emerald-50 text-[#087F5B]'
                              : 'border-stone-200 bg-white text-stone-600'
                          }`}
                        >
                          {swatch.value && (
                            <span
                              className="w-3 h-3 rounded-full border border-stone-300"
                              style={{ backgroundColor: swatch.value }}
                            />
                          )}
                          <span>{swatch.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-stone-200">
                  <span className="font-semibold text-[#17201D]">Show this element on site</span>
                  <button
                    type="button"
                    onClick={() =>
                      setStyle((prev) => ({ ...prev, visible: prev.visible === false ? true : false }))
                    }
                    className={`relative inline-flex h-5 w-10 items-center rounded-full cursor-pointer transition-colors ${
                      style.visible !== false ? 'bg-[#087F5B]' : 'bg-stone-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                        style.visible !== false ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#E2E5E2]">
            <button
              type="button"
              disabled={saving}
              onClick={closeModal}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Save as Draft</span>
            </button>
            {canPublish && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save & Publish Live'}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

// ── 2. CMS IMAGE + FOCAL / FIT / ALT / CAPTION MODAL ─────────────────────────

export function CmsImageModal() {
  const {
    organisationId,
    activeModal,
    closeModal,
    patchFieldsDirectly,
    patchFieldsAsDraft,
    uploadImageFile,
    canPublish,
    saving,
  } = useEgertonCmsGlobal();

  const [imageUrl, setImageUrl] = useState('');
  const [altText, setAltText] = useState('');
  const [caption, setCaption] = useState('');
  const [focalPoint, setFocalPoint] = useState('center center');
  const [objectFit, setObjectFit] = useState<ObjectFitToken>('cover');
  const [aspectRatio, setAspectRatio] = useState<ImageAspectToken>('default');
  const [uploading, setUploading] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (activeModal && activeModal.type === 'image') {
      setImageUrl(activeModal.currentUrl || '');
      setPreviewSrc(activeModal.currentUrl || '');
      setAltText(activeModal.currentMeta?.alt || '');
      setCaption(activeModal.currentMeta?.caption || '');
      setFocalPoint(activeModal.currentMeta?.focalPoint || 'center center');
      setObjectFit(activeModal.currentMeta?.objectFit || 'cover');
      setAspectRatio(activeModal.currentMeta?.aspectRatio || 'default');
      setUploadError(null);
      setSelectedFile(null);
      setUploadPercent(0);
    }
  }, [activeModal]);

  if (!activeModal || activeModal.type !== 'image') return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setUploadError(null);
      setPreviewSrc(URL.createObjectURL(file));
    }
  };

  const resolveFinalUrl = async (allowEmpty: boolean): Promise<string | null> => {
    let finalUrl = imageUrl.trim();
    if (selectedFile) {
      setUploading(true);
      finalUrl = await uploadImageFile(
        selectedFile,
        activeModal.folder || 'general',
        (pct) => setUploadPercent(pct)
      );
      setUploading(false);
    }
    if (!finalUrl) {
      if (allowEmpty) return '';
      setUploadError('Please select a file, pick from Gallery, or enter an image URL.');
      return null;
    }
    if (isDisallowedImageHost(finalUrl)) {
      setUploadError(
        'Stock/AI image URLs (Unsplash, Google AI) are disallowed. Upload to Firebase Storage or pick from Gallery.'
      );
      return null;
    }
    return finalUrl;
  };

  const buildImagePatches = (finalUrl: string) => {
    const patches: Record<string, unknown> = {
      [activeModal.path]: finalUrl,
    };
    if (activeModal.altPath) patches[activeModal.altPath] = altText;
    if (activeModal.captionPath) patches[activeModal.captionPath] = caption;
    if (activeModal.metaPath) {
      const meta: ImageDisplayMeta = {
        alt: altText,
        caption,
        focalPoint,
        objectFit,
        aspectRatio,
      };
      patches[activeModal.metaPath] = meta;
    }
    return patches;
  };

  const handleSaveLive = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    try {
      const finalUrl = await resolveFinalUrl(false);
      if (finalUrl === null) return;
      await patchFieldsDirectly(activeModal.pageKey, buildImagePatches(finalUrl));
    } catch (err: any) {
      setUploadError(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveDraft = async (e: React.MouseEvent) => {
    e.preventDefault();
    setUploadError(null);
    try {
      const finalUrl = await resolveFinalUrl(false);
      if (finalUrl === null) return;
      await patchFieldsAsDraft(activeModal.pageKey, buildImagePatches(finalUrl));
    } catch (err: any) {
      setUploadError(err?.message || 'Draft upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = async () => {
    setSelectedFile(null);
    setImageUrl('');
    setPreviewSrc('');
    await patchFieldsDirectly(activeModal.pageKey, buildImagePatches(''));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/45 backdrop-blur-xs">
      <div className="relative w-full max-w-xl bg-white border border-[#E2E5E2] rounded-2xl shadow-xl p-6 text-[#17201D] space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#087F5B]" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
              Media &amp; Positioning: {activeModal.label}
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

        {uploadError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        <form onSubmit={handleSaveLive} className="space-y-4">
          <div className="relative w-full h-44 rounded-xl overflow-hidden bg-stone-100 border border-[#E2E5E2] flex items-center justify-center">
            {previewSrc ? (
              <img
                src={previewSrc}
                alt={altText || 'Preview'}
                style={{ objectPosition: focalPoint }}
                className={`w-full h-full ${objectFit === 'contain' ? 'object-contain' : 'object-cover'}`}
              />
            ) : (
              <span className="text-xs text-stone-400">No Image Selected</span>
            )}
            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-stone-900/75 text-[10px] text-white font-mono">
              Preview ({focalPoint}, {objectFit})
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/svg+xml,image/x-icon,image/vnd.microsoft.icon"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2.5 px-3 border border-dashed border-[#087F5B]/40 hover:border-[#087F5B] bg-[#087F5B]/5 rounded-xl text-xs font-semibold text-[#087F5B] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span className="truncate">{selectedFile ? selectedFile.name : 'Upload New Image'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setGalleryOpen(true)}
              className="w-full py-2.5 px-3 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE5] border border-[#087F5B]/30 text-[#087F5B] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <GalleryPhotoIcon className="w-4 h-4" />
              <span>Select from Firebase Gallery</span>
            </button>
          </div>

          {uploading && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-stone-600">
                <span>Uploading to Firebase Storage...</span>
                <span className="font-mono text-[#087F5B] font-semibold">{uploadPercent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-stone-200 overflow-hidden">
                <div className="h-full bg-[#087F5B]" style={{ width: `${uploadPercent}%` }} />
              </div>
            </div>
          )}

          <div className="space-y-2 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                Image URL
              </label>
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => {
                  setImageUrl(e.target.value);
                  setPreviewSrc(e.target.value);
                }}
                placeholder="https://firebasestorage.googleapis.com/..."
                className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                  Alt Text (Accessibility &amp; SEO)
                </label>
                <input
                  type="text"
                  value={altText}
                  onChange={(e) => setAltText(e.target.value)}
                  placeholder="Describe what is shown in the image..."
                  className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                  Caption (Optional)
                </label>
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Optional photo caption..."
                  className="w-full border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div>
                <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                  Focal Point
                </label>
                <select
                  value={focalPoint}
                  onChange={(e) => setFocalPoint(e.target.value)}
                  className="w-full border border-[#E2E5E2] rounded-xl px-2.5 py-2 text-xs bg-white"
                >
                  {FOCAL_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                  Image Fit
                </label>
                <select
                  value={objectFit}
                  onChange={(e) => setObjectFit(e.target.value as ObjectFitToken)}
                  className="w-full border border-[#E2E5E2] rounded-xl px-2.5 py-2 text-xs bg-white"
                >
                  <option value="cover">Cover (Crop to fill)</option>
                  <option value="contain">Contain (Full image)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                  Aspect Ratio
                </label>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as ImageAspectToken)}
                  className="w-full border border-[#E2E5E2] rounded-xl px-2.5 py-2 text-xs bg-white"
                >
                  <option value="default">Component Default</option>
                  <option value="video">16:9 Widescreen</option>
                  <option value="wide">16:10 Landscape</option>
                  <option value="standard">4:3 Standard</option>
                  <option value="square">1:1 Square</option>
                  <option value="portrait">4:5 Portrait</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2E5E2]">
            {activeModal.allowRemove && imageUrl ? (
              <button
                type="button"
                disabled={uploading || saving}
                onClick={handleRemoveImage}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Image</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploading || saving}
                onClick={closeModal}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={uploading || saving}
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-semibold cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
                <span>Save as Draft</span>
              </button>
              {canPublish && (
                <button
                  type="submit"
                  disabled={uploading || saving}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{uploading ? `Uploading (${uploadPercent}%)` : saving ? 'Saving...' : 'Save & Publish Live'}</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>

      <GalleryPickerModal
        isOpen={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        orgId={organisationId === 'platform' ? 'egerton' : organisationId}
        selectedUrl={imageUrl}
        onSelect={(picked) => {
          setSelectedFile(null);
          setImageUrl(picked.imageUrl);
          setPreviewSrc(picked.imageUrl);
          if (!altText && (picked.altText || picked.title)) {
            setAltText(picked.altText || picked.title || '');
          }
          const pickedCaption = (picked as { caption?: string }).caption;
          if (!caption && pickedCaption) {
            setCaption(pickedCaption);
          }
          setUploadError(null);
        }}
      />
    </div>
  );
}

// ── 3. ATOMIC CMS LINK / BUTTON MODAL ────────────────────────────────────────

export function CmsLinkModal() {
  const {
    activeModal,
    closeModal,
    patchFieldsDirectly,
    patchFieldsAsDraft,
    canPublish,
    saving,
  } = useEgertonCmsGlobal();

  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [isVisible, setIsVisible] = useState(true);
  const [btnStyle, setBtnStyle] = useState<ButtonStyleOverride>({});

  useEffect(() => {
    if (activeModal && activeModal.type === 'link') {
      setText(activeModal.currentText || '');
      setUrl(activeModal.currentUrl || '');
      setIsVisible(activeModal.currentVisible !== false);
      setBtnStyle(activeModal.currentButtonStyle || {});
    }
  }, [activeModal]);

  if (!activeModal || activeModal.type !== 'link') return null;

  const buildPatches = () => {
    const patches: Record<string, unknown> = {
      [activeModal.textPath]: text,
      [activeModal.urlPath]: url,
    };
    if (activeModal.visiblePath) {
      patches[activeModal.visiblePath] = isVisible;
    }
    if (activeModal.stylePath) {
      patches[activeModal.stylePath] = { ...btnStyle, visible: isVisible };
    }
    return patches;
  };

  const handleSaveLive = async (e: React.FormEvent) => {
    e.preventDefault();
    await patchFieldsDirectly(activeModal.pageKey, buildPatches());
  };

  const handleSaveDraft = async (e: React.MouseEvent) => {
    e.preventDefault();
    await patchFieldsAsDraft(activeModal.pageKey, buildPatches());
  };

  const quickRoutes = activeModal.pageKey.startsWith('platform_')
    ? [
        { label: 'Sign Up', path: '/signup' },
        { label: 'Features', path: '/features' },
        { label: 'Pricing', path: '/pricing' },
        { label: 'About', path: '/about' },
        { label: 'Blog', path: '/blog' },
        { label: 'Contact', path: '/contact' },
      ]
    : [
        { label: 'Rider Portal', path: '/portal/egerton' },
        { label: 'Home', path: '/egerton' },
        { label: 'About', path: '/egerton/about' },
        { label: 'Rides & Trails', path: '/egerton/rides' },
        { label: 'Events', path: '/egerton/events' },
        { label: 'Gallery', path: '/egerton/gallery' },
        { label: 'Blog', path: '/egerton/blog' },
      ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/45 backdrop-blur-xs">
      <div className="relative w-full max-w-lg bg-white border border-[#E2E5E2] rounded-2xl shadow-xl p-6 text-[#17201D] space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
          <div className="flex items-center gap-2">
            <LinkIcon className="w-4 h-4 text-[#087F5B]" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
              Edit Button &amp; Link: {activeModal.label}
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

        <form onSubmit={handleSaveLive} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#68736F] uppercase tracking-wider">
              Button / Link Text
            </label>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              required
              className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] rounded-xl px-4 py-2.5 text-sm outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#68736F] uppercase tracking-wider">
              Destination URL (Internal `/path` or External `https://...`)
            </label>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
              className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] rounded-xl px-4 py-2.5 text-sm outline-none"
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              <span className="text-[10px] text-[#68736F] self-center mr-1">Quick Pages:</span>
              {quickRoutes.map((quick) => (
                <button
                  key={quick.path}
                  type="button"
                  onClick={() => setUrl(quick.path)}
                  className="px-2 py-0.5 rounded bg-stone-100 hover:bg-emerald-50 text-stone-600 hover:text-[#087F5B] border border-stone-200 text-[10px] font-mono cursor-pointer"
                >
                  {quick.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                Button Style
              </label>
              <select
                value={btnStyle.variant || 'default'}
                onChange={(e) =>
                  setBtnStyle((prev) => ({
                    ...prev,
                    variant: e.target.value as ButtonStyleOverride['variant'],
                  }))
                }
                className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs"
              >
                <option value="default">Keep Default Style</option>
                <option value="primary">Adventure Orange</option>
                <option value="secondary">Deep Jungle Green</option>
                <option value="outline">Outline</option>
                <option value="ghost">Translucent Glass</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                Open Link In
              </label>
              <select
                value={btnStyle.target || '_self'}
                onChange={(e) =>
                  setBtnStyle((prev) => ({
                    ...prev,
                    target: e.target.value as '_self' | '_blank',
                  }))
                }
                className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3 py-2 text-xs"
              >
                <option value="_self">Same Tab</option>
                <option value="_blank">New Tab</option>
              </select>
            </div>
          </div>

          <div className="pt-2 border-t border-[#E2E5E2] flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#17201D]">Button Visibility</p>
              <p className="text-[11px] text-[#68736F]">Show or hide this button for public visitors.</p>
            </div>
            <button
              type="button"
              onClick={() => setIsVisible(!isVisible)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full cursor-pointer transition-colors ${
                isVisible ? 'bg-[#087F5B]' : 'bg-stone-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  isVisible ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#E2E5E2]">
            <button
              type="button"
              disabled={saving}
              onClick={closeModal}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-semibold cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Save as Draft</span>
            </button>
            {canPublish && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save & Publish Live'}</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

// ── 4. SECTION SETTINGS, LAYOUT, BACKGROUND & DUPLICATION MODAL ──────────────

export function CmsSectionModal() {
  const {
    organisationId,
    activeModal,
    closeModal,
    patchFieldsDirectly,
    patchFieldsAsDraft,
    uploadImageFile,
    canPublish,
    saving,
  } = useEgertonCmsGlobal();

  const pageKey = activeModal?.type === 'section' ? activeModal.pageKey : 'home';
  const { content } = useEgertonPageCms(pageKey);

  const [isVisible, setIsVisible] = useState(true);
  const [config, setConfig] = useState<SectionLayoutConfig>({});
  const [orderList, setOrderList] = useState<string[]>([]);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [uploadingBg, setUploadingBg] = useState(false);

  useEffect(() => {
    if (activeModal && activeModal.type === 'section') {
      setIsVisible(activeModal.isVisible !== false);
      setConfig(activeModal.currentConfig || {});
      setOrderList(
        activeModal.sectionOrder && activeModal.sectionOrder.length > 0
          ? activeModal.sectionOrder
          : activeModal.defaultSectionOrder || []
      );
    }
  }, [activeModal]);

  if (!activeModal || activeModal.type !== 'section') return null;

  const buildPatches = () => {
    const patches: Record<string, unknown> = {
      [activeModal.visiblePath]: isVisible,
    };
    if (activeModal.configPath) {
      patches[activeModal.configPath] = { ...config, visible: isVisible };
    }
    if (orderList.length > 0) {
      patches.sectionOrder = orderList;
    }
    return patches;
  };

  const handleSaveLive = async (e: React.FormEvent) => {
    e.preventDefault();
    await patchFieldsDirectly(activeModal.pageKey, buildPatches());
  };

  const handleSaveDraft = async (e: React.MouseEvent) => {
    e.preventDefault();
    await patchFieldsAsDraft(activeModal.pageKey, buildPatches());
  };

  const handleDuplicateSection = async () => {
    const existingCustom = Array.isArray((content as any)?.customSections)
      ? ([...(content as any).customSections] as any[])
      : [];
    const newId = `custom_${Date.now()}`;
    const newItem = {
      id: newId,
      badge: 'Highlight Banner',
      heading: `${activeModal.label} — Highlight`,
      description: 'Edit this duplicated promo block directly in Visual Edit.',
      ctaText: 'Learn More',
      ctaLink: '/portal/egerton',
      image: config.backgroundImage || '',
      backgroundColor: config.backgroundColor || '#174D3A',
      visible: true,
    };
    const nextCustom = [...existingCustom, newItem];
    const nextOrder = orderList.includes(newId) ? orderList : [...orderList, newId];
    await patchFieldsDirectly(activeModal.pageKey, {
      customSections: nextCustom,
      sectionOrder: nextOrder,
    });
  };

  const handleBgUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingBg(true);
      const url = await uploadImageFile(file, 'sections');
      setConfig((prev) => ({ ...prev, backgroundImage: url }));
    } finally {
      setUploadingBg(false);
    }
  };

  const moveOrder = (idx: number, dir: -1 | 1) => {
    const next = idx + dir;
    if (next < 0 || next >= orderList.length) return;
    setOrderList(reorderListItem(orderList, idx, next));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/45 backdrop-blur-xs">
      <div className="relative w-full max-w-xl bg-white border border-[#E2E5E2] rounded-2xl shadow-xl p-6 text-[#17201D] space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#087F5B]" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
              Section Settings: {activeModal.label}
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

        <form onSubmit={handleSaveLive} className="space-y-4 text-xs">
          {/* Visibility */}
          <div className="p-3.5 rounded-xl bg-stone-50 border border-[#E2E5E2] flex items-center justify-between">
            <div>
              <p className="font-semibold text-[#17201D]">Section Visibility</p>
              <p className="text-[11px] text-[#68736F]">
                {isVisible ? 'Displayed to public visitors.' : 'Hidden from public visitors.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsVisible(!isVisible)}
              className={`relative inline-flex h-6 w-11 items-center rounded-full cursor-pointer transition-colors ${
                isVisible ? 'bg-[#087F5B]' : 'bg-stone-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  isVisible ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Background Swatches & Image */}
          <div className="p-3.5 rounded-xl border border-[#E2E5E2] space-y-3">
            <p className="font-semibold text-[#17201D] uppercase tracking-wider text-[11px]">
              Section Background
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SECTION_BG_SWATCHES.map((sw) => {
                const active = (config.backgroundColor || '') === sw.value;
                return (
                  <button
                    key={sw.label}
                    type="button"
                    onClick={() => setConfig((p) => ({ ...p, backgroundColor: sw.value }))}
                    className={`px-2 py-1 rounded-lg border text-[10px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                      active
                        ? 'border-[#087F5B] bg-emerald-50 text-[#087F5B]'
                        : 'border-stone-200 bg-white text-stone-600'
                    }`}
                  >
                    {sw.value && (
                      <span
                        className="w-3 h-3 rounded-full border border-stone-300"
                        style={{ backgroundColor: sw.value }}
                      />
                    )}
                    <span>{sw.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold cursor-pointer inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingBg ? 'Uploading...' : 'Upload Background Image'}</span>
                <input type="file" accept="image/*" onChange={handleBgUpload} className="hidden" />
              </label>
              <button
                type="button"
                onClick={() => setGalleryOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-[#EAF7F2] text-[#087F5B] font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <GalleryPhotoIcon className="w-3.5 h-3.5" />
                <span>Gallery Picker</span>
              </button>
              {config.backgroundImage && (
                <button
                  type="button"
                  onClick={() => setConfig((p) => ({ ...p, backgroundImage: '' }))}
                  className="px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 font-semibold cursor-pointer"
                >
                  Clear BG Image
                </button>
              )}
            </div>
          </div>

          {/* Spacing, Alignment, Layout & Display Count */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                Vertical Spacing
              </label>
              <select
                value={config.paddingY || 'default'}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, paddingY: e.target.value as PaddingToken }))
                }
                className="w-full border border-[#E2E5E2] rounded-xl px-2.5 py-2 text-xs bg-white"
              >
                <option value="default">Default</option>
                <option value="compact">Compact</option>
                <option value="standard">Standard</option>
                <option value="spacious">Spacious</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                Content Alignment
              </label>
              <select
                value={config.textAlign || 'default'}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, textAlign: e.target.value as TextAlignToken }))
                }
                className="w-full border border-[#E2E5E2] rounded-xl px-2.5 py-2 text-xs bg-white"
              >
                <option value="default">Default</option>
                <option value="left">Left</option>
                <option value="center">Center</option>
              </select>
            </div>

            {activeModal.supportsLayout && (
              <div>
                <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                  Layout Variation
                </label>
                <select
                  value={config.layoutVariant || 'grid'}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      layoutVariant: e.target.value as SectionLayoutConfig['layoutVariant'],
                    }))
                  }
                  className="w-full border border-[#E2E5E2] rounded-xl px-2.5 py-2 text-xs bg-white"
                >
                  <option value="grid">Grid Cards</option>
                  <option value="carousel">Horizontal Scroll / Carousel</option>
                  <option value="list">Compact List</option>
                </select>
              </div>
            )}

            {activeModal.supportsDisplayCount && (
              <div>
                <label className="text-[11px] font-semibold text-[#68736F] uppercase block mb-1">
                  Max Items Displayed
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={config.displayCount || ''}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      displayCount: e.target.value ? Number(e.target.value) : undefined,
                    }))
                  }
                  placeholder="All"
                  className="w-full border border-[#E2E5E2] rounded-xl px-2.5 py-2 text-xs bg-white"
                />
              </div>
            )}
          </div>

          {/* Section Reordering */}
          {orderList.length > 1 && (
            <div className="p-3.5 rounded-xl border border-[#E2E5E2] space-y-2">
              <p className="font-semibold text-[#17201D] uppercase tracking-wider text-[11px]">
                Page Section Order
              </p>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {orderList.map((secKey, idx) => (
                  <div
                    key={secKey}
                    className={`flex items-center justify-between px-3 py-1.5 rounded-lg border text-xs ${
                      secKey === activeModal.sectionId
                        ? 'bg-emerald-50 border-[#087F5B]/40 font-semibold text-[#087F5B]'
                        : 'bg-stone-50 border-stone-200 text-stone-700'
                    }`}
                  >
                    <span className="truncate">{secKey}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveOrder(idx, -1)}
                        className="p-1 rounded hover:bg-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderList.length - 1}
                        onClick={() => moveOrder(idx, 1)}
                        className="p-1 rounded hover:bg-white disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2E5E2]">
            {activeModal.supportsDuplicate && !activeModal.sectionId?.startsWith('custom_') ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleDuplicateSection}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold cursor-pointer"
              >
                <CopyPlus className="w-3.5 h-3.5" />
                <span>Duplicate as Banner</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={closeModal}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:bg-stone-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-semibold cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
                <span>Save as Draft</span>
              </button>
              {canPublish && (
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving...' : 'Save & Publish Live'}</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>

      <GalleryPickerModal
        isOpen={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        orgId={organisationId === 'platform' ? 'egerton' : organisationId}
        selectedUrl={config.backgroundImage || ''}
        onSelect={(picked) => setConfig((p) => ({ ...p, backgroundImage: picked.imageUrl }))}
      />
    </div>
  );
}
