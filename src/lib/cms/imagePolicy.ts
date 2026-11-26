import type {
  GalleryMediaItem,
  GalleryPlacement,
  HeroContrastMode,
  HeroSlideItem,
} from './types';

const DISALLOWED_EXACT_HOSTS = new Set([
  'images.unsplash.com',
  'unsplash.com',
  'oaidalleapiprodscus.blob.core.windows.net',
  'replicate.delivery',
]);

/**
 * Returns true if the URL points to known stock-AI / third-party placeholder hosts
 * (e.g. Google AI `lh3.googleusercontent.com/aida*` or Unsplash) that are disallowed
 * from public CycleFlow/Egerton website media slots.
 */
export function isDisallowedImageHost(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('/')) return false;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'lh3.googleusercontent.com' && parsed.pathname.startsWith('/aida')) {
      return true;
    }
    if (DISALLOWED_EXACT_HOSTS.has(host) || host.endsWith('.unsplash.com')) {
      return true;
    }
    return false;
  } catch {
    return /lh3\.googleusercontent\.com\/aida|images\.unsplash\.com/i.test(trimmed);
  }
}

/**
 * Verifies a URL is hosted on Firebase Storage over HTTPS.
 */
export function isAllowedFirebaseImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (isDisallowedImageHost(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname.toLowerCase() === 'firebasestorage.googleapis.com' ||
        parsed.hostname.toLowerCase() === 'storage.googleapis.com')
    );
  } catch {
    return false;
  }
}

export function sanitizeCmsImageUrl(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || isDisallowedImageHost(trimmed)) return '';
  const lower = trimmed.toLowerCase();
  if (
    (trimmed.startsWith('/') && !trimmed.startsWith('//')) ||
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return '';
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively locates the first field path holding a disallowed stock/AI image URL.
 */
export function findDisallowedImageUrl(value: unknown, path = ''): string | null {
  if (typeof value === 'string') {
    return isDisallowedImageHost(value) ? `${path || 'url'}` : null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findDisallowedImageUrl(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (isPlainRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      const hit = findDisallowedImageUrl(v, path ? `${path}.${k}` : k);
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Collects all disallowed stock/AI image URL strings currently present anywhere in a CMS payload.
 */
export function collectDisallowedImageUrls(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof value === 'string') {
    if (isDisallowedImageHost(value)) out.add(value.trim());
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectDisallowedImageUrls(item, out);
    return out;
  }
  if (isPlainRecord(value)) {
    for (const v of Object.values(value)) collectDisallowedImageUrls(v, out);
  }
  return out;
}

function mapCmsStrings<T>(value: T, mapper: (str: string) => string): T {
  if (typeof value === 'string') {
    const next = mapper(value);
    return (next !== value ? next : value) as unknown as T;
  }
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const mapped = mapCmsStrings(item, mapper);
      if (mapped !== item) changed = true;
      return mapped;
    });
    return (changed ? next : value) as unknown as T;
  }
  if (isPlainRecord(value)) {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const mapped = mapCmsStrings(v, mapper);
      if (mapped !== v) changed = true;
      out[k] = mapped;
    }
    return (changed ? out : value) as unknown as T;
  }
  return value;
}

/**
 * Recursively replaces any disallowed stock/AI image URL with `''` so legacy Firestore
 * documents or historical revisions never leak into public views or block unrelated edits.
 */
export function stripDisallowedImageUrls<T>(value: T): T {
  return mapCmsStrings(value, (str) => (isDisallowedImageHost(str) ? '' : str));
}

/**
 * Replaces disallowed image URLs with `''` only if the exact URL already existed in `legacyUrls`.
 * Newly supplied disallowed URLs remain intact so validation still rejects them.
 */
export function stripListedImageUrls<T>(value: T, legacyUrls: Set<string>): T {
  if (legacyUrls.size === 0) return value;
  return mapCmsStrings(value, (str) =>
    isDisallowedImageHost(str) && legacyUrls.has(str.trim()) ? '' : str
  );
}

export function isHeroEligibleMedia(item: Partial<GalleryMediaItem>): boolean {
  if (item.isPublished === false) return false;
  if (!item.imageUrl || isDisallowedImageHost(item.imageUrl)) return false;
  if (typeof item.width === 'number' && typeof item.height === 'number') {
    return item.width >= 900 && item.width >= item.height;
  }
  return item.aspectRatio !== 'portrait';
}

export interface ScrimStyleSpec {
  topOpacity: number;
  middleOpacity: number;
  bottomOpacity: number;
  leftWashOpacity: number;
  gradientStyle: string;
}

/**
 * Computes multi-layer adaptive deep-jungle-green scrim stops from image luminance & CMS contrast mode
 * so white/gold typography achieves strong legibility (>= 4.5:1) over any photography exposure.
 */
export function computeScrimIntensity(options?: {
  contrastMode?: HeroContrastMode;
  luminance?: number;
}): ScrimStyleSpec {
  const mode = options?.contrastMode || 'auto';
  const lum =
    typeof options?.luminance === 'number' && Number.isFinite(options.luminance)
      ? Math.min(1, Math.max(0, options.luminance))
      : 0.45;

  let topOpacity = 0.52;
  let middleOpacity = 0.62;
  let bottomOpacity = 0.86;
  let leftWashOpacity = 0.72;

  if (mode === 'high' || (mode === 'auto' && lum >= 0.6)) {
    topOpacity = 0.68;
    middleOpacity = 0.74;
    bottomOpacity = 0.92;
    leftWashOpacity = 0.84;
  } else if (mode === 'medium' || (mode === 'auto' && lum >= 0.42)) {
    topOpacity = 0.56;
    middleOpacity = 0.64;
    bottomOpacity = 0.88;
    leftWashOpacity = 0.74;
  } else {
    topOpacity = 0.46;
    middleOpacity = 0.54;
    bottomOpacity = 0.82;
    leftWashOpacity = 0.66;
  }

  return {
    topOpacity,
    middleOpacity,
    bottomOpacity,
    leftWashOpacity,
    gradientStyle: `linear-gradient(180deg, rgba(15, 54, 40, ${topOpacity}) 0%, rgba(18, 60, 44, ${middleOpacity}) 48%, rgba(12, 42, 31, ${bottomOpacity}) 100%)`,
  };
}

export interface ResolvedBanner {
  url: string;
  alt: string;
  focalPoint: string;
  contrastMode: HeroContrastMode;
  luminance?: number;
  fromGallery: boolean;
}

function galleryItemPriorityScore(
  item: GalleryMediaItem,
  placement?: GalleryPlacement
): number {
  let score = 0;
  if (placement && Array.isArray(item.placements) && item.placements.includes(placement)) {
    score += 100;
  }
  if (item.featured) score += 20;
  if (isHeroEligibleMedia(item)) score += 10;
  return score;
}

/**
 * Resolves a hero/banner image URL safely:
 * 1) Uses `directImageUrl` if non-empty and not on a disallowed AI/stock host.
 * 2) Falls back to published Firebase Gallery photos matching `placement`, or featured/landscape gallery items.
 * 3) Returns `null` when no uploaded media exists so components fall back to branded gradient surfaces.
 */
export function resolveBanner(options: {
  directImageUrl?: string | null;
  placement?: GalleryPlacement;
  galleryItems?: GalleryMediaItem[] | null;
  fallbackAlt?: string;
  preferredContrastMode?: HeroContrastMode;
  preferredFocalPoint?: string;
}): ResolvedBanner | null {
  const {
    directImageUrl,
    placement,
    galleryItems = [],
    fallbackAlt = 'Egerton Campus Cruisers photography',
    preferredContrastMode = 'auto',
    preferredFocalPoint,
  } = options;

  const publishedValidGallery = (galleryItems || [])
    .filter((item) => item.isPublished !== false && Boolean(sanitizeCmsImageUrl(item.imageUrl)))
    .sort((a, b) => {
      const diff = galleryItemPriorityScore(b, placement) - galleryItemPriorityScore(a, placement);
      if (diff !== 0) return diff;
      return (a.order ?? 999) - (b.order ?? 999);
    });

  const cleanDirect = sanitizeCmsImageUrl(directImageUrl);
  if (cleanDirect) {
    const matchingGallery = publishedValidGallery.find((g) => g.imageUrl === cleanDirect);
    return {
      url: cleanDirect,
      alt: matchingGallery?.altText || matchingGallery?.title || fallbackAlt,
      focalPoint: preferredFocalPoint || matchingGallery?.focalPoint || 'center center',
      contrastMode: preferredContrastMode,
      luminance: matchingGallery?.luminance,
      fromGallery: Boolean(matchingGallery),
    };
  }

  if (publishedValidGallery.length > 0) {
    const best = publishedValidGallery[0];
    return {
      url: best.imageUrl,
      alt: best.altText || best.title || best.caption || fallbackAlt,
      focalPoint: preferredFocalPoint || best.focalPoint || 'center center',
      contrastMode: preferredContrastMode,
      luminance: best.luminance,
      fromGallery: true,
    };
  }

  return null;
}

/**
 * Collects clean Firebase/Gallery hero carousel slides for a given page placement,
 * filtering out disallowed AI/Unsplash URLs and enriching with matching gallery metadata.
 */
export function resolveHeroSlides(options: {
  explicitSlides?: HeroSlideItem[] | null;
  placement: GalleryPlacement;
  galleryItems?: GalleryMediaItem[] | null;
  defaultTitle?: string;
  defaultSubtitle?: string;
}): HeroSlideItem[] {
  const {
    explicitSlides = [],
    placement,
    galleryItems = [],
    defaultTitle = 'Egerton Campus Cruisers',
    defaultSubtitle = 'University cycling heritage in Njoro.',
  } = options;

  const validGallery = (galleryItems || []).filter(
    (g) => g.isPublished !== false && Boolean(sanitizeCmsImageUrl(g.imageUrl))
  );
  const byUrl = new Map<string, GalleryMediaItem>();
  for (const g of validGallery) {
    byUrl.set(g.imageUrl, g);
  }

  const seenUrls = new Set<string>();
  const slides: HeroSlideItem[] = [];

  for (const slide of explicitSlides || []) {
    const cleanUrl = sanitizeCmsImageUrl(slide.image);
    if (!cleanUrl || seenUrls.has(cleanUrl)) continue;
    seenUrls.add(cleanUrl);
    const meta = byUrl.get(cleanUrl);
    slides.push({
      ...slide,
      image: cleanUrl,
      alt: slide.alt || meta?.altText || meta?.title || defaultTitle,
      focalPoint: slide.focalPoint || meta?.focalPoint || 'center center',
      luminance: slide.luminance ?? meta?.luminance,
      contrastMode: slide.contrastMode || 'auto',
    });
  }

  const placementGallery = validGallery
    .filter((g) => Array.isArray(g.placements) && g.placements.includes(placement))
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));

  for (const g of placementGallery) {
    if (seenUrls.has(g.imageUrl)) continue;
    seenUrls.add(g.imageUrl);
    slides.push({
      id: `gallery-${g.id}`,
      image: g.imageUrl,
      alt: g.altText || g.title || defaultTitle,
      title: g.title || defaultTitle,
      subtitle: g.caption || defaultSubtitle,
      focalPoint: g.focalPoint || 'center center',
      luminance: g.luminance,
      contrastMode: 'auto',
    });
  }

  // If no explicit clean slides and no placement-tagged gallery photos yet, showcase hero-eligible gallery photos
  if (slides.length === 0) {
    const heroFallback = validGallery
      .filter((g) => isHeroEligibleMedia(g) || g.featured)
      .slice(0, 5);
    const pool = heroFallback.length > 0 ? heroFallback : validGallery.slice(0, 5);
    for (const g of pool) {
      if (seenUrls.has(g.imageUrl)) continue;
      seenUrls.add(g.imageUrl);
      slides.push({
        id: `gallery-auto-${g.id}`,
        image: g.imageUrl,
        alt: g.altText || g.title || defaultTitle,
        title: g.title || defaultTitle,
        subtitle: g.caption || defaultSubtitle,
        focalPoint: g.focalPoint || 'center center',
        luminance: g.luminance,
        contrastMode: 'auto',
      });
    }
  }

  return slides;
}
