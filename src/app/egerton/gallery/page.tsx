'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Camera,
  MapPin,
  User,
  Calendar,
  X,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Search,
  Sparkles,
  ArrowRight,
  Filter,
  Layers,
  Heart,
  Share2,
  Check,
} from 'lucide-react';
import { useEgertonPageCms } from '@/context/EgertonCmsContext';
import { VisualEditableText, VisualEditableImage } from '@/components/cms/VisualEditable';
import ScrollReveal from '@/components/common/ScrollReveal';
import { GalleryMediaItem } from '@/lib/cms/types';
import PageHero from '@/components/public/PageHero';
import { sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';

export default function EgertonGalleryPage() {
  const { content } = useEgertonPageCms('gallery');
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const currentQuery = searchParams?.toString() || '';
  const [optimisticCategory, setOptimisticCategory] = useState<{
    query: string;
    category: string;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [copiedLink, setCopiedLink] = useState(false);
  const swipeStartXRef = useRef<number | null>(null);

  const categories = useMemo(() => {
    const rawCategories =
      content.categories && content.categories.length > 0
        ? content.categories
        : ['Expeditions', 'Campus Life', 'Heritage', 'Events', 'Workshops', 'Portraits'];
    return Array.from(
      new Set([
        'All',
        ...rawCategories
          .map((c) => (typeof c === 'string' ? c.trim() : ''))
          .filter((c) => c.length > 0 && c.toLowerCase() !== 'all'),
      ])
    );
  }, [content.categories]);

  const urlMatchedCategory = useMemo(() => {
    const paramCat = searchParams?.get('category')?.trim();
    if (!paramCat) return 'All';
    return categories.find((c) => c.toLowerCase() === paramCat.toLowerCase()) || 'All';
  }, [searchParams, categories]);

  const selectedCategory =
    optimisticCategory && optimisticCategory.query === currentQuery
      ? optimisticCategory.category
      : urlMatchedCategory;

  const handleCategoryChange = (cat: string) => {
    setOptimisticCategory({ query: currentQuery, category: cat });
    const params = new URLSearchParams(currentQuery);
    if (cat === 'All') {
      params.delete('category');
    } else {
      params.set('category', cat);
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const allItems = useMemo(
    () =>
      (content.items && content.items.length > 0 ? content.items : []).filter((item) =>
        Boolean(sanitizeCmsImageUrl(item.imageUrl))
      ),
    [content.items]
  );

  // Filter items based on active category and search query
  const filteredItems = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return allItems.filter((item) => {
      if (item.isPublished === false) return false;
      const matchesCat = selectedCategory === 'All' || item.category === selectedCategory;
      const matchesSearch =
        q === '' ||
        item.title.toLowerCase().includes(q) ||
        item.caption.toLowerCase().includes(q) ||
        (item.photographer && item.photographer.toLowerCase().includes(q)) ||
        (item.location && item.location.toLowerCase().includes(q));
      return matchesCat && matchesSearch;
    });
  }, [allItems, selectedCategory, searchQuery]);

  // Lightbox navigation helpers
  const openLightbox = (index: number) => {
    setLightboxIndex(index);
    setZoomLevel(1);
  };

  const closeLightbox = () => {
    setLightboxIndex(null);
  };

  const filteredCount = filteredItems.length;

  const showNext = () => {
    if (filteredCount === 0) return;
    setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % filteredCount));
  };

  const showPrev = () => {
    if (filteredCount === 0) return;
    setLightboxIndex((prev) => (prev === null ? null : (prev - 1 + filteredCount) % filteredCount));
  };

  // Keyboard navigation for Lightbox
  useEffect(() => {
    if (lightboxIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight' && filteredCount > 0) {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % filteredCount));
      } else if (e.key === 'ArrowLeft' && filteredCount > 0) {
        setLightboxIndex((prev) => (prev === null ? null : (prev - 1 + filteredCount) % filteredCount));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxIndex, filteredCount]);

  // Lock body scroll when lightbox is open
  useEffect(() => {
    if (lightboxIndex !== null) {
      const original = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = original;
      };
    }
  }, [lightboxIndex]);

  const handleShare = (item: GalleryMediaItem) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(item.imageUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const currentItem = lightboxIndex !== null ? filteredItems[lightboxIndex] : null;

  return (
    <div className="w-full min-h-screen bg-[#FFF8EF] pb-20">
      {/* ── 1. HERO SECTION (Firebase Gallery + Adaptive Deep Jungle Scrim) ── */}
      <PageHero
        variant="compact"
        directImageUrl={content.heroCoverImage}
        explicitSlides={content.heroSlides}
        placement="gallery_hero"
        galleryItems={allItems}
        preferredContrastMode={content.heroContrastMode}
        preferredFocalPoint={content.heroFocalPoint}
        defaultTitle={content.heroHeadline || 'Moments Captured Across Rift Valley Trails.'}
        defaultSubtitle={content.heroDescription}
        fallbackAlt="Egerton Campus Cruisers photography archive"
        breadcrumbs={[
          { label: 'Home', href: '/egerton' },
          { label: 'Gallery' },
        ]}
      >
        <div className="text-center flex flex-col items-center">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#174D3A]/90 border border-white/20 backdrop-blur-md text-[#E2EFE7] text-xs font-semibold uppercase tracking-widest mb-5 shadow-md">
            <Camera className="w-3.5 h-3.5 text-[#F47A20]" />
            <VisualEditableText
              pageKey="gallery"
              path="heroBadge"
              label="Gallery Hero Badge"
              value={content.heroBadge || 'Visual Chronicles • Njoro Highlands'}
              as="span"
            />
          </div>

          <VisualEditableText
            pageKey="gallery"
            path="heroHeadline"
            label="Gallery Hero Headline"
            value={content.heroHeadline || 'Moments Captured Across Rift Valley Trails.'}
            className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold text-white tracking-tight leading-[1.15] max-w-4xl mx-auto mb-5"
            as="h1"
          />

          <VisualEditableText
            pageKey="gallery"
            path="heroDescription"
            label="Gallery Hero Description"
            value={
              content.heroDescription ||
              'A high-definition visual chronicle of student pelotons, escarpment sunrise rides, mechanical masterclasses, and vibrant campus life at Egerton University.'
            }
            className="text-sm sm:text-base md:text-lg text-[#E2EFE7] max-w-2xl mx-auto leading-relaxed mb-8"
            isMultiline
            as="p"
          />

          {/* Quick Stats Pill Bar */}
          <div className="inline-flex flex-wrap items-center justify-center gap-4 sm:gap-8 bg-black/35 backdrop-blur-md border border-white/15 shadow-lg rounded-2xl px-6 py-3.5 text-xs sm:text-sm font-medium text-white">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F47A20]" />
              <span className="font-bold text-white">{allItems.length}</span>
              <span className="text-[#E2EFE7]">Photographic Frames</span>
            </div>
            <div className="hidden xs:block w-px h-4 bg-white/20" />
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#7BAE72]" />
              <span className="font-bold text-white">{Math.max(0, categories.length - 1)}</span>
              <span className="text-[#E2EFE7]">Categories</span>
            </div>
            <div className="hidden xs:block w-px h-4 bg-white/20" />
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              <span className="text-[#E2EFE7]">Swipe &amp; Lightbox Ready</span>
            </div>
          </div>
        </div>
      </PageHero>

      {/* ── 2. CATEGORY & SEARCH FILTER STRIP ── */}
      <section className="sticky top-20 sm:top-24 z-30 px-4 sm:px-6 lg:px-12 py-3 bg-[#FFF8EF]/95 backdrop-blur-md border-y border-[#E5D6C1]/60 shadow-sm">
        <div className="max-w-[1280px] mx-auto flex flex-col md:flex-row items-center justify-between gap-3">
          {/* Category Filter Pills */}
          <div className="w-full md:w-auto flex items-center justify-start gap-2 overflow-x-auto no-scrollbar py-1">
            {categories.map((cat) => {
              const count =
                cat === 'All'
                  ? allItems.length
                  : allItems.filter((i) => i.category === cat).length;
              const active = selectedCategory === cat;

              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(cat)}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold tracking-wide whitespace-nowrap transition-all duration-200 cursor-pointer ${
                    active
                      ? 'bg-[#174D3A] text-white shadow-md shadow-[#174D3A]/25 scale-102'
                      : 'bg-white/80 hover:bg-white text-[#4A4E46] border border-[#E5D6C1] hover:border-[#174D3A]/30'
                  }`}
                >
                  <span>{cat}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      active ? 'bg-[#F47A20] text-white' : 'bg-[#E5D6C1]/60 text-[#555A50]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search Input Bar */}
          <div className="w-full md:w-72 relative">
            <Search className="w-4 h-4 text-[#77796F] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search frames, locations, riders..."
              className="w-full bg-white/90 border border-[#E5D6C1] rounded-full pl-9 pr-8 py-1.5 text-xs text-[#242821] placeholder-[#888A7F] outline-none focus:border-[#174D3A] focus:ring-1 focus:ring-[#174D3A] shadow-sm transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600"
              >
                ×
              </button>
            )}
          </div>
        </div>
      </section>

      {/* ── 3. PHOTO GRID / MASONRY ── */}
      <section className="px-4 sm:px-6 lg:px-12 py-10 lg:py-16 max-w-[1280px] mx-auto">
        {filteredItems.length === 0 ? (
          <div className="text-center py-20 bg-white/60 rounded-3xl border border-dashed border-[#E5D6C1] p-8 max-w-lg mx-auto">
            <Camera className="w-12 h-12 text-[#A5A89D] mx-auto mb-4" />
            <h3 className="text-lg font-bold text-[#242821] mb-2">No frames in this category yet</h3>
            <p className="text-sm text-[#77796F] mb-6">
              Our ride scouts and photographers are currently out exploring new routes.
            </p>
            <button
              type="button"
              onClick={() => handleCategoryChange('All')}
              className="px-5 py-2 rounded-full bg-[#174D3A] text-white text-xs font-semibold uppercase tracking-wider hover:bg-[#0F3628] transition-colors"
            >
              Reset to All Photos
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
            {filteredItems.map((item, index) => {
              // Dynamic aspect ratio based on item configuration
              const aspectClass =
                item.aspectRatio === 'portrait'
                  ? 'aspect-[4/5]'
                  : item.aspectRatio === 'square'
                  ? 'aspect-square'
                  : item.aspectRatio === 'wide'
                  ? 'aspect-[16/10] sm:col-span-2'
                  : 'aspect-[4/3]';

              return (
                <ScrollReveal
                  key={item.id}
                  variant="up"
                  delay={(index % 3) === 0 ? 75 : (index % 3) === 1 ? 150 : 225}
                  className={`group relative rounded-2xl overflow-hidden bg-[#0F3628] border border-[#E5D6C1] shadow-sm hover:shadow-xl transition-all duration-300 cursor-pointer ${aspectClass}`}
                >
                  <div
                    onClick={() => openLightbox(index)}
                    className="w-full h-full relative block"
                  >
                    {/* Image with subtle zoom on card hover */}
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover img-zoom-hover"
                    />

                    {/* Gradient Overlay for Text Legibility */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent opacity-80 group-hover:opacity-95 transition-opacity duration-300" />

                    {/* Top Badges */}
                    <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between pointer-events-none">
                      <span className="px-2.5 py-1 rounded-full bg-[#174D3A]/90 backdrop-blur-md text-[11px] font-semibold text-white tracking-wide uppercase shadow-sm">
                        {item.category}
                      </span>
                      {item.featured && (
                        <span className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F47A20] text-[11px] font-bold text-white tracking-wider uppercase shadow-md">
                          <Sparkles className="w-3 h-3" />
                          <span>Featured</span>
                        </span>
                      )}
                    </div>

                    {/* Hover Magnifier Indicator */}
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none">
                      <div className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-md border border-white/40 flex items-center justify-center text-white shadow-lg transform scale-90 group-hover:scale-100 transition-transform duration-300">
                        <ZoomIn className="w-6 h-6" />
                      </div>
                    </div>

                    {/* Bottom Metadata */}
                    <div className="absolute bottom-0 left-0 right-0 p-4 sm:p-5 flex flex-col gap-1.5 text-white">
                      <h3 className="text-base sm:text-lg font-bold tracking-tight text-white group-hover:text-[#F47A20] transition-colors line-clamp-1">
                        {item.title}
                      </h3>
                      <p className="text-xs text-white/80 line-clamp-2 leading-relaxed">
                        {item.caption}
                      </p>

                      <div className="flex items-center gap-4 text-[11px] text-white/70 pt-2 border-t border-white/15 mt-1">
                        {item.location && (
                          <div className="flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#F47A20]" />
                            <span className="truncate max-w-[130px]">{item.location}</span>
                          </div>
                        )}
                        {item.photographer && (
                          <div className="flex items-center gap-1">
                            <User className="w-3 h-3 text-[#7BAE72]" />
                            <span className="truncate max-w-[120px]">{item.photographer}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </ScrollReveal>
              );
            })}
          </div>
        )}
      </section>

      {/* ── 4. FULL-SCREEN LIGHTBOX MODAL ── */}
      {lightboxIndex !== null && currentItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={currentItem.title}
          className="fixed inset-0 z-50 flex flex-col bg-[#0B2118]/95 backdrop-blur-xl animate-fade-in text-white select-none"
        >
          {/* Lightbox Header Bar */}
          <div className="flex items-center justify-between px-4 sm:px-8 py-4 border-b border-white/10 shrink-0">
            <div className="flex items-center gap-3">
              <span className="px-3 py-1 rounded-full bg-[#F47A20] text-white text-xs font-bold uppercase tracking-wider">
                {currentItem.category}
              </span>
              <span className="text-xs sm:text-sm font-medium text-white/60">
                {lightboxIndex + 1} of {filteredItems.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {/* Zoom Toggle */}
              <button
                type="button"
                onClick={() => setZoomLevel((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1))}
                className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                aria-label="Toggle Zoom"
                title={`Zoom (${zoomLevel}x)`}
              >
                {zoomLevel > 1 ? <ZoomOut className="w-4 h-4 text-amber-400" /> : <ZoomIn className="w-4 h-4" />}
              </button>

              {/* Fullscreen Toggle */}
              <button
                type="button"
                onClick={() => {
                  if (!document.fullscreenElement) {
                    document.documentElement.requestFullscreen().catch(() => {});
                  } else {
                    document.exitFullscreen().catch(() => {});
                  }
                }}
                className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                aria-label="Toggle Fullscreen"
                title="Fullscreen"
              >
                <Maximize2 className="w-4 h-4" />
              </button>

              {/* Share Button */}
              <button
                type="button"
                onClick={() => handleShare(currentItem)}
                className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                aria-label="Copy image link"
                title="Copy Image Link"
              >
                {copiedLink ? <Check className="w-4 h-4 text-green-400" /> : <Share2 className="w-4 h-4" />}
              </button>

              {/* Close Button */}
              <button
                type="button"
                onClick={closeLightbox}
                className="p-2.5 rounded-full bg-white/10 hover:bg-[#F47A20] text-white transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                aria-label="Close Lightbox"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Lightbox Main Stage */}
          <div
            className="relative flex-1 flex items-center justify-center p-4 sm:p-8 overflow-hidden"
            onTouchStart={(e) => {
              swipeStartXRef.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              if (swipeStartXRef.current === null || zoomLevel > 1) return;
              const endX = e.changedTouches[0]?.clientX ?? swipeStartXRef.current;
              const delta = endX - swipeStartXRef.current;
              swipeStartXRef.current = null;
              if (Math.abs(delta) >= 45) {
                if (delta < 0) showNext();
                else showPrev();
              }
            }}
          >
            {/* Prev Button */}
            <button
              type="button"
              onClick={showPrev}
              className="absolute left-3 sm:left-6 z-20 p-3 sm:p-4 rounded-full bg-black/40 hover:bg-[#F47A20] text-white border border-white/20 backdrop-blur-md transition-all duration-200 cursor-pointer shadow-xl focus:outline-none"
              aria-label="Previous Photo"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>

            {/* Displayed Image with Zoom */}
            <div className="relative max-w-5xl max-h-[75vh] sm:max-h-[80vh] flex items-center justify-center overflow-auto">
              <img
                src={currentItem.imageUrl}
                alt={currentItem.title}
                style={{ transform: `scale(${zoomLevel})` }}
                className="max-h-[70vh] sm:max-h-[76vh] max-w-full object-contain rounded-xl shadow-2xl transition-transform duration-300 cursor-zoom-in"
                onClick={() => setZoomLevel((prev) => (prev === 1 ? 1.5 : 1))}
              />
            </div>

            {/* Next Button */}
            <button
              type="button"
              onClick={showNext}
              className="absolute right-3 sm:right-6 z-20 p-3 sm:p-4 rounded-full bg-black/40 hover:bg-[#F47A20] text-white border border-white/20 backdrop-blur-md transition-all duration-200 cursor-pointer shadow-xl focus:outline-none"
              aria-label="Next Photo"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>

          {/* Mini Thumbnail Carousel Strip */}
          <div className="px-4 sm:px-8 py-2 bg-black/60 border-t border-white/10 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
            {filteredItems.map((thumb, tIdx) => (
              <button
                key={thumb.id}
                type="button"
                onClick={() => {
                  setLightboxIndex(tIdx);
                  setZoomLevel(1);
                }}
                className={`w-12 h-9 rounded-md overflow-hidden shrink-0 border transition-all cursor-pointer ${
                  tIdx === lightboxIndex
                    ? 'border-[#F47A20] scale-105 opacity-100 shadow-md shadow-[#F47A20]/30'
                    : 'border-white/20 opacity-50 hover:opacity-85'
                }`}
              >
                <img src={thumb.imageUrl} alt={thumb.title} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>

          {/* Lightbox Footer Details */}
          <div className="px-4 sm:px-8 py-3.5 bg-black/50 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="flex flex-col gap-1 max-w-2xl">
              <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                {currentItem.title}
              </h2>
              <p className="text-xs sm:text-sm text-white/80 leading-relaxed">
                {currentItem.caption}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-white/70 shrink-0">
              {currentItem.location && (
                <div className="flex items-center gap-1.5 bg-white/10 px-3 py-1.5 rounded-full">
                  <MapPin className="w-3.5 h-3.5 text-[#F47A20]" />
                  <span>{currentItem.location}</span>
                </div>
              )}
              {currentItem.photographer && (
                <div className="flex items-center gap-1.5 bg-white/10 px-3 py-1.5 rounded-full">
                  <User className="w-3.5 h-3.5 text-[#7BAE72]" />
                  <span>Shot by {currentItem.photographer}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── 5. COMMUNITY SUBMISSIONS CTA ── */}
      <section className="px-4 sm:px-6 lg:px-12 py-12 max-w-[1280px] mx-auto">
        <ScrollReveal variant="up">
          <div className="relative rounded-3xl overflow-hidden bg-gradient-to-r from-[#174D3A] to-[#0F3628] text-white p-8 sm:p-12 lg:p-16 border border-white/15 shadow-xl flex flex-col md:flex-row items-center justify-between gap-8">
            <div className="flex flex-col gap-3 max-w-xl text-center md:text-left">
              <span className="text-xs font-bold uppercase tracking-wider text-[#F47A20]">
                Capture the Spirit
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Got Great Trail or Campus Ride Photos?
              </h2>
              <p className="text-sm sm:text-base text-[#E2EFE7] leading-relaxed">
                We celebrate student photographers and riders who document our Saturday expeditions. Tag us on Instagram or submit your high-res photos to be featured in the official club gallery.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-4 shrink-0">
              <Link
                href="/egerton/about#membership"
                className="w-full sm:w-auto px-6 py-3 rounded-full bg-[#F47A20] hover:bg-[#E06810] text-white font-semibold text-xs sm:text-sm uppercase tracking-wider shadow-lg shadow-[#F47A20]/30 transition-all flex items-center justify-center gap-2 group"
              >
                <span>Join Media Marshals</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </Link>
              <Link
                href="/egerton/rides"
                className="w-full sm:w-auto px-6 py-3 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold text-xs sm:text-sm uppercase tracking-wider border border-white/25 transition-all text-center"
              >
                Explore Upcoming Rides
              </Link>
            </div>
          </div>
        </ScrollReveal>
      </section>
    </div>
  );
}
