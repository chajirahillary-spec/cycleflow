import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase/client';
import {
  CmsPageKey,
  EgertonCmsDocMap,
  BlogPostItem,
  GalleryMediaItem,
  EgertonSettingsContent,
  WithDraft,
} from './types';
import { DEFAULT_CMS_CONTENT_MAP } from './defaultContent';
import {
  collectDisallowedImageUrls,
  findDisallowedImageUrl,
  stripDisallowedImageUrls,
  stripListedImageUrls,
} from './imagePolicy';
import {
  deepMergeCmsRecords,
  mergeDraftPatches,
  normalizeCmsOrgId,
} from './cmsUtils';
import { validateStorageImageFile } from '@/lib/storageUpload';

export function assertNoDisallowedCmsImages(payload: unknown): void {
  const offendingField = findDisallowedImageUrl(payload);
  if (offendingField) {
    throw new Error(
      `Disallowed stock/AI image URL in ${offendingField}. Upload a real photo to Firebase Storage or choose from Gallery.`
    );
  }
}

export const DEFAULT_ORGANISATION_ID = 'egerton';
export const LEGACY_CMS_COLLECTION = 'egertonCms';

const runtimeCache: Partial<Record<string, any>> = {};

export interface CmsRevision {
  id: string;
  pageKey: CmsPageKey;
  orgId: string;
  editorBusinessId?: string;
  data: any;
  publishedAt: string;
  publishedBy: string;
  summary: string;
}

export interface CmsAuditLog {
  id: string;
  orgId: string;
  editorBusinessId?: string;
  action: 'publish' | 'draft_save' | 'draft_discard' | 'delete_media' | 'restore_revision' | 'reset_defaults';
  pageKey: string;
  performedBy: string;
  timestamp: string;
  details?: Record<string, any>;
}

export function resolveEditorBusinessId(fallbackOrgId: string = DEFAULT_ORGANISATION_ID): string {
  if (typeof window !== 'undefined') {
    try {
      const snapRaw = localStorage.getItem('cycleflow_auth_snapshot_v1');
      if (snapRaw) {
        const parsed = JSON.parse(snapRaw);
        const memberships: Array<{ businessId?: string; role?: string; roles?: string[]; status?: string }> =
          Array.isArray(parsed?.memberships) ? parsed.memberships : [];
        const ownerMembership = memberships.find(
          (m) =>
            m?.status !== 'suspended' &&
            (m?.role === 'owner' || (Array.isArray(m?.roles) && m.roles.includes('owner'))) &&
            m?.businessId
        );
        if (ownerMembership?.businessId) {
          return ownerMembership.businessId;
        }
        const activeMem = memberships.find((m) => m?.status !== 'suspended' && m?.businessId);
        if (activeMem?.businessId) {
          return activeMem.businessId;
        }
      }
      const activeBiz = localStorage.getItem('cycleflow_active_business_id');
      if (activeBiz && activeBiz.trim()) {
        return activeBiz.trim();
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return fallbackOrgId;
}

export interface MediaUsageResult {
  isUsed: boolean;
  usages: Array<{
    pageKey: string;
    pageTitle: string;
    fieldName: string;
    context: string;
  }>;
}

function resolveCmsOrgNamespace(pageKey: string, orgId: string = DEFAULT_ORGANISATION_ID): string {
  if (pageKey.startsWith('platform_') || orgId === 'platform') return 'platform';
  return normalizeCmsOrgId(orgId);
}

function getDocPaths(pageKey: string, rawOrgId: string = DEFAULT_ORGANISATION_ID) {
  const orgId = resolveCmsOrgNamespace(pageKey, rawOrgId);
  if (orgId === 'platform') {
    return {
      primaryPath: `platformCms/${pageKey}`,
      draftPath: `platformCms_drafts/${pageKey}`,
      businessPath: `platformCms/${pageKey}`,
      websitePagesPath: `platformCms/${pageKey}`,
      legacyPath: `platformCms/${pageKey}`,
    };
  }
  return {
    primaryPath: `organisations/${orgId}/website/${pageKey}`,
    draftPath: `organisations/${orgId}/website_drafts/${pageKey}`,
    businessPath: `businesses/${orgId}/website/${pageKey}`,
    websitePagesPath: `organisations/${orgId}/website_pages/${pageKey}`,
    legacyPath: `${LEGACY_CMS_COLLECTION}/${pageKey}`,
  };
}

function mergeWithDefaults<T>(defaults: T, overrides: Partial<T> | undefined | null): T {
  return deepMergeCmsRecords((defaults || {}) as Record<string, any>, (overrides || null) as any) as T;
}

export interface FetchCmsOptions {
  previewDraft?: boolean;
  preview?: boolean;
  orgId?: string;
  forceRefresh?: boolean;
}

async function getCmsAuthHeaders(orgId: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (typeof window === 'undefined') return headers;
  const bizHeader = resolveEditorBusinessId(orgId);
  if (bizHeader) headers['x-business-id'] = bizHeader;

  if (auth?.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    } catch {
      // Ignore token read failure; API returns 401
    }
  }
  return headers;
}

async function callCmsMutationApi<K extends CmsPageKey>(
  pageKey: K,
  rawOrgId: string,
  body: Record<string, any>
): Promise<{
  live: EgertonCmsDocMap[K];
  preview: EgertonCmsDocMap[K];
  hasDraft: boolean;
}> {
  const orgId = resolveCmsOrgNamespace(pageKey, rawOrgId);
  const headers = await getCmsAuthHeaders(orgId);
  const res = await fetch(`/api/cms/${encodeURIComponent(orgId)}/${encodeURIComponent(pageKey)}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || `CMS request failed (${res.status})`);
  }

  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const live = stripDisallowedImageUrls(mergeWithDefaults(defaults, json.live)) as EgertonCmsDocMap[K];
  const preview = stripDisallowedImageUrls(
    mergeWithDefaults(defaults, json.preview || json.live)
  ) as EgertonCmsDocMap[K];

  const editorBusinessId = resolveEditorBusinessId(orgId);
  const cacheTargets = Array.from(new Set([orgId, DEFAULT_ORGANISATION_ID, editorBusinessId].filter(Boolean)));
  for (const targetOrg of cacheTargets) {
    runtimeCache[`${targetOrg}_${pageKey}_live`] = live;
    runtimeCache[`${targetOrg}_${pageKey}_draft`] = preview;
  }

  return { live, preview, hasDraft: Boolean(json.hasDraft) };
}

/**
 * Fetch dynamic content for a public CMS page from Firestore (respecting website_drafts when previewDraft is set).
 */
export async function fetchCmsContent<K extends CmsPageKey>(
  pageKey: K,
  options?: FetchCmsOptions
): Promise<EgertonCmsDocMap[K]> {
  const orgId = resolveCmsOrgNamespace(pageKey, options?.orgId || DEFAULT_ORGANISATION_ID);
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const isPreview = Boolean(options?.previewDraft || options?.preview);
  const cacheKey = `${orgId}_${pageKey}_${isPreview ? 'draft' : 'live'}`;

  if (!options?.forceRefresh && runtimeCache[cacheKey]) {
    return runtimeCache[cacheKey] as EgertonCmsDocMap[K];
  }

  if (!db) {
    return defaults;
  }

  const { primaryPath, draftPath, businessPath, websitePagesPath, legacyPath } = getDocPaths(pageKey, orgId);

  const readDraftOverlay = async (): Promise<Record<string, any> | null> => {
    if (!isPreview || !db) return null;
    try {
      const draftSnap = await getDoc(doc(db, draftPath));
      if (draftSnap.exists() && draftSnap.data()?._draft) {
        return draftSnap.data()!._draft as Record<string, any>;
      }
    } catch {
      // Unauthenticated public visitors cannot read website_drafts — fail gracefully
    }
    return null;
  };

  const draftDocOverlay = await readDraftOverlay();

  const parseSnap = (snap: any): EgertonCmsDocMap[K] | null => {
    if (!snap || !snap.exists()) return null;
    const rawData = snap.data() as WithDraft<EgertonCmsDocMap[K]>;
    let targetData: Partial<EgertonCmsDocMap[K]> = rawData;

    if (isPreview) {
      const inlineDraft = rawData._hasDraft && rawData._draft ? (rawData._draft as Record<string, any>) : null;
      const mergedDraft = draftDocOverlay
        ? mergeDraftPatches(inlineDraft, draftDocOverlay)
        : inlineDraft;
      if (mergedDraft) {
        targetData = deepMergeCmsRecords(rawData as any, mergedDraft);
      }
    }

    const merged = stripDisallowedImageUrls(mergeWithDefaults(defaults, targetData));
    runtimeCache[cacheKey] = merged;
    return merged;
  };

  for (const path of [primaryPath, businessPath, websitePagesPath]) {
    try {
      const snap = await getDoc(doc(db, path));
      const parsed = parseSnap(snap);
      if (parsed) return parsed;
    } catch {
      // Continue to fallback
    }
  }

  if (orgId === 'egerton') {
    try {
      const snap = await getDoc(doc(db, legacyPath));
      const parsed = parseSnap(snap);
      if (parsed) return parsed;
    } catch (err) {
      console.warn(`[Organisation CMS] Read error for "${pageKey}" (org: ${orgId}):`, err);
    }
  }

  if (draftDocOverlay) {
    const merged = stripDisallowedImageUrls(mergeWithDefaults(defaults, draftDocOverlay as any));
    runtimeCache[cacheKey] = merged;
    return merged;
  }

  return defaults;
}

/**
 * Atomically patch multiple dot-paths live on a CMS document via authenticated server API.
 */
export async function patchCmsFields<K extends CmsPageKey>(
  pageKey: K,
  patches: Record<string, unknown>,
  orgId: string = DEFAULT_ORGANISATION_ID,
  extraRevalidatePaths?: string[]
): Promise<EgertonCmsDocMap[K]> {
  assertNoDisallowedCmsImages(patches);
  const res = await callCmsMutationApi(pageKey, orgId, {
    action: 'publish_fields',
    patches,
    extraRevalidatePaths,
  });
  return res.live;
}

/**
 * Atomically patch multiple dot-paths as accumulated draft in `website_drafts/{pageKey}`.
 */
export async function patchCmsDraftFields<K extends CmsPageKey>(
  pageKey: K,
  patches: Record<string, unknown>,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  assertNoDisallowedCmsImages(patches);
  const res = await callCmsMutationApi(pageKey, orgId, {
    action: 'save_draft_fields',
    patches,
  });
  return res.preview;
}

/**
 * Save / publish updated CMS content via server Admin SDK API.
 */
export async function saveCmsContent<K extends CmsPageKey>(
  pageKey: K,
  updatedData: Partial<EgertonCmsDocMap[K]>,
  _userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const cleanPayload = stripListedImageUrls(updatedData, new Set());
  const res = await callCmsMutationApi(pageKey, orgId, {
    action: 'publish_full',
    payload: cleanPayload,
  });
  return res.live;
}

/**
 * Save draft CMS changes into `website_drafts/{pageKey}` without affecting live visitors.
 */
export async function saveCmsDraft<K extends CmsPageKey>(
  pageKey: K,
  draftData: Partial<EgertonCmsDocMap[K]>,
  _userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const res = await callCmsMutationApi(pageKey, orgId, {
    action: 'save_draft_full',
    payload: draftData,
  });
  return res.preview;
}

/**
 * Promote accumulated draft changes live via server Admin SDK API.
 */
export async function publishCmsDraft<K extends CmsPageKey>(
  pageKey: K,
  _userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const res = await callCmsMutationApi(pageKey, orgId, {
    action: 'publish_draft',
  });
  return res.live;
}

/**
 * Discard pending draft changes and revert preview cleanly to published content.
 */
export async function discardCmsDraft<K extends CmsPageKey>(
  pageKey: K,
  _userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const res = await callCmsMutationApi(pageKey, orgId, {
    action: 'discard_draft',
  });
  return res.live;
}

/**
 * Reset a page back to curated defaults cleanly with revision backup.
 */
export async function resetCmsContent<K extends CmsPageKey>(
  pageKey: K,
  _userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const res = await callCmsMutationApi(pageKey, orgId, {
    action: 'reset_defaults',
  });
  return res.live;
}

/**
 * Real-time listener for live website updates (plus live draft overlay when previewDraft is enabled).
 */
export function subscribeCmsContent<K extends CmsPageKey>(
  pageKey: K,
  onUpdate: (data: EgertonCmsDocMap[K]) => void,
  options?: FetchCmsOptions & { onDraftStatusChange?: (hasDraft: boolean, draftMeta?: { updatedAt?: string; updatedBy?: string }) => void }
): () => void {
  const orgId = resolveCmsOrgNamespace(pageKey, options?.orgId || DEFAULT_ORGANISATION_ID);
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const isPreview = Boolean(options?.previewDraft || options?.preview);

  if (!db) {
    onUpdate(defaults);
    return () => {};
  }

  const { primaryPath, draftPath, legacyPath } = getDocPaths(pageKey, orgId);
  let latestLiveRaw: WithDraft<EgertonCmsDocMap[K]> | null = null;
  let latestDraftDoc: Record<string, any> | null = null;
  let legacyUnsubscribe: (() => void) | null = null;
  let draftUnsubscribe: (() => void) | null = null;

  const emit = () => {
    const baseRaw: Record<string, any> = latestLiveRaw ? { ...latestLiveRaw } : {};
    const hasDraftFlag = Boolean(
      (latestDraftDoc && latestDraftDoc._hasDraft && latestDraftDoc._draft && Object.keys(latestDraftDoc._draft).length > 0) ||
        (baseRaw._hasDraft && baseRaw._draft)
    );
    options?.onDraftStatusChange?.(hasDraftFlag, {
      updatedAt: latestDraftDoc?._draftUpdatedAt || baseRaw._draftUpdatedAt,
      updatedBy: latestDraftDoc?._draftUpdatedBy || baseRaw._draftUpdatedBy,
    });

    let targetData: Record<string, any> = baseRaw;
    if (isPreview) {
      const inlineDraft = baseRaw._hasDraft && baseRaw._draft ? (baseRaw._draft as Record<string, any>) : null;
      const draftOverlay = latestDraftDoc?._draft
        ? mergeDraftPatches(inlineDraft, latestDraftDoc._draft)
        : inlineDraft;
      if (draftOverlay) {
        targetData = deepMergeCmsRecords(baseRaw, draftOverlay);
      }
    }

    const merged = stripDisallowedImageUrls(mergeWithDefaults(defaults, targetData as Partial<EgertonCmsDocMap[K]>));
    const cacheKey = `${orgId}_${pageKey}_${isPreview ? 'draft' : 'live'}`;
    runtimeCache[cacheKey] = merged;
    onUpdate(merged);
  };

  try {
    const primaryUnsubscribe = onSnapshot(
      doc(db, primaryPath),
      (snap) => {
        if (snap.exists()) {
          latestLiveRaw = snap.data() as WithDraft<EgertonCmsDocMap[K]>;
          emit();
        } else if (orgId === 'egerton' && !legacyUnsubscribe) {
          try {
            legacyUnsubscribe = onSnapshot(
              doc(db, legacyPath),
              (legacySnap) => {
                latestLiveRaw = legacySnap.exists()
                  ? (legacySnap.data() as WithDraft<EgertonCmsDocMap[K]>)
                  : null;
                emit();
              },
              () => onUpdate(defaults)
            );
          } catch {
            onUpdate(defaults);
          }
        } else {
          latestLiveRaw = null;
          emit();
        }
      },
      (err) => {
        console.warn(`[Organisation CMS] Subscription error for "${pageKey}":`, err);
        fetchCmsContent(pageKey, options).then(onUpdate).catch(() => onUpdate(defaults));
      }
    );

    if (options?.onDraftStatusChange || isPreview) {
      try {
        draftUnsubscribe = onSnapshot(
          doc(db, draftPath),
          (dSnap) => {
            latestDraftDoc = dSnap.exists() ? dSnap.data() : null;
            emit();
          },
          () => {
            // Unprivileged/public visitors do not have draft read permissions
          }
        );
      } catch {
        // Ignore non-editor draft subscription
      }
    }

    return () => {
      primaryUnsubscribe();
      if (legacyUnsubscribe) legacyUnsubscribe();
      if (draftUnsubscribe) draftUnsubscribe();
    };
  } catch (err) {
    console.warn(`[Organisation CMS] Subscription init failed for "${pageKey}":`, err);
    fetchCmsContent(pageKey, options).then(onUpdate).catch(() => onUpdate(defaults));
    return () => {};
  }
}

/**
 * Upload an image asset securely via server Admin SDK `/api/cms/upload` endpoint with real progress updates.
 */
export async function uploadCmsImage(
  file: File,
  folder: string = 'general',
  onProgress?: (percent: number) => void,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<{ downloadUrl: string; storagePath: string; fileName: string }> {
  const validation = validateStorageImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid file format.');
  }

  const resolvedOrg = orgId === 'platform' ? 'platform' : normalizeCmsOrgId(orgId);
  const formData = new FormData();
  formData.append('file', file);
  formData.append('orgId', resolvedOrg);
  formData.append('folder', folder || 'general');

  const authHeaders = await getCmsAuthHeaders(resolvedOrg);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/cms/upload');
    if (authHeaders['Authorization']) {
      xhr.setRequestHeader('Authorization', authHeaders['Authorization']);
    }
    if (authHeaders['x-business-id']) {
      xhr.setRequestHeader('x-business-id', authHeaders['x-business-id']);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0 && onProgress) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && parsed.downloadUrl) {
          onProgress?.(100);
          resolve({
            downloadUrl: parsed.downloadUrl,
            storagePath: parsed.storagePath || '',
            fileName: parsed.fileName || file.name,
          });
        } else {
          reject(new Error(parsed.error || `Image upload failed (${xhr.status}).`));
        }
      } catch {
        reject(new Error(`Image upload failed (${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading image.'));
    xhr.onabort = () => reject(new Error('Image upload was cancelled.'));
    xhr.send(formData);
  });
}

// ── REVISIONS & AUDIT LOG METHODS ─────────────────────────────────────────────

export async function fetchCmsRevisions(
  pageKey: CmsPageKey,
  rawOrgId: string = DEFAULT_ORGANISATION_ID,
  limitCount: number = 15
): Promise<CmsRevision[]> {
  const orgId = resolveCmsOrgNamespace(pageKey, rawOrgId);
  try {
    const headers = await getCmsAuthHeaders(orgId);
    if (headers['Authorization']) {
      const res = await fetch(`/api/cms/${encodeURIComponent(orgId)}/${encodeURIComponent(pageKey)}`, {
        headers,
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.revisions)) return json.revisions.slice(0, limitCount);
      }
    }
  } catch {
    // Fall back to direct Firestore read if authorized
  }
  if (!db) return [];
  try {
    const colPath =
      orgId === 'platform'
        ? 'platformCms_revisions'
        : `organisations/${orgId}/website_revisions`;
    const q = query(
      collection(db, colPath),
      where('pageKey', '==', pageKey),
      orderBy('publishedAt', 'desc'),
      limit(limitCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CmsRevision);
  } catch (err) {
    console.warn(`[fetchCmsRevisions] Error reading revisions for ${pageKey}:`, err);
    return [];
  }
}

export async function restoreCmsRevision(
  revisionId: string,
  pageKey: CmsPageKey,
  _userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<any> {
  const res = await callCmsMutationApi(pageKey, orgId, {
    action: 'restore_revision',
    revisionId,
  });
  return res.live;
}

export async function fetchCmsAuditLogs(
  rawOrgId: string = DEFAULT_ORGANISATION_ID,
  limitCount: number = 25
): Promise<CmsAuditLog[]> {
  const orgId = resolveCmsOrgNamespace('home', rawOrgId);
  if (!db) return [];
  try {
    const colPath =
      orgId === 'platform' ? 'platformCms_audit_logs' : `organisations/${orgId}/audit_logs`;
    const logsColl = collection(db, colPath);
    const q = query(logsColl, orderBy('timestamp', 'desc'), limit(limitCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CmsAuditLog);
  } catch (err) {
    console.warn(`[fetchCmsAuditLogs] Error reading audit logs for org ${orgId}:`, err);
    return [];
  }
}

// ── MEDIA USAGE & SAFE DELETION METHODS ────────────────────────────────────────

/**
 * Inspects all active public website pages to determine if an image URL is in active use.
 * Prevents accidental deletion and broken links.
 */
export async function checkMediaUsage(
  imageUrl: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<MediaUsageResult> {
  if (!imageUrl) return { isUsed: false, usages: [] };
  const usages: MediaUsageResult['usages'] = [];
  const normalizedTarget = imageUrl.trim().toLowerCase();

  const isMatchingUrl = (url?: string | null): boolean => {
    if (!url) return false;
    const norm = url.trim().toLowerCase();
    return norm === normalizedTarget || norm.includes(normalizedTarget) || normalizedTarget.includes(norm);
  };

  try {
    const [h, a, r, e, b, s] = await Promise.all([
      fetchCmsContent('home', { orgId }),
      fetchCmsContent('about', { orgId }),
      fetchCmsContent('rides', { orgId }),
      fetchCmsContent('events', { orgId }),
      fetchCmsContent('blog', { orgId }),
      fetchCmsContent('settings', { orgId }),
    ]);

    // Check Home Page
    h.heroSlides?.forEach((slide, idx) => {
      if (isMatchingUrl(slide.image)) {
        usages.push({ pageKey: 'home', pageTitle: 'Homepage', fieldName: `Hero Slide #${idx + 1}`, context: slide.title || 'Hero background' });
      }
    });
    h.fleetItems?.forEach((bike) => {
      if (isMatchingUrl(bike.image)) {
        usages.push({ pageKey: 'home', pageTitle: 'Homepage', fieldName: `Fleet Model: ${bike.name}`, context: 'Fleet model photo' });
      }
    });
    h.routesItems?.forEach((route) => {
      if (isMatchingUrl(route.image)) {
        usages.push({ pageKey: 'home', pageTitle: 'Homepage', fieldName: `Trail Route: ${route.title}`, context: 'Signature trail photo' });
      }
    });

    // Check About Page
    if (isMatchingUrl(a.heroBackgroundImage)) {
      usages.push({ pageKey: 'about', pageTitle: 'About Page', fieldName: 'About Hero Image', context: 'Header photo' });
    }
    if (isMatchingUrl(a.originImage)) {
      usages.push({ pageKey: 'about', pageTitle: 'About Page', fieldName: 'Heritage & Origin Image', context: 'Origin story illustration' });
    }
    a.teamMembers?.forEach((member) => {
      if (isMatchingUrl(member.image)) {
        usages.push({ pageKey: 'about', pageTitle: 'About Page', fieldName: `Team Member: ${member.name}`, context: 'Leadership portrait' });
      }
    });

    // Check Rides Page
    if (isMatchingUrl(r.heroBackgroundImage)) {
      usages.push({ pageKey: 'rides', pageTitle: 'Rides & Trails', fieldName: 'Rides Header Image', context: 'Rides hero banner' });
    }
    r.rides?.forEach((route) => {
      if (isMatchingUrl(route.image)) {
        usages.push({ pageKey: 'rides', pageTitle: 'Rides & Trails', fieldName: `Ride Dossier: ${route.title}`, context: 'Route dossier photo' });
      }
    });

    // Check Events Page
    if (isMatchingUrl(e.heroBackgroundImage)) {
      usages.push({ pageKey: 'events', pageTitle: 'Events Page', fieldName: 'Events Header Image', context: 'Events hero banner' });
    }
    if (isMatchingUrl(e.marqueeImage)) {
      usages.push({ pageKey: 'events', pageTitle: 'Events Page', fieldName: 'Featured Marquee Banner', context: 'Lead event banner' });
    }
    e.events?.forEach((ev) => {
      if (isMatchingUrl(ev.image)) {
        usages.push({ pageKey: 'events', pageTitle: 'Events Page', fieldName: `Event: ${ev.title}`, context: 'Event poster' });
      }
    });

    // Check Blog Posts
    b.posts?.forEach((post) => {
      if (isMatchingUrl(post.coverImage)) {
        usages.push({ pageKey: 'blog', pageTitle: 'Stories & Blog', fieldName: `Article: ${post.title}`, context: 'Cover image' });
      }
    });

    // Check Branding & Settings
    if (isMatchingUrl(s.primaryLogoUrl)) {
      usages.push({ pageKey: 'settings', pageTitle: 'Branding', fieldName: 'Primary Logo', context: 'Main brand logo' });
    }
    if (isMatchingUrl(s.alternateLogoUrl)) {
      usages.push({ pageKey: 'settings', pageTitle: 'Branding', fieldName: 'Alternate Logo', context: 'Secondary brand logo' });
    }
    if (isMatchingUrl(s.mobileLogoUrl)) {
      usages.push({ pageKey: 'settings', pageTitle: 'Branding', fieldName: 'Mobile Crest', context: 'Mobile navbar crest' });
    }
    if (isMatchingUrl(s.ogImageUrl)) {
      usages.push({ pageKey: 'settings', pageTitle: 'SEO & Sharing', fieldName: 'Social Share Image', context: 'OpenGraph preview card' });
    }
  } catch (err) {
    console.warn('[checkMediaUsage] Inspection error:', err);
  }

  return {
    isUsed: usages.length > 0,
    usages,
  };
}

/**
 * Delete a gallery media item by ID with safety validation check
 */
export async function deleteGalleryItem(
  itemId: string,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID,
  force: boolean = false
): Promise<{ deleted: boolean; warning?: string }> {
  const galleryContent = await fetchCmsContent('gallery', { orgId });
  const targetItem = galleryContent.items.find((i) => i.id === itemId);

  if (!targetItem) {
    return { deleted: true };
  }

  if (!force) {
    const usage = await checkMediaUsage(targetItem.imageUrl, orgId);
    if (usage.isUsed) {
      const pageNames = Array.from(new Set(usage.usages.map((u) => u.pageTitle))).join(', ');
      return {
        deleted: false,
        warning: `This image is currently in active use on ${pageNames} (${usage.usages.map((u) => u.fieldName).join(', ')}). Deleting it will cause broken images on the public website. Please confirm if you wish to delete it anyway.`,
      };
    }
  }

  const filtered = galleryContent.items.filter((i) => i.id !== itemId);
  await saveCmsContent('gallery', { items: filtered }, userEmail, orgId);

  return { deleted: true };
}

// ── ON-DEMAND REVALIDATION METHOD ─────────────────────────────────────────────

/**
 * Triggers Next.js cache revalidation for the public website pages affected by a CMS change
 */
export async function triggerRevalidation(
  target: CmsPageKey | string[],
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<void> {
  const pathMap: Record<CmsPageKey, string[]> = {
    home: ['/', '/egerton'],
    about: ['/egerton/about', '/about'],
    rides: ['/egerton/rides'],
    events: ['/egerton/events'],
    gallery: ['/egerton/gallery'],
    blog: ['/egerton/blog'],
    navigation: ['/egerton', '/egerton/about', '/egerton/rides', '/egerton/events', '/egerton/gallery', '/egerton/blog'],
    footer: ['/egerton', '/egerton/about', '/egerton/rides', '/egerton/events', '/egerton/gallery', '/egerton/blog'],
    settings: ['/egerton', '/egerton/about', '/egerton/rides', '/egerton/events', '/egerton/gallery', '/egerton/blog'],
    notFound: ['/egerton'],
    platform_nav: ['/about', '/features', '/pricing', '/contact', '/blog', '/bike-rental-management-software', '/bike-fleet-management', '/bike-rental-booking-software'],
    platform_footer: ['/about', '/features', '/pricing', '/contact', '/blog', '/bike-rental-management-software', '/bike-fleet-management', '/bike-rental-booking-software'],
    platform_about: ['/about'],
    platform_features: ['/features'],
    platform_pricing: ['/pricing'],
    platform_contact: ['/contact'],
    platform_blog: ['/blog'],
    platform_landing: ['/bike-rental-management-software', '/bike-fleet-management', '/bike-rental-booking-software'],
  };

  const paths = Array.isArray(target) ? target : (pathMap[target] || ['/']);
  try {
    if (typeof window !== 'undefined') {
      const headers = await getCmsAuthHeaders(orgId);
      await fetch('/api/revalidate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ paths, orgId }),
      });
    }
  } catch (err) {
    // Non-blocking background attempt
  }
}

// ── ACTIONABLE ERROR FORMATTING ───────────────────────────────────────────────

/**
 * Formats low-level Firebase and network errors into clear, actionable messages without emojis.
 */
export function formatCmsError(err: any): string {
  if (!err) return 'An unexpected error occurred while processing your request.';

  const code = err?.code || '';
  const msg = err?.message || '';

  if (
    code === 'permission-denied' ||
    msg.includes('permission-denied') ||
    msg.includes('Missing or insufficient permissions')
  ) {
    return 'Permission denied. Your active account lacks administrative authorization to modify content for this organization.';
  }

  if (
    code === 'unavailable' ||
    msg.includes('network') ||
    msg.includes('Failed to fetch') ||
    msg.includes('offline')
  ) {
    return 'Network connection unavailable. Please check your internet connection and try again.';
  }

  if (code === 'resource-exhausted' || msg.includes('quota')) {
    return 'Firebase storage or database quota exceeded. Please contact platform operations.';
  }

  if (code === 'not-found' || msg.includes('not found')) {
    return 'The requested document, revision, or media item was not found.';
  }

  if (code === 'cancelled' || msg.includes('cancel')) {
    return 'The operation was cancelled by the user.';
  }

  return msg || 'An unexpected error occurred while saving website content.';
}

// ── BLOG SPECIALIZED METHODS ──────────────────────────────────────────────────

/**
 * Retrieve a specific blog post by its slug.
 * - If allowDraft is false (default for public page visits), only returns if post.status === 'published'.
 * - If allowDraft is true (admin preview), returns draft or published, with draftContent merged if present.
 */
export async function getBlogPostBySlug(
  slug: string,
  orgId: string = DEFAULT_ORGANISATION_ID,
  allowDraft: boolean = false
): Promise<BlogPostItem | null> {
  const blogContent = await fetchCmsContent('blog', { orgId, preview: allowDraft });
  const post = (blogContent.posts || []).find((p) => p.slug === slug);
  if (!post) return null;

  // Non-published posts return 404 to public visitors
  if (!allowDraft && post.status !== 'published') {
    return null;
  }

  // If previewing and draft edits exist, apply draftContent overlay
  if (allowDraft && post.hasDraftChanges && post.draftContent) {
    return {
      ...post,
      ...post.draftContent,
      updatedAt: post.draftContent.updatedAt || post.updatedAt,
    };
  }

  return post;
}

/**
 * Add or update a blog post in the CMS.
 * Handles draft saving vs live publishing safely:
 * - If isPublish is true: promotes all draft edits to live fields, sets status = 'published', clears hasDraftChanges, triggers cache revalidation.
 * - If isPublish is false: saves changes into draftContent, sets hasDraftChanges = true, preserves live fields so public visitors don't see work-in-progress edits.
 */
export async function saveBlogPost(
  post: BlogPostItem,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID,
  isPublish: boolean = false
): Promise<BlogPostItem> {
  assertNoDisallowedCmsImages({
    coverImage: post.coverImage,
    authorAvatar: post.authorAvatar,
    draftCoverImage: post.draftContent?.coverImage,
    draftAuthorAvatar: post.draftContent?.authorAvatar,
  });
  const blogContent = await fetchCmsContent('blog', { orgId });
  const existingIdx = (blogContent.posts || []).findIndex(
    (p) => p.id === post.id || (p.slug && p.slug === post.slug)
  );

  const now = new Date().toISOString();

  let finalPost: BlogPostItem;

  if (isPublish) {
    // Merge any draft content into live published fields
    const draft = post.draftContent || {};
    finalPost = {
      ...post,
      title: draft.title !== undefined ? draft.title : post.title,
      subtitle: draft.subtitle !== undefined ? draft.subtitle : post.subtitle,
      excerpt: draft.excerpt !== undefined ? draft.excerpt : post.excerpt,
      content: draft.content !== undefined ? draft.content : post.content,
      coverImage: draft.coverImage !== undefined ? draft.coverImage : post.coverImage,
      coverImageAlt: draft.coverImageAlt !== undefined ? draft.coverImageAlt : post.coverImageAlt,
      category: draft.category !== undefined ? draft.category : post.category,
      authorName: draft.authorName !== undefined ? draft.authorName : post.authorName,
      authorRole: draft.authorRole !== undefined ? draft.authorRole : post.authorRole,
      authorAvatar: draft.authorAvatar !== undefined ? draft.authorAvatar : post.authorAvatar,
      tags: draft.tags !== undefined ? draft.tags : post.tags,
      seoTitle: draft.seoTitle !== undefined ? draft.seoTitle : post.seoTitle,
      seoDescription: draft.seoDescription !== undefined ? draft.seoDescription : post.seoDescription,
      status: 'published',
      publishDate:
        post.publishDate ||
        new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      hasDraftChanges: false,
      draftContent: undefined,
      updatedAt: now,
    };
  } else {
    // Save as draft: if previously published, keep live fields untouched and save into draftContent
    if (post.status === 'published') {
      finalPost = {
        ...post,
        hasDraftChanges: true,
        draftContent: {
          title: post.title,
          subtitle: post.subtitle,
          excerpt: post.excerpt,
          content: post.content,
          coverImage: post.coverImage,
          coverImageAlt: post.coverImageAlt,
          category: post.category,
          authorName: post.authorName,
          authorRole: post.authorRole,
          authorAvatar: post.authorAvatar,
          tags: post.tags,
          seoTitle: post.seoTitle,
          seoDescription: post.seoDescription,
          updatedAt: now,
        },
        updatedAt: now,
      };
    } else {
      // New or un-published draft: save directly
      finalPost = {
        ...post,
        status: 'draft',
        hasDraftChanges: false,
        updatedAt: now,
      };
    }
  }

  let updatedPosts: BlogPostItem[];
  if (existingIdx >= 0) {
    updatedPosts = [...(blogContent.posts || [])];
    updatedPosts[existingIdx] = finalPost;
  } else {
    updatedPosts = [finalPost, ...(blogContent.posts || [])];
  }

  await saveCmsContent('blog', { posts: updatedPosts }, userEmail, orgId);

  // Trigger cache revalidation if published
  if (isPublish) {
    await triggerRevalidation([`/egerton/blog`, `/egerton/blog/${finalPost.slug}`]);
  }

  return finalPost;
}

/**
 * Unpublish a blog post: immediately revokes public visibility, sets status = 'draft', triggers cache purge.
 */
export async function unpublishBlogPost(
  postId: string,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<BlogPostItem | null> {
  const blogContent = await fetchCmsContent('blog', { orgId });
  const existingIdx = (blogContent.posts || []).findIndex((p) => p.id === postId);
  if (existingIdx === -1) return null;

  const target = blogContent.posts[existingIdx];
  const unpublishedPost: BlogPostItem = {
    ...target,
    status: 'draft',
    updatedAt: new Date().toISOString(),
  };

  const updatedPosts = [...blogContent.posts];
  updatedPosts[existingIdx] = unpublishedPost;

  await saveCmsContent('blog', { posts: updatedPosts }, userEmail, orgId);
  await triggerRevalidation([`/egerton/blog`, `/egerton/blog/${target.slug}`]);

  return unpublishedPost;
}

/**
 * Delete a blog post by ID
 */
export async function deleteBlogPost(
  postId: string,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<void> {
  const blogContent = await fetchCmsContent('blog', { orgId });
  const target = (blogContent.posts || []).find((p) => p.id === postId);
  const filtered = (blogContent.posts || []).filter((p) => p.id !== postId);
  await saveCmsContent('blog', { posts: filtered }, userEmail, orgId);

  if (target?.slug) {
    await triggerRevalidation([`/egerton/blog`, `/egerton/blog/${target.slug}`]);
  }
}

// ── GALLERY SPECIALIZED METHODS ───────────────────────────────────────────────

/**
 * Add or update a gallery media item in the CMS
 */
export async function saveGalleryItem(
  item: GalleryMediaItem,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<GalleryMediaItem> {
  const galleryContent = await fetchCmsContent('gallery', { orgId });
  const existingIdx = galleryContent.items.findIndex((i) => i.id === item.id);

  let updatedItems: GalleryMediaItem[];
  if (existingIdx >= 0) {
    updatedItems = [...galleryContent.items];
    updatedItems[existingIdx] = item;
  } else {
    updatedItems = [item, ...galleryContent.items];
  }

  await saveCmsContent('gallery', { items: updatedItems }, userEmail, orgId);
  return item;
}

/**
 * Batch add or update multiple gallery media items
 */
export async function saveMultipleGalleryItems(
  items: GalleryMediaItem[],
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<GalleryMediaItem[]> {
  const galleryContent = await fetchCmsContent('gallery', { orgId });
  const currentItems = galleryContent.items || [];

  const itemMap = new Map<string, GalleryMediaItem>();
  for (const existing of currentItems) {
    itemMap.set(existing.id, existing);
  }
  for (const newItem of items) {
    itemMap.set(newItem.id, newItem);
  }

  const updatedItems = Array.from(itemMap.values());
  await saveCmsContent('gallery', { items: updatedItems }, userEmail, orgId);
  return items;
}

// ── BRANDING & SEO METHODS ────────────────────────────────────────────────────

export async function fetchBrandingSettings(
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonSettingsContent> {
  return fetchCmsContent('settings', { orgId });
}

export async function saveBrandingSettings(
  settings: Partial<EgertonSettingsContent>,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonSettingsContent> {
  return saveCmsContent('settings', settings, userEmail, orgId);
}
