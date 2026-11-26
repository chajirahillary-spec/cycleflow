'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useEgertonCmsGlobal } from '@/context/EgertonCmsContext';
import GalleryPickerModal from '@/components/cms/gallery/GalleryPickerModal';
import { isDisallowedImageHost } from '@/lib/cms/imagePolicy';
import { Image as GalleryPhotoIcon } from 'lucide-react';
import {
  X,
  Upload,
  Link as LinkIcon,
  CheckCircle2,
  AlertCircle,
  Save,
  Camera,
  Layers,
  FileText,
} from 'lucide-react';

// ── 1. CMS TEXT MODAL ────────────────────────────────────────────────────────

export function CmsTextModal() {
  const { activeModal, closeModal, saveFieldDirectly, saveFieldAsDraft, saving } =
    useEgertonCmsGlobal();
  const [value, setValue] = useState('');

  useEffect(() => {
    if (activeModal && activeModal.type === 'text') {
      setValue(activeModal.currentValue || '');
    }
  }, [activeModal]);

  if (!activeModal || activeModal.type !== 'text') return null;

  const handleSaveLive = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveFieldDirectly(activeModal.pageKey, activeModal.path, value);
  };

  const handleSaveDraft = async (e: React.MouseEvent) => {
    e.preventDefault();
    await saveFieldAsDraft(activeModal.pageKey, activeModal.path, value);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-lg bg-white border border-[#E2E5E2] rounded-2xl shadow-xl p-6 text-[#17201D] space-y-4 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#087F5B]"></span>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
              CMS Editor: {activeModal.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSaveLive} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#68736F] uppercase tracking-wider">
              Content Value
            </label>
            {activeModal.isMultiline ? (
              <textarea
                value={value}
                onChange={(e) => setValue(e.target.value)}
                rows={5}
                required
                className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-3 text-sm text-[#17201D] placeholder-stone-400 outline-none transition-colors"
                placeholder="Enter description or narrative copy..."
              />
            ) : (
              <input
                type="text"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
                className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-3 text-sm text-[#17201D] placeholder-stone-400 outline-none transition-colors"
                placeholder="Enter headline or label..."
              />
            )}
            <p className="text-[11px] text-[#68736F] flex items-center justify-between">
              <span>
                Path: <code className="text-[#087F5B] font-mono font-medium">{activeModal.path}</code>
              </span>
              <span>{value.length} characters</span>
            </p>
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 pt-3 border-t border-[#E2E5E2]">
            <button
              type="button"
              disabled={saving}
              onClick={closeModal}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Save as Draft</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save & Publish Live'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── 2. CMS IMAGE MODAL ───────────────────────────────────────────────────────

export function CmsImageModal() {
  const {
    organisationId,
    activeModal,
    closeModal,
    saveFieldDirectly,
    saveFieldAsDraft,
    uploadImageFile,
    saving,
  } = useEgertonCmsGlobal();
  const [imageUrl, setImageUrl] = useState('');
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
      const localUrl = URL.createObjectURL(file);
      setPreviewSrc(localUrl);
    }
  };

  const processImageUpload = async (): Promise<string | null> => {
    let finalUrl = imageUrl;
    if (selectedFile) {
      setUploading(true);
      const uploadedUrl = await uploadImageFile(
        selectedFile,
        activeModal.folder || 'general',
        (pct) => setUploadPercent(pct)
      );
      finalUrl = uploadedUrl;
      setUploading(false);
    }
    if (!finalUrl) {
      setUploadError('Please select a file or provide a valid image URL.');
      return null;
    }
    if (isDisallowedImageHost(finalUrl)) {
      setUploadError(
        'Stock/AI image URLs (Unsplash, Google AI) are disallowed. Please upload or pick from the Firebase Gallery.'
      );
      return null;
    }
    return finalUrl;
  };

  const handleSaveLive = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    try {
      const finalUrl = await processImageUpload();
      if (!finalUrl) return;
      await saveFieldDirectly(activeModal.pageKey, activeModal.path, finalUrl);
    } catch (err: any) {
      console.error('Save failed:', err);
      setUploadError(err?.message || 'Upload failed. Check connection.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveDraft = async (e: React.MouseEvent) => {
    e.preventDefault();
    setUploadError(null);
    try {
      const finalUrl = await processImageUpload();
      if (!finalUrl) return;
      await saveFieldAsDraft(activeModal.pageKey, activeModal.path, finalUrl);
    } catch (err: any) {
      console.error('Draft save failed:', err);
      setUploadError(err?.message || 'Upload failed. Check connection.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-lg bg-white border border-[#E2E5E2] rounded-2xl shadow-xl p-6 text-[#17201D] space-y-4 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-[#087F5B]" />
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
              Replace Image: {activeModal.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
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
          {/* Live Preview */}
          <div className="relative w-full h-44 rounded-xl overflow-hidden bg-stone-100 border border-[#E2E5E2] flex items-center justify-center">
            {previewSrc ? (
              <img
                src={previewSrc}
                alt="Image Preview"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xs text-stone-400">No Image Available</span>
            )}
            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-stone-900/75 text-[10px] text-white font-mono">
              Live Preview
            </span>
          </div>

          {/* Option 1: Firebase Storage File Upload */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#68736F] uppercase tracking-wider flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Upload New File to Firebase Storage</span>
            </label>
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
              className="w-full py-3 px-4 border border-dashed border-[#087F5B]/40 hover:border-[#087F5B] bg-[#087F5B]/5 hover:bg-[#087F5B]/10 rounded-xl text-xs font-semibold text-[#087F5B] flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span className="truncate max-w-[320px]">
                {selectedFile
                  ? selectedFile.name
                  : 'Choose Image (JPG, PNG, WEBP, SVG, ICO up to 15MB)'}
              </span>
            </button>

            {uploading && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-stone-600">
                  <span>Uploading to Firebase Storage...</span>
                  <span className="font-mono text-[#087F5B] font-semibold">{uploadPercent}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-stone-200 overflow-hidden">
                  <div
                    className="h-full bg-[#087F5B] transition-all duration-200"
                    style={{ width: `${uploadPercent}%` }}
                  ></div>
                </div>
              </div>
            )}
          </div>

          {/* Option 2: Choose from Firebase Gallery */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#087F5B]/20 bg-[#EAF7F2]/60 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#17201D]">Firebase Storage Gallery</p>
              <p className="text-[11px] text-[#68736F]">Pick a verified club photo already uploaded.</p>
            </div>
            <button
              type="button"
              onClick={() => setGalleryOpen(true)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold cursor-pointer"
            >
              <GalleryPhotoIcon className="w-3.5 h-3.5" />
              <span>Choose from Gallery</span>
            </button>
          </div>

          {/* Option 2: Direct URL */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#68736F] uppercase tracking-wider flex items-center gap-1.5">
              <LinkIcon className="w-3.5 h-3.5 text-stone-400" />
              <span>Or Direct Image URL</span>
            </label>
            <input
              type="url"
              value={imageUrl}
              onChange={(e) => {
                setImageUrl(e.target.value);
                setPreviewSrc(e.target.value);
              }}
              placeholder="https://..."
              className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-2.5 text-xs text-[#17201D] placeholder-stone-400 outline-none transition-colors"
            />
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 pt-3 border-t border-[#E2E5E2]">
            <button
              type="button"
              disabled={uploading || saving}
              onClick={closeModal}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={uploading || saving}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Save as Draft</span>
            </button>
            <button
              type="submit"
              disabled={uploading || saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {uploading
                  ? `Uploading (${uploadPercent}%)`
                  : saving
                  ? 'Saving...'
                  : 'Save & Publish Live'}
              </span>
            </button>
          </div>
        </form>
      </div>

      <GalleryPickerModal
        isOpen={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        orgId={organisationId}
        selectedUrl={imageUrl}
        onSelect={(picked) => {
          setSelectedFile(null);
          setImageUrl(picked.imageUrl);
          setPreviewSrc(picked.imageUrl);
          setUploadError(null);
        }}
      />
    </div>
  );
}

// ── 3. CMS LINK / BUTTON MODAL ───────────────────────────────────────────────

export function CmsLinkModal() {
  const {
    activeModal,
    closeModal,
    saveFieldDirectly,
    saveFieldAsDraft,
    saving,
  } = useEgertonCmsGlobal();

  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    if (activeModal && activeModal.type === 'link') {
      setText(activeModal.currentText || '');
      setUrl(activeModal.currentUrl || '');
      setIsVisible(activeModal.currentVisible !== false);
    }
  }, [activeModal]);

  if (!activeModal || activeModal.type !== 'link') return null;

  const handleSaveLive = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveFieldDirectly(activeModal.pageKey, activeModal.textPath, text);
    await saveFieldDirectly(activeModal.pageKey, activeModal.urlPath, url);
    if (activeModal.visiblePath) {
      await saveFieldDirectly(activeModal.pageKey, activeModal.visiblePath, isVisible);
    }
  };

  const handleSaveDraft = async (e: React.MouseEvent) => {
    e.preventDefault();
    await saveFieldAsDraft(activeModal.pageKey, activeModal.textPath, text);
    await saveFieldAsDraft(activeModal.pageKey, activeModal.urlPath, url);
    if (activeModal.visiblePath) {
      await saveFieldAsDraft(activeModal.pageKey, activeModal.visiblePath, isVisible);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-lg bg-white border border-[#E2E5E2] rounded-2xl shadow-xl p-6 text-[#17201D] space-y-4 max-h-[92vh] overflow-y-auto">
        {/* Header */}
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
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveLive} className="space-y-4">
          {/* Button Text */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#68736F] uppercase tracking-wider">
              Button / Link Text
            </label>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              required
              placeholder="e.g., Book a Ride Now"
              className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-2.5 text-sm text-[#17201D] placeholder-stone-400 outline-none transition-colors"
            />
            <p className="text-[11px] text-[#68736F] font-mono">
              Path: {activeModal.textPath}
            </p>
          </div>

          {/* Destination URL */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#68736F] uppercase tracking-wider">
              Destination URL
            </label>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
              placeholder="/rentals, /egerton/rides, or https://..."
              className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-2.5 text-sm text-[#17201D] placeholder-stone-400 outline-none transition-colors"
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              <span className="text-[10px] text-[#68736F] self-center mr-1">Quick Links:</span>
              {[
                { label: 'Fleet Rentals', path: '/rentals' },
                { label: 'Rides & Trails', path: '/egerton/rides' },
                { label: 'Events', path: '/egerton/events' },
                { label: 'About', path: '/egerton/about' },
                { label: 'Gallery', path: '/egerton/gallery' },
                { label: 'Blog', path: '/egerton/blog' },
              ].map((quick) => (
                <button
                  key={quick.path}
                  type="button"
                  onClick={() => setUrl(quick.path)}
                  className="px-2 py-0.5 rounded bg-stone-100 hover:bg-emerald-50 text-stone-600 hover:text-[#087F5B] border border-stone-200 text-[10px] font-mono transition-colors"
                >
                  {quick.label}
                </button>
              ))}
            </div>
          </div>

          {/* Visibility Toggle if supported */}
          {activeModal.visiblePath && (
            <div className="pt-2 border-t border-[#E2E5E2] flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-[#17201D]">Button Visibility</p>
                <p className="text-[11px] text-[#68736F]">
                  Toggle whether this CTA button is visible to visitors.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsVisible(!isVisible)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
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
          )}

          {/* Action buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 pt-3 border-t border-[#E2E5E2]">
            <button
              type="button"
              disabled={saving}
              onClick={closeModal}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Save as Draft</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save & Publish Live'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── 4. CMS SECTION MODAL ─────────────────────────────────────────────────────

export function CmsSectionModal() {
  const {
    activeModal,
    closeModal,
    saveFieldDirectly,
    saveFieldAsDraft,
    saving,
  } = useEgertonCmsGlobal();

  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    if (activeModal && activeModal.type === 'section') {
      setIsVisible(activeModal.isVisible !== false);
    }
  }, [activeModal]);

  if (!activeModal || activeModal.type !== 'section') return null;

  const handleSaveLive = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveFieldDirectly(activeModal.pageKey, activeModal.visiblePath, isVisible);
  };

  const handleSaveDraft = async (e: React.MouseEvent) => {
    e.preventDefault();
    await saveFieldAsDraft(activeModal.pageKey, activeModal.visiblePath, isVisible);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="relative w-full max-w-md bg-white border border-[#E2E5E2] rounded-2xl shadow-xl p-6 text-[#17201D] space-y-4 max-h-[92vh] overflow-y-auto">
        {/* Header */}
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
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveLive} className="space-y-4">
          <div className="p-4 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-[#17201D]">Section Visibility</p>
                <p className="text-xs text-[#68736F]">
                  {isVisible
                    ? 'Active and displayed on public website.'
                    : 'Hidden from public visitors. Visible only to admins.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsVisible(!isVisible)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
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
            <p className="text-[11px] text-[#68736F] font-mono">
              Control Path: {activeModal.visiblePath}
            </p>
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 pt-3 border-t border-[#E2E5E2]">
            <button
              type="button"
              disabled={saving}
              onClick={closeModal}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Save as Draft</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save & Publish Live'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
