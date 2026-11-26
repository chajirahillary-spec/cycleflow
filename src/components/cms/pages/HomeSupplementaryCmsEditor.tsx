'use client';

import React, { useState } from 'react';
import {
  Layers,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Upload,
  RefreshCw,
  Compass,
  Shield,
  Camera,
  Sparkles,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
} from 'lucide-react';
import {
  EgertonHomePageContent,
  GalleryMediaItem,
  HeroContrastMode,
  HeroSlideItem,
  SignatureRouteItem,
  EthosPillarItem,
  GalleryItem,
} from '@/lib/cms/types';
import GalleryPickerModal from '@/components/cms/gallery/GalleryPickerModal';

interface HomeSupplementaryCmsEditorProps {
  homeData: EgertonHomePageContent;
  setHomeData: React.Dispatch<React.SetStateAction<EgertonHomePageContent>>;
  handleImageFileUpload: (
    file: File,
    targetKey: string,
    onSuccess: (url: string) => void
  ) => Promise<void>;
  uploadingKey: string | null;
  uploadProgress: Record<string, number>;
  galleryItems?: GalleryMediaItem[];
  orgId?: string;
}

type HomePickerTarget =
  | { kind: 'slide'; idx: number }
  | { kind: 'route'; idx: number }
  | { kind: 'gallery'; idx: number }
  | null;

export default function HomeSupplementaryCmsEditor({
  homeData,
  setHomeData,
  handleImageFileUpload,
  uploadingKey,
  galleryItems,
  orgId,
}: HomeSupplementaryCmsEditorProps) {
  const [expandedRouteIdx, setExpandedRouteIdx] = useState<number | null>(null);
  const [pickerTarget, setPickerTarget] = useState<HomePickerTarget>(null);

  const heroSlides = homeData.heroSlides || [];
  const routesItems = homeData.routesItems || [];
  const ethosPillars = homeData.ethosPillars || [];
  const galleryItemsList = homeData.galleryItems || [];

  // Hero Slides Helpers
  const updateSlide = (idx: number, updater: (s: HeroSlideItem) => HeroSlideItem) => {
    setHomeData((prev) => ({
      ...prev,
      heroSlides: (prev.heroSlides || []).map((s, i) => (i === idx ? updater(s) : s)),
    }));
  };

  const addHeroSlide = () => {
    const nextSlide: HeroSlideItem = {
      id: `slide-${Date.now().toString().slice(-4)}`,
      title: 'New Highland Panorama',
      subtitle: 'Njoro Campus & Escarpment Trails',
      image: '',
      alt: 'Egerton cycling panorama',
      focalPoint: 'center center',
      contrastMode: 'auto',
    };
    setHomeData((prev) => ({
      ...prev,
      heroSlides: [...(prev.heroSlides || []), nextSlide],
    }));
  };

  const removeHeroSlide = (idx: number) => {
    setHomeData((prev) => ({
      ...prev,
      heroSlides: (prev.heroSlides || []).filter((_, i) => i !== idx),
    }));
  };

  const moveHeroSlide = (idx: number, dir: 'up' | 'down') => {
    setHomeData((prev) => {
      const list = [...(prev.heroSlides || [])];
      const target = dir === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= list.length) return prev;
      const tmp = list[idx];
      list[idx] = list[target];
      list[target] = tmp;
      return { ...prev, heroSlides: list };
    });
  };

  // Signature Routes Helpers
  const updateRouteItem = (idx: number, updater: (r: SignatureRouteItem) => SignatureRouteItem) => {
    setHomeData((prev) => ({
      ...prev,
      routesItems: (prev.routesItems || []).map((r, i) => (i === idx ? updater(r) : r)),
    }));
  };

  const addRouteItem = () => {
    const newRoute: SignatureRouteItem = {
      id: `home-route-${Date.now().toString().slice(-4)}`,
      title: 'New Signature Trail',
      gradeBadge: 'Tier 2 - Scenic',
      distance: '16 km',
      elevation: '+220 m',
      surface: '50% Tarmac / 50% Gravel',
      description: 'Describe the terrain, highlights, and ideal rider experience for this route.',
      image: '',
    };
    setHomeData((prev) => ({
      ...prev,
      routesItems: [...(prev.routesItems || []), newRoute],
    }));
    setExpandedRouteIdx(routesItems.length);
  };

  const removeRouteItem = (idx: number) => {
    setHomeData((prev) => ({
      ...prev,
      routesItems: (prev.routesItems || []).filter((_, i) => i !== idx),
    }));
  };

  // Ethos Pillars Helpers
  const updatePillar = (idx: number, updater: (p: EthosPillarItem) => EthosPillarItem) => {
    setHomeData((prev) => ({
      ...prev,
      ethosPillars: (prev.ethosPillars || []).map((p, i) => (i === idx ? updater(p) : p)),
    }));
  };

  const addPillar = () => {
    const next: EthosPillarItem = {
      id: `pillar-${Date.now().toString().slice(-4)}`,
      title: 'New Community Pillar',
      description: 'Explain how this principle shapes student mobility and cycling culture.',
      icon: 'leaf',
    };
    setHomeData((prev) => ({
      ...prev,
      ethosPillars: [...(prev.ethosPillars || []), next],
    }));
  };

  const removePillar = (idx: number) => {
    setHomeData((prev) => ({
      ...prev,
      ethosPillars: (prev.ethosPillars || []).filter((_, i) => i !== idx),
    }));
  };

  // Homepage Gallery Teaser Helpers
  const updateGalleryTeaser = (idx: number, updater: (g: GalleryItem) => GalleryItem) => {
    setHomeData((prev) => ({
      ...prev,
      galleryItems: (prev.galleryItems || []).map((g, i) => (i === idx ? updater(g) : g)),
    }));
  };

  const addGalleryTeaser = () => {
    const next: GalleryItem = {
      id: `gal-${Date.now().toString().slice(-4)}`,
      title: 'Highland Peloton Frame',
      category: 'Expeditions',
      image: '',
      span: 'standard',
    };
    setHomeData((prev) => ({
      ...prev,
      galleryItems: [...(prev.galleryItems || []), next],
    }));
  };

  const removeGalleryTeaser = (idx: number) => {
    setHomeData((prev) => ({
      ...prev,
      galleryItems: (prev.galleryItems || []).filter((_, i) => i !== idx),
    }));
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* 1. HERO SLIDES & SECONDARY CTA */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-3.5">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#087F5B]" />
              Hero Background Slides &amp; Secondary Action ({heroSlides.length})
            </h3>
            <p className="text-xs text-[#68736F] mt-0.5">
              Manage the rotating background slides in the homepage hero and the secondary CTA button.
            </p>
          </div>
          <button
            type="button"
            onClick={addHeroSlide}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0 self-start sm:self-center"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Hero Slide</span>
          </button>
        </div>

        {/* Secondary Hero CTA */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-3 border-b border-[#E2E5E2]">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">
              Secondary Hero CTA Text
            </label>
            <input
              type="text"
              value={homeData.heroSecondaryCtaText || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, heroSecondaryCtaText: e.target.value }))
              }
              placeholder="Explore Trail Dossiers"
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">
              Secondary Hero CTA Destination Link
            </label>
            <input
              type="text"
              value={homeData.heroSecondaryCtaLink || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, heroSecondaryCtaLink: e.target.value }))
              }
              placeholder="/egerton/rides"
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
        </div>

        {/* Hero Slides List */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {heroSlides.map((slide, idx) => (
            <div
              key={`hero-slide-${idx}`}
              className="border border-[#E2E5E2] rounded-xl p-4 bg-stone-50/50 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#087F5B]">
                  Hero Slide #{idx + 1}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveHeroSlide(idx, 'up')}
                    className="p-1 rounded bg-white border border-[#E2E5E2] text-[#68736F] hover:text-[#17201D] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx >= heroSlides.length - 1}
                    onClick={() => moveHeroSlide(idx, 'down')}
                    className="p-1 rounded bg-white border border-[#E2E5E2] text-[#68736F] hover:text-[#17201D] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeHeroSlide(idx)}
                    className="p-1 rounded bg-white border border-[#E2E5E2] text-stone-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {slide.image && (
                  <div className="w-16 h-14 rounded-lg overflow-hidden border border-[#E2E5E2] bg-stone-200 shrink-0">
                    <img
                      src={slide.image}
                      alt={slide.alt || slide.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="flex-1 min-w-0 space-y-1.5">
                  <input
                    type="text"
                    value={slide.title}
                    onChange={(e) => updateSlide(idx, (s) => ({ ...s, title: e.target.value }))}
                    placeholder="Slide Title"
                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
                  />
                  <input
                    type="text"
                    value={slide.subtitle}
                    onChange={(e) => updateSlide(idx, (s) => ({ ...s, subtitle: e.target.value }))}
                    placeholder="Slide Subtitle / Location"
                    className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#68736F]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={slide.image}
                  onChange={(e) => updateSlide(idx, (s) => ({ ...s, image: e.target.value }))}
                  placeholder="https://firebasestorage.googleapis.com/..."
                  className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
                />
                <button
                  type="button"
                  onClick={() => setPickerTarget({ kind: 'slide', idx })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Gallery</span>
                </button>
                <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0">
                  {uploadingKey === `home-slide-${idx}` ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) {
                        handleImageFileUpload(file, `home-slide-${idx}`, (url) =>
                          updateSlide(idx, (s) => ({ ...s, image: url }))
                        );
                      }
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase tracking-wider text-[#68736F]">
                    Focal Point
                  </label>
                  <select
                    value={slide.focalPoint || 'center center'}
                    onChange={(e) =>
                      updateSlide(idx, (s) => ({ ...s, focalPoint: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                  >
                    <option value="center center">Center</option>
                    <option value="center top">Top Center</option>
                    <option value="center bottom">Bottom Center</option>
                    <option value="left center">Left</option>
                    <option value="right center">Right</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold uppercase tracking-wider text-[#68736F]">
                    Scrim Contrast
                  </label>
                  <select
                    value={slide.contrastMode || 'auto'}
                    onChange={(e) =>
                      updateSlide(idx, (s) => ({
                        ...s,
                        contrastMode: e.target.value as HeroContrastMode,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                  >
                    <option value="auto">Auto (Luminance)</option>
                    <option value="medium">Medium Overlay</option>
                    <option value="high">High Overlay</option>
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 2. HOMEPAGE LIVE TELEMETRY STATS BAR */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="border-b border-[#E2E5E2] pb-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#087F5B]" />
            Homepage Telemetry &amp; Quick Stats Strip
          </h3>
          <p className="text-xs text-[#68736F] mt-0.5">
            Controls the three metric counters displayed in the homepage hero stats bar.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-3.5 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
            <span className="text-[11px] font-bold uppercase text-[#087F5B]">Metric #1</span>
            <input
              type="text"
              value={homeData.liveStats?.stat1Value || ''}
              onChange={(e) =>
                setHomeData((prev) => ({
                  ...prev,
                  liveStats: { ...prev.liveStats, stat1Value: e.target.value },
                }))
              }
              placeholder="45+ Cruisers"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
            />
            <input
              type="text"
              value={homeData.liveStats?.stat1Label || ''}
              onChange={(e) =>
                setHomeData((prev) => ({
                  ...prev,
                  liveStats: { ...prev.liveStats, stat1Label: e.target.value },
                }))
              }
              placeholder="Active Campus Fleet"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#68736F]"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
            <span className="text-[11px] font-bold uppercase text-[#087F5B]">Metric #2</span>
            <input
              type="text"
              value={homeData.liveStats?.stat2Value || ''}
              onChange={(e) =>
                setHomeData((prev) => ({
                  ...prev,
                  liveStats: { ...prev.liveStats, stat2Value: e.target.value },
                }))
              }
              placeholder="12 Mapped Trails"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
            />
            <input
              type="text"
              value={homeData.liveStats?.stat2Label || ''}
              onChange={(e) =>
                setHomeData((prev) => ({
                  ...prev,
                  liveStats: { ...prev.liveStats, stat2Label: e.target.value },
                }))
              }
              placeholder="Njoro & Mau Escarpment"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#68736F]"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-stone-50 border border-[#E2E5E2] space-y-2">
            <span className="text-[11px] font-bold uppercase text-[#087F5B]">Metric #3</span>
            <input
              type="text"
              value={homeData.liveStats?.stat3Value || ''}
              onChange={(e) =>
                setHomeData((prev) => ({
                  ...prev,
                  liveStats: { ...prev.liveStats, stat3Value: e.target.value },
                }))
              }
              placeholder="1,200+ Students"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
            />
            <input
              type="text"
              value={homeData.liveStats?.stat3Label || ''}
              onChange={(e) =>
                setHomeData((prev) => ({
                  ...prev,
                  liveStats: { ...prev.liveStats, stat3Label: e.target.value },
                }))
              }
              placeholder="Active Rider Community"
              className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#68736F]"
            />
          </div>
        </div>
      </div>

      {/* 3. HOMEPAGE SIGNATURE ROUTES SHOWCASE */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-3.5">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
              <Compass className="w-4 h-4 text-[#087F5B]" />
              Homepage Signature Routes Showcase ({routesItems.length})
            </h3>
            <p className="text-xs text-[#68736F] mt-0.5">
              Configure the signature cycling corridors highlighted on the homepage.
            </p>
          </div>
          <button
            type="button"
            onClick={addRouteItem}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0 self-start sm:self-center"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Featured Route</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">Section Eyebrow Badge</label>
            <input
              type="text"
              value={homeData.routesBadge || ''}
              onChange={(e) => setHomeData((prev) => ({ ...prev, routesBadge: e.target.value }))}
              placeholder="Rift Valley Corridors"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1 md:col-span-2">
            <label className="text-xs font-semibold text-[#68736F]">Section Heading</label>
            <input
              type="text"
              value={homeData.routesHeading || ''}
              onChange={(e) => setHomeData((prev) => ({ ...prev, routesHeading: e.target.value }))}
              placeholder="Signature Highland Trails & Campus Loops."
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1 md:col-span-3">
            <label className="text-xs font-semibold text-[#68736F]">Section Description</label>
            <textarea
              rows={2}
              value={homeData.routesDescription || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, routesDescription: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
        </div>

        <div className="space-y-3">
          {routesItems.map((route, idx) => {
            const isExpanded = expandedRouteIdx === idx;
            return (
              <div
                key={route.id || `home-route-${idx}`}
                className="border border-[#E2E5E2] rounded-xl bg-stone-50/50 overflow-hidden"
              >
                <div className="p-3.5 flex items-center justify-between gap-3">
                  <div
                    onClick={() => setExpandedRouteIdx(isExpanded ? null : idx)}
                    className="flex items-center gap-3 cursor-pointer min-w-0 flex-1"
                  >
                    {route.image && (
                      <img
                        src={route.image}
                        alt={route.title}
                        className="w-12 h-10 rounded-lg object-cover border border-[#E2E5E2] shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-[#17201D] truncate">
                        {route.title}
                      </p>
                      <p className="text-[11px] text-[#68736F] truncate">
                        {route.distance} &bull; {route.elevation} &bull; {route.gradeBadge}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => removeRouteItem(idx)}
                      className="p-1.5 rounded-lg bg-white border border-[#E2E5E2] text-stone-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedRouteIdx(isExpanded ? null : idx)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D] cursor-pointer"
                    >
                      <span>{isExpanded ? 'Collapse' : 'Edit'}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="p-4 border-t border-[#E2E5E2] bg-white space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">Title</label>
                        <input
                          type="text"
                          value={route.title}
                          onChange={(e) =>
                            updateRouteItem(idx, (r) => ({ ...r, title: e.target.value }))
                          }
                          className="w-full px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">Distance</label>
                        <input
                          type="text"
                          value={route.distance}
                          onChange={(e) =>
                            updateRouteItem(idx, (r) => ({ ...r, distance: e.target.value }))
                          }
                          className="w-full px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">Elevation</label>
                        <input
                          type="text"
                          value={route.elevation}
                          onChange={(e) =>
                            updateRouteItem(idx, (r) => ({ ...r, elevation: e.target.value }))
                          }
                          className="w-full px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">
                          Grade Badge
                        </label>
                        <input
                          type="text"
                          value={route.gradeBadge}
                          onChange={(e) =>
                            updateRouteItem(idx, (r) => ({
                              ...r,
                              gradeBadge: e.target.value,
                            }))
                          }
                          placeholder="Tier 2 - Scenic"
                          className="w-full px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">
                          Terrain Surface Label
                        </label>
                        <input
                          type="text"
                          value={route.surface}
                          onChange={(e) =>
                            updateRouteItem(idx, (r) => ({ ...r, surface: e.target.value }))
                          }
                          placeholder="60% Tarmac / 40% Gravel"
                          className="w-full px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">
                          Route Image URL or Upload
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={route.image}
                            onChange={(e) =>
                              updateRouteItem(idx, (r) => ({ ...r, image: e.target.value }))
                            }
                            placeholder="https://firebasestorage.googleapis.com/..."
                            className="flex-1 min-w-[140px] px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
                          />
                          <button
                            type="button"
                            onClick={() => setPickerTarget({ kind: 'route', idx })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>Gallery</span>
                          </button>
                          <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Upload</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) {
                                  handleImageFileUpload(
                                    file,
                                    `home-route-img-${idx}`,
                                    (url) =>
                                      updateRouteItem(idx, (r) => ({ ...r, image: url }))
                                  );
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-[#68736F]">
                        Route Summary Description
                      </label>
                      <textarea
                        rows={2}
                        value={route.description}
                        onChange={(e) =>
                          updateRouteItem(idx, (r) => ({ ...r, description: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D]"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. HOMEPAGE ETHOS PILLARS */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-3.5">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#087F5B]" />
              Homepage Club Ethos &amp; Value Pillars ({ethosPillars.length})
            </h3>
            <p className="text-xs text-[#68736F] mt-0.5">
              Edit the ethos heading, intro text, and individual value pillar cards on the homepage.
            </p>
          </div>
          <button
            type="button"
            onClick={addPillar}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0 self-start sm:self-center"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Ethos Pillar</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">Ethos Badge</label>
            <input
              type="text"
              value={homeData.ethosBadge || ''}
              onChange={(e) => setHomeData((prev) => ({ ...prev, ethosBadge: e.target.value }))}
              placeholder="The Cruiser Philosophy"
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1 md:col-span-2">
            <label className="text-xs font-semibold text-[#68736F]">Ethos Heading</label>
            <input
              type="text"
              value={homeData.ethosHeading || ''}
              onChange={(e) => setHomeData((prev) => ({ ...prev, ethosHeading: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1 md:col-span-3">
            <label className="text-xs font-semibold text-[#68736F]">Ethos Description</label>
            <textarea
              rows={2}
              value={homeData.ethosDescription || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, ethosDescription: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {ethosPillars.map((pillar, idx) => (
            <div
              key={`home-pillar-${idx}`}
              className="border border-[#E2E5E2] rounded-xl p-3.5 bg-stone-50/60 space-y-2.5 flex flex-col justify-between"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={pillar.icon}
                    onChange={(e) =>
                      updatePillar(idx, (p) => ({
                        ...p,
                        icon: e.target.value as EthosPillarItem['icon'],
                      }))
                    }
                    className="px-2 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#087F5B]"
                  >
                    <option value="leaf">Leaf (Eco)</option>
                    <option value="heart">Heart (Wellness)</option>
                    <option value="users">Users (Community)</option>
                    <option value="shield">Shield (Safety)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => removePillar(idx)}
                    className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <input
                  type="text"
                  value={pillar.title}
                  onChange={(e) => updatePillar(idx, (p) => ({ ...p, title: e.target.value }))}
                  placeholder="Pillar Title"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D]"
                />

                <textarea
                  rows={3}
                  value={pillar.description}
                  onChange={(e) =>
                    updatePillar(idx, (p) => ({ ...p, description: e.target.value }))
                  }
                  placeholder="Pillar Description"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#68736F]"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 5. HOMEPAGE GALLERY TEASER & BOTTOM DISPATCH QUOTE */}
      <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-3.5">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#087F5B]" />
              Homepage Visual Gallery Teaser &amp; Bottom Dispatch CTA
            </h3>
            <p className="text-xs text-[#68736F] mt-0.5">
              Manage the visual chronicle preview strip and closing rider call-to-action on the homepage.
            </p>
          </div>
          <button
            type="button"
            onClick={addGalleryTeaser}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF7F2] hover:bg-[#D5EFE6] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0 self-start sm:self-center"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Teaser Photo</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">Gallery Section Badge</label>
            <input
              type="text"
              value={homeData.galleryBadge || ''}
              onChange={(e) => setHomeData((prev) => ({ ...prev, galleryBadge: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1 md:col-span-2">
            <label className="text-xs font-semibold text-[#68736F]">Gallery Section Heading</label>
            <input
              type="text"
              value={homeData.galleryHeading || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, galleryHeading: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1 md:col-span-3">
            <label className="text-xs font-semibold text-[#68736F]">
              Gallery Section Description
            </label>
            <input
              type="text"
              value={homeData.galleryDescription || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, galleryDescription: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
        </div>

        {/* Teaser Photos Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {galleryItemsList.map((item, idx) => (
            <div
              key={`home-gal-${idx}`}
              className="border border-[#E2E5E2] rounded-xl p-3.5 bg-stone-50/50 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {item.image && (
                    <img
                      src={item.image}
                      alt={item.title}
                      className="w-10 h-10 rounded-lg object-cover border border-[#E2E5E2] shrink-0"
                    />
                  )}
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) =>
                      updateGalleryTeaser(idx, (g) => ({ ...g, title: e.target.value }))
                    }
                    placeholder="Photo Title"
                    className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs font-semibold text-[#17201D] min-w-0"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removeGalleryTeaser(idx)}
                  className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={item.category}
                  onChange={(e) =>
                    updateGalleryTeaser(idx, (g) => ({ ...g, category: e.target.value }))
                  }
                  placeholder="Category"
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                />
                <select
                  value={item.span || 'standard'}
                  onChange={(e) =>
                    updateGalleryTeaser(idx, (g) => ({
                      ...g,
                      span: e.target.value as GalleryItem['span'],
                    }))
                  }
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs text-[#17201D]"
                >
                  <option value="standard">Standard Tile</option>
                  <option value="wide">Wide Tile</option>
                  <option value="tall">Tall Tile</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={item.image}
                  onChange={(e) =>
                    updateGalleryTeaser(idx, (g) => ({ ...g, image: e.target.value }))
                  }
                  placeholder="https://firebasestorage.googleapis.com/..."
                  className="flex-1 min-w-[140px] px-2.5 py-1 rounded-lg bg-white border border-[#E2E5E2] text-xs font-mono text-[#17201D]"
                />
                <button
                  type="button"
                  onClick={() => setPickerTarget({ kind: 'gallery', idx })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0"
                >
                  <ImageIcon className="w-3 h-3" />
                  <span>Gallery</span>
                </button>
                <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold cursor-pointer shrink-0">
                  <Upload className="w-3 h-3" />
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        handleImageFileUpload(file, `home-gal-${idx}`, (url) =>
                          updateGalleryTeaser(idx, (g) => ({ ...g, image: url }))
                        );
                      }
                    }}
                  />
                </label>
              </div>
            </div>
          ))}
        </div>

        {/* Bottom Dispatch CTA */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-[#E2E5E2]">
          <div className="space-y-1 md:col-span-2">
            <label className="text-xs font-semibold text-[#68736F]">
              Bottom Dispatch Banner Heading
            </label>
            <input
              type="text"
              value={homeData.dispatchHeading || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, dispatchHeading: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1 md:col-span-2">
            <label className="text-xs font-semibold text-[#68736F]">
              Bottom Dispatch Banner Quote / Description
            </label>
            <textarea
              rows={2}
              value={homeData.dispatchQuote || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, dispatchQuote: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">
              Bottom Dispatch CTA Button Label
            </label>
            <input
              type="text"
              value={homeData.dispatchCtaText || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, dispatchCtaText: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#68736F]">
              Bottom Dispatch CTA Destination Link
            </label>
            <input
              type="text"
              value={homeData.dispatchCtaLink || ''}
              onChange={(e) =>
                setHomeData((prev) => ({ ...prev, dispatchCtaLink: e.target.value }))
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] text-sm text-[#17201D]"
            />
          </div>
        </div>
      </div>

      <GalleryPickerModal
        isOpen={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        galleryItems={galleryItems}
        orgId={orgId}
        requireHeroEligible={pickerTarget?.kind === 'slide'}
        selectedUrl={
          pickerTarget?.kind === 'slide'
            ? heroSlides[pickerTarget.idx]?.image
            : pickerTarget?.kind === 'route'
              ? routesItems[pickerTarget.idx]?.image
              : pickerTarget?.kind === 'gallery'
                ? galleryItemsList[pickerTarget.idx]?.image
                : ''
        }
        onSelect={(picked) => {
          if (!pickerTarget) return;
          if (pickerTarget.kind === 'slide') {
            updateSlide(pickerTarget.idx, (s) => ({
              ...s,
              image: picked.imageUrl,
              alt: s.alt || picked.altText || picked.title || s.title,
              focalPoint: s.focalPoint || picked.focalPoint || 'center center',
              luminance: picked.luminance ?? s.luminance,
            }));
          } else if (pickerTarget.kind === 'route') {
            updateRouteItem(pickerTarget.idx, (r) => ({ ...r, image: picked.imageUrl }));
          } else if (pickerTarget.kind === 'gallery') {
            updateGalleryTeaser(pickerTarget.idx, (g) => ({
              ...g,
              image: picked.imageUrl,
              title: g.title || picked.title || 'Highland Peloton Frame',
            }));
          }
          setPickerTarget(null);
        }}
      />
    </div>
  );
}
