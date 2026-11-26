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
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { db, storage } from '@/lib/firebase/client';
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
import { validateImageFile, validateStorageImageFile } from '@/lib/storageUpload';

export function assertNoDisallowedCmsImages(payload: unknown): void {
  const offendingField = findDisallowedImageUrl(payload);
  if (offendingField) {
    throw new Error(
      `Disallowed stock/AI image URL in ${offendingField}. Upload a real photo to Firebase Storage or choose from Gallery.`
    );
  }
}

async function sanitizeLegacyCmsPayloadForSave<K extends CmsPageKey, T>(
  pageKey: K,
  orgId: string,
  payload: T
): Promise<T> {
  if (!findDisallowedImageUrl(payload)) return payload;

  const legacyUrls = new Set<string>();
  if (db) {
    const { primaryPath, businessPath, websitePagesPath, legacyPath } = getDocPaths(pageKey, orgId);
    const pathsToCheck = [primaryPath, businessPath, websitePagesPath];
    if (orgId === 'egerton') pathsToCheck.push(legacyPath);

    const snaps = await Promise.allSettled(pathsToCheck.map((p) => getDoc(doc(db!, p))));
    for (const res of snaps) {
      if (res.status === 'fulfilled' && res.value.exists()) {
        collectDisallowedImageUrls(res.value.data(), legacyUrls);
      }
    }
  }

  const sanitized = stripListedImageUrls(payload, legacyUrls);
  assertNoDisallowedCmsImages(sanitized);
  return sanitized;
}

export const DEFAULT_ORGANISATION_ID = 'egerton';
export const LEGACY_CMS_COLLECTION = 'egertonCms';

// In-memory runtime cache for fast page transitions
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
  action: 'publish' | 'draft_save' | 'draft_discard' | 'delete_media' | 'restore_revision';
  pageKey: string;
  performedBy: string;
  timestamp: string;
  details?: Record<string, any>;
}

/**
 * Resolves the active user's organization businessId (from cached auth memberships)
 * so Firestore security rules can verify organization ownership when editing the public website.
 */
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

/**
 * Returns document reference paths for the specified organisation and page.
 * NOTE: In Cloud Firestore, all document paths must have an EVEN number of segments:
 * (collection / document / subcollection / document).
 */
function getDocPaths(pageKey: string, orgId: string = DEFAULT_ORGANISATION_ID) {
  return {
    primaryPath: `organisations/${orgId}/website/${pageKey}`,
    businessPath: `businesses/${orgId}/website/${pageKey}`,
    websitePagesPath: `organisations/${orgId}/website_pages/${pageKey}`,
    legacyPath: `${LEGACY_CMS_COLLECTION}/${pageKey}`,
  };
}

/**
 * Deep merge utility to ensure nested objects and arrays retain defaults if missing in Firestore
 */
function mergeWithDefaults<T>(defaults: T, overrides: Partial<T> | undefined | null): T {
  if (!overrides) return { ...defaults };
  const merged: any = { ...defaults };

  for (const key of Object.keys(overrides as any)) {
    const overrideVal = (overrides as any)[key];
    const defaultVal = (defaults as any)[key];

    if (overrideVal !== undefined && overrideVal !== null) {
      if (Array.isArray(overrideVal)) {
        merged[key] = overrideVal.length > 0 ? overrideVal : defaultVal;
      } else if (typeof overrideVal === 'object' && typeof defaultVal === 'object' && !Array.isArray(defaultVal)) {
        merged[key] = { ...defaultVal, ...overrideVal };
      } else {
        merged[key] = overrideVal;
      }
    }
  }

  return merged as T;
}

export interface FetchCmsOptions {
  previewDraft?: boolean;
  preview?: boolean;
  orgId?: string;
  forceRefresh?: boolean;
}

/**
 * Fetch dynamic content for an Egerton page from Firestore
 * Multi-tenant safe: never falls back to legacy egertonCms unless orgId is 'egerton'.
 */
export async function fetchCmsContent<K extends CmsPageKey>(
  pageKey: K,
  options?: FetchCmsOptions
): Promise<EgertonCmsDocMap[K]> {
  const orgId = options?.orgId || DEFAULT_ORGANISATION_ID;
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const isPreview = Boolean(options?.previewDraft || options?.preview);
  const cacheKey = `${orgId}_${pageKey}_${isPreview ? 'draft' : 'live'}`;

  if (!options?.forceRefresh && runtimeCache[cacheKey]) {
    return runtimeCache[cacheKey] as EgertonCmsDocMap[K];
  }

  if (!db) {
    return defaults;
  }

  const { primaryPath, businessPath, websitePagesPath, legacyPath } = getDocPaths(pageKey, orgId);

  const parseSnap = (snap: any): EgertonCmsDocMap[K] | null => {
    if (!snap || !snap.exists()) return null;
    const rawData = snap.data() as WithDraft<EgertonCmsDocMap[K]>;

    let targetData: Partial<EgertonCmsDocMap[K]> = rawData;
    if (options?.previewDraft && rawData._hasDraft && rawData._draft) {
      targetData = { ...rawData, ...rawData._draft };
    }

    const merged = stripDisallowedImageUrls(mergeWithDefaults(defaults, targetData));
    runtimeCache[cacheKey] = merged;
    return merged;
  };

  // 1. Try reading from primary organisation path: organisations/{orgId}/website/{pageKey}
  try {
    const snap = await getDoc(doc(db, primaryPath));
    const parsed = parseSnap(snap);
    if (parsed) return parsed;
  } catch (err) {
    // Isolated catch so failure does not block fallbacks
  }

  // 2. Fallback to business path: businesses/{orgId}/website/{pageKey}
  try {
    const snap = await getDoc(doc(db, businessPath));
    const parsed = parseSnap(snap);
    if (parsed) return parsed;
  } catch (err) {
    // Continue to next fallback
  }

  // 3. Fallback to website_pages: organisations/{orgId}/website_pages/{pageKey}
  try {
    const snap = await getDoc(doc(db, websitePagesPath));
    const parsed = parseSnap(snap);
    if (parsed) return parsed;
  } catch (err) {
    // Continue to next fallback
  }

  // 4. Fallback to legacy collection ONLY if orgId is 'egerton' (prevents cross-tenant data leaks)
  if (orgId === 'egerton') {
    try {
      const snap = await getDoc(doc(db, legacyPath));
      const parsed = parseSnap(snap);
      if (parsed) return parsed;
    } catch (err) {
      console.warn(`[Organisation CMS] Read error for "${pageKey}" (org: ${orgId}):`, err);
    }
  }

  return defaults;
}

/**
 * Save / publish updated CMS content to Cloud Firestore
 * Creates an immutable revision record, audit log, and triggers on-demand revalidation.
 */
export async function saveCmsContent<K extends CmsPageKey>(
  pageKey: K,
  updatedData: Partial<EgertonCmsDocMap[K]>,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const cleanUpdatedData = await sanitizeLegacyCmsPayloadForSave(pageKey, orgId, updatedData);
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const current = stripDisallowedImageUrls((await fetchCmsContent(pageKey, { orgId })) || defaults);
  const now = new Date().toISOString();
  const editorBusinessId = resolveEditorBusinessId(orgId);

  const merged = mergeWithDefaults(current, {
    ...cleanUpdatedData,
    _hasDraft: false,
    _draft: null,
    _publishedAt: now,
    updatedAt: now,
    updatedBy: userEmail || 'Organization Owner',
    editorBusinessId,
  } as any);
  assertNoDisallowedCmsImages(merged);

  // Update in-memory caches immediately across target and alias org keys
  const cacheTargets = Array.from(new Set([orgId, DEFAULT_ORGANISATION_ID, editorBusinessId].filter(Boolean)));
  for (const targetOrg of cacheTargets) {
    runtimeCache[`${targetOrg}_${pageKey}_live`] = merged;
    runtimeCache[`${targetOrg}_${pageKey}_draft`] = merged;
  }

  if (db) {
    const writes: Promise<any>[] = [];
    for (const targetOrg of cacheTargets) {
      const { primaryPath, businessPath } = getDocPaths(pageKey, targetOrg);
      writes.push(
        setDoc(doc(db, primaryPath), merged, { merge: true }),
        setDoc(doc(db, businessPath), merged, { merge: true })
      );
    }

    // Mirror to legacy egertonCms path so public /egerton pages stay in sync
    const { legacyPath } = getDocPaths(pageKey, DEFAULT_ORGANISATION_ID);
    writes.push(setDoc(doc(db, legacyPath), merged, { merge: true }));

    // Record immutable revision snapshot
    const revId = `rev_${pageKey}_${Date.now()}`;
    const revPayload: CmsRevision = {
      id: revId,
      pageKey,
      orgId,
      editorBusinessId,
      data: merged,
      publishedAt: now,
      publishedBy: userEmail || 'Organization Owner',
      summary: `Published updates to ${pageKey} content`,
    };
    writes.push(
      setDoc(doc(db, `organisations/${orgId}/website_revisions/${revId}`), revPayload),
      setDoc(doc(db, `businesses/${orgId}/website_revisions/${revId}`), revPayload)
    );

    // Record audit trail entry
    const auditId = `audit_${pageKey}_${Date.now()}`;
    const auditPayload: CmsAuditLog = {
      id: auditId,
      orgId,
      editorBusinessId,
      action: 'publish',
      pageKey,
      performedBy: userEmail || 'Organization Owner',
      timestamp: now,
      details: {
        keysModified: Object.keys(cleanUpdatedData),
      },
    };
    writes.push(
      setDoc(doc(db, `organisations/${orgId}/audit_logs/${auditId}`), auditPayload),
      setDoc(doc(db, `businesses/${orgId}/audit_logs/${auditId}`), auditPayload)
    );

    const results = await Promise.allSettled(writes);
    const hasSuccess = results.some((r) => r.status === 'fulfilled');
    if (!hasSuccess) {
      const firstError = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
      throw firstError?.reason || new Error('Failed to persist CMS content to Firestore.');
    }
  }

  // Trigger non-blocking on-demand Next.js path revalidation
  triggerRevalidation(pageKey, orgId).catch((revalErr) => {
    console.warn(`[CMS Revalidation] Non-critical cache refresh error for ${pageKey}:`, revalErr);
  });

  return merged;
}

/**
 * Save draft CMS changes without immediately affecting the public published website
 */
export async function saveCmsDraft<K extends CmsPageKey>(
  pageKey: K,
  draftData: Partial<EgertonCmsDocMap[K]>,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const cleanDraftData = await sanitizeLegacyCmsPayloadForSave(pageKey, orgId, draftData);
  const current = stripDisallowedImageUrls(await fetchCmsContent(pageKey, { orgId }));
  const now = new Date().toISOString();
  const editorBusinessId = resolveEditorBusinessId(orgId);

  const draftPayload = {
    _hasDraft: true,
    _draft: cleanDraftData,
    _draftUpdatedAt: now,
    _draftUpdatedBy: userEmail || 'Organization Owner',
    editorBusinessId,
  };

  const previewMerged = mergeWithDefaults(current, cleanDraftData);
  assertNoDisallowedCmsImages(previewMerged);

  const cacheTargets = Array.from(new Set([orgId, DEFAULT_ORGANISATION_ID, editorBusinessId].filter(Boolean)));
  for (const targetOrg of cacheTargets) {
    runtimeCache[`${targetOrg}_${pageKey}_draft`] = previewMerged;
  }

  if (db) {
    const writes: Promise<any>[] = [];
    for (const targetOrg of cacheTargets) {
      const { primaryPath, businessPath } = getDocPaths(pageKey, targetOrg);
      writes.push(
        setDoc(doc(db, primaryPath), draftPayload, { merge: true }),
        setDoc(doc(db, businessPath), draftPayload, { merge: true })
      );
    }

    const { legacyPath } = getDocPaths(pageKey, DEFAULT_ORGANISATION_ID);
    writes.push(setDoc(doc(db, legacyPath), draftPayload, { merge: true }));

    // Record audit log for draft save
    const auditId = `audit_draft_${pageKey}_${Date.now()}`;
    const auditPayload: CmsAuditLog = {
      id: auditId,
      orgId,
      editorBusinessId,
      action: 'draft_save',
      pageKey,
      performedBy: userEmail || 'Organization Owner',
      timestamp: now,
      details: {
        keysModified: Object.keys(cleanDraftData),
      },
    };
    writes.push(
      setDoc(doc(db, `organisations/${orgId}/audit_logs/${auditId}`), auditPayload)
    );

    const results = await Promise.allSettled(writes);
    const hasSuccess = results.some((r) => r.status === 'fulfilled');
    if (!hasSuccess) {
      const firstError = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
      throw firstError?.reason || new Error('Failed to persist CMS draft to Firestore.');
    }
  }

  return previewMerged;
}

/**
 * Publish all pending draft changes live to the website
 */
export async function publishCmsDraft<K extends CmsPageKey>(
  pageKey: K,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const currentWithDraft = await fetchCmsContent(pageKey, {
    orgId,
    previewDraft: true,
    forceRefresh: true,
  });
  return saveCmsContent(pageKey, currentWithDraft, userEmail, orgId);
}

/**
 * Discard pending draft changes and revert to published content
 */
export async function discardCmsDraft<K extends CmsPageKey>(
  pageKey: K,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const published = await fetchCmsContent(pageKey, { orgId, previewDraft: false, forceRefresh: true });
  const editorBusinessId = resolveEditorBusinessId(orgId);

  const clearDraftPayload = {
    _hasDraft: false,
    _draft: null,
    editorBusinessId,
  };

  const cacheTargets = Array.from(new Set([orgId, DEFAULT_ORGANISATION_ID, editorBusinessId].filter(Boolean)));
  for (const targetOrg of cacheTargets) {
    runtimeCache[`${targetOrg}_${pageKey}_draft`] = published;
  }

  if (db) {
    const writes: Promise<any>[] = [];
    for (const targetOrg of cacheTargets) {
      const { primaryPath, businessPath } = getDocPaths(pageKey, targetOrg);
      writes.push(
        setDoc(doc(db, primaryPath), clearDraftPayload, { merge: true }),
        setDoc(doc(db, businessPath), clearDraftPayload, { merge: true })
      );
    }

    const { legacyPath } = getDocPaths(pageKey, DEFAULT_ORGANISATION_ID);
    writes.push(setDoc(doc(db, legacyPath), clearDraftPayload, { merge: true }));

    const auditId = `audit_discard_${pageKey}_${Date.now()}`;
    const auditPayload: CmsAuditLog = {
      id: auditId,
      orgId,
      editorBusinessId,
      action: 'draft_discard',
      pageKey,
      performedBy: userEmail || 'Organization Owner',
      timestamp: new Date().toISOString(),
    };
    writes.push(setDoc(doc(db, `organisations/${orgId}/audit_logs/${auditId}`), auditPayload));

    await Promise.allSettled(writes);
  }

  return published;
}

/**
 * Reset a page or section's content back to curated defaults
 */
export async function resetCmsContent<K extends CmsPageKey>(
  pageKey: K,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<EgertonCmsDocMap[K]> {
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const now = new Date().toISOString();
  const editorBusinessId = resolveEditorBusinessId(orgId);
  const resetData = {
    ...defaults,
    _hasDraft: false,
    _draft: null,
    updatedAt: now,
    updatedBy: userEmail || 'Organization Owner (Reset to Defaults)',
    editorBusinessId,
  };

  const cacheTargets = Array.from(new Set([orgId, DEFAULT_ORGANISATION_ID, editorBusinessId].filter(Boolean)));
  for (const targetOrg of cacheTargets) {
    runtimeCache[`${targetOrg}_${pageKey}_live`] = resetData;
    runtimeCache[`${targetOrg}_${pageKey}_draft`] = resetData;
  }

  if (db) {
    const writes: Promise<any>[] = [];
    for (const targetOrg of cacheTargets) {
      const { primaryPath, businessPath } = getDocPaths(pageKey, targetOrg);
      writes.push(
        setDoc(doc(db, primaryPath), resetData),
        setDoc(doc(db, businessPath), resetData)
      );
    }
    const { legacyPath } = getDocPaths(pageKey, DEFAULT_ORGANISATION_ID);
    writes.push(setDoc(doc(db, legacyPath), resetData));

    const results = await Promise.allSettled(writes);
    const hasSuccess = results.some((r) => r.status === 'fulfilled');
    if (!hasSuccess) {
      const firstError = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
      throw firstError?.reason || new Error('Failed to reset CMS content in Firestore.');
    }
  }

  triggerRevalidation(pageKey, orgId).catch(() => {});

  return resetData;
}

/**
 * Real-time listener for live website updates with automatic unsubscription
 */
export function subscribeCmsContent<K extends CmsPageKey>(
  pageKey: K,
  onUpdate: (data: EgertonCmsDocMap[K]) => void,
  options?: FetchCmsOptions
): () => void {
  const orgId = options?.orgId || DEFAULT_ORGANISATION_ID;
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];

  if (!db) {
    onUpdate(defaults);
    return () => {};
  }

  const { primaryPath, legacyPath } = getDocPaths(pageKey, orgId);

  try {
    const docRef = doc(db, primaryPath);
    let legacyUnsubscribe: (() => void) | null = null;

    const unsubscribe = onSnapshot(
      docRef,
      (snap) => {
        if (snap.exists()) {
          const rawData = snap.data() as WithDraft<EgertonCmsDocMap[K]>;
          let targetData: Partial<EgertonCmsDocMap[K]> = rawData;
          if (options?.previewDraft && rawData._hasDraft && rawData._draft) {
            targetData = { ...rawData, ...rawData._draft };
          }
          const merged = stripDisallowedImageUrls(mergeWithDefaults(defaults, targetData));
          const cacheKey = `${orgId}_${pageKey}_${options?.previewDraft ? 'draft' : 'live'}`;
          runtimeCache[cacheKey] = merged;
          onUpdate(merged);
        } else {
          // Fall back to legacy path ONLY if orgId is 'egerton'
          if (orgId === 'egerton' && !legacyUnsubscribe) {
            try {
              legacyUnsubscribe = onSnapshot(
                doc(db, legacyPath),
                (legacySnap) => {
                  if (legacySnap.exists()) {
                    const rawData = legacySnap.data() as WithDraft<EgertonCmsDocMap[K]>;
                    let targetData: Partial<EgertonCmsDocMap[K]> = rawData;
                    if (options?.previewDraft && rawData._hasDraft && rawData._draft) {
                      targetData = { ...rawData, ...rawData._draft };
                    }
                    const merged = stripDisallowedImageUrls(mergeWithDefaults(defaults, targetData));
                    const cacheKey = `${orgId}_${pageKey}_${options?.previewDraft ? 'draft' : 'live'}`;
                    runtimeCache[cacheKey] = merged;
                    onUpdate(merged);
                  } else {
                    onUpdate(defaults);
                  }
                },
                () => onUpdate(defaults)
              );
            } catch {
              onUpdate(defaults);
            }
          } else {
            onUpdate(defaults);
          }
        }
      },
      (err) => {
        console.warn(`[Organisation CMS] Subscription error for "${pageKey}":`, err);
        fetchCmsContent(pageKey, options).then(onUpdate).catch(() => onUpdate(defaults));
      }
    );

    return () => {
      unsubscribe();
      if (legacyUnsubscribe) legacyUnsubscribe();
    };
  } catch (err) {
    console.warn(`[Organisation CMS] Subscription init failed for "${pageKey}":`, err);
    fetchCmsContent(pageKey, options).then(onUpdate).catch(() => onUpdate(defaults));
    return () => {};
  }
}

/**
 * Upload an image asset to Firebase Storage under `organisations/{orgId}/website/{folder}/...`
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

  if (!storage) {
    throw new Error('Firebase Storage is not initialized.');
  }

  const cleanName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_');
  const timestamp = Date.now();
  const safeOrgId = (orgId || DEFAULT_ORGANISATION_ID).trim() || DEFAULT_ORGANISATION_ID;
  const storagePath = `organisations/${safeOrgId}/website/${folder}/${timestamp}_${cleanName}`;
  const storageRef = ref(storage, storagePath);

  const uploadTask = uploadBytesResumable(storageRef, file, {
    contentType: validation.contentType,
    customMetadata: {
      originalName: file.name,
      uploadedAt: new Date().toISOString(),
      section: folder,
      organisationId: orgId,
    },
  });

  return new Promise((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0) {
          const percent = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          if (onProgress) {
            onProgress(percent);
          }
        }
      },
      (error) => {
        console.error('[Organisation CMS Storage Upload Error]:', error);
        reject(error);
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(storageRef);
          resolve({
            downloadUrl,
            storagePath,
            fileName: file.name,
          });
        } catch (urlErr) {
          reject(urlErr);
        }
      }
    );
  });
}

// ── REVISIONS & AUDIT LOG METHODS ─────────────────────────────────────────────

/**
 * Fetch immutable historical revisions for a specific page
 */
export async function fetchCmsRevisions(
  pageKey: CmsPageKey,
  orgId: string = DEFAULT_ORGANISATION_ID,
  limitCount: number = 10
): Promise<CmsRevision[]> {
  if (!db) return [];
  try {
    const revsColl = collection(db, `organisations/${orgId}/website_revisions`);
    const q = query(
      revsColl,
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

/**
 * Rollback to a prior content revision
 */
export async function restoreCmsRevision(
  revisionId: string,
  pageKey: CmsPageKey,
  userEmail?: string,
  orgId: string = DEFAULT_ORGANISATION_ID
): Promise<any> {
  if (!db) throw new Error('Database connection is not available.');
  const revRef = doc(db, `organisations/${orgId}/website_revisions/${revisionId}`);
  const snap = await getDoc(revRef);

  if (!snap.exists()) {
    throw new Error(`Revision "${revisionId}" was not found.`);
  }

  const revision = snap.data() as CmsRevision;
  const auditNote = userEmail
    ? `${userEmail} (Restored from revision ${revisionId.slice(-6)})`
    : `Restored from revision ${revisionId.slice(-6)}`;

  const saved = await saveCmsContent(
    pageKey,
    stripDisallowedImageUrls(revision.data),
    auditNote,
    orgId
  );

  // Record restoration audit log
  const auditId = `audit_restore_${pageKey}_${Date.now()}`;
  const auditPayload: CmsAuditLog = {
    id: auditId,
    orgId,
    action: 'restore_revision',
    pageKey,
    performedBy: userEmail || 'Super Admin',
    timestamp: new Date().toISOString(),
    details: {
      restoredRevisionId: revisionId,
      originalRevisionDate: revision.publishedAt,
    },
  };
  try {
    await setDoc(doc(db, `organisations/${orgId}/audit_logs/${auditId}`), auditPayload);
  } catch {
    // Non-fatal
  }

  return saved;
}

/**
 * Fetch recent audit logs for an organization
 */
export async function fetchCmsAuditLogs(
  orgId: string = DEFAULT_ORGANISATION_ID,
  limitCount: number = 20
): Promise<CmsAuditLog[]> {
  if (!db) return [];
  try {
    const logsColl = collection(db, `organisations/${orgId}/audit_logs`);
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

  // Record audit log for deletion
  if (db) {
    const auditId = `audit_del_gallery_${Date.now()}`;
    const auditPayload: CmsAuditLog = {
      id: auditId,
      orgId,
      action: 'delete_media',
      pageKey: 'gallery',
      performedBy: userEmail || 'Super Admin',
      timestamp: new Date().toISOString(),
      details: {
        itemId,
        title: targetItem.title,
        imageUrl: targetItem.imageUrl,
      },
    };
    try {
      await setDoc(doc(db, `organisations/${orgId}/audit_logs/${auditId}`), auditPayload);
    } catch {
      // Non-fatal
    }
  }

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
    about: ['/about', '/egerton/about'],
    rides: ['/rides', '/egerton/rides'],
    events: ['/activities-events', '/egerton/events'],
    gallery: ['/gallery', '/egerton/gallery'],
    blog: ['/blog', '/egerton/blog'],
    navigation: ['/', '/egerton', '/about', '/egerton/about', '/rides', '/egerton/rides', '/activities-events', '/egerton/events', '/gallery', '/egerton/gallery', '/blog', '/egerton/blog'],
    footer: ['/', '/egerton', '/about', '/egerton/about', '/rides', '/egerton/rides', '/activities-events', '/egerton/events', '/gallery', '/egerton/gallery', '/blog', '/egerton/blog'],
    settings: ['/', '/egerton', '/about', '/egerton/about', '/rides', '/egerton/rides', '/activities-events', '/egerton/events', '/gallery', '/egerton/gallery', '/blog', '/egerton/blog'],
  };

  const paths = Array.isArray(target) ? target : (pathMap[target] || ['/']);
  try {
    if (typeof window !== 'undefined') {
      await fetch('/api/revalidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths }),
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
