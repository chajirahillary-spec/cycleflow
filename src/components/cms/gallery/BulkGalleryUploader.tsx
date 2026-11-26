'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Upload,
  X,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Sparkles,
  Layers,
  Image as ImageIcon,
  Trash2,
  Camera,
  FolderOpen,
} from 'lucide-react';
import { GalleryMediaItem } from '@/lib/cms/types';
import {
  uploadCmsImage,
  saveMultipleGalleryItems,
  formatCmsError,
  DEFAULT_ORGANISATION_ID,
} from '@/lib/cms/egertonCmsService';
import { validateImageFile, optimizeImageForWeb } from '@/lib/imageOptimization';

interface UploadQueueItem {
  id: string;
  file: File;
  previewUrl: string;
  title: string;
  category: string;
  caption: string;
  altText: string;
  aspectRatio: 'landscape' | 'portrait' | 'square' | 'wide';
  photographer: string;
  location: string;
  isPublished: boolean;
  status: 'idle' | 'uploading' | 'completed' | 'error' | 'cancelled';
  progress: number;
  errorMessage?: string;
  resultItem?: GalleryMediaItem;
}

interface BulkGalleryUploaderProps {
  categories: string[];
  userEmail?: string;
  orgId?: string;
  onUploadSuccess: (items: GalleryMediaItem[]) => void;
  onClose?: () => void;
}

const CONCURRENCY_LIMIT = 3;
const MAX_BATCH_SIZE = 500;

export default function BulkGalleryUploader({
  categories,
  userEmail,
  orgId = DEFAULT_ORGANISATION_ID,
  onUploadSuccess,
  onClose,
}: BulkGalleryUploaderProps) {
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const selectableCategories = React.useMemo(() => {
    const cleaned = (categories || [])
      .map((c) => (typeof c === 'string' ? c.trim() : ''))
      .filter((c) => c.length > 0 && c.toLowerCase() !== 'all');
    const unique = Array.from(new Set(cleaned));
    return unique.length > 0
      ? unique
      : ['Expeditions', 'Campus Life', 'Heritage', 'Events', 'Workshops', 'Portraits'];
  }, [categories]);

  // Batch default configuration applied to new drops
  const [defaultCategory, setDefaultCategory] = useState<string>(
    selectableCategories[0] || 'Expeditions'
  );
  const [defaultStatus, setDefaultStatus] = useState<boolean>(true);
  const [defaultPhotographer, setDefaultPhotographer] = useState<string>('Cruiser Media Team');
  const [defaultLocation, setDefaultLocation] = useState<string>('Egerton University, Njoro');
  const [defaultAspectRatio, setDefaultAspectRatio] = useState<
    'landscape' | 'portrait' | 'square' | 'wide'
  >('landscape');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isCancelledRef = useRef(false);
  const queueRef = useRef<UploadQueueItem[]>([]);
  queueRef.current = queue;

  // Window unload warning when uploads are in progress
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isProcessing) {
        e.preventDefault();
        e.returnValue = 'Uploads in progress. Leaving will cancel active uploads.';
        return e.returnValue;
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isProcessing]);

  // Clean filename to human readable title
  const cleanFilenameToTitle = (filename: string): string => {
    const withoutExt = filename.substring(0, filename.lastIndexOf('.')) || filename;
    return withoutExt
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b\w/g, (c) => c.toUpperCase());
  };

  // Add files to queue
  const addFilesToQueue = (files: FileList | File[]) => {
    const newItems: UploadQueueItem[] = [];
    const remainingSlots = MAX_BATCH_SIZE - queue.length;

    if (remainingSlots <= 0) {
      alert(`Maximum bulk batch limit of ${MAX_BATCH_SIZE} items reached.`);
      return;
    }

    const filesToTake = Array.from(files).slice(0, remainingSlots);

    for (const file of filesToTake) {
      if (
        !file.type.startsWith('image/') &&
        !/\.(jpe?g|png|webp|gif|avif|svg)$/i.test(file.name)
      ) {
        continue;
      }

      const id = `bulk-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const previewUrl = URL.createObjectURL(file);
      const title = cleanFilenameToTitle(file.name);

      newItems.push({
        id,
        file,
        previewUrl,
        title,
        category: defaultCategory,
        caption: `Captured during Cruiser activities around ${defaultLocation}.`,
        altText: title,
        aspectRatio: defaultAspectRatio,
        photographer: defaultPhotographer,
        location: defaultLocation,
        isPublished: defaultStatus,
        status: 'idle',
        progress: 0,
      });
    }

    setQueue((prev) => [...prev, ...newItems]);
  };

  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFilesToQueue(e.dataTransfer.files);
    }
  };

  // Remove single item from queue
  const removeItem = (id: string) => {
    setQueue((prev) => {
      const item = prev.find((i) => i.id === id);
      if (item) {
        URL.revokeObjectURL(item.previewUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
  };

  // Clear completed or all items
  const clearQueue = () => {
    if (isProcessing) {
      const confirm = window.confirm('Cancel all active uploads and clear the queue?');
      if (!confirm) return;
      isCancelledRef.current = true;
    }
    queue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setQueue([]);
    setIsProcessing(false);
  };

  // Upload single item worker with validation, optimization, and micro-batch commit
  const uploadSingleItem = async (item: UploadQueueItem): Promise<GalleryMediaItem | null> => {
    try {
      setQueue((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, status: 'uploading', progress: 5, errorMessage: undefined } : i))
      );

      // 1. Client-side validation: catch corrupt, empty, or oversized images before upload
      const validation = await validateImageFile(item.file);
      if (!validation.valid) {
        throw new Error(validation.error || 'Corrupt or unreadable image file.');
      }

      setQueue((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, progress: 15 } : i))
      );

      // 2. Client-side normalization & WebP compression (strips EXIF, bounded dimension scaling)
      const optimized = await optimizeImageForWeb(item.file, {
        maxWidth: 2560,
        maxHeight: 2560,
        quality: 0.85,
        convertToWebP: true,
      });

      setQueue((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, progress: 30 } : i))
      );

      // 3. Resumable Storage upload with live progress updates
      const uploadResult = await uploadCmsImage(
        optimized.file,
        'gallery',
        (percent) => {
          setQueue((prev) =>
            prev.map((i) =>
              i.id === item.id ? { ...i, progress: Math.min(95, 30 + Math.round(percent * 0.6)) } : i
            )
          );
        },
        orgId
      );

      const derivedAspectRatio: GalleryMediaItem['aspectRatio'] =
        optimized.width && optimized.height
          ? optimized.width > optimized.height * 1.15
            ? 'landscape'
            : optimized.height > optimized.width * 1.15
              ? 'portrait'
              : 'square'
          : item.aspectRatio;

      const mediaRecord: GalleryMediaItem = {
        id: `photo-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        title: item.title,
        caption: item.caption,
        category: item.category,
        imageUrl: uploadResult.downloadUrl,
        storagePath: uploadResult.storagePath,
        altText: item.altText || item.title,
        photographer: item.photographer,
        location: item.location,
        aspectRatio: derivedAspectRatio,
        width: optimized.width,
        height: optimized.height,
        luminance: optimized.luminance,
        focalPoint: 'center center',
        placements: ['gallery_only'],
        featured: false,
        isPublished: item.isPublished,
        order: Date.now(),
        fileSizeBytes: optimized.optimizedSizeBytes,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // 4. Incremental / micro-batch Firestore commit: persist immediately so network drops don't orphan files
      await saveMultipleGalleryItems([mediaRecord], userEmail, orgId);

      setQueue((prev) =>
        prev.map((i) =>
          i.id === item.id
            ? { ...i, status: 'completed', progress: 100, resultItem: mediaRecord }
            : i
        )
      );

      // Notify parent incrementally
      onUploadSuccess([mediaRecord]);

      return mediaRecord;
    } catch (err: any) {
      console.error(`Upload error for ${item.title}:`, err);
      const friendlyError = formatCmsError(err);
      setQueue((prev) =>
        prev.map((i) =>
          i.id === item.id
            ? { ...i, status: 'error', errorMessage: friendlyError }
            : i
        )
      );
      return null;
    }
  };

  // Retry an individual failed item
  const retrySingleItem = async (itemId: string) => {
    const target = queueRef.current.find((i) => i.id === itemId);
    if (!target || target.status === 'uploading' || target.status === 'completed') return;
    await uploadSingleItem(target);
  };

  // Master Queue Controller with Bounded Concurrency
  const startUpload = async (retryOnly: boolean = false) => {
    if (isProcessing) return;

    isCancelledRef.current = false;
    setIsProcessing(true);

    const itemsToProcess = queueRef.current.filter((item) =>
      retryOnly ? item.status === 'error' : item.status === 'idle' || item.status === 'error'
    );

    if (itemsToProcess.length === 0) {
      setIsProcessing(false);
      return;
    }

    const pendingQueue = [...itemsToProcess];

    const runWorker = async () => {
      while (pendingQueue.length > 0 && !isCancelledRef.current) {
        const nextItem = pendingQueue.shift();
        if (!nextItem) break;
        await uploadSingleItem(nextItem);
      }
    };

    const activeWorkers: Promise<void>[] = [];
    const poolSize = Math.min(CONCURRENCY_LIMIT, pendingQueue.length);

    for (let w = 0; w < poolSize; w++) {
      activeWorkers.push(runWorker());
    }

    await Promise.all(activeWorkers);
    setIsProcessing(false);
  };

  const totalCount = queue.length;
  const completedCount = queue.filter((i) => i.status === 'completed').length;
  const errorCount = queue.filter((i) => i.status === 'error').length;
  const uploadingCount = queue.filter((i) => i.status === 'uploading').length;
  const idleCount = queue.filter((i) => i.status === 'idle').length;

  const totalProgressPercent =
    totalCount > 0
      ? Math.round(
          queue.reduce((acc, curr) => acc + (curr.status === 'completed' ? 100 : curr.progress), 0) /
            totalCount
        )
      : 0;

  return (
    <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] text-[#17201D]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E5E2] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/10">
              <Upload className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-semibold text-[#17201D]">
              Bulk Gallery Uploader
            </h2>
          </div>
          <p className="text-[13px] text-[#68736F] mt-1">
            Batch stream up to <span className="font-semibold text-[#17201D]">{MAX_BATCH_SIZE} photos</span> simultaneously with bounded 3-stream concurrency.
          </p>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-[#68736F] hover:text-[#17201D] transition-colors self-end sm:self-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Batch Defaults Strip */}
      <div className="bg-stone-50/70 border border-[#E2E5E2] rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between text-xs font-semibold text-[#17201D]">
          <span className="flex items-center gap-1.5 text-[#087F5B]">
            <Sparkles className="w-3.5 h-3.5" /> Batch Presets (Applied to newly selected photos)
          </span>
          <span className="text-[#68736F] text-[11px]">Can be modified per item below</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-[#68736F]">Default Category</label>
            <select
              value={defaultCategory}
              onChange={(e) => setDefaultCategory(e.target.value)}
              className="w-full bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
            >
              {selectableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-[#68736F]">Photographer Credit</label>
            <input
              type="text"
              value={defaultPhotographer}
              onChange={(e) => setDefaultPhotographer(e.target.value)}
              className="w-full bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
              placeholder="Cruiser Media Team"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-[#68736F]">Default Location</label>
            <input
              type="text"
              value={defaultLocation}
              onChange={(e) => setDefaultLocation(e.target.value)}
              className="w-full bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
              placeholder="Egerton Campus / Mau Escarpment"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-[#68736F]">Publish Status</label>
            <div className="flex items-center gap-3 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-[#17201D]">
                <input
                  type="checkbox"
                  checked={defaultStatus}
                  onChange={(e) => setDefaultStatus(e.target.checked)}
                  className="rounded border-[#E2E5E2] text-[#087F5B] focus:ring-[#087F5B]"
                />
                <span>Publish to Public Gallery</span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Drag & Drop File Target */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
          isDragging
            ? 'border-[#087F5B] bg-[#EAF7F2]/40 scale-[1.005]'
            : 'border-[#E2E5E2] hover:border-[#087F5B] bg-stone-50/40 hover:bg-stone-50/80'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              addFilesToQueue(e.target.files);
            }
          }}
        />

        <div className="flex flex-col items-center justify-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-[#EAF7F2] text-[#087F5B] flex items-center justify-center">
            <FolderOpen className="w-6 h-6" />
          </div>
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#17201D]">
              Drag &amp; drop photos here or <span className="text-[#087F5B] underline">browse files</span>
            </p>
            <p className="text-xs text-[#68736F]">
              Supports JPEG, PNG, WebP, AVIF up to 15MB each. Multi-select up to 500 images per batch.
            </p>
          </div>
        </div>
      </div>

      {/* Queue Progress & Controls */}
      {queue.length > 0 && (
        <div className="space-y-4">
          {/* Status Counts & Global Progress Bar */}
          <div className="bg-stone-50/70 border border-[#E2E5E2] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-4">
                <span className="font-semibold text-[#17201D]">
                  Total in Batch: <strong className="text-[#087F5B]">{totalCount}</strong>
                </span>
                <span className="text-[#087F5B] flex items-center gap-1 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Completed: {completedCount}
                </span>
                {uploadingCount > 0 && (
                  <span className="text-amber-700 flex items-center gap-1 font-medium animate-pulse">
                    <Upload className="w-3.5 h-3.5" /> Uploading: {uploadingCount}
                  </span>
                )}
                {errorCount > 0 && (
                  <span className="text-rose-700 flex items-center gap-1 font-medium">
                    <AlertCircle className="w-3.5 h-3.5" /> Failed: {errorCount}
                  </span>
                )}
                {idleCount > 0 && (
                  <span className="text-[#68736F]">
                    Pending: {idleCount}
                  </span>
                )}
              </div>

              <div className="text-xs font-mono font-bold text-[#087F5B]">
                {totalProgressPercent}% Overall
              </div>
            </div>

            {/* Progress Track */}
            <div className="w-full h-2 rounded-full bg-stone-200 overflow-hidden">
              <div
                className="h-full bg-[#087F5B] transition-all duration-300"
                style={{ width: `${totalProgressPercent}%` }}
              />
            </div>

            {/* Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isProcessing || idleCount === 0}
                  onClick={() => startUpload(false)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold uppercase tracking-wider transition-all disabled:opacity-40 cursor-pointer shadow-xs"
                >
                  <Upload className="w-4 h-4" />
                  <span>{isProcessing ? 'Uploading Batch...' : `Start Upload (${idleCount} pending)`}</span>
                </button>

                {errorCount > 0 && !isProcessing && (
                  <button
                    type="button"
                    onClick={() => startUpload(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold uppercase tracking-wider transition-all cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry {errorCount} Failed</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={clearQueue}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-stone-50 text-[#68736F] hover:text-rose-600 border border-[#E2E5E2] text-xs font-medium transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Queue</span>
              </button>
            </div>
          </div>

          {/* Queue Item Rows */}
          <div className="max-h-[380px] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
            {queue.map((item) => (
              <div
                key={item.id}
                className={`flex items-center gap-3 p-3 rounded-xl border transition-all ${
                  item.status === 'completed'
                    ? 'bg-[#EAF7F2]/40 border-[#087F5B]/30'
                    : item.status === 'error'
                    ? 'bg-rose-50/50 border-rose-200'
                    : item.status === 'uploading'
                    ? 'bg-amber-50/50 border-amber-200'
                    : 'bg-white border-[#E2E5E2]'
                }`}
              >
                {/* Thumbnail */}
                <div className="w-12 h-12 rounded-lg overflow-hidden bg-stone-100 border border-[#E2E5E2] shrink-0 relative">
                  <img
                    src={item.previewUrl}
                    alt={item.title}
                    className="w-full h-full object-cover"
                  />
                  {item.status === 'completed' && (
                    <div className="absolute inset-0 bg-[#087F5B]/80 flex items-center justify-center">
                      <CheckCircle2 className="w-4 h-4 text-white" />
                    </div>
                  )}
                </div>

                {/* Info & Editable Title */}
                <div className="flex-1 min-w-0 space-y-0.5">
                  <input
                    type="text"
                    disabled={item.status === 'uploading' || item.status === 'completed'}
                    value={item.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      setQueue((prev) =>
                        prev.map((i) => (i.id === item.id ? { ...i, title: val, altText: val } : i))
                      );
                    }}
                    className="bg-transparent border-b border-transparent hover:border-stone-300 focus:border-[#087F5B] text-xs font-semibold text-[#17201D] outline-none px-1 py-0.5 w-full truncate"
                    placeholder="Photo title"
                  />

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#68736F]">
                    <span>{(item.file.size / (1024 * 1024)).toFixed(2)} MB</span>
                    <span>•</span>
                    <span className="text-[#087F5B] font-medium">{item.category}</span>
                    <span>•</span>
                    <span>{item.isPublished ? 'Live' : 'Draft'}</span>
                    {item.errorMessage && (
                      <span className="text-rose-600 font-semibold">• {item.errorMessage}</span>
                    )}
                  </div>

                  {item.status === 'uploading' && (
                    <div className="w-full h-1 bg-stone-200 rounded-full overflow-hidden mt-1">
                      <div
                        className="h-full bg-[#087F5B] transition-all duration-200"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {item.status === 'error' && (
                    <button
                      type="button"
                      onClick={() => retrySingleItem(item.id)}
                      className="p-1.5 rounded-lg text-amber-700 hover:text-amber-800 hover:bg-amber-100 transition-colors cursor-pointer"
                      title="Retry uploading this image"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  )}

                  {item.status !== 'uploading' && (
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-stone-100 transition-colors cursor-pointer"
                      title="Remove from queue"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
