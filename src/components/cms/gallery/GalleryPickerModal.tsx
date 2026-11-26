'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Search,
  Sparkles,
  Image as ImageIcon,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { GalleryMediaItem, GalleryPlacement } from '@/lib/cms/types';
import {
  DEFAULT_ORGANISATION_ID,
  fetchCmsContent,
} from '@/lib/cms/egertonCmsService';
import { isHeroEligibleMedia, sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';

export const GALLERY_PLACEMENT_LABELS: { key: GalleryPlacement; label: string }[] = [
  { key: 'home_hero', label: 'Home Hero Carousel' },
  { key: 'about_hero', label: 'About Page Hero' },
  { key: 'rides_hero', label: 'Rides Page Hero' },
  { key: 'events_hero', label: 'Events Page Hero' },
  { key: 'gallery_hero', label: 'Gallery Cover Hero' },
  { key: 'blog_hero', label: 'Stories / Blog Hero' },
  { key: 'general', label: 'General Showcase' },
];

export interface GallerySelectionPayload {
  imageUrl: string;
  altText?: string;
  title?: string;
  width?: number;
  height?: number;
  luminance?: number;
  focalPoint?: string;
}

interface GalleryPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (picked: GallerySelectionPayload) => void;
  galleryItems?: GalleryMediaItem[];
  orgId?: string;
  selectedUrl?: string;
  preferredPlacement?: GalleryPlacement | string;
  requireHeroEligible?: boolean;
  title?: string;
}

export default function GalleryPickerModal({
  isOpen,
  onClose,
  onSelect,
  galleryItems,
  orgId = DEFAULT_ORGANISATION_ID,
  selectedUrl = '',
  preferredPlacement,
  requireHeroEligible = false,
  title = 'Choose Photo from Firebase Gallery',
}: GalleryPickerModalProps) {
  const [fetchedItems, setFetchedItems] = useState<GalleryMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [heroOnly, setHeroOnly] = useState(requireHeroEligible);

  const hasPropItems = Boolean(galleryItems && galleryItems.length > 0);

  useEffect(() => {
    if (hasPropItems || !isOpen) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetchCmsContent('gallery', { orgId });
        if (active) {
          setFetchedItems(Array.isArray(res?.items) ? res.items : []);
        }
      } catch {
        if (active) setFetchedItems([]);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [isOpen, hasPropItems, orgId]);

  const validItems = useMemo(() => {
    const source = galleryItems && galleryItems.length > 0 ? galleryItems : fetchedItems;
    const cleaned = source.filter(
      (i) => i.isPublished !== false && Boolean(sanitizeCmsImageUrl(i.imageUrl))
    );
    if (!preferredPlacement) return cleaned;
    return [...cleaned].sort((a, b) => {
      const aMatch = a.placements?.includes(preferredPlacement as GalleryPlacement) ? 1 : 0;
      const bMatch = b.placements?.includes(preferredPlacement as GalleryPlacement) ? 1 : 0;
      return bMatch - aMatch;
    });
  }, [galleryItems, fetchedItems, preferredPlacement]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const item of validItems) {
      if (item.category) set.add(item.category);
    }
    return Array.from(set);
  }, [validItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return validItems.filter((item) => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (heroOnly && !isHeroEligibleMedia(item)) return false;
      if (!q) return true;
      return (
        item.title?.toLowerCase().includes(q) ||
        item.caption?.toLowerCase().includes(q) ||
        item.category?.toLowerCase().includes(q) ||
        item.location?.toLowerCase().includes(q)
      );
    });
  }, [validItems, categoryFilter, heroOnly, search]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs">
      <div className="w-full max-w-4xl max-h-[88vh] bg-white border border-[#E2E5E2] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[#17201D]">
        <div className="px-5 py-4 border-b border-[#E2E5E2] flex items-center justify-between bg-stone-50/70">
          <div className="flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-[#087F5B]" />
            <div>
              <h3 className="text-sm font-bold text-[#17201D]">{title}</h3>
              <p className="text-[11px] text-[#68736F]">
                Select any club photo uploaded to Firebase Storage ({validItems.length} verified).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-[#E2E5E2] space-y-2.5 bg-white">
          <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, caption, or location..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-stone-50 border border-[#E2E5E2] rounded-lg outline-none focus:border-[#087F5B]"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={heroOnly}
                onChange={(e) => setHeroOnly(e.target.checked)}
                className="rounded border-stone-300 text-[#087F5B] focus:ring-[#087F5B]"
              />
              <span>Hero-eligible only (landscape &ge; 900px)</span>
            </label>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-[#087F5B] text-white'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-stone-500 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[#087F5B]" />
              <span className="text-xs">Loading Firebase gallery photos...</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center space-y-2 text-stone-500">
              <ImageIcon className="w-8 h-8 mx-auto text-stone-300" />
              <p className="text-sm font-medium text-stone-700">No matching Firebase Gallery photos</p>
              <p className="text-xs">
                Upload photos in the Gallery Manager tab first, or adjust your category/hero filter.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
              {filtered.map((item) => {
                const isSelected = selectedUrl === item.imageUrl;
                const heroOk = isHeroEligibleMedia(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelect({
                        imageUrl: item.imageUrl,
                        altText: item.altText || item.title,
                        title: item.title,
                        width: item.width,
                        height: item.height,
                        luminance: item.luminance,
                        focalPoint: item.focalPoint || 'center center',
                      });
                      onClose();
                    }}
                    className={`group text-left rounded-xl overflow-hidden border transition-all cursor-pointer bg-white ${
                      isSelected
                        ? 'border-[#087F5B] ring-2 ring-[#087F5B]/30'
                        : 'border-[#E2E5E2] hover:border-[#087F5B]'
                    }`}
                  >
                    <div className="relative aspect-[4/3] bg-stone-100 overflow-hidden">
                      <img
                        src={item.imageUrl}
                        alt={item.altText || item.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      {isSelected && (
                        <div className="absolute top-2 right-2 bg-[#087F5B] text-white rounded-full p-0.5 shadow-sm">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </div>
                      )}
                      {heroOk && (
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-100 text-[9px] font-bold uppercase tracking-wider flex items-center gap-1">
                          <Sparkles className="w-2.5 h-2.5" /> Hero Ready
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 space-y-1">
                      <div className="text-xs font-semibold text-[#17201D] truncate">
                        {item.title || 'Untitled Photo'}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-[#68736F]">
                        <span className="truncate">{item.category}</span>
                        {item.width && item.height ? (
                          <span className="font-mono shrink-0">
                            {item.width}&times;{item.height}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
