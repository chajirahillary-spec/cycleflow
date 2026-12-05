'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { isSuperAdminEmail } from '@/lib/superAdmins';
import {
  ButtonStyleOverride,
  CmsPageKey,
  EgertonCmsDocMap,
  ElementStyleOverride,
  ImageDisplayMeta,
  SectionLayoutConfig,
} from '@/lib/cms/types';
import {
  fetchCmsContent,
  patchCmsFields,
  patchCmsDraftFields,
  publishCmsDraft,
  discardCmsDraft,
  restoreCmsRevision,
  subscribeCmsContent,
  uploadCmsImage,
  DEFAULT_ORGANISATION_ID,
} from '@/lib/cms/egertonCmsService';
import { DEFAULT_CMS_CONTENT_MAP } from '@/lib/cms/defaultContent';
import { normalizeCmsOrgId, setByPath } from '@/lib/cms/cmsUtils';

// ── MODAL TYPES ───────────────────────────────────────────────────────────────

export interface TextEditorModalState {
  type: 'text';
  pageKey: CmsPageKey;
  path: string;
  label: string;
  currentValue: string;
  isMultiline?: boolean;
  stylePath?: string;
  currentStyle?: ElementStyleOverride;
}

export interface ImageEditorModalState {
  type: 'image';
  pageKey: CmsPageKey;
  path: string;
  label: string;
  currentUrl: string;
  folder?: string;
  metaPath?: string;
  altPath?: string;
  captionPath?: string;
  currentMeta?: ImageDisplayMeta;
  allowRemove?: boolean;
}

export interface LinkEditorModalState {
  type: 'link';
  pageKey: CmsPageKey;
  textPath: string;
  urlPath: string;
  visiblePath?: string;
  stylePath?: string;
  label: string;
  currentText: string;
  currentUrl: string;
  currentVisible?: boolean;
  currentButtonStyle?: ButtonStyleOverride;
}

export interface SectionEditorModalState {
  type: 'section';
  pageKey: CmsPageKey;
  visiblePath: string;
  label: string;
  isVisible: boolean;
  sectionId?: string;
  configPath?: string;
  currentConfig?: SectionLayoutConfig;
  sectionOrder?: string[];
  defaultSectionOrder?: string[];
  supportsLayout?: boolean;
  supportsDisplayCount?: boolean;
  supportsDuplicate?: boolean;
}

export type CollectionKind =
  | 'heroSlides'
  | 'routesItems'
  | 'ethosPillars'
  | 'galleryItems'
  | 'pillars'
  | 'teamMembers'
  | 'safetyPoints'
  | 'rides'
  | 'events'
  | 'marqueeActivities'
  | 'weeklyCadence'
  | 'navLinks'
  | 'footerColumns'
  | 'bottomLinks'
  | 'socialLinks'
  | 'categories'
  | 'platformCards'
  | 'platformTiers'
  | 'platformFaqs';

export interface CollectionEditorModalState {
  type: 'collection';
  pageKey: CmsPageKey;
  path: string;
  label: string;
  kind: CollectionKind;
  items: any[];
  initialIndex?: number;
}

export interface BrandingEditorModalState {
  type: 'branding';
  pageKey: CmsPageKey;
}

export interface HistoryDrawerModalState {
  type: 'history';
  pageKey: CmsPageKey;
}

export type CmsModalState =
  | TextEditorModalState
  | ImageEditorModalState
  | LinkEditorModalState
  | SectionEditorModalState
  | CollectionEditorModalState
  | BrandingEditorModalState
  | HistoryDrawerModalState
  | null;

export interface OpenTextEditorOptions {
  isMultiline?: boolean;
  stylePath?: string;
  currentStyle?: ElementStyleOverride;
}

export interface OpenImageEditorOptions {
  folder?: string;
  metaPath?: string;
  altPath?: string;
  captionPath?: string;
  currentMeta?: ImageDisplayMeta;
  allowRemove?: boolean;
}

export interface OpenLinkEditorOptions {
  visiblePath?: string;
  currentVisible?: boolean;
  stylePath?: string;
  currentButtonStyle?: ButtonStyleOverride;
}

export interface OpenSectionEditorOptions {
  sectionId?: string;
  configPath?: string;
  currentConfig?: SectionLayoutConfig;
  sectionOrder?: string[];
  defaultSectionOrder?: string[];
  supportsLayout?: boolean;
  supportsDisplayCount?: boolean;
  supportsDuplicate?: boolean;
}

// ── CONTEXT TYPE ──────────────────────────────────────────────────────────────

interface EgertonCmsContextType {
  organisationId: string;
  isSuperAdmin: boolean;
  isPlatformSuperAdmin: boolean;
  isOrgOwner: boolean;
  canEdit: boolean;
  canPublish: boolean;
  isEditMode: boolean;
  toggleEditMode: () => void;
  setEditMode: (active: boolean) => void;
  isPreviewDraft: boolean;
  togglePreviewDraft: () => void;
  activePageKey: CmsPageKey;
  setActivePageKey: (key: CmsPageKey) => void;
  draftPageMap: Partial<Record<CmsPageKey, { hasDraft: boolean; updatedAt?: string; updatedBy?: string }>>;
  reportPageDraftStatus: (pageKey: CmsPageKey, hasDraft: boolean, meta?: { updatedAt?: string; updatedBy?: string }) => void;
  activeModal: CmsModalState;
  openTextEditor: (
    pageKey: CmsPageKey,
    path: string,
    label: string,
    currentValue: string,
    optionsOrMultiline?: boolean | OpenTextEditorOptions
  ) => void;
  openImageEditor: (
    pageKey: CmsPageKey,
    path: string,
    label: string,
    currentUrl: string,
    optionsOrFolder?: string | OpenImageEditorOptions
  ) => void;
  openLinkEditor: (
    pageKey: CmsPageKey,
    textPath: string,
    urlPath: string,
    label: string,
    currentText: string,
    currentUrl: string,
    visiblePathOrOptions?: string | OpenLinkEditorOptions,
    currentVisible?: boolean
  ) => void;
  openSectionEditor: (
    pageKey: CmsPageKey,
    visiblePath: string,
    label: string,
    isVisible: boolean,
    options?: OpenSectionEditorOptions
  ) => void;
  openCollectionEditor: (
    pageKey: CmsPageKey,
    path: string,
    label: string,
    kind: CollectionKind,
    items: any[],
    initialIndex?: number
  ) => void;
  openBrandingEditor: (pageKey?: CmsPageKey) => void;
  openHistoryDrawer: (pageKey?: CmsPageKey) => void;
  closeModal: () => void;
  saving: boolean;
  toastMsg: string | null;
  showToast: (msg: string) => void;
  saveFieldDirectly: (pageKey: CmsPageKey, path: string, value: any) => Promise<void>;
  saveFieldAsDraft: (pageKey: CmsPageKey, path: string, value: any) => Promise<void>;
  patchFieldsDirectly: (pageKey: CmsPageKey, patches: Record<string, unknown>, extraRevalidatePaths?: string[]) => Promise<void>;
  patchFieldsAsDraft: (pageKey: CmsPageKey, patches: Record<string, unknown>) => Promise<void>;
  publishPageDraft: (pageKey: CmsPageKey) => Promise<void>;
  discardPageDraft: (pageKey: CmsPageKey) => Promise<void>;
  restorePageRevision: (pageKey: CmsPageKey, revisionId: string) => Promise<void>;
  uploadImageFile: (file: File, folder?: string, onProgress?: (pct: number) => void) => Promise<string>;
}

const EgertonCmsContext = createContext<EgertonCmsContextType | null>(null);

export { setByPath };

export function EgertonCmsProvider({
  children,
  organisationId,
  defaultPageKey = 'home',
}: {
  children: React.ReactNode;
  organisationId?: string;
  defaultPageKey?: CmsPageKey;
}) {
  const { user, isPlatformAdmin, memberships } = useAuth();
  const { currentMembership, currentRole, hasPerm } = useTenant();
  const rawOrg = (organisationId || '').trim();
  const resolvedOrgId = rawOrg === 'platform' ? 'platform' : normalizeCmsOrgId(rawOrg || DEFAULT_ORGANISATION_ID);

  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [isPreviewDraft, setIsPreviewDraft] = useState<boolean>(false);
  const [activePageKey, setActivePageKey] = useState<CmsPageKey>(defaultPageKey);
  const [draftPageMap, setDraftPageMap] = useState<
    Partial<Record<CmsPageKey, { hasDraft: boolean; updatedAt?: string; updatedBy?: string }>>
  >({});
  const [activeModal, setActiveModal] = useState<CmsModalState>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const isPlatformSuperAdmin = Boolean(
    isPlatformAdmin ||
      (user && (isSuperAdminEmail(user.email) || user.email?.endsWith('@cycleflow.com')))
  );

  const isTenantOwnerOrManager = Boolean(
    user &&
      (currentRole === 'owner' ||
        (currentMembership &&
          currentMembership.status !== 'suspended' &&
          (['owner', 'manager', 'supervisor'].includes(currentMembership.role) ||
            (Array.isArray(currentMembership.roles) &&
              currentMembership.roles.some((r) => ['owner', 'manager', 'supervisor'].includes(r))))) ||
        memberships.some(
          (m) =>
            m.status === 'active' &&
            (['owner', 'manager', 'supervisor'].includes(m.role) ||
              (Array.isArray(m.roles) &&
                m.roles.some((r) => ['owner', 'manager', 'supervisor'].includes(r))))
        ))
  );

  const hasCmsStaffPerm = Boolean(user && hasPerm('MANAGE_CMS'));

  // Platform scope is strictly reserved for Platform Super Admins
  const canEdit =
    resolvedOrgId === 'platform'
      ? isPlatformSuperAdmin
      : Boolean(isPlatformSuperAdmin || isTenantOwnerOrManager || hasCmsStaffPerm);
  const canPublish =
    resolvedOrgId === 'platform'
      ? isPlatformSuperAdmin
      : Boolean(isPlatformSuperAdmin || isTenantOwnerOrManager || hasCmsStaffPerm);
  const isOrgOwner = isTenantOwnerOrManager;
  const isSuperAdmin = canEdit;

  useEffect(() => {
    if (!canEdit || typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('visualEdit') === 'true' || params.get('edit') === 'true') {
        setIsEditMode(true);
      }
      if (params.get('preview') === 'true') {
        setIsPreviewDraft(true);
      }
    } catch {
      // Ignore URL parsing errors
    }
  }, [canEdit]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((current) => (current === msg ? null : current));
    }, 4500);
  }, []);

  const toggleEditMode = useCallback(() => {
    if (!canEdit) return;
    setIsEditMode((prev) => !prev);
  }, [canEdit]);

  const setEditMode = useCallback(
    (active: boolean) => {
      if (!canEdit) return;
      setIsEditMode(active);
    },
    [canEdit]
  );

  const togglePreviewDraft = useCallback(() => {
    if (!canEdit) return;
    setIsPreviewDraft((prev) => !prev);
  }, [canEdit]);

  const reportPageDraftStatus = useCallback(
    (pageKey: CmsPageKey, hasDraft: boolean, meta?: { updatedAt?: string; updatedBy?: string }) => {
      setDraftPageMap((prev) => {
        const existing = prev[pageKey];
        if (existing && existing.hasDraft === hasDraft && existing.updatedAt === meta?.updatedAt) {
          return prev;
        }
        return {
          ...prev,
          [pageKey]: { hasDraft, updatedAt: meta?.updatedAt, updatedBy: meta?.updatedBy },
        };
      });
    },
    []
  );

  const openTextEditor = useCallback(
    (
      pageKey: CmsPageKey,
      path: string,
      label: string,
      currentValue: string,
      optionsOrMultiline?: boolean | OpenTextEditorOptions
    ) => {
      const opts: OpenTextEditorOptions =
        typeof optionsOrMultiline === 'boolean'
          ? { isMultiline: optionsOrMultiline }
          : optionsOrMultiline || {};
      setActiveModal({
        type: 'text',
        pageKey,
        path,
        label,
        currentValue: currentValue || '',
        isMultiline: Boolean(opts.isMultiline),
        stylePath: opts.stylePath || `styles.${path.replace(/\./g, '__')}`,
        currentStyle: opts.currentStyle,
      });
    },
    []
  );

  const openImageEditor = useCallback(
    (
      pageKey: CmsPageKey,
      path: string,
      label: string,
      currentUrl: string,
      optionsOrFolder: string | OpenImageEditorOptions = 'general'
    ) => {
      const opts: OpenImageEditorOptions =
        typeof optionsOrFolder === 'string'
          ? { folder: optionsOrFolder }
          : optionsOrFolder || {};
      setActiveModal({
        type: 'image',
        pageKey,
        path,
        label,
        currentUrl: currentUrl || '',
        folder: opts.folder || 'general',
        metaPath: opts.metaPath || `imageMeta.${path.replace(/\./g, '__')}`,
        altPath: opts.altPath,
        captionPath: opts.captionPath,
        currentMeta: opts.currentMeta,
        allowRemove: opts.allowRemove !== false,
      });
    },
    []
  );

  const openLinkEditor = useCallback(
    (
      pageKey: CmsPageKey,
      textPath: string,
      urlPath: string,
      label: string,
      currentText: string,
      currentUrl: string,
      visiblePathOrOptions?: string | OpenLinkEditorOptions,
      currentVisible: boolean = true
    ) => {
      const opts: OpenLinkEditorOptions =
        typeof visiblePathOrOptions === 'string' || visiblePathOrOptions === undefined
          ? { visiblePath: visiblePathOrOptions, currentVisible }
          : visiblePathOrOptions;

      setActiveModal({
        type: 'link',
        pageKey,
        textPath,
        urlPath,
        visiblePath: opts.visiblePath,
        stylePath: opts.stylePath || `buttonStyles.${textPath.replace(/\./g, '__')}`,
        label,
        currentText: currentText || '',
        currentUrl: currentUrl || '',
        currentVisible: opts.currentVisible !== false,
        currentButtonStyle: opts.currentButtonStyle,
      });
    },
    []
  );

  const openSectionEditor = useCallback(
    (
      pageKey: CmsPageKey,
      visiblePath: string,
      label: string,
      isVisible: boolean,
      options?: OpenSectionEditorOptions
    ) => {
      setActiveModal({
        type: 'section',
        pageKey,
        visiblePath,
        label,
        isVisible,
        sectionId: options?.sectionId,
        configPath:
          options?.configPath ||
          (options?.sectionId ? `sectionConfigs.${options.sectionId}` : undefined),
        currentConfig: options?.currentConfig,
        sectionOrder: options?.sectionOrder,
        defaultSectionOrder: options?.defaultSectionOrder,
        supportsLayout: options?.supportsLayout,
        supportsDisplayCount: options?.supportsDisplayCount,
        supportsDuplicate: options?.supportsDuplicate,
      });
    },
    []
  );

  const openCollectionEditor = useCallback(
    (
      pageKey: CmsPageKey,
      path: string,
      label: string,
      kind: CollectionKind,
      items: any[],
      initialIndex?: number
    ) => {
      setActiveModal({
        type: 'collection',
        pageKey,
        path,
        label,
        kind,
        items: Array.isArray(items) ? items : [],
        initialIndex,
      });
    },
    []
  );

  const openBrandingEditor = useCallback(
    (pageKey: CmsPageKey = 'settings') => {
      setActiveModal({ type: 'branding', pageKey });
    },
    []
  );

  const openHistoryDrawer = useCallback(
    (pageKey?: CmsPageKey) => {
      setActiveModal({ type: 'history', pageKey: pageKey || activePageKey });
    },
    [activePageKey]
  );

  const closeModal = useCallback(() => {
    setActiveModal(null);
  }, []);

  const patchFieldsDirectly = useCallback(
    async (
      pageKey: CmsPageKey,
      patches: Record<string, unknown>,
      extraRevalidatePaths?: string[]
    ) => {
      try {
        setSaving(true);
        const targetOrg = pageKey.startsWith('platform_') ? 'platform' : resolvedOrgId;
        await patchCmsFields(pageKey, patches, targetOrg, extraRevalidatePaths);
        showToast('Saved and published live to website!');
        closeModal();
      } catch (err: any) {
        console.error('[CMS Patch Save Error]:', err);
        showToast(`Error saving: ${err?.message || 'Check permissions & connection'}`);
      } finally {
        setSaving(false);
      }
    },
    [resolvedOrgId, showToast, closeModal]
  );

  const patchFieldsAsDraft = useCallback(
    async (pageKey: CmsPageKey, patches: Record<string, unknown>) => {
      try {
        setSaving(true);
        const targetOrg = pageKey.startsWith('platform_') ? 'platform' : resolvedOrgId;
        await patchCmsDraftFields(pageKey, patches, targetOrg);
        reportPageDraftStatus(pageKey, true, {
          updatedAt: new Date().toISOString(),
          updatedBy: user?.email || undefined,
        });
        showToast('Draft saved! Toggle "Preview: Draft" to review unpublished changes.');
        closeModal();
      } catch (err: any) {
        console.error('[CMS Draft Patch Error]:', err);
        showToast(`Error saving draft: ${err?.message || 'Check connection'}`);
      } finally {
        setSaving(false);
      }
    },
    [resolvedOrgId, showToast, closeModal, reportPageDraftStatus, user]
  );

  const saveFieldDirectly = useCallback(
    async (pageKey: CmsPageKey, path: string, value: any) => {
      await patchFieldsDirectly(pageKey, { [path]: value });
    },
    [patchFieldsDirectly]
  );

  const saveFieldAsDraft = useCallback(
    async (pageKey: CmsPageKey, path: string, value: any) => {
      await patchFieldsAsDraft(pageKey, { [path]: value });
    },
    [patchFieldsAsDraft]
  );

  const publishPageDraft = useCallback(
    async (pageKey: CmsPageKey) => {
      try {
        setSaving(true);
        const targetOrg = pageKey.startsWith('platform_') ? 'platform' : resolvedOrgId;
        await publishCmsDraft(pageKey, user?.email || undefined, targetOrg);
        reportPageDraftStatus(pageKey, false);
        showToast(`Published all draft updates for ${pageKey.toUpperCase()} live!`);
      } catch (err: any) {
        console.error('[CMS Publish Draft Error]:', err);
        showToast(`Publish error: ${err?.message}`);
      } finally {
        setSaving(false);
      }
    },
    [user, resolvedOrgId, showToast, reportPageDraftStatus]
  );

  const discardPageDraft = useCallback(
    async (pageKey: CmsPageKey) => {
      try {
        setSaving(true);
        const targetOrg = pageKey.startsWith('platform_') ? 'platform' : resolvedOrgId;
        await discardCmsDraft(pageKey, user?.email || undefined, targetOrg);
        reportPageDraftStatus(pageKey, false);
        showToast(`Discarded pending draft for ${pageKey.toUpperCase()}.`);
      } catch (err: any) {
        console.error('[CMS Discard Draft Error]:', err);
        showToast(`Discard error: ${err?.message}`);
      } finally {
        setSaving(false);
      }
    },
    [user, resolvedOrgId, showToast, reportPageDraftStatus]
  );

  const restorePageRevision = useCallback(
    async (pageKey: CmsPageKey, revisionId: string) => {
      try {
        setSaving(true);
        const targetOrg = pageKey.startsWith('platform_') ? 'platform' : resolvedOrgId;
        await restoreCmsRevision(revisionId, pageKey, user?.email || undefined, targetOrg);
        reportPageDraftStatus(pageKey, false);
        showToast(`Restored ${pageKey.toUpperCase()} to selected revision!`);
        closeModal();
      } catch (err: any) {
        console.error('[CMS Restore Revision Error]:', err);
        showToast(`Restore error: ${err?.message}`);
      } finally {
        setSaving(false);
      }
    },
    [user, resolvedOrgId, showToast, closeModal, reportPageDraftStatus]
  );

  const uploadImageFile = useCallback(
    async (file: File, folder: string = 'general', onProgress?: (pct: number) => void): Promise<string> => {
      const result = await uploadCmsImage(file, folder, onProgress, resolvedOrgId);
      return result.downloadUrl;
    },
    [resolvedOrgId]
  );

  return (
    <EgertonCmsContext.Provider
      value={{
        organisationId: resolvedOrgId,
        isSuperAdmin: canEdit,
        isPlatformSuperAdmin,
        isOrgOwner,
        canEdit,
        canPublish,
        isEditMode,
        toggleEditMode,
        setEditMode,
        isPreviewDraft,
        togglePreviewDraft,
        activePageKey,
        setActivePageKey,
        draftPageMap,
        reportPageDraftStatus,
        activeModal,
        openTextEditor,
        openImageEditor,
        openLinkEditor,
        openSectionEditor,
        openCollectionEditor,
        openBrandingEditor,
        openHistoryDrawer,
        closeModal,
        saving,
        toastMsg,
        showToast,
        saveFieldDirectly,
        saveFieldAsDraft,
        patchFieldsDirectly,
        patchFieldsAsDraft,
        publishPageDraft,
        discardPageDraft,
        restorePageRevision,
        uploadImageFile,
      }}
    >
      {children}
    </EgertonCmsContext.Provider>
  );
}

export function useEgertonCmsGlobal() {
  const ctx = useContext(EgertonCmsContext);
  if (!ctx) {
    throw new Error('useEgertonCmsGlobal must be used within an EgertonCmsProvider');
  }
  return ctx;
}

export function useOptionalEgertonCmsGlobal() {
  return useContext(EgertonCmsContext);
}

/**
 * Hook to consume dynamic CMS content for a specific page with real-time Firestore sync and draft preview.
 */
export function useEgertonPageCms<K extends CmsPageKey>(pageKey: K) {
  const ctx = useContext(EgertonCmsContext);
  const isPreviewDraft = Boolean(ctx?.canEdit && ctx?.isPreviewDraft);
  const orgId = pageKey.startsWith('platform_')
    ? 'platform'
    : ctx?.organisationId || DEFAULT_ORGANISATION_ID;
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const [content, setContent] = useState<EgertonCmsDocMap[K]>(defaults);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    fetchCmsContent(pageKey, { orgId, previewDraft: isPreviewDraft })
      .then((data) => {
        if (isMounted) {
          setContent(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          setError(err?.message || 'Failed to load CMS content');
          setLoading(false);
        }
      });

    const unsubscribe = subscribeCmsContent(
      pageKey,
      (latest) => {
        if (isMounted) {
          setContent(latest);
        }
      },
      {
        orgId,
        previewDraft: isPreviewDraft,
        onDraftStatusChange: ctx?.canEdit
          ? (hasDraft, meta) => ctx.reportPageDraftStatus(pageKey, hasDraft, meta)
          : undefined,
      }
    );

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [pageKey, isPreviewDraft, orgId, ctx?.canEdit]);

  return {
    content,
    loading,
    error,
  };
}
