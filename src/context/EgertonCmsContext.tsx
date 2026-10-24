'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { isSuperAdminEmail } from '@/lib/superAdmins';
import { CmsPageKey, EgertonCmsDocMap } from '@/lib/cms/types';
import {
  fetchCmsContent,
  saveCmsContent,
  saveCmsDraft,
  publishCmsDraft,
  discardCmsDraft,
  resetCmsContent,
  subscribeCmsContent,
  uploadCmsImage,
  DEFAULT_ORGANISATION_ID,
} from '@/lib/cms/egertonCmsService';
import { DEFAULT_CMS_CONTENT_MAP } from '@/lib/cms/defaultContent';

// ── MODAL TYPES ───────────────────────────────────────────────────────────────

export interface TextEditorModalState {
  type: 'text';
  pageKey: CmsPageKey;
  path: string;
  label: string;
  currentValue: string;
  isMultiline?: boolean;
}

export interface ImageEditorModalState {
  type: 'image';
  pageKey: CmsPageKey;
  path: string;
  label: string;
  currentUrl: string;
  folder?: string;
}

export interface LinkEditorModalState {
  type: 'link';
  pageKey: CmsPageKey;
  textPath: string;
  urlPath: string;
  visiblePath?: string;
  label: string;
  currentText: string;
  currentUrl: string;
  currentVisible?: boolean;
}

export interface SectionEditorModalState {
  type: 'section';
  pageKey: CmsPageKey;
  visiblePath: string;
  label: string;
  isVisible: boolean;
}

export type CmsModalState =
  | TextEditorModalState
  | ImageEditorModalState
  | LinkEditorModalState
  | SectionEditorModalState
  | null;

// ── CONTEXT TYPE ──────────────────────────────────────────────────────────────

interface EgertonCmsContextType {
  isSuperAdmin: boolean;
  isEditMode: boolean;
  toggleEditMode: () => void;
  isPreviewDraft: boolean;
  togglePreviewDraft: () => void;
  activeModal: CmsModalState;
  openTextEditor: (
    pageKey: CmsPageKey,
    path: string,
    label: string,
    currentValue: string,
    isMultiline?: boolean
  ) => void;
  openImageEditor: (
    pageKey: CmsPageKey,
    path: string,
    label: string,
    currentUrl: string,
    folder?: string
  ) => void;
  openLinkEditor: (
    pageKey: CmsPageKey,
    textPath: string,
    urlPath: string,
    label: string,
    currentText: string,
    currentUrl: string,
    visiblePath?: string,
    currentVisible?: boolean
  ) => void;
  openSectionEditor: (
    pageKey: CmsPageKey,
    visiblePath: string,
    label: string,
    isVisible: boolean
  ) => void;
  closeModal: () => void;
  saving: boolean;
  toastMsg: string | null;
  showToast: (msg: string) => void;
  saveFieldDirectly: (pageKey: CmsPageKey, path: string, value: any) => Promise<void>;
  saveFieldAsDraft: (pageKey: CmsPageKey, path: string, value: any) => Promise<void>;
  publishPageDraft: (pageKey: CmsPageKey) => Promise<void>;
  discardPageDraft: (pageKey: CmsPageKey) => Promise<void>;
  uploadImageFile: (file: File, folder?: string, onProgress?: (pct: number) => void) => Promise<string>;
}

const EgertonCmsContext = createContext<EgertonCmsContextType | null>(null);

/**
 * Helper to update a nested property in an object using a dot-path string
 */
function setByPath(obj: any, path: string, value: any): any {
  const cloned = JSON.parse(JSON.stringify(obj));
  const keys = path.split('.');
  let current = cloned;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (current[key] === undefined) {
      current[key] = isNaN(Number(keys[i + 1])) ? {} : [];
    }
    current = current[key];
  }

  const finalKey = keys[keys.length - 1];
  current[finalKey] = value;
  return cloned;
}

export function EgertonCmsProvider({ children }: { children: React.ReactNode }) {
  const { user, isPlatformAdmin } = useAuth();
  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [isPreviewDraft, setIsPreviewDraft] = useState<boolean>(false);
  const [activeModal, setActiveModal] = useState<CmsModalState>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Check if current user has super admin / platform admin privileges
  const isSuperAdmin = Boolean(
    isPlatformAdmin ||
    (user && (isSuperAdminEmail(user.email) || user.email?.endsWith('@cycleflow.com')))
  );

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((current) => (current === msg ? null : current));
    }, 4500);
  }, []);

  const toggleEditMode = useCallback(() => {
    if (!isSuperAdmin) return;
    setIsEditMode((prev) => !prev);
  }, [isSuperAdmin]);

  const togglePreviewDraft = useCallback(() => {
    setIsPreviewDraft((prev) => !prev);
  }, []);

  const openTextEditor = useCallback(
    (pageKey: CmsPageKey, path: string, label: string, currentValue: string, isMultiline?: boolean) => {
      setActiveModal({
        type: 'text',
        pageKey,
        path,
        label,
        currentValue: currentValue || '',
        isMultiline: Boolean(isMultiline),
      });
    },
    []
  );

  const openImageEditor = useCallback(
    (pageKey: CmsPageKey, path: string, label: string, currentUrl: string, folder: string = 'general') => {
      setActiveModal({
        type: 'image',
        pageKey,
        path,
        label,
        currentUrl: currentUrl || '',
        folder,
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
      visiblePath?: string,
      currentVisible: boolean = true
    ) => {
      setActiveModal({
        type: 'link',
        pageKey,
        textPath,
        urlPath,
        visiblePath,
        label,
        currentText: currentText || '',
        currentUrl: currentUrl || '',
        currentVisible,
      });
    },
    []
  );

  const openSectionEditor = useCallback(
    (pageKey: CmsPageKey, visiblePath: string, label: string, isVisible: boolean) => {
      setActiveModal({
        type: 'section',
        pageKey,
        visiblePath,
        label,
        isVisible,
      });
    },
    []
  );

  const closeModal = useCallback(() => {
    setActiveModal(null);
  }, []);

  const saveFieldDirectly = useCallback(
    async (pageKey: CmsPageKey, path: string, value: any) => {
      try {
        setSaving(true);
        const currentData = await fetchCmsContent(pageKey);
        const updatedData = setByPath(currentData, path, value);
        await saveCmsContent(pageKey, updatedData, user?.email || undefined);
        showToast('Saved and published live to website!');
        closeModal();
      } catch (err: any) {
        console.error('[CMS Save Error]:', err);
        showToast(`Error saving: ${err?.message || 'Check connection'}`);
      } finally {
        setSaving(false);
      }
    },
    [user, showToast, closeModal]
  );

  const saveFieldAsDraft = useCallback(
    async (pageKey: CmsPageKey, path: string, value: any) => {
      try {
        setSaving(true);
        const currentData = await fetchCmsContent(pageKey);
        const updatedData = setByPath(currentData, path, value);
        await saveCmsDraft(pageKey, updatedData, user?.email || undefined);
        showToast('Draft saved! Turn on "Draft Preview" in toolbar to review.');
        closeModal();
      } catch (err: any) {
        console.error('[CMS Draft Save Error]:', err);
        showToast(`Error saving draft: ${err?.message || 'Check connection'}`);
      } finally {
        setSaving(false);
      }
    },
    [user, showToast, closeModal]
  );

  const publishPageDraft = useCallback(
    async (pageKey: CmsPageKey) => {
      try {
        setSaving(true);
        await publishCmsDraft(pageKey, user?.email || undefined);
        showToast(`Published all draft updates for ${pageKey.toUpperCase()} live!`);
      } catch (err: any) {
        console.error('[CMS Publish Draft Error]:', err);
        showToast(`Publish error: ${err?.message}`);
      } finally {
        setSaving(false);
      }
    },
    [user, showToast]
  );

  const discardPageDraft = useCallback(
    async (pageKey: CmsPageKey) => {
      try {
        setSaving(true);
        await discardCmsDraft(pageKey, user?.email || undefined);
        showToast(`Discarded pending draft for ${pageKey.toUpperCase()}. Reverted to live content.`);
      } catch (err: any) {
        console.error('[CMS Discard Draft Error]:', err);
        showToast(`Discard error: ${err?.message}`);
      } finally {
        setSaving(false);
      }
    },
    [user, showToast]
  );

  const uploadImageFile = useCallback(
    async (file: File, folder: string = 'general', onProgress?: (pct: number) => void): Promise<string> => {
      const result = await uploadCmsImage(file, folder, onProgress);
      return result.downloadUrl;
    },
    []
  );

  return (
    <EgertonCmsContext.Provider
      value={{
        isSuperAdmin,
        isEditMode,
        toggleEditMode,
        isPreviewDraft,
        togglePreviewDraft,
        activeModal,
        openTextEditor,
        openImageEditor,
        openLinkEditor,
        openSectionEditor,
        closeModal,
        saving,
        toastMsg,
        showToast,
        saveFieldDirectly,
        saveFieldAsDraft,
        publishPageDraft,
        discardPageDraft,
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

/**
 * Hook to consume dynamic CMS content for a specific page with real-time Firestore sync and draft preview
 */
export function useEgertonPageCms<K extends CmsPageKey>(pageKey: K) {
  const ctx = useContext(EgertonCmsContext);
  const isPreviewDraft = ctx?.isPreviewDraft || false;
  const defaults = DEFAULT_CMS_CONTENT_MAP[pageKey];
  const [content, setContent] = useState<EgertonCmsDocMap[K]>(defaults);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    // 1. Initial fetch (with draft support if in preview mode)
    fetchCmsContent(pageKey, { previewDraft: isPreviewDraft })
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

    // 2. Real-time subscription to Firestore
    const unsubscribe = subscribeCmsContent(
      pageKey,
      (latest) => {
        if (isMounted) {
          setContent(latest);
        }
      },
      { previewDraft: isPreviewDraft }
    );

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [pageKey, isPreviewDraft]);

  return {
    content,
    loading,
    error,
  };
}
