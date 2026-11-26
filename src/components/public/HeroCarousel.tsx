'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { HeroSlideItem } from '@/lib/cms/types';
import { computeScrimIntensity, sanitizeCmsImageUrl } from '@/lib/cms/imagePolicy';

export interface HeroCarouselControlState {
  activeIndex: number;
  total: number;
  isPaused: boolean;
  goTo: (index: number) => void;
  next: () => void;
  prev: () => void;
  togglePause: () => void;
}

interface HeroCarouselProps {
  slides: HeroSlideItem[];
  autoAdvanceMs?: number;
  minHeightClass?: string;
  className?: string;
  showControls?: boolean;
  children: React.ReactNode | ((activeSlide: HeroSlideItem | null, controls: HeroCarouselControlState) => React.ReactNode);
}

/**
 * Full-bleed responsive hero carousel backed solely by policy-validated Firebase/Gallery images.
 * Applies an adaptive multi-layer deep-jungle-green scrim so foreground text stays legible
 * over any bright or high-contrast photography, with swipe, keyboard, and pause controls.
 */
export default function HeroCarousel({
  slides,
  autoAdvanceMs = 6000,
  minHeightClass = 'min-h-[560px] sm:min-h-[620px] lg:min-h-[700px]',
  className = '',
  showControls = true,
  children,
}: HeroCarouselProps) {
  const cleanSlides = useMemo(
    () =>
      (slides || [])
        .map((s) => ({
          ...s,
          image: sanitizeCmsImageUrl(s.image),
        }))
        .filter((s) => Boolean(s.image)),
    [slides]
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mql.matches);
    sync();
    mql.addEventListener?.('change', sync);
    return () => mql.removeEventListener?.('change', sync);
  }, []);

  // Clamp active index if slides list shrinks dynamically in CMS preview
  const safeIndex = cleanSlides.length > 0 ? activeIndex % cleanSlides.length : 0;
  const activeSlide = cleanSlides.length > 0 ? cleanSlides[safeIndex] : null;
  const nextSlide =
    cleanSlides.length > 1 ? cleanSlides[(safeIndex + 1) % cleanSlides.length] : null;

  const goTo = useCallback(
    (index: number) => {
      if (cleanSlides.length === 0) return;
      const wrapped = ((index % cleanSlides.length) + cleanSlides.length) % cleanSlides.length;
      setActiveIndex(wrapped);
    },
    [cleanSlides.length]
  );

  const next = useCallback(() => {
    if (cleanSlides.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % cleanSlides.length);
  }, [cleanSlides.length]);

  const prev = useCallback(() => {
    if (cleanSlides.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + cleanSlides.length) % cleanSlides.length);
  }, [cleanSlides.length]);

  const togglePause = useCallback(() => {
    setIsPaused((prev) => !prev);
  }, []);

  useEffect(() => {
    if (cleanSlides.length <= 1 || isPaused || isHovered || prefersReducedMotion) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % cleanSlides.length);
    }, autoAdvanceMs);
    return () => clearInterval(timer);
  }, [cleanSlides.length, isPaused, isHovered, prefersReducedMotion, autoAdvanceMs]);

  const scrim = useMemo(
    () =>
      computeScrimIntensity({
        contrastMode: activeSlide?.contrastMode,
        luminance: activeSlide?.luminance,
      }),
    [activeSlide?.contrastMode, activeSlide?.luminance]
  );

  const controlState: HeroCarouselControlState = {
    activeIndex: safeIndex,
    total: cleanSlides.length,
    isPaused,
    goTo,
    next,
    prev,
    togglePause,
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    if (touchStartXRef.current === null || cleanSlides.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(delta) >= 40) {
      if (delta < 0) next();
      else prev();
    }
  };

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Featured highland cycling photography"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className={`relative w-full ${minHeightClass} flex items-center pt-24 sm:pt-32 lg:pt-36 pb-14 sm:pb-16 lg:pb-20 px-4 sm:px-6 lg:px-12 overflow-hidden bg-[#0B291E] ${className}`}
    >
      {/* Background Image Slides OR Branded Highland Gradient Fallback */}
      {cleanSlides.length > 0 ? (
        cleanSlides.map((slide, idx) => {
          const isActive = safeIndex === idx;
          return (
            <div
              key={slide.id || `${slide.image}-${idx}`}
              aria-hidden={!isActive}
              className={`absolute inset-0 transition-opacity ${
                prefersReducedMotion ? 'duration-0' : 'duration-1000 ease-in-out'
              } ${isActive ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
            >
              <img
                src={slide.image}
                alt={slide.alt || slide.title || 'Egerton Campus Cruisers'}
                loading={idx === 0 || isActive ? 'eager' : 'lazy'}
                decoding="async"
                className={`w-full h-full object-cover will-change-transform ${
                  isActive && !prefersReducedMotion ? 'scale-[1.03] transition-transform duration-[6500ms] ease-out' : 'scale-100'
                }`}
                style={{ objectPosition: slide.focalPoint || 'center center' }}
              />
            </div>
          );
        })
      ) : (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#0B291E] via-[#133D2F] to-[#1D5B45]"
        >
          <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-[#F47A20]/15 blur-3xl" />
          <div className="absolute -bottom-24 -left-24 w-96 h-96 rounded-full bg-[#7BAE72]/15 blur-3xl" />
        </div>
      )}

      {/* Preload upcoming slide smoothly */}
      {nextSlide && (
        <img
          src={nextSlide.image}
          alt=""
          aria-hidden="true"
          loading="eager"
          className="sr-only w-px h-px pointer-events-none"
        />
      )}

      {/* Multi-Layer Adaptive Scrim for Crisp Foreground Contrast */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{ background: scrim.gradientStyle }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(ellipse at 22% 52%, rgba(11, 41, 30, ${Math.min(
            0.65,
            scrim.leftWashOpacity * 0.62
          ).toFixed(2)}) 0%, rgba(11, 41, 30, 0.14) 55%, transparent 80%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-28 pointer-events-none bg-gradient-to-t from-[#0B291E] via-[#0B291E]/60 to-transparent"
      />

      {/* Foreground Content Layer */}
      <div className="relative z-10 w-full [text-shadow:0_2px_14px_rgba(0,0,0,0.45)]">
        {typeof children === 'function' ? children(activeSlide, controlState) : children}
      </div>

      {/* Multi-slide Interactive Carousel Controls Bar */}
      {showControls && cleanSlides.length > 1 && (
        <div className="absolute bottom-4 right-4 sm:bottom-6 sm:right-8 z-20 flex items-center gap-2 bg-[#0B291E]/85 backdrop-blur-md border border-white/20 rounded-full px-3 py-1.5 shadow-xl text-white">
          <button
            type="button"
            onClick={prev}
            aria-label="Previous hero slide"
            className="p-1 rounded-full hover:bg-white/15 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center gap-1.5 px-1">
            {cleanSlides.map((slide, idx) => {
              const active = idx === safeIndex;
              return (
                <button
                  key={slide.id || idx}
                  type="button"
                  onClick={() => goTo(idx)}
                  aria-label={`View slide ${idx + 1}: ${slide.title || 'Trail highlight'}`}
                  aria-current={active ? 'true' : undefined}
                  className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                    active ? 'w-6 bg-[#F47A20]' : 'w-1.5 bg-white/45 hover:bg-white/80'
                  }`}
                />
              );
            })}
          </div>

          <button
            type="button"
            onClick={next}
            aria-label="Next hero slide"
            className="p-1 rounded-full hover:bg-white/15 transition-colors cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-3.5 bg-white/20" />

          <button
            type="button"
            onClick={togglePause}
            aria-label={isPaused ? 'Resume hero slideshow' : 'Pause hero slideshow'}
            className="p-1 rounded-full hover:bg-white/15 transition-colors cursor-pointer"
          >
            {isPaused ? <Play className="w-3.5 h-3.5 text-[#F47A20]" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
        </div>
      )}
    </div>
  );
}
