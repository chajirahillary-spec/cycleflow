import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { BusinessRole } from '@/lib/types';
import { checkMemberPermission } from '@/lib/permissions';
import { isSuperAdminEmail } from '@/lib/superAdmins';
import { CmsPageKey, EgertonCmsDocMap, BlogPostItem, WithDraft } from './types';
import { DEFAULT_CMS_CONTENT_MAP } from './defaultContent';
import {
  applyFieldPatches,
  deepMergeCmsRecords,
  mergeDraftPatches,
  normalizeCmsOrgId,
  setByPath,
} from './cmsUtils';
import {
  collectDisallowedImageUrls,
  findDisallowedImageUrl,
  stripDisallowedImageUrls,
  stripListedImageUrls,
} from './imagePolicy';
import { invalidateFeaturedFleetCache } from './featuredFleetService';

export interface ServerCmsRevision {
  id: string;
  pageKey: CmsPageKey;
  orgId: string;
  editorBusinessId?: string;
  data: Record<string, any>;
  publishedAt: string;
  publishedBy: string;
  summary: string;
}

export interface ServerCmsAuditLog {
  id: string;
  orgId: string;
  editorBusinessId?: string;
  action: 'publish' | 'draft_save' | 'draft_discard' | 'delete_media' | 'restore_revision' | 'reset_defaults';
  pageKey: string;
  performedBy: string;
  timestamp: string;
  details?: Record<string, any>;
}

export interface CmsAuthResult {
  uid: string;
  email: string;
  orgId: string;
  matchedBusinessId: string;
  isPlatformAdmin: boolean;
  canEdit: boolean;
  canPublish: boolean;
}

const VALID_PAGE_KEYS = new Set<string>(Object.keys(DEFAULT_CMS_CONTENT_MAP));

export function isValidCmsPageKey(key: string): key is CmsPageKey {
  return VALID_PAGE_KEYS.has(key);
}

export function isPlatformMarketingKey(pageKey: CmsPageKey, orgId: string): boolean {
  return pageKey.startsWith('platform_') || orgId === 'platform';
}

function getCollectionPrefix(orgId: string): string {
  return orgId === 'platform' ? 'platformCms_orgs/platform' : `organisations/${orgId}`;
}

function getServerDocPaths(pageKey: CmsPageKey, orgId: string) {
  if (orgId === 'platform' || pageKey.startsWith('platform_')) {
    return {
      primaryPath: `platformCms/${pageKey}`,
      draftPath: `platformCms_drafts/${pageKey}`,
      revisionsCollection: 'platformCms_revisions',
      auditCollection: 'platformCms_audit_logs',
      businessPath: null as string | null,
      legacyPath: null as string | null,
    };
  }
  const cleanOrg = normalizeCmsOrgId(orgId);
  return {
    primaryPath: `organisations/${cleanOrg}/website/${pageKey}`,
    draftPath: `organisations/${cleanOrg}/website_drafts/${pageKey}`,
    revisionsCollection: `organisations/${cleanOrg}/website_revisions`,
    auditCollection: `organisations/${cleanOrg}/audit_logs`,
    businessPath: `businesses/${cleanOrg}/website/${pageKey}`,
    legacyPath: cleanOrg === 'egerton' ? `egertonCms/${pageKey}` : null,
  };
}

/**
 * Verifies bearer Firebase ID token and strictly enforces tenant/platform CMS permissions
 * without trusting client-asserted `editorBusinessId` overrides.
 */
export async function verifyCmsRequestAuth(
  req: NextRequest,
  rawOrgId: string,
  pageKey?: CmsPageKey
): Promise<{ auth?: CmsAuthResult; errorResponse?: NextResponse }> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      errorResponse: NextResponse.json({ error: 'Unauthorized: Missing bearer token' }, { status: 401 }),
    };
  }

  if (!adminAuth || !adminDb) {
    return {
      errorResponse: NextResponse.json({ error: 'Firebase Admin SDK not initialized' }, { status: 500 }),
    };
  }

  const token = authHeader.split('Bearer ')[1];
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (err: any) {
    return {
      errorResponse: NextResponse.json(
        { error: `Unauthorized: Invalid token (${err?.message || 'verify failed'})` },
        { status: 401 }
      ),
    };
  }

  const uid = decoded.uid;
  const email = decoded.email || '';
  const orgId = rawOrgId === 'platform' ? 'platform' : normalizeCmsOrgId(rawOrgId);

  const [userSnap, adminSnap] = await adminDb.getAll(
    adminDb.collection('users').doc(uid),
    adminDb.collection('admins').doc(uid)
  );

  const isPlatformAdmin =
    isSuperAdminEmail(email) ||
    decoded.isPlatformAdmin === true ||
    decoded.admin === true ||
    (adminSnap.exists && adminSnap.data()?.active !== false) ||
    (userSnap.exists && userSnap.data()?.isPlatformAdmin === true);

  if ((pageKey && isPlatformMarketingKey(pageKey, orgId)) || orgId === 'platform') {
    if (!isPlatformAdmin) {
      return {
        errorResponse: NextResponse.json(
          { error: 'Forbidden: Only Platform Super Admins may edit platform marketing pages.' },
          { status: 403 }
        ),
      };
    }
    return {
      auth: {
        uid,
        email,
        orgId: 'platform',
        matchedBusinessId: 'platform',
        isPlatformAdmin: true,
        canEdit: true,
        canPublish: true,
      },
    };
  }

  if (isPlatformAdmin) {
    return {
      auth: {
        uid,
        email,
        orgId,
        matchedBusinessId: orgId,
        isPlatformAdmin: true,
        canEdit: true,
        canPublish: true,
      },
    };
  }

  // Strictly match candidate business IDs associated with this orgId
  const candidateBizIds = new Set<string>([orgId]);
  if (orgId === 'egerton') {
    candidateBizIds.add('campus-cruisers');
    candidateBizIds.add('swift-pedals');
  }

  const headerBizId = (req.headers.get('x-business-id') || '').trim();
  if (headerBizId && !candidateBizIds.has(headerBizId)) {
    const bizSnap = await adminDb.collection('businesses').doc(headerBizId).get();
    const slug = bizSnap.exists ? normalizeCmsOrgId(bizSnap.data()?.slug) : '';
    if (slug && slug === orgId) {
      candidateBizIds.add(headerBizId);
    }
  }

  const memRefs = Array.from(candidateBizIds).map((bizId) => ({
    bizId,
    ref: adminDb!.collection('businessMembers').doc(`${uid}_${bizId}`),
  }));
  const memSnaps = memRefs.length > 0 ? await adminDb.getAll(...memRefs.map((m) => m.ref)) : [];

  for (let i = 0; i < memSnaps.length; i++) {
    const snap = memSnaps[i];
    if (!snap.exists) continue;
    const mData = snap.data() || {};
    if (mData.status && mData.status !== 'active') continue;

    const bizId = memRefs[i].bizId;
    const rawRole = String(mData.role || 'staff');
    const assignedRoles: string[] = Array.isArray(mData.roles) ? mData.roles : [rawRole];
    const isOwner = rawRole === 'owner' || assignedRoles.includes('owner');

    const bizSnap = await adminDb.collection('businesses').doc(bizId).get();
    if (!bizSnap.exists) continue;
    const bizData = bizSnap.data() || {};
    const rawStatus = String(bizData.status || '').toUpperCase();
    const isOrgApproved = rawStatus === 'APPROVED' || rawStatus === 'ACTIVE';
    const isCmsEntitled = Boolean(bizData.cmsApproved || bizData.settings?.modules?.websiteCms);
    if (!isOrgApproved || !isCmsEntitled) {
      return {
        errorResponse: NextResponse.json(
          { error: 'Forbidden: Website CMS module is disabled or organization is not approved.' },
          { status: 403 }
        ),
      };
    }

    const orgRoleOverrides = bizData.settings?.rolePermissions as Partial<Record<string, string[]>> | undefined;
    const subject = {
      role: (mData.role as BusinessRole) || 'staff',
      roles: Array.isArray(mData.roles) ? (mData.roles as BusinessRole[]) : undefined,
      customPermissions: Array.isArray(mData.customPermissions) ? mData.customPermissions : undefined,
      useCustomPermissions: Boolean(mData.useCustomPermissions),
    };

    const hasCmsPerm = checkMemberPermission(subject, 'MANAGE_CMS', orgRoleOverrides);
    const hasPublishPerm = checkMemberPermission(subject, 'PUBLISH_CMS', orgRoleOverrides);

    if (isOwner || hasCmsPerm || hasPublishPerm) {
      return {
        auth: {
          uid,
          email,
          orgId,
          matchedBusinessId: bizId,
          isPlatformAdmin: false,
          canEdit: true,
          canPublish: isOwner || hasPublishPerm,
        },
      };
    }
  }

  return {
    errorResponse: NextResponse.json(
      { error: `Forbidden: Missing CMS authorization for '${orgId}'.` },
      { status: 403 }
    ),
  };
}

/**
 * Fetches CMS content via Firebase Admin SDK (safe for SSR and API route handlers).
 */
export async function fetchServerCmsContent<K extends CmsPageKey>(
  pageKey: K,
  options?: { orgId?: string; previewDraft?: boolean; preview?: boolean }
): Promise<EgertonCmsDocMap[K]> {
  const rawOrg = options?.orgId;
  const orgId = isPlatformMarketingKey(pageKey, rawOrg || '')
    ? 'platform'
    : normalizeCmsOrgId(rawOrg);
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const isPreview = Boolean(options?.previewDraft || options?.preview);

  if (!adminDb) {
    return defaults;
  }

  const { primaryPath, draftPath, businessPath, legacyPath } = getServerDocPaths(pageKey, orgId);

  let liveRaw: Record<string, any> | null = null;
  const candidates = [primaryPath, businessPath, legacyPath].filter((p): p is string => Boolean(p));

  for (const path of candidates) {
    try {
      const snap = await adminDb.doc(path).get();
      if (snap.exists) {
        liveRaw = snap.data() || null;
        break;
      }
    } catch {
      // Try next fallback path
    }
  }

  let targetData: Record<string, any> = liveRaw ? { ...liveRaw } : {};

  if (isPreview) {
    let draftOverlay: Record<string, any> | null = null;
    try {
      const draftSnap = await adminDb.doc(draftPath).get();
      if (draftSnap.exists && draftSnap.data()?._draft) {
        draftOverlay = draftSnap.data()!._draft as Record<string, any>;
      }
    } catch {
      // Fallback to inline _draft if present
    }

    if (!draftOverlay && liveRaw && (liveRaw as WithDraft<any>)._hasDraft && (liveRaw as WithDraft<any>)._draft) {
      draftOverlay = (liveRaw as WithDraft<any>)._draft as Record<string, any>;
    }

    if (draftOverlay) {
      targetData = deepMergeCmsRecords(targetData, draftOverlay);
    }
  }

  return stripDisallowedImageUrls(
    deepMergeCmsRecords(defaults as Record<string, any>, targetData)
  ) as EgertonCmsDocMap[K];
}

export async function fetchServerBlogPostBySlug(
  slug: string,
  orgId = 'egerton',
  allowDraft = false
): Promise<BlogPostItem | null> {
  const blogContent = await fetchServerCmsContent('blog', {
    orgId,
    previewDraft: allowDraft,
  });
  const post = (blogContent.posts || []).find((p) => p.slug === slug);
  if (!post) return null;

  if (!allowDraft && post.status !== 'published') {
    return null;
  }

  if (allowDraft && post.hasDraftChanges && post.draftContent) {
    return {
      ...post,
      ...post.draftContent,
      updatedAt: post.draftContent.updatedAt || post.updatedAt,
    };
  }

  return post;
}

export function getAffectedRevalidationPaths(pageKey: CmsPageKey, orgId: string): string[] {
  if (isPlatformMarketingKey(pageKey, orgId)) {
    return [
      '/about',
      '/features',
      '/pricing',
      '/contact',
      '/blog',
      '/bike-rental-management-software',
      '/bike-fleet-management',
      '/bike-rental-booking-software',
    ];
  }
  const map: Record<string, string[]> = {
    home: ['/egerton'],
    about: ['/egerton/about'],
    rides: ['/egerton/rides'],
    events: ['/egerton/events'],
    gallery: ['/egerton/gallery', '/egerton'],
    blog: ['/egerton/blog'],
    navigation: ['/egerton', '/egerton/about', '/egerton/rides', '/egerton/events', '/egerton/gallery', '/egerton/blog'],
    footer: ['/egerton', '/egerton/about', '/egerton/rides', '/egerton/events', '/egerton/gallery', '/egerton/blog'],
    settings: ['/egerton', '/egerton/about', '/egerton/rides', '/egerton/events', '/egerton/gallery', '/egerton/blog'],
    notFound: ['/egerton'],
  };
  return map[pageKey] || ['/egerton'];
}

function triggerServerRevalidation(pageKey: CmsPageKey, orgId: string, extraPaths: string[] = []): void {
  const paths = Array.from(new Set([...getAffectedRevalidationPaths(pageKey, orgId), ...extraPaths]));
  for (const p of paths) {
    try {
      revalidatePath(p);
    } catch {
      // Safe fallback when invoked outside Next request lifecycle
    }
  }
  if (pageKey === 'home') {
    invalidateFeaturedFleetCache();
  }
}

async function sanitizeIncomingWithLegacy(
  payload: unknown,
  legacySnapshots: Array<Record<string, any> | null>
): Promise<any> {
  if (!findDisallowedImageUrl(payload)) return payload;
  const legacyUrls = new Set<string>();
  for (const snapData of legacySnapshots) {
    if (snapData) collectDisallowedImageUrls(snapData, legacyUrls);
  }
  const cleaned = stripListedImageUrls(payload, legacyUrls);
  const offending = findDisallowedImageUrl(cleaned);
  if (offending) {
    throw new Error(
      `Disallowed stock/AI image URL in "${offending}". Upload a photo to Firebase Storage or pick from Gallery.`
    );
  }
  return cleaned;
}

export async function getServerCmsEditorState<K extends CmsPageKey>(
  pageKey: K,
  rawOrgId: string
) {
  const orgId = isPlatformMarketingKey(pageKey, rawOrgId) ? 'platform' : normalizeCmsOrgId(rawOrgId);
  const { primaryPath, draftPath, revisionsCollection, auditCollection } = getServerDocPaths(pageKey, orgId);

  const [live, withDraft, primarySnap, draftSnap, revSnap, auditSnap] = await Promise.all([
    fetchServerCmsContent(pageKey, { orgId, previewDraft: false }),
    fetchServerCmsContent(pageKey, { orgId, previewDraft: true }),
    adminDb ? adminDb.doc(primaryPath).get() : Promise.resolve(null),
    adminDb ? adminDb.doc(draftPath).get() : Promise.resolve(null),
    adminDb
      ? adminDb
          .collection(revisionsCollection)
          .where('pageKey', '==', pageKey)
          .orderBy('publishedAt', 'desc')
          .limit(15)
          .get()
          .catch(() => null)
      : Promise.resolve(null),
    adminDb
      ? adminDb
          .collection(auditCollection)
          .orderBy('timestamp', 'desc')
          .limit(25)
          .get()
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const draftData = draftSnap && draftSnap.exists ? draftSnap.data() : null;
  const liveRaw = primarySnap && primarySnap.exists ? (primarySnap.data() as WithDraft<any>) : null;
  const hasDraft = Boolean(
    (draftData && draftData._hasDraft && draftData._draft && Object.keys(draftData._draft).length > 0) ||
      (liveRaw && liveRaw._hasDraft && liveRaw._draft)
  );

  return {
    orgId,
    pageKey,
    live,
    draftPreview: withDraft,
    hasDraft,
    draftPatch: draftData?._draft || liveRaw?._draft || null,
    draftUpdatedAt: draftData?._draftUpdatedAt || liveRaw?._draftUpdatedAt || null,
    draftUpdatedBy: draftData?._draftUpdatedBy || liveRaw?._draftUpdatedBy || null,
    revisions: revSnap ? revSnap.docs.map((d) => d.data() as ServerCmsRevision) : [],
    auditLogs: auditSnap ? auditSnap.docs.map((d) => d.data() as ServerCmsAuditLog) : [],
  };
}

export type CmsMutationAction =
  | 'publish_fields'
  | 'publish_full'
  | 'save_draft_fields'
  | 'save_draft_full'
  | 'publish_draft'
  | 'discard_draft'
  | 'restore_revision'
  | 'reset_defaults';

export async function mutateServerCmsContent<K extends CmsPageKey>(params: {
  pageKey: K;
  orgId: string;
  action: CmsMutationAction;
  actorEmail: string;
  matchedBusinessId: string;
  patches?: Record<string, unknown>;
  payload?: Partial<EgertonCmsDocMap[K]>;
  revisionId?: string;
  summary?: string;
  extraRevalidatePaths?: string[];
}) {
  if (!adminDb) throw new Error('Firebase Admin DB not initialized');

  const {
    pageKey,
    orgId: rawOrgId,
    action,
    actorEmail,
    matchedBusinessId,
    patches,
    payload,
    revisionId,
    summary,
    extraRevalidatePaths,
  } = params;

  const orgId = isPlatformMarketingKey(pageKey, rawOrgId) ? 'platform' : normalizeCmsOrgId(rawOrgId);
  const { primaryPath, draftPath, revisionsCollection, auditCollection, businessPath, legacyPath } =
    getServerDocPaths(pageKey, orgId);
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const now = new Date().toISOString();

  const primaryRef = adminDb.doc(primaryPath);
  const draftRef = adminDb.doc(draftPath);

  const txResult = await adminDb.runTransaction(async (tx) => {
    const primarySnap = await tx.get(primaryRef);
    const draftSnap = await tx.get(draftRef);
    const businessRef = businessPath ? adminDb!.doc(businessPath) : null;
    const legacyRef = legacyPath ? adminDb!.doc(legacyPath) : null;

    const existingPrimary = primarySnap.exists ? (primarySnap.data() as Record<string, any>) : null;
    const existingDraftDoc = draftSnap.exists ? (draftSnap.data() as Record<string, any>) : null;
    const existingInlineDraft =
      existingPrimary && (existingPrimary as WithDraft<any>)._hasDraft
        ? ((existingPrimary as WithDraft<any>)._draft as Record<string, any>)
        : null;
    const existingDraftPatch = (existingDraftDoc?._draft as Record<string, any>) || existingInlineDraft || {};

    let baseLive = stripDisallowedImageUrls(
      deepMergeCmsRecords(defaults as any, existingPrimary || {})
    ) as Record<string, any>;

    // Remove draft metadata from baseLive cleanly
    delete baseLive._draft;
    delete baseLive._hasDraft;
    delete baseLive._draftUpdatedAt;
    delete baseLive._draftUpdatedBy;

    let revSnapForRestore: Record<string, any> | null = null;
    if (action === 'restore_revision') {
      if (!revisionId) throw new Error('revisionId is required for restore_revision');
      const revRef = adminDb!.collection(revisionsCollection).doc(revisionId);
      const revSnap = await tx.get(revRef);
      if (!revSnap.exists) throw new Error(`Revision "${revisionId}" not found.`);
      revSnapForRestore = revSnap.data() as Record<string, any>;
    }

    // 1. DRAFT MUTATIONS (Accumulate cleanly in website_drafts/{pageKey})
    if (action === 'save_draft_fields' || action === 'save_draft_full') {
      let nextDraftPatch: Record<string, any>;

      if (action === 'save_draft_fields') {
        const cleanPatches = await sanitizeIncomingWithLegacy(patches || {}, [existingPrimary, existingDraftDoc]);
        const currentPreview = deepMergeCmsRecords(baseLive, existingDraftPatch);
        const updatedPreview = applyFieldPatches(currentPreview, cleanPatches);
        nextDraftPatch = mergeDraftPatches(existingDraftPatch, updatedPreview);
      } else {
        const cleanPayload = await sanitizeIncomingWithLegacy(payload || {}, [existingPrimary, existingDraftDoc]);
        nextDraftPatch = mergeDraftPatches(existingDraftPatch, cleanPayload as Record<string, any>);
      }

      delete nextDraftPatch._draft;
      delete nextDraftPatch._hasDraft;

      const draftWrite = {
        pageKey,
        orgId,
        _hasDraft: true,
        _draft: nextDraftPatch,
        _draftUpdatedAt: now,
        _draftUpdatedBy: actorEmail,
        editorBusinessId: matchedBusinessId,
      };

      tx.set(draftRef, draftWrite, { merge: true });
      tx.set(
        primaryRef,
        { _hasDraft: true, _draftUpdatedAt: now, _draftUpdatedBy: actorEmail },
        { merge: true }
      );

      const auditId = `audit_draft_${pageKey}_${Date.now()}`;
      const auditPayload: ServerCmsAuditLog = {
        id: auditId,
        orgId,
        editorBusinessId: matchedBusinessId,
        action: 'draft_save',
        pageKey,
        performedBy: actorEmail,
        timestamp: now,
        details: {
          keysModified: patches ? Object.keys(patches) : Object.keys(payload || {}),
        },
      };
      tx.set(adminDb!.collection(auditCollection).doc(auditId), auditPayload);

      const preview = stripDisallowedImageUrls(deepMergeCmsRecords(baseLive, nextDraftPatch));
      return {
        live: baseLive,
        preview,
        hasDraft: true,
        published: false,
      };
    }

    // 2. DISCARD DRAFT
    if (action === 'discard_draft') {
      tx.delete(draftRef);
      tx.set(
        primaryRef,
        { _hasDraft: false, _draft: null, _draftUpdatedAt: null, _draftUpdatedBy: null },
        { merge: true }
      );
      if (businessRef) {
        tx.set(businessRef, { _hasDraft: false, _draft: null }, { merge: true });
      }
      if (legacyRef) {
        tx.set(legacyRef, { _hasDraft: false, _draft: null }, { merge: true });
      }

      const auditId = `audit_discard_${pageKey}_${Date.now()}`;
      tx.set(adminDb!.collection(auditCollection).doc(auditId), {
        id: auditId,
        orgId,
        editorBusinessId: matchedBusinessId,
        action: 'draft_discard',
        pageKey,
        performedBy: actorEmail,
        timestamp: now,
      });

      return {
        live: baseLive,
        preview: baseLive,
        hasDraft: false,
        published: false,
      };
    }

    // 3. PUBLISH MUTATIONS (publish_fields | publish_full | publish_draft | restore_revision | reset_defaults)
    let nextLive: Record<string, any>;
    let auditAction: ServerCmsAuditLog['action'] = 'publish';
    let modifiedKeys: string[] = [];

    if (action === 'publish_fields') {
      const cleanPatches = await sanitizeIncomingWithLegacy(patches || {}, [existingPrimary, existingDraftDoc]);
      nextLive = applyFieldPatches(baseLive, cleanPatches);
      modifiedKeys = Object.keys(cleanPatches);
    } else if (action === 'publish_full') {
      const cleanPayload = await sanitizeIncomingWithLegacy(payload || {}, [existingPrimary, existingDraftDoc]);
      nextLive = deepMergeCmsRecords(baseLive, cleanPayload);
      modifiedKeys = Object.keys(cleanPayload || {});
    } else if (action === 'publish_draft') {
      nextLive = deepMergeCmsRecords(baseLive, existingDraftPatch);
      modifiedKeys = Object.keys(existingDraftPatch);
    } else if (action === 'restore_revision') {
      const revData = stripDisallowedImageUrls(revSnapForRestore?.data || {});
      nextLive = deepMergeCmsRecords(defaults as any, revData);
      auditAction = 'restore_revision';
      modifiedKeys = ['revision:' + revisionId];
    } else {
      // reset_defaults
      nextLive = JSON.parse(JSON.stringify(defaults));
      auditAction = 'reset_defaults';
      modifiedKeys = ['*'];
    }

    const cleanLive = stripDisallowedImageUrls(nextLive);
    const liveDocument = {
      ...cleanLive,
      _hasDraft: false,
      _draft: null,
      _draftUpdatedAt: null,
      _draftUpdatedBy: null,
      _publishedAt: now,
      updatedAt: now,
      updatedBy: actorEmail,
      editorBusinessId: matchedBusinessId,
    };

    tx.set(primaryRef, liveDocument);
    tx.delete(draftRef);
    if (businessRef) {
      tx.set(businessRef, liveDocument);
    }
    if (legacyRef) {
      tx.set(legacyRef, liveDocument);
    }

    const revId = `rev_${pageKey}_${Date.now()}`;
    const revisionPayload: ServerCmsRevision = {
      id: revId,
      pageKey,
      orgId,
      editorBusinessId: matchedBusinessId,
      data: cleanLive,
      publishedAt: now,
      publishedBy: actorEmail,
      summary:
        summary ||
        (auditAction === 'restore_revision'
          ? `Restored revision ${revisionId}`
          : auditAction === 'reset_defaults'
          ? `Reset ${pageKey} to defaults`
          : `Published updates to ${pageKey}`),
    };
    tx.set(adminDb!.collection(revisionsCollection).doc(revId), revisionPayload);

    const auditId = `audit_${auditAction}_${pageKey}_${Date.now()}`;
    const auditPayload: ServerCmsAuditLog = {
      id: auditId,
      orgId,
      editorBusinessId: matchedBusinessId,
      action: auditAction,
      pageKey,
      performedBy: actorEmail,
      timestamp: now,
      details: {
        keysModified: modifiedKeys,
        revisionId: revId,
      },
    };
    tx.set(adminDb!.collection(auditCollection).doc(auditId), auditPayload);

    return {
      live: liveDocument,
      preview: liveDocument,
      hasDraft: false,
      published: true,
      revisionId: revId,
    };
  });

  if (txResult.published) {
    triggerServerRevalidation(pageKey, orgId, extraRevalidatePaths);
  }

  return txResult;
}
