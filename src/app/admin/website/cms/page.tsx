'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import {
  fetchCmsContent,
  saveCmsContent,
  saveCmsDraft,
  publishCmsDraft,
  resetCmsContent,
  uploadCmsImage,
  deleteGalleryItem,
  deleteBlogPost,
  saveBlogPost,
  unpublishBlogPost,
  checkMediaUsage,
  fetchCmsRevisions,
  restoreCmsRevision,
  fetchCmsAuditLogs,
  formatCmsError,
  CmsRevision,
  CmsAuditLog,
  MediaUsageResult,
} from '@/lib/cms/egertonCmsService';
import { optimizeImageForWeb } from '@/lib/imageOptimization';
import {
  CmsPageKey,
  EgertonHomePageContent,
  EgertonAboutPageContent,
  EgertonRidesPageContent,
  EgertonEventsPageContent,
  EgertonNavContent,
  EgertonFooterContent,
  EgertonGalleryPageContent,
  EgertonBlogPageContent,
  EgertonSettingsContent,
  GalleryMediaItem,
  BlogPostItem,
  BikeFleetItem,
} from '@/lib/cms/types';
import { DEFAULT_CMS_CONTENT_MAP } from '@/lib/cms/defaultContent';
import BulkGalleryUploader from '@/components/cms/gallery/BulkGalleryUploader';
import GoogleDocsBlogEditor from '@/components/cms/blog/GoogleDocsBlogEditor';
import FeaturedFleetCmsManager from '@/components/cms/fleet/FeaturedFleetCmsManager';
import RidesPageCmsEditor from '@/components/cms/pages/RidesPageCmsEditor';
import EventsPageCmsEditor from '@/components/cms/pages/EventsPageCmsEditor';
import HomeSupplementaryCmsEditor from '@/components/cms/pages/HomeSupplementaryCmsEditor';
import AboutSupplementaryCmsEditor from '@/components/cms/pages/AboutSupplementaryCmsEditor';
import GalleryPickerModal, { GALLERY_PLACEMENT_LABELS } from '@/components/cms/gallery/GalleryPickerModal';
import { isDisallowedImageHost, isHeroEligibleMedia } from '@/lib/cms/imagePolicy';
import { GalleryPlacement, HeroContrastMode } from '@/lib/cms/types';
import {
  NavigationLinksCmsSection,
  FooterColumnsCmsSection,
} from '@/components/cms/pages/NavigationAndFooterLinksEditor';
import {
  Sliders,
  Save,
  RotateCcw,
  ExternalLink,
  Eye,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Upload,
  Plus,
  Trash2,
  Image as ImageIcon,
  Compass,
  Calendar,
  Layers,
  Camera,
  FileText,
  BookOpen,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Globe,
  Search,
  Share2,
  Palette,
  Copy,
  Check,
  Edit3,
  X,
  History,
  ShieldAlert,
} from 'lucide-react';

export type AdminCmsTab =
  | 'overview'
  | 'pages'
  | 'branding'
  | 'navigation'
  | 'gallery'
  | 'blog'
  | 'footer'
  | 'seo'
  | 'drafts'
  | 'media'
  | 'revisions';

export type PagesSubTab = 'home' | 'about' | 'rides' | 'events';

function EgertonCmsAdminDashboardContent() {
  const { user } = useAuth();
  const { currentBusiness, currentRole } = useTenant();
  const rawOrgId = currentBusiness?.slug || currentBusiness?.id || 'egerton';
  const activeOrgId = rawOrgId === 'campus-cruisers' ? 'egerton' : rawOrgId;
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [activeTab, setActiveTab] = useState<AdminCmsTab>('overview');
  const [pagesSubTab, setPagesSubTab] = useState<PagesSubTab>('home');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Form states for each page
  const [homeData, setHomeData] = useState<EgertonHomePageContent>(DEFAULT_CMS_CONTENT_MAP.home);
  const [aboutData, setAboutData] = useState<EgertonAboutPageContent>(DEFAULT_CMS_CONTENT_MAP.about);
  const [ridesData, setRidesData] = useState<EgertonRidesPageContent>(DEFAULT_CMS_CONTENT_MAP.rides);
  const [eventsData, setEventsData] = useState<EgertonEventsPageContent>(DEFAULT_CMS_CONTENT_MAP.events);
  const [navData, setNavData] = useState<EgertonNavContent>(DEFAULT_CMS_CONTENT_MAP.navigation);
  const [footerData, setFooterData] = useState<EgertonFooterContent>(DEFAULT_CMS_CONTENT_MAP.footer);
  const [galleryData, setGalleryData] = useState<EgertonGalleryPageContent>(DEFAULT_CMS_CONTENT_MAP.gallery);
  const [blogData, setBlogData] = useState<EgertonBlogPageContent>(DEFAULT_CMS_CONTENT_MAP.blog);
  const [settingsData, setSettingsData] = useState<EgertonSettingsContent>(DEFAULT_CMS_CONTENT_MAP.settings);

  // Gallery bulk upload and item filters
  const [showBulkUploader, setShowBulkUploader] = useState(false);
  const [galleryCategoryFilter, setGalleryCategoryFilter] = useState('All');
  const [gallerySearchQuery, setGallerySearchQuery] = useState('');

  // Google Docs Blog Editor Modal state
  const [showBlogEditor, setShowBlogEditor] = useState(false);
  const [editingBlogPost, setEditingBlogPost] = useState<BlogPostItem | null>(null);
  const [blogStatusFilter, setBlogStatusFilter] = useState<'all' | 'published' | 'draft' | 'scheduled'>('all');
  const [blogCategoryFilter, setBlogCategoryFilter] = useState<string>('all');
  const [blogSearchQuery, setBlogSearchQuery] = useState('');

  // Media Library state
  const [mediaFilter, setMediaFilter] = useState<'all' | 'gallery' | 'blog' | 'fleet' | 'branding' | 'pages'>('all');
  const [mediaSearchQuery, setMediaSearchQuery] = useState('');
  const [copiedMediaUrl, setCopiedMediaUrl] = useState<string | null>(null);

  // Standalone file upload states
  const [uploadProgress, setUploadProgress] = useState<{ [key: string]: number }>({});
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [uploadErrors, setUploadErrors] = useState<Record<string, string>>({});

  // Quick Search & Jump state
  const [cmsQuickSearch, setCmsQuickSearch] = useState('');

  // Revisions & Audit state
  const [revisions, setRevisions] = useState<CmsRevision[]>([]);
  const [auditLogs, setAuditLogs] = useState<CmsAuditLog[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);
  const [revisionsPageKey, setRevisionsPageKey] = useState<CmsPageKey>('home');

  // Unsaved changes confirmation modal
  const initialDataRef = useRef<string>('');
  const [pendingTabSwitch, setPendingTabSwitch] = useState<{ tab: AdminCmsTab; subTab?: PagesSubTab } | null>(null);
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);

  // Safe deletion confirmation modal
  const [deleteConfirmation, setDeleteConfirmation] = useState<{
    itemId: string;
    itemTitle: string;
    imageUrl: string;
    isCheckingUsage: boolean;
    usageResult?: MediaUsageResult;
  } | null>(null);

  const quickJumpOptions = [
    { label: 'Homepage Hero', tab: 'pages' as AdminCmsTab, subTab: 'home' as PagesSubTab, keywords: 'home hero headline badge banner' },
    { label: 'Dispatch Stamp Card', tab: 'pages' as AdminCmsTab, subTab: 'home' as PagesSubTab, keywords: 'dispatch stamp card hours stations safety phone' },
    { label: 'Student Quick Facts', tab: 'pages' as AdminCmsTab, subTab: 'home' as PagesSubTab, keywords: 'quick facts membership fee rental rates location' },
    { label: 'Fleet & Bike Models', tab: 'pages' as AdminCmsTab, subTab: 'home' as PagesSubTab, keywords: 'fleet bikes hardtail gravel mtb pricing rates' },
    { label: 'About & Ethos', tab: 'pages' as AdminCmsTab, subTab: 'about' as PagesSubTab, keywords: 'about ethos history origins established pillars' },
    { label: 'About Safety Standby', tab: 'pages' as AdminCmsTab, subTab: 'about' as PagesSubTab, keywords: 'safety standby escalation desk security phone' },
    { label: 'Rift Valley Trails', tab: 'pages' as AdminCmsTab, subTab: 'rides' as PagesSubTab, keywords: 'rides trails routes topography gps' },
    { label: 'Events & Calendar', tab: 'pages' as AdminCmsTab, subTab: 'events' as PagesSubTab, keywords: 'events activities calendar cadence festival' },
    { label: 'Navigation & Links', tab: 'navigation' as AdminCmsTab, keywords: 'nav navigation navbar menu links logo cta header' },
    { label: 'Footer & Hotlines', tab: 'footer' as AdminCmsTab, keywords: 'footer hotline address coordinates station hours whatsapp emergency' },
    { label: 'Branding & Crests', tab: 'branding' as AdminCmsTab, keywords: 'branding logo crest favicon og social banner' },
    { label: 'Gallery Management', tab: 'gallery' as AdminCmsTab, keywords: 'gallery photos bulk upload photographer captions' },
    { label: 'Blog & Stories', tab: 'blog' as AdminCmsTab, keywords: 'blog stories articles google docs author tags' },
    { label: 'SEO & Meta Cards', tab: 'seo' as AdminCmsTab, keywords: 'seo meta title description serp google preview' },
    { label: 'Media Library', tab: 'media' as AdminCmsTab, keywords: 'media library images files copy url assets' },
    { label: 'Revisions & Audit', tab: 'revisions' as AdminCmsTab, keywords: 'revisions audit history rollback snapshots' },
  ];

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 5000);
  };

  const getCurrentTabPayload = () => {
    if (activeTab === 'pages') {
      if (pagesSubTab === 'home') return homeData;
      if (pagesSubTab === 'about') return aboutData;
      if (pagesSubTab === 'rides') return ridesData;
      if (pagesSubTab === 'events') return eventsData;
    }
    if (activeTab === 'branding' || activeTab === 'seo') return settingsData;
    if (activeTab === 'navigation') return navData;
    if (activeTab === 'footer') return footerData;
    if (activeTab === 'gallery') return galleryData;
    if (activeTab === 'blog') return blogData;
    return null;
  };

  const hasUnsavedChanges = useMemo(() => {
    const currentPayload = getCurrentTabPayload();
    if (!currentPayload || !initialDataRef.current) return false;
    try {
      return JSON.stringify(currentPayload) !== initialDataRef.current;
    } catch {
      return false;
    }
  }, [activeTab, pagesSubTab, homeData, aboutData, ridesData, eventsData, navData, footerData, galleryData, blogData, settingsData]);

  // Sync active tab and subTab from URL search parameters on load
  useEffect(() => {
    const tabParam = searchParams.get('tab') as AdminCmsTab;
    const subTabParam = searchParams.get('subTab') as PagesSubTab;
    if (tabParam && ['overview', 'pages', 'branding', 'navigation', 'gallery', 'blog', 'footer', 'seo', 'drafts', 'media', 'revisions'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
    if (subTabParam && ['home', 'about', 'rides', 'events'].includes(subTabParam)) {
      setPagesSubTab(subTabParam);
    }
  }, [searchParams]);

  // Window unload confirmation warning
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes in the website CMS. Leaving will discard these changes.';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Task-oriented navigation with unsaved changes verification
  const switchTab = (newTab: AdminCmsTab, newSubTab?: PagesSubTab) => {
    if (hasUnsavedChanges && (newTab !== activeTab || (newSubTab && newSubTab !== pagesSubTab))) {
      setPendingTabSwitch({ tab: newTab, subTab: newSubTab });
      setShowUnsavedModal(true);
      return;
    }

    setActiveTab(newTab);
    if (newSubTab) setPagesSubTab(newSubTab);

    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.set('tab', newTab);
      if (newSubTab) {
        params.set('subTab', newSubTab);
      } else if (newTab !== 'pages') {
        params.delete('subTab');
      }
      window.history.replaceState(null, '', `${pathname}?${params.toString()}`);
    }
  };

  const loadAllCmsContent = async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const [h, a, r, e, n, f, g, b, s] = await Promise.all([
        fetchCmsContent('home', { orgId: activeOrgId }),
        fetchCmsContent('about', { orgId: activeOrgId }),
        fetchCmsContent('rides', { orgId: activeOrgId }),
        fetchCmsContent('events', { orgId: activeOrgId }),
        fetchCmsContent('navigation', { orgId: activeOrgId }),
        fetchCmsContent('footer', { orgId: activeOrgId }),
        fetchCmsContent('gallery', { orgId: activeOrgId }),
        fetchCmsContent('blog', { orgId: activeOrgId }),
        fetchCmsContent('settings', { orgId: activeOrgId }),
      ]);
      setHomeData(h);
      setAboutData(a);
      setRidesData(r);
      setEventsData(e);
      setNavData(n);
      setFooterData(f);
      setGalleryData(g);
      setBlogData(b);
      setSettingsData(s);

      // Snapshot initial state for dirty detection
      initialDataRef.current = JSON.stringify(h);
    } catch (err: any) {
      console.error('Failed to load CMS content:', err);
      setErrorMessage(formatCmsError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllCmsContent();
  }, [activeOrgId]);

  // Load revisions and audits when switching to revisions tab
  const loadRevisionsAndAudits = async (pageKey: CmsPageKey = revisionsPageKey) => {
    try {
      setLoadingRevisions(true);
      const [revs, logs] = await Promise.all([
        fetchCmsRevisions(pageKey, activeOrgId, 15),
        fetchCmsAuditLogs(activeOrgId, 25),
      ]);
      setRevisions(revs);
      setAuditLogs(logs);
    } catch (err: any) {
      console.warn('Failed to load revisions or audit logs:', err);
    } finally {
      setLoadingRevisions(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'revisions') {
      loadRevisionsAndAudits(revisionsPageKey);
    }
  }, [activeTab, revisionsPageKey, activeOrgId]);

  // Safe delete initiation
  const initiateDeleteGalleryItem = async (item: GalleryMediaItem) => {
    setDeleteConfirmation({
      itemId: item.id,
      itemTitle: item.title,
      imageUrl: item.imageUrl,
      isCheckingUsage: true,
    });
    try {
      const usage = await checkMediaUsage(item.imageUrl, activeOrgId);
      setDeleteConfirmation((prev) =>
        prev ? { ...prev, isCheckingUsage: false, usageResult: usage } : null
      );
    } catch {
      setDeleteConfirmation((prev) =>
        prev ? { ...prev, isCheckingUsage: false } : null
      );
    }
  };

  const confirmDeleteGalleryItem = async (force: boolean = false) => {
    if (!deleteConfirmation) return;
    try {
      setSaving(true);
      const res = await deleteGalleryItem(deleteConfirmation.itemId, user?.email || undefined, activeOrgId, force);
      if (!res.deleted && res.warning) {
        setErrorMessage(res.warning);
        return;
      }
      setGalleryData((prev) => ({
        ...prev,
        items: prev.items.filter((i) => i.id !== deleteConfirmation.itemId),
      }));
      showToast('Media item deleted successfully.');
      setDeleteConfirmation(null);
    } catch (err: any) {
      setErrorMessage(formatCmsError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveActiveTab = async () => {
    try {
      setSaving(true);
      setErrorMessage(null);

      if (activeTab === 'overview') {
        await Promise.all([
          saveCmsContent('home', homeData, user?.email || undefined, activeOrgId),
          saveCmsContent('about', aboutData, user?.email || undefined, activeOrgId),
          saveCmsContent('rides', ridesData, user?.email || undefined, activeOrgId),
          saveCmsContent('events', eventsData, user?.email || undefined, activeOrgId),
          saveCmsContent('navigation', navData, user?.email || undefined, activeOrgId),
          saveCmsContent('footer', footerData, user?.email || undefined, activeOrgId),
          saveCmsContent('gallery', galleryData, user?.email || undefined, activeOrgId),
          saveCmsContent('blog', blogData, user?.email || undefined, activeOrgId),
          saveCmsContent('settings', settingsData, user?.email || undefined, activeOrgId),
        ]);
        initialDataRef.current = JSON.stringify(getCurrentTabPayload());
        showToast('All website pages and settings saved and published live.');
        return;
      }

      if (activeTab === 'pages') {
        if (pagesSubTab === 'home') await saveCmsContent('home', homeData, user?.email || undefined, activeOrgId);
        if (pagesSubTab === 'about') await saveCmsContent('about', aboutData, user?.email || undefined, activeOrgId);
        if (pagesSubTab === 'rides') await saveCmsContent('rides', ridesData, user?.email || undefined, activeOrgId);
        if (pagesSubTab === 'events') await saveCmsContent('events', eventsData, user?.email || undefined, activeOrgId);
        showToast(`${pagesSubTab.toUpperCase()} content saved and published to live site.`);
      } else if (activeTab === 'branding') {
        await saveCmsContent('settings', settingsData, user?.email || undefined, activeOrgId);
        showToast('Brand visual assets and logos published live.');
      } else if (activeTab === 'navigation') {
        await saveCmsContent('navigation', navData, user?.email || undefined, activeOrgId);
        showToast('Navigation and links saved live.');
      } else if (activeTab === 'footer') {
        await saveCmsContent('footer', footerData, user?.email || undefined, activeOrgId);
        showToast('Footer and dispatch contacts saved live.');
      } else if (activeTab === 'gallery') {
        await saveCmsContent('gallery', galleryData, user?.email || undefined, activeOrgId);
        showToast('Photo gallery saved and published live.');
      } else if (activeTab === 'blog') {
        await saveCmsContent('blog', blogData, user?.email || undefined, activeOrgId);
        showToast('Stories and blog articles published live.');
      } else if (activeTab === 'seo') {
        await saveCmsContent('settings', settingsData, user?.email || undefined, activeOrgId);
        showToast('SEO and Social metadata published live.');
      } else if (activeTab === 'drafts') {
        await Promise.all([
          publishCmsDraft('home', user?.email || undefined, activeOrgId),
          publishCmsDraft('about', user?.email || undefined, activeOrgId),
          publishCmsDraft('rides', user?.email || undefined, activeOrgId),
          publishCmsDraft('events', user?.email || undefined, activeOrgId),
          publishCmsDraft('navigation', user?.email || undefined, activeOrgId),
          publishCmsDraft('footer', user?.email || undefined, activeOrgId),
          publishCmsDraft('gallery', user?.email || undefined, activeOrgId),
          publishCmsDraft('blog', user?.email || undefined, activeOrgId),
          publishCmsDraft('settings', user?.email || undefined, activeOrgId),
        ]);
        await loadAllCmsContent();
        showToast('All pending drafts published live to public website.');
      }

      initialDataRef.current = JSON.stringify(getCurrentTabPayload());
    } catch (err: any) {
      console.error('Save failed:', err);
      setErrorMessage(formatCmsError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraftActiveTab = async () => {
    try {
      setSaving(true);
      setErrorMessage(null);

      if (activeTab === 'pages') {
        let dataToSave: any = homeData;
        if (pagesSubTab === 'about') dataToSave = aboutData;
        else if (pagesSubTab === 'rides') dataToSave = ridesData;
        else if (pagesSubTab === 'events') dataToSave = eventsData;
        await saveCmsDraft(pagesSubTab, dataToSave, user?.email || undefined, activeOrgId);
        showToast(`Draft for ${pagesSubTab.toUpperCase()} saved.`);
      } else if (activeTab === 'branding' || activeTab === 'seo') {
        await saveCmsDraft('settings', settingsData, user?.email || undefined, activeOrgId);
        showToast('Draft for Branding/SEO saved.');
      } else if (activeTab === 'navigation') {
        await saveCmsDraft('navigation', navData, user?.email || undefined, activeOrgId);
        showToast('Draft for Navigation saved.');
      } else if (activeTab === 'footer') {
        await saveCmsDraft('footer', footerData, user?.email || undefined, activeOrgId);
        showToast('Draft for Footer saved.');
      } else if (activeTab === 'gallery') {
        await saveCmsDraft('gallery', galleryData, user?.email || undefined, activeOrgId);
        showToast('Draft for Gallery saved.');
      } else if (activeTab === 'blog') {
        await saveCmsDraft('blog', blogData, user?.email || undefined, activeOrgId);
        showToast('Draft for Blog saved.');
      }

      initialDataRef.current = JSON.stringify(getCurrentTabPayload());
    } catch (err: any) {
      console.error('Draft save failed:', err);
      setErrorMessage(formatCmsError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleResetActiveTab = async () => {
    const targetKey =
      activeTab === 'pages' ? pagesSubTab : activeTab === 'branding' || activeTab === 'seo' ? 'settings' : (activeTab as CmsPageKey);
    const confirm = window.confirm(
      `Are you sure you want to RESET "${targetKey.toUpperCase()}" to default curated content? All custom edits on this section will be restored.`
    );
    if (!confirm) return;

    try {
      setSaving(true);
      const resetRes = await resetCmsContent(targetKey as CmsPageKey, user?.email || undefined, activeOrgId);
      if (targetKey === 'home') setHomeData(resetRes as EgertonHomePageContent);
      if (targetKey === 'about') setAboutData(resetRes as EgertonAboutPageContent);
      if (targetKey === 'rides') setRidesData(resetRes as EgertonRidesPageContent);
      if (targetKey === 'events') setEventsData(resetRes as EgertonEventsPageContent);
      if (targetKey === 'navigation') setNavData(resetRes as EgertonNavContent);
      if (targetKey === 'footer') setFooterData(resetRes as EgertonFooterContent);
      if (targetKey === 'gallery') setGalleryData(resetRes as EgertonGalleryPageContent);
      if (targetKey === 'blog') setBlogData(resetRes as EgertonBlogPageContent);
      if (targetKey === 'settings') setSettingsData(resetRes as EgertonSettingsContent);

      initialDataRef.current = JSON.stringify(resetRes);
      showToast(`Restored ${targetKey.toUpperCase()} back to default curated content.`);
    } catch (err: any) {
      setErrorMessage(formatCmsError(err));
    } finally {
      setSaving(false);
    }
  };

  const [cmsGalleryPickerTarget, setCmsGalleryPickerTarget] = useState<'galleryHero' | 'blogHero' | 'seoOg' | null>(null);

  const handleImageFileUpload = async (
    file: File,
    targetKey: string,
    onSuccess: (url: string) => void,
    onMeta?: (meta: { width: number; height: number; luminance?: number }) => void
  ) => {
    try {
      setUploadingKey(targetKey);
      setErrorMessage(null);
      setUploadErrors((prev) => {
        if (!prev[targetKey]) return prev;
        const next = { ...prev };
        delete next[targetKey];
        return next;
      });
      setUploadProgress((prev) => ({ ...prev, [targetKey]: 0 }));

      const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
      const rawType = (file.type || '').toLowerCase();
      const isVectorOrIcon =
        rawType === 'image/svg+xml' ||
        rawType === 'image/x-icon' ||
        rawType === 'image/vnd.microsoft.icon' ||
        ext === 'svg' ||
        ext === 'ico';
      const isBrandAsset =
        targetKey.startsWith('logo-') ||
        targetKey === 'favicon' ||
        targetKey.startsWith('nav-logo');

      // Preserve vector SVGs, ICO favicons, and transparent brand crests untouched; optimize heavy raster photos
      let uploadCandidate: File = file;
      let capturedMeta: { width: number; height: number; luminance?: number } | null = null;
      if (!isVectorOrIcon && !isBrandAsset) {
        try {
          const optimized = await optimizeImageForWeb(file, {
            maxWidth: 2560,
            maxHeight: 2560,
            quality: 0.85,
            convertToWebP: true,
          });
          uploadCandidate = optimized.file;
          if (optimized.width > 0 && optimized.height > 0) {
            capturedMeta = {
              width: optimized.width,
              height: optimized.height,
              luminance: optimized.luminance,
            };
          }
        } catch (optErr) {
          console.warn('[CMS Upload] Canvas optimization skipped, uploading original file:', optErr);
          uploadCandidate = file;
        }
      }

      const folder = isBrandAsset ? 'branding' : activeTab;
      const res = await uploadCmsImage(
        uploadCandidate,
        folder,
        (pct) => {
          setUploadProgress((prev) => ({ ...prev, [targetKey]: pct }));
        },
        activeOrgId
      );
      if (capturedMeta && onMeta) {
        onMeta(capturedMeta);
      }
      onSuccess(res.downloadUrl);
      showToast(
        isBrandAsset
          ? 'Brand asset uploaded to Firebase Storage. Click Save Changes to publish.'
          : 'Image uploaded to Firebase Storage.'
      );
    } catch (err: any) {
      const formatted = formatCmsError(err);
      setErrorMessage(formatted);
      setUploadErrors((prev) => ({ ...prev, [targetKey]: formatted }));
    } finally {
      setUploadingKey(null);
    }
  };

  const getPreviewHref = () => {
    if (activeTab === 'overview') return '/egerton?preview=true';
    if (activeTab === 'pages') {
      if (pagesSubTab === 'home') return '/egerton?preview=true';
      if (pagesSubTab === 'about') return '/egerton/about?preview=true';
      if (pagesSubTab === 'rides') return '/egerton/rides?preview=true';
      if (pagesSubTab === 'events') return '/egerton/events?preview=true';
    }
    if (activeTab === 'gallery') return '/egerton/gallery?preview=true';
    if (activeTab === 'blog') return '/egerton/blog?preview=true';
    return '/egerton?preview=true';
  };

  // Media Library Aggregation
  const aggregatedMedia = useMemo(() => {
    const list: { url: string; title: string; category: string; source: string }[] = [];
    const seen = new Set<string>();

    const add = (url: string | undefined, title: string, category: string, source: string) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      list.push({ url, title, category, source });
    };

    (galleryData.items || []).forEach((item) => add(item.imageUrl, item.title, 'gallery', 'Gallery'));
    (blogData.posts || []).forEach((post) => add(post.coverImage, post.title, 'blog', 'Blog Cover'));
    (homeData.heroSlides || []).forEach((s) => add(s.image, s.title, 'pages', 'Home Hero'));
    (homeData.fleetItems || []).forEach((b) => add(b.image, b.name, 'fleet', 'Fleet Bike'));
    (homeData.routesItems || []).forEach((r) => add(r.image, r.title, 'fleet', 'Trail Route'));
    (ridesData.rides || []).forEach((r) => add(r.image, r.title, 'fleet', 'Trail Route'));
    add(aboutData.heroBackgroundImage, 'About Background', 'pages', 'About Us');
    add(aboutData.originImage, 'Origin Heritage Image', 'pages', 'About Us');
    (aboutData.teamMembers || []).forEach((m) => add(m.image, m.name, 'pages', 'Team Portrait'));
    add(eventsData.heroBackgroundImage, 'Events Background', 'pages', 'Activities');
    add(eventsData.marqueeImage, 'Featured Event Banner', 'pages', 'Activities');
    (eventsData.events || []).forEach((ev) => add(ev.image, ev.title, 'pages', 'Calendar Event'));
    add(settingsData.primaryLogoUrl, 'Primary Logo', 'branding', 'Brand Asset');
    add(settingsData.alternateLogoUrl, 'Alternate Logo', 'branding', 'Brand Asset');
    add(settingsData.mobileLogoUrl, 'Mobile Crest', 'branding', 'Brand Asset');
    add(settingsData.ogImageUrl, 'Social Share OG Banner', 'branding', 'SEO Asset');

    return list;
  }, [homeData, aboutData, ridesData, eventsData, galleryData, blogData, settingsData]);

  const filteredMedia = useMemo(() => {
    return aggregatedMedia.filter((m) => {
      const matchesCat = mediaFilter === 'all' || m.category === mediaFilter;
      const matchesSearch =
        mediaSearchQuery === '' ||
        m.title.toLowerCase().includes(mediaSearchQuery.toLowerCase()) ||
        m.source.toLowerCase().includes(mediaSearchQuery.toLowerCase());
      return matchesCat && matchesSearch;
    });
  }, [aggregatedMedia, mediaFilter, mediaSearchQuery]);

  const filteredGalleryItems = useMemo(() => {
    return (galleryData.items || []).filter((item) => {
      const matchesCat = galleryCategoryFilter === 'All' || item.category === galleryCategoryFilter;
      const q = gallerySearchQuery.toLowerCase().trim();
      const matchesSearch =
        q === '' ||
        item.title.toLowerCase().includes(q) ||
        item.caption.toLowerCase().includes(q) ||
        (item.photographer && item.photographer.toLowerCase().includes(q)) ||
        (item.location && item.location.toLowerCase().includes(q));
      return matchesCat && matchesSearch;
    });
  }, [galleryData.items, galleryCategoryFilter, gallerySearchQuery]);

  const filteredBlogPosts = useMemo(() => {
    return (blogData.posts || []).filter((post) => {
      const matchesStatus = blogStatusFilter === 'all' || post.status === blogStatusFilter;
      const matchesCat = blogCategoryFilter === 'all' || post.category === blogCategoryFilter;
      const q = blogSearchQuery.toLowerCase().trim();
      const matchesSearch =
        q === '' ||
        post.title.toLowerCase().includes(q) ||
        post.excerpt.toLowerCase().includes(q) ||
        post.authorName.toLowerCase().includes(q) ||
        (post.tags && post.tags.some((t) => t.toLowerCase().includes(q)));
      return matchesStatus && matchesCat && matchesSearch;
    });
  }, [blogData.posts, blogStatusFilter, blogCategoryFilter, blogSearchQuery]);

  const normalizedGalleryCategories = useMemo(() => {
    const raw =
      galleryData.categories && galleryData.categories.length > 0
        ? galleryData.categories
        : ['Expeditions', 'Campus Life', 'Heritage', 'Events', 'Workshops', 'Portraits'];
    return Array.from(
      new Set(
        raw
          .map((c) => (typeof c === 'string' ? c.trim() : ''))
          .filter((c) => c.length > 0 && c.toLowerCase() !== 'all')
      )
    );
  }, [galleryData.categories]);

  const galleryFilterTabs = useMemo(
    () => ['All', ...normalizedGalleryCategories],
    [normalizedGalleryCategories]
  );

  const normalizedBlogCategories = useMemo(() => {
    const raw =
      blogData.categories && blogData.categories.length > 0
        ? blogData.categories
        : ['Trail Guides', 'Club News', 'Maintenance', 'Community', 'Rider Stories'];
    return Array.from(
      new Set(
        raw
          .map((c) => (typeof c === 'string' ? c.trim() : ''))
          .filter((c) => c.length > 0 && c.toLowerCase() !== 'all')
      )
    );
  }, [blogData.categories]);

  const [newGalleryCategoryInput, setNewGalleryCategoryInput] = useState('');

  // Auto-scroll active tabs into view on smaller viewports
  const mainTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const pagesSubTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const activeBtn = mainTabRefs.current[activeTab];
    if (activeBtn) {
      activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'pages') {
      const subBtn = pagesSubTabRefs.current[pagesSubTab];
      if (subBtn) {
        subBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    }
  }, [activeTab, pagesSubTab]);

  return (
    <AdminGuard platformOnly={false} requiredPermission="MANAGE_CMS" requiresCmsApproval={true}>
      <SidebarLayout>
        <div className="space-y-6 pb-12 min-w-0 max-w-full">
          {/* Breadcrumbs Navigation */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#68736F]">
            <Link href="/dashboard" className="hover:text-[#17201D] transition-colors">
              Dashboard
            </Link>
            <span>/</span>
            <span className="text-[#17201D] font-medium">Public Website</span>
            <span>/</span>
            <span className="text-[#087F5B] font-semibold capitalize">{activeTab}</span>
            {activeTab === 'pages' && (
              <>
                <span>/</span>
                <span className="text-[#087F5B] font-semibold capitalize">{pagesSubTab}</span>
              </>
            )}
            {hasUnsavedChanges && (
              <span className="ml-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-pulse" />
                Unsaved Edits
              </span>
            )}
          </div>

          {/* Top Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-[1.35rem] font-semibold text-[#17201D] mb-0.5">
                Website Content Management System
              </h1>
              <p className="text-[13px] text-[#68736F]">
                Manage public website content, media assets, navigation, blogs, and SEO for {currentBusiness?.name || 'Egerton Campus Cruisers'}.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`${getPreviewHref()}&visualEdit=true`}
                target="_blank"
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-sm font-semibold text-[#087F5B] bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] transition-all shadow-xs gap-2"
              >
                <Edit3 className="w-4 h-4 text-[#087F5B]" />
                <span>Visual Edit</span>
                <ExternalLink className="w-3.5 h-3.5 text-[#087F5B]/60" />
              </Link>

              <Link
                href={getPreviewHref()}
                target="_blank"
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-sm font-semibold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 transition-all shadow-xs gap-2"
              >
                <Eye className="w-4 h-4 text-[#087F5B]" />
                <span>Preview</span>
                <ExternalLink className="w-3.5 h-3.5 text-stone-400" />
              </Link>

              <button
                type="button"
                disabled={saving || loading}
                onClick={handleSaveDraftActiveTab}
                className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-sm font-semibold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 transition-all shadow-xs gap-2 cursor-pointer disabled:opacity-50"
              >
                <FileText className="w-4 h-4 text-[#B7791F]" />
                <span>Save Draft</span>
              </button>

              <button
                type="button"
                disabled={saving || loading}
                onClick={handleSaveActiveTab}
                className="inline-flex items-center justify-center px-4 py-2 rounded-xl text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] transition-all shadow-xs gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Publishing...' : 'Publish Tab Live'}</span>
              </button>
            </div>
          </div>

          {/* Toast Notification */}
          {toastMessage && (
            <div className="p-3.5 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/20 text-[#087F5B] flex items-center gap-2.5 text-sm font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#087F5B]" />
              <span>{toastMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-2.5 text-sm font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Quick Search & Jump Bar */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl p-3 shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex flex-col md:flex-row items-center gap-3">
            <div className="relative w-full flex-1">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={cmsQuickSearch}
                onChange={(e) => setCmsQuickSearch(e.target.value)}
                placeholder="Search CMS sections, fields or pages (e.g. hero, dispatch, quick facts, safety, footer, blog, rates)..."
                className="w-full bg-stone-50/60 border border-[#E2E5E2] rounded-lg pl-9 pr-8 py-2 text-xs sm:text-sm text-[#17201D] placeholder-stone-400 outline-none focus:border-[#087F5B] focus:bg-white transition-all"
              />
              {cmsQuickSearch && (
                <button
                  type="button"
                  onClick={() => setCmsQuickSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {cmsQuickSearch.trim() && (
              <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto">
                <span className="text-[11px] font-semibold text-[#68736F] uppercase">Quick Jump:</span>
                {quickJumpOptions
                  .filter((opt) => opt.keywords.toLowerCase().includes(cmsQuickSearch.toLowerCase()))
                  .slice(0, 4)
                  .map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        switchTab(opt.tab, opt.subTab);
                        setCmsQuickSearch('');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#EAF7F2] text-[#087F5B] hover:bg-[#087F5B] hover:text-white text-xs font-medium border border-[#087F5B]/20 transition-all cursor-pointer"
                    >
                      {opt.label}
                    </button>
                  ))}
              </div>
            )}
          </div>

          {/* ═══════════════════════════════════════════════════════════════════════
              11 DEDICATED TABS STRIP
              ═══════════════════════════════════════════════════════════════════════ */}
          <div
            role="tablist"
            aria-label="Website CMS Management Sections"
            className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto overscroll-x-contain touch-pan-x pb-2.5 border-b border-[#E2E5E2] pt-1 [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-stone-200/60 [&::-webkit-scrollbar-track]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#087F5B]/50 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-[#087F5B]"
          >
            {[
              { key: 'overview', label: 'Overview & Live Preview' },
              { key: 'pages', label: 'Pages & Sections' },
              { key: 'branding', label: 'Branding & Logos' },
              { key: 'navigation', label: 'Navigation & Links' },
              { key: 'gallery', label: 'Gallery Management', count: `${galleryData.items?.length || 0}` },
              { key: 'blog', label: 'Blog & Stories', count: `${blogData.posts?.length || 0}` },
              { key: 'footer', label: 'Footer & Dispatch' },
              { key: 'seo', label: 'SEO & Social Cards' },
              { key: 'drafts', label: 'Drafts & Publishing' },
              { key: 'media', label: 'Media Library', count: `${aggregatedMedia.length}` },
              { key: 'revisions', label: 'Revisions & Audit' },
            ].map((tab, idx, arr) => (
              <button
                key={tab.key}
                ref={(el) => {
                  mainTabRefs.current[tab.key] = el;
                }}
                role="tab"
                aria-selected={activeTab === tab.key}
                tabIndex={activeTab === tab.key ? 0 : -1}
                type="button"
                onClick={() => switchTab(tab.key as AdminCmsTab)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    const next = arr[(idx + 1) % arr.length];
                    switchTab(next.key as AdminCmsTab);
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    const prev = arr[(idx - 1 + arr.length) % arr.length];
                    switchTab(prev.key as AdminCmsTab);
                  }
                }}
                className={`shrink-0 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold tracking-wide whitespace-nowrap transition-all flex items-center gap-2 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] ${
                  activeTab === tab.key
                    ? 'bg-[#087F5B] text-white shadow-xs'
                    : 'bg-white text-stone-700 hover:text-stone-900 hover:bg-stone-50 border border-[#E2E5E2]'
                }`}
              >
                <span>{tab.label}</span>
                {tab.count && (
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      activeTab === tab.key ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-600'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 1: OVERVIEW & LIVE PREVIEW
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* KPI Metrics Grid in platform card style */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                    <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Public Pages</p>
                    <span className="text-[9px] sm:text-[11px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#087F5B]/10">
                      Live Active
                    </span>
                  </div>
                  <div className="mt-2 sm:mt-3">
                    <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight">4</p>
                    <span className="text-[11px] text-[#68736F]">Home, About, Rides, Events</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]"></div>
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                    <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Gallery Photos</p>
                    <span className="text-[9px] sm:text-[11px] font-semibold text-[#2563A6] bg-[#EEF4FA] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#2563A6]/10">
                      Stored
                    </span>
                  </div>
                  <div className="mt-2 sm:mt-3">
                    <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight">{galleryData.items?.length || 0}</p>
                    <span className="text-[11px] text-[#68736F]">High-definition frames</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#B7791F]"></div>
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                    <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Published Stories</p>
                    <span className="text-[9px] sm:text-[11px] font-semibold text-[#B7791F] bg-[#FFF6E3] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#B7791F]/20">
                      Editorial
                    </span>
                  </div>
                  <div className="mt-2 sm:mt-3">
                    <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight">
                      {(blogData.posts || []).filter((p) => p.status === 'published').length}
                    </p>
                    <span className="text-[11px] text-[#68736F]">{blogData.posts?.length || 0} total posts</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]"></div>
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                    <p className="text-[10px] sm:text-[11px] font-semibold text-[#68736F] uppercase tracking-wider truncate">Campus Fleet Models</p>
                    <span className="text-[9px] sm:text-[11px] font-semibold text-[#087F5B] bg-[#EAF7F2] px-1.5 sm:px-2.5 py-0.5 rounded-full whitespace-nowrap border border-[#087F5B]/10">
                      Active
                    </span>
                  </div>
                  <div className="mt-2 sm:mt-3">
                    <p className="text-lg sm:text-2xl xl:text-3xl font-bold text-[#17201D] font-mono tracking-tight">{homeData.fleetItems?.length || 0}</p>
                    <span className="text-[11px] text-[#68736F]">Featured bike models</span>
                  </div>
                </div>
              </div>

              {/* Action Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('gallery');
                    setShowBulkUploader(true);
                  }}
                  className="bg-white border border-[#E2E5E2] hover:border-[#087F5B] rounded-xl p-5 text-left transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:shadow-xs group cursor-pointer space-y-2"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#EAF7F2] text-[#087F5B] flex items-center justify-center">
                    <Upload className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-semibold text-[#17201D] group-hover:text-[#087F5B] transition-colors">
                    Bulk Upload 500 Photos
                  </h4>
                  <p className="text-xs text-[#68736F]">
                    Stream batches of event and ride photography into Firebase Storage with bounded concurrency.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('blog');
                    setEditingBlogPost(null);
                    setShowBlogEditor(true);
                  }}
                  className="bg-white border border-[#E2E5E2] hover:border-[#087F5B] rounded-xl p-5 text-left transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:shadow-xs group cursor-pointer space-y-2"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#EAF7F2] text-[#087F5B] flex items-center justify-center">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-semibold text-[#17201D] group-hover:text-[#087F5B] transition-colors">
                    Write in Google Docs Studio
                  </h4>
                  <p className="text-xs text-[#68736F]">
                    Clean document canvas with docked ribbon formatting, inline images, autosave, and preview.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('media')}
                  className="bg-white border border-[#E2E5E2] hover:border-[#087F5B] rounded-xl p-5 text-left transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:shadow-xs group cursor-pointer space-y-2"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#EEF4FA] text-[#2563A6] flex items-center justify-center">
                    <ImageIcon className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-semibold text-[#17201D] group-hover:text-[#2563A6] transition-colors">
                    Central Media Assets
                  </h4>
                  <p className="text-xs text-[#68736F]">
                    Index of all {aggregatedMedia.length} website photos with 1-click URL copying.
                  </p>
                </button>
              </div>

              {/* Page Directory Table */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-[#E2E5E2] flex items-center justify-between">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                    Website Page &amp; Module Directory
                  </h3>
                  <span className="text-xs text-[#68736F]">Direct shortcuts to configure any page</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-stone-50/80 border-b border-[#E2E5E2] text-[#68736F]">
                        <th className="py-2.5 px-4 font-semibold">Page / Module</th>
                        <th className="py-2.5 px-4 font-semibold">Public Route</th>
                        <th className="py-2.5 px-4 font-semibold">Last Updated</th>
                        <th className="py-2.5 px-4 font-semibold">Status</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E5E2]/80 text-[#17201D]">
                      {[
                        { title: 'Homepage', route: '/egerton', tab: 'pages', sub: 'home', updated: homeData.updatedAt },
                        { title: 'About Us & Ethos', route: '/egerton/about', tab: 'pages', sub: 'about', updated: aboutData.updatedAt },
                        { title: 'Rides & Signature Trails', route: '/egerton/rides', tab: 'pages', sub: 'rides', updated: ridesData.updatedAt },
                        { title: 'Activities & Events', route: '/egerton/events', tab: 'pages', sub: 'events', updated: eventsData.updatedAt },
                        { title: 'Visual Gallery Chronicles', route: '/egerton/gallery', tab: 'gallery', updated: galleryData.updatedAt },
                        { title: 'Stories & Blog Articles', route: '/egerton/blog', tab: 'blog', updated: blogData.updatedAt },
                        { title: 'Floating Navigation Bar', route: 'Global Navbar', tab: 'navigation', updated: navData.updatedAt },
                        { title: 'Footer & Student Dispatch', route: 'Global Footer', tab: 'footer', updated: footerData.updatedAt },
                        { title: 'Branding, Logos & Favicon', route: 'Brand Identity', tab: 'branding', updated: settingsData.updatedAt },
                        { title: 'Search Engine Optimization', route: 'SEO & SERP', tab: 'seo', updated: settingsData.updatedAt },
                      ].map((item, idx) => (
                        <tr key={idx} className="hover:bg-stone-50/50 transition-colors">
                          <td className="py-3 px-4 font-semibold text-[#17201D]">{item.title}</td>
                          <td className="py-3 px-4 font-mono text-stone-600">{item.route}</td>
                          <td className="py-3 px-4 text-[#68736F]">
                            {item.updated ? new Date(item.updated).toLocaleDateString() : 'Curated Default'}
                          </td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20 text-[10px] font-semibold">
                              <CheckCircle2 className="w-3 h-3" /> Live Synced
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveTab(item.tab as AdminCmsTab);
                                if (item.sub) setPagesSubTab(item.sub as PagesSubTab);
                              }}
                              className="px-3 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer transition-colors"
                            >
                              Edit Section
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 2: PAGE & SECTION MANAGEMENT
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'pages' && (
            <div className="space-y-6 min-w-0 max-w-full">
              {/* Pages Sub-Tab Strip — Dedicated Horizontally Scrollable Tab Bar */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-3 sm:p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-2.5 min-w-0 max-w-full">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#68736F]">
                    Select Public Website Page to Edit
                  </span>
                  <span className="text-[11px] text-[#68736F] sm:hidden">
                    Swipe horizontally for more pages
                  </span>
                </div>

                <div
                  role="tablist"
                  aria-label="Pages and Sections Tabs"
                  className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto overscroll-x-contain touch-pan-x bg-stone-50 p-1.5 pb-2.5 sm:pb-1.5 rounded-xl border border-[#E2E5E2] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-stone-200/70 [&::-webkit-scrollbar-track]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#087F5B]/60 [&::-webkit-scrollbar-thumb]:rounded-full hover:[&::-webkit-scrollbar-thumb]:bg-[#087F5B]"
                >
                  {[
                    { key: 'home', label: 'Home', desc: 'Hero, Fleet, Routes & Ethos' },
                    { key: 'about', label: 'About Us', desc: 'Origin, Pillars, Team & Safety' },
                    { key: 'rides', label: 'Rides & Trails', desc: 'Telemetry & Route Dossiers' },
                    { key: 'events', label: 'Activities & Events', desc: 'Festival, Calendar & Cadence' },
                  ].map((sub, idx, arr) => {
                    const isSelected = pagesSubTab === sub.key;
                    return (
                      <button
                        key={sub.key}
                        ref={(el) => {
                          pagesSubTabRefs.current[sub.key] = el;
                        }}
                        role="tab"
                        aria-selected={isSelected}
                        tabIndex={isSelected ? 0 : -1}
                        type="button"
                        onClick={() => switchTab('pages', sub.key as PagesSubTab)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowRight') {
                            e.preventDefault();
                            const next = arr[(idx + 1) % arr.length];
                            switchTab('pages', next.key as PagesSubTab);
                          } else if (e.key === 'ArrowLeft') {
                            e.preventDefault();
                            const prev = arr[(idx - 1 + arr.length) % arr.length];
                            switchTab('pages', prev.key as PagesSubTab);
                          } else if (e.key === 'Home') {
                            e.preventDefault();
                            switchTab('pages', arr[0].key as PagesSubTab);
                          } else if (e.key === 'End') {
                            e.preventDefault();
                            switchTab('pages', arr[arr.length - 1].key as PagesSubTab);
                          }
                        }}
                        className={`shrink-0 whitespace-nowrap px-4 py-2.5 rounded-lg text-left transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] flex flex-col ${
                          isSelected
                            ? 'bg-[#087F5B] text-white shadow-xs'
                            : 'bg-white sm:bg-transparent text-stone-700 hover:text-stone-900 hover:bg-white border border-[#E2E5E2]/60 sm:border-transparent'
                        }`}
                      >
                        <span className="text-xs font-semibold uppercase tracking-wider">
                          {sub.label}
                        </span>
                        <span
                          className={`text-[10px] mt-0.5 ${
                            isSelected ? 'text-white/85' : 'text-[#68736F]'
                          }`}
                        >
                          {sub.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* HOMEPAGE SUB-TAB */}
              {pagesSubTab === 'home' && (
                <div className="space-y-6">
                  {/* Section Visibility Controls */}
                  <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                    <div className="border-b border-[#E2E5E2] pb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-[#087F5B]" />
                        <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                          Homepage Sections Visibility
                        </h3>
                      </div>
                      <span className="text-xs text-[#68736F]">Toggle public display of sections</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {[
                        { key: 'showHeroSection', label: 'Hero Slideshow & Banner', val: homeData.showHeroSection !== false },
                        { key: 'showFleetSection', label: 'Campus Cruiser Bike Fleet', val: homeData.showFleetSection !== false },
                        { key: 'showRoutesSection', label: 'Signature Trail Routes', val: homeData.showRoutesSection !== false },
                        { key: 'showActivitiesSection', label: 'Weekend Activities & Meets', val: homeData.showActivitiesSection !== false },
                        { key: 'showCommunitySection', label: 'Community Dispatch & Pitch', val: homeData.showCommunitySection !== false },
                      ].map((sec) => (
                        <label
                          key={sec.key}
                          className={`flex items-center justify-between p-3.5 rounded-xl border transition-colors cursor-pointer ${
                            sec.val
                              ? 'bg-[#EAF7F2]/60 border-[#087F5B]/30 text-[#087F5B]'
                              : 'bg-stone-50 border-[#E2E5E2] text-stone-500'
                          }`}
                        >
                          <span className="text-xs font-semibold">{sec.label}</span>
                          <input
                            type="checkbox"
                            checked={sec.val}
                            onChange={(e) =>
                              setHomeData({ ...homeData, [sec.key]: e.target.checked })
                            }
                            className="rounded border-[#E2E5E2] text-[#087F5B] focus:ring-[#087F5B] w-4 h-4 cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Hero Section Card */}
                  <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                    <div className="border-b border-[#E2E5E2] pb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                        Homepage Hero Section
                      </h3>
                      <span className="text-xs text-[#68736F] font-mono">egertonCms/home</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Hero Eyebrow Badge</label>
                        <input
                          type="text"
                          value={homeData.heroBadge || ''}
                          onChange={(e) => setHomeData({ ...homeData, heroBadge: e.target.value })}
                          className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Hero Main Headline</label>
                        <input
                          type="text"
                          value={homeData.heroHeadline || ''}
                          onChange={(e) => setHomeData({ ...homeData, heroHeadline: e.target.value })}
                          className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                        />
                      </div>

                      <div className="md:col-span-2 space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Hero Supporting Description</label>
                        <textarea
                          rows={3}
                          value={homeData.heroDescription || ''}
                          onChange={(e) => setHomeData({ ...homeData, heroDescription: e.target.value })}
                          className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Primary CTA Button Text</label>
                        <input
                          type="text"
                          value={homeData.heroPrimaryCtaText || ''}
                          onChange={(e) => setHomeData({ ...homeData, heroPrimaryCtaText: e.target.value })}
                          className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Primary CTA Link</label>
                        <input
                          type="text"
                          value={homeData.heroPrimaryCtaLink || ''}
                          onChange={(e) => setHomeData({ ...homeData, heroPrimaryCtaLink: e.target.value })}
                          className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D] focus:border-[#087F5B] outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Dynamic Top-Performing Featured Fleet Showcase Manager */}
                  <FeaturedFleetCmsManager
                    config={homeData.featuredFleet || DEFAULT_CMS_CONTENT_MAP.home.featuredFleet!}
                    onChange={(updated) => setHomeData({ ...homeData, featuredFleet: updated })}
                    orgId={activeOrgId}
                  />

                  {/* Active Dispatch Stamp Card */}
                  <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                    <div className="border-b border-[#E2E5E2] pb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                        Active Dispatch Stamp Card
                      </h3>
                      <span className="text-xs text-[#68736F] font-mono">home.dispatchCard</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Card Title</label>
                        <input
                          type="text"
                          value={homeData.dispatchCardTitle || ''}
                          onChange={(e) => setHomeData({ ...homeData, dispatchCardTitle: e.target.value })}
                          placeholder="Cruiser Active Dispatch"
                          className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Live Badge Text</label>
                        <input
                          type="text"
                          value={homeData.dispatchCardBadge || ''}
                          onChange={(e) => setHomeData({ ...homeData, dispatchCardBadge: e.target.value })}
                          placeholder="LIVE DISPATCH"
                          className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Stations Row (Label / Value)</label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={homeData.dispatchStationsLabel || ''}
                            onChange={(e) => setHomeData({ ...homeData, dispatchStationsLabel: e.target.value })}
                            placeholder="Campus Stations"
                            className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                          />
                          <input
                            type="text"
                            value={homeData.dispatchStationsValue || ''}
                            onChange={(e) => setHomeData({ ...homeData, dispatchStationsValue: e.target.value })}
                            placeholder="Kilimo Hall & Gate A Archways"
                            className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Hours Row (Label / Value)</label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={homeData.dispatchHoursLabel || ''}
                            onChange={(e) => setHomeData({ ...homeData, dispatchHoursLabel: e.target.value })}
                            placeholder="Operational Cadence"
                            className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                          />
                          <input
                            type="text"
                            value={homeData.dispatchHoursValue || ''}
                            onChange={(e) => setHomeData({ ...homeData, dispatchHoursValue: e.target.value })}
                            placeholder="Daily 07:00 – 19:30 EAT"
                            className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Safety Row (Label / Value)</label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={homeData.dispatchSafetyLabel || ''}
                            onChange={(e) => setHomeData({ ...homeData, dispatchSafetyLabel: e.target.value })}
                            placeholder="Medical & Mechanical"
                            className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                          />
                          <input
                            type="text"
                            value={homeData.dispatchSafetyValue || ''}
                            onChange={(e) => setHomeData({ ...homeData, dispatchSafetyValue: e.target.value })}
                            placeholder="Mobile Escort Marshals on Standby"
                            className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Action Button (Text / Link)</label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={homeData.dispatchButtonText || ''}
                            onChange={(e) => setHomeData({ ...homeData, dispatchButtonText: e.target.value })}
                            placeholder="Open Rider Portal"
                            className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                          />
                          <input
                            type="text"
                            value={homeData.dispatchButtonUrl || ''}
                            onChange={(e) => setHomeData({ ...homeData, dispatchButtonUrl: e.target.value })}
                            placeholder="/portal/egerton"
                            className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Student Club Quick Facts */}
                  <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                    <div className="border-b border-[#E2E5E2] pb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                        Student Club Quick Facts
                      </h3>
                      <span className="text-xs text-[#68736F] font-mono">home.quickFacts</span>
                    </div>

                    <div className="space-y-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-[#68736F]">Section Title</label>
                        <input
                          type="text"
                          value={homeData.quickFactsTitle || ''}
                          onChange={(e) => setHomeData({ ...homeData, quickFactsTitle: e.target.value })}
                          placeholder="Student Club Quick Facts"
                          className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#68736F]">Fact 1 (Label &amp; Value)</label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={homeData.quickFact1Label || ''}
                              onChange={(e) => setHomeData({ ...homeData, quickFact1Label: e.target.value })}
                              placeholder="Membership Fee"
                              className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                            />
                            <input
                              type="text"
                              value={homeData.quickFact1Value || ''}
                              onChange={(e) => setHomeData({ ...homeData, quickFact1Value: e.target.value })}
                              placeholder="0 KES (Free)"
                              className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#68736F]">Fact 2 (Label &amp; Value)</label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={homeData.quickFact2Label || ''}
                              onChange={(e) => setHomeData({ ...homeData, quickFact2Label: e.target.value })}
                              placeholder="Standard Rental"
                              className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                            />
                            <input
                              type="text"
                              value={homeData.quickFact2Value || ''}
                              onChange={(e) => setHomeData({ ...homeData, quickFact2Value: e.target.value })}
                              placeholder="From 40 KES/hr"
                              className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#68736F]">Fact 3 (Label &amp; Value)</label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={homeData.quickFact3Label || ''}
                              onChange={(e) => setHomeData({ ...homeData, quickFact3Label: e.target.value })}
                              placeholder="Weekly Long Ride"
                              className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                            />
                            <input
                              type="text"
                              value={homeData.quickFact3Value || ''}
                              onChange={(e) => setHomeData({ ...homeData, quickFact3Value: e.target.value })}
                              placeholder="Saturday 06:30 AM"
                              className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-[#68736F]">Fact 4 (Label &amp; Value)</label>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={homeData.quickFact4Label || ''}
                              onChange={(e) => setHomeData({ ...homeData, quickFact4Label: e.target.value })}
                              placeholder="Station Location"
                              className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                            />
                            <input
                              type="text"
                              value={homeData.quickFact4Value || ''}
                              onChange={(e) => setHomeData({ ...homeData, quickFact4Value: e.target.value })}
                              placeholder="Kilimo Hall Veranda"
                              className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Supplementary Homepage Sections (Hero Slides, Live Stats, Signature Routes, Ethos Pillars, Gallery Teaser, Dispatch CTA) */}
                  <HomeSupplementaryCmsEditor
                    homeData={homeData}
                    setHomeData={setHomeData}
                    handleImageFileUpload={handleImageFileUpload}
                    uploadingKey={uploadingKey}
                    uploadProgress={uploadProgress}
                    galleryItems={galleryData.items || []}
                    orgId={activeOrgId}
                  />
                </div>
              )}

              {/* ABOUT US SUB-TAB */}
              {pagesSubTab === 'about' && (
                <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                  <div className="border-b border-[#E2E5E2] pb-3">
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                      About Us &amp; Ethos Content
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Hero Eyebrow Badge</label>
                      <input
                        type="text"
                        value={aboutData.heroBadge || ''}
                        onChange={(e) => setAboutData({ ...aboutData, heroBadge: e.target.value })}
                        placeholder="Field Dossier • About Us"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Established Badge</label>
                      <input
                        type="text"
                        value={aboutData.estBadge || ''}
                        onChange={(e) => setAboutData({ ...aboutData, estBadge: e.target.value })}
                        placeholder="EST. 2018 / NJORO, KENYA"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Hero Headline</label>
                      <input
                        type="text"
                        value={aboutData.heroHeadline || ''}
                        onChange={(e) => setAboutData({ ...aboutData, heroHeadline: e.target.value })}
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Hero Subtitle</label>
                      <input
                        type="text"
                        value={aboutData.heroSubtitle || ''}
                        onChange={(e) => setAboutData({ ...aboutData, heroSubtitle: e.target.value })}
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Origin Tag</label>
                      <input
                        type="text"
                        value={aboutData.originTag || ''}
                        onChange={(e) => setAboutData({ ...aboutData, originTag: e.target.value })}
                        placeholder="Origin Dispatches"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Origin Heading</label>
                      <input
                        type="text"
                        value={aboutData.originHeading || ''}
                        onChange={(e) => setAboutData({ ...aboutData, originHeading: e.target.value })}
                        placeholder="Born from dusty farm tracks and the wild air of Njoro."
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="md:col-span-2 space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Origin Quote</label>
                      <textarea
                        rows={2}
                        value={aboutData.originQuote || ''}
                        onChange={(e) => setAboutData({ ...aboutData, originQuote: e.target.value })}
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="md:col-span-2 space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Origin Paragraph 1</label>
                      <textarea
                        rows={3}
                        value={aboutData.originParagraph1 || ''}
                        onChange={(e) => setAboutData({ ...aboutData, originParagraph1: e.target.value })}
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="md:col-span-2 space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Origin Paragraph 2</label>
                      <textarea
                        rows={3}
                        value={aboutData.originParagraph2 || ''}
                        onChange={(e) => setAboutData({ ...aboutData, originParagraph2: e.target.value })}
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="md:col-span-2 space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Origin Paragraph 3</label>
                      <textarea
                        rows={3}
                        value={aboutData.originParagraph3 || ''}
                        onChange={(e) => setAboutData({ ...aboutData, originParagraph3: e.target.value })}
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    {/* Pillar Badges & Ref */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Ethos Pillar Pills (1, 2, 3)</label>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={aboutData.pillarPill1 || ''}
                          onChange={(e) => setAboutData({ ...aboutData, pillarPill1: e.target.value })}
                          placeholder="Zero-Emission Commuting"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-2.5 py-1.5 text-xs text-[#17201D]"
                        />
                        <input
                          type="text"
                          value={aboutData.pillarPill2 || ''}
                          onChange={(e) => setAboutData({ ...aboutData, pillarPill2: e.target.value })}
                          placeholder="Mental Resilience"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-2.5 py-1.5 text-xs text-[#17201D]"
                        />
                        <input
                          type="text"
                          value={aboutData.pillarPill3 || ''}
                          onChange={(e) => setAboutData({ ...aboutData, pillarPill3: e.target.value })}
                          placeholder="Campus Wellbeing"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-2.5 py-1.5 text-xs text-[#17201D]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Pillars Reference Badge</label>
                      <input
                        type="text"
                        value={aboutData.pillarsRefBadge || ''}
                        onChange={(e) => setAboutData({ ...aboutData, pillarsRefBadge: e.target.value })}
                        placeholder="EDN • REF 01"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Field Photo Caption</label>
                      <input
                        type="text"
                        value={aboutData.originImageCaption || ''}
                        onChange={(e) => setAboutData({ ...aboutData, originImageCaption: e.target.value })}
                        placeholder="WEEKLY CLINIC • NJORO RUWENZORI QUAD"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Field Photo Badge</label>
                      <input
                        type="text"
                        value={aboutData.originImageBadge || ''}
                        onChange={(e) => setAboutData({ ...aboutData, originImageBadge: e.target.value })}
                        placeholder="FREE TUNE-UPS"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    {/* Safety Dispatch Standby Card */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Safety Standby Title</label>
                      <input
                        type="text"
                        value={aboutData.safetyDispatchTitle || ''}
                        onChange={(e) => setAboutData({ ...aboutData, safetyDispatchTitle: e.target.value })}
                        placeholder="Student Safety Standby Dispatch"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Safety Standby Description</label>
                      <input
                        type="text"
                        value={aboutData.safetyDispatchText || ''}
                        onChange={(e) => setAboutData({ ...aboutData, safetyDispatchText: e.target.value })}
                        placeholder="St. John Ambulance and Campus Security synchronization..."
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Incident Escalation Desk (Label / Phone)</label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={aboutData.safetyDeskTitle || ''}
                          onChange={(e) => setAboutData({ ...aboutData, safetyDeskTitle: e.target.value })}
                          placeholder="Incident Escalation Desk"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                        />
                        <input
                          type="text"
                          value={aboutData.safetyDeskPhone || ''}
                          onChange={(e) => setAboutData({ ...aboutData, safetyDeskPhone: e.target.value })}
                          placeholder="+254 51 2217781 (Ext. 303)"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                        />
                      </div>
                    </div>

                    {/* CTA Actions */}
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Primary CTA (Text / Link)</label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={aboutData.ctaButtonText || ''}
                          onChange={(e) => setAboutData({ ...aboutData, ctaButtonText: e.target.value })}
                          placeholder="Join via Rider Portal"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                        />
                        <input
                          type="text"
                          value={aboutData.ctaButtonLink || ''}
                          onChange={(e) => setAboutData({ ...aboutData, ctaButtonLink: e.target.value })}
                          placeholder="/portal/egerton"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Secondary CTA (Text / Link)</label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={aboutData.ctaSecondaryButtonText || ''}
                          onChange={(e) => setAboutData({ ...aboutData, ctaSecondaryButtonText: e.target.value })}
                          placeholder="Explore Routes"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                        />
                        <input
                          type="text"
                          value={aboutData.ctaSecondaryButtonLink || ''}
                          onChange={(e) => setAboutData({ ...aboutData, ctaSecondaryButtonLink: e.target.value })}
                          placeholder="/egerton/rides"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Supplementary About Sections (Hero Media, Stats, Value Pillars CRUD, Team Members CRUD, Safety Charter Points, Closing CTA) */}
                  <div className="pt-4">
                    <AboutSupplementaryCmsEditor
                      aboutData={aboutData}
                      setAboutData={setAboutData}
                      handleImageFileUpload={handleImageFileUpload}
                      uploadingKey={uploadingKey}
                      uploadProgress={uploadProgress}
                      galleryItems={galleryData.items || []}
                      orgId={activeOrgId}
                    />
                  </div>
                </div>
              )}

              {/* RIDES & TRAILS SUB-TAB — COMPLETE PAGE & ROUTE DOSSIERS EDITOR */}
              {pagesSubTab === 'rides' && (
                <RidesPageCmsEditor
                  ridesData={ridesData}
                  setRidesData={setRidesData}
                  handleImageFileUpload={handleImageFileUpload}
                  uploadingKey={uploadingKey}
                  uploadProgress={uploadProgress}
                  galleryItems={galleryData.items || []}
                  orgId={activeOrgId}
                />
              )}

              {/* ACTIVITIES & EVENTS SUB-TAB — COMPLETE FESTIVAL, CALENDAR & CADENCE EDITOR */}
              {pagesSubTab === 'events' && (
                <EventsPageCmsEditor
                  eventsData={eventsData}
                  setEventsData={setEventsData}
                  handleImageFileUpload={handleImageFileUpload}
                  uploadingKey={uploadingKey}
                  uploadProgress={uploadProgress}
                  galleryItems={galleryData.items || []}
                  orgId={activeOrgId}
                />
              )}
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 3: BRANDING & LOGOS
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'branding' && (
            <div className="space-y-6">
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <div className="border-b border-[#E2E5E2] pb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Palette className="w-4 h-4 text-[#087F5B]" />
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                      Brand Visual Identity &amp; Logos
                    </h3>
                  </div>
                  <span className="text-xs text-[#68736F] font-mono">Firebase Storage &bull; settings</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {(
                    [
                      {
                        key: 'logo-primary',
                        field: 'primaryLogoUrl',
                        label: 'Primary Brand Logo',
                        buttonText: 'Upload Primary Logo',
                        placeholder: 'https://... primary logo URL',
                        emptyLabel: 'Default Vector Crest',
                        accept: 'image/png,image/jpeg,image/webp,image/svg+xml,image/gif,.svg,.png,.jpg,.jpeg,.webp',
                        darkPreview: false,
                        isFavicon: false,
                      },
                      {
                        key: 'logo-alt',
                        field: 'alternateLogoUrl',
                        label: 'Alternate Logo (Dark Bg)',
                        buttonText: 'Upload Alt Logo',
                        placeholder: 'https://... alternate logo URL',
                        emptyLabel: 'Uses Primary or Crest',
                        accept: 'image/png,image/jpeg,image/webp,image/svg+xml,image/gif,.svg,.png,.jpg,.jpeg,.webp',
                        darkPreview: true,
                        isFavicon: false,
                      },
                      {
                        key: 'logo-mob',
                        field: 'mobileLogoUrl',
                        label: 'Mobile Drawer Crest',
                        buttonText: 'Upload Drawer Crest',
                        placeholder: 'https://... mobile crest URL',
                        emptyLabel: 'Uses Primary Logo',
                        accept: 'image/png,image/jpeg,image/webp,image/svg+xml,image/gif,.svg,.png,.jpg,.jpeg,.webp',
                        darkPreview: true,
                        isFavicon: false,
                      },
                      {
                        key: 'favicon',
                        field: 'faviconUrl',
                        label: 'Browser Favicon',
                        buttonText: 'Upload Favicon',
                        placeholder: '/favicon.ico or https://...',
                        emptyLabel: 'Default Tab Crest',
                        accept: '.ico,.svg,.png,.webp,image/x-icon,image/vnd.microsoft.icon,image/svg+xml,image/png',
                        darkPreview: false,
                        isFavicon: true,
                      },
                    ] as const
                  ).map((card) => {
                    const currentVal = settingsData[card.field] || '';
                    const isUploading = uploadingKey === card.key;
                    const pct = uploadProgress[card.key] || 0;
                    const cardError = uploadErrors[card.key];
                    return (
                      <div key={card.key} className="space-y-2.5 bg-stone-50/70 p-4 rounded-xl border border-[#E2E5E2] flex flex-col justify-between">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-semibold text-[#17201D]">{card.label}</label>
                            {currentVal && (
                              <button
                                type="button"
                                onClick={() => setSettingsData((prev) => ({ ...prev, [card.field]: '' }))}
                                className="text-[11px] font-medium text-stone-500 hover:text-red-600 transition-colors"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                          <div
                            className={`h-28 rounded-lg border flex flex-col items-center justify-center p-3 overflow-hidden relative ${
                              card.darkPreview
                                ? 'bg-[#0F3628] border-[#174D3A]'
                                : 'bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:10px_10px] bg-white border-[#E2E5E2]'
                            }`}
                          >
                            {currentVal ? (
                              <img
                                src={currentVal}
                                alt={card.label}
                                className={card.isFavicon ? 'w-8 h-8 object-contain' : 'max-h-full max-w-full object-contain'}
                              />
                            ) : (
                              <div className="flex flex-col items-center gap-1.5 text-center">
                                <span className={`font-semibold text-[11px] ${card.darkPreview ? 'text-[#E2EFE7]' : 'text-[#0F3628]'}`}>
                                  {card.emptyLabel}
                                </span>
                                <span className={`text-[10px] ${card.darkPreview ? 'text-white/50' : 'text-stone-400'}`}>
                                  Brand SVG fallback active
                                </span>
                              </div>
                            )}
                            {isUploading && (
                              <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center text-white text-xs font-semibold">
                                <span>Uploading {pct}%</span>
                              </div>
                            )}
                          </div>
                          <input
                            type={card.isFavicon ? 'text' : 'url'}
                            value={currentVal}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setSettingsData((prev) => ({ ...prev, [card.field]: nextVal }));
                            }}
                            placeholder={card.placeholder}
                            className="w-full bg-white border border-[#E2E5E2] rounded-lg px-2.5 py-1.5 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="w-full py-2 px-3 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold rounded-lg cursor-pointer border border-stone-200 shadow-xs transition-colors flex items-center justify-center gap-2">
                            <Upload className="w-3.5 h-3.5 text-[#087F5B]" />
                            <span>{isUploading ? `Uploading ${pct}%...` : card.buttonText}</span>
                            <input
                              type="file"
                              accept={card.accept}
                              className="hidden"
                              disabled={isUploading}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.currentTarget.value = '';
                                if (f) {
                                  handleImageFileUpload(f, card.key, (url) =>
                                    setSettingsData((prev) => ({ ...prev, [card.field]: url }))
                                  );
                                }
                              }}
                            />
                          </label>
                          {cardError ? (
                            <p className="text-[11px] text-red-600 leading-snug">{cardError}</p>
                          ) : (
                            <p className="text-[10px] text-[#68736F] text-center">
                              {card.isFavicon ? 'ICO, SVG, or PNG (up to 15MB)' : 'SVG, PNG, WEBP, or JPG (up to 15MB)'}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 4: NAVIGATION & LINKS
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'navigation' && (
            <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="border-b border-[#E2E5E2] pb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Compass className="w-4 h-4 text-[#087F5B]" />
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                    Floating Navigation Bar &amp; CTAs
                  </h3>
                </div>
                <span className="text-xs text-[#68736F] font-mono">egertonCms/navigation</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Brand Title</label>
                  <input
                    type="text"
                    value={navData.brandTitle || ''}
                    onChange={(e) => setNavData({ ...navData, brandTitle: e.target.value })}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Brand Subtitle</label>
                  <input
                    type="text"
                    value={navData.brandSubtitle || ''}
                    onChange={(e) => setNavData({ ...navData, brandSubtitle: e.target.value })}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Primary Nav CTA Text</label>
                  <input
                    type="text"
                    value={navData.primaryCtaText || ''}
                    onChange={(e) => setNavData({ ...navData, primaryCtaText: e.target.value })}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Primary Nav CTA Link</label>
                  <input
                    type="text"
                    value={navData.primaryCtaLink || ''}
                    onChange={(e) => setNavData({ ...navData, primaryCtaLink: e.target.value })}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                  />
                </div>
              </div>

              {/* Navigation Menu Items CRUD, Secondary CTA, Mobile Drawer Announcement & Logo */}
              <NavigationLinksCmsSection
                navData={navData}
                setNavData={setNavData}
                handleImageFileUpload={handleImageFileUpload}
                uploadingKey={uploadingKey}
              />
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 5: GALLERY MANAGEMENT
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'gallery' && (
            <div className="space-y-6 min-w-0 max-w-full">
              {/* 1. Gallery Page Header & Category Taxonomy Configuration */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <div className="border-b border-[#E2E5E2] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                      Public Gallery Page Intro &amp; Category Taxonomy
                    </h3>
                    <p className="text-xs text-[#68736F]">
                      Configure the heading, description, and filter categories displayed at the top of /egerton/gallery.
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#EAF7F2] text-[#087F5B] self-start sm:self-center">
                    Public Route: /egerton/gallery
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#68736F]">Hero Eyebrow Badge</label>
                    <input
                      type="text"
                      value={galleryData.heroBadge || ''}
                      onChange={(e) =>
                        setGalleryData((prev) => ({ ...prev, heroBadge: e.target.value }))
                      }
                      placeholder="Visual Chronicles - Njoro Highlands"
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#68736F]">Hero Headline</label>
                    <input
                      type="text"
                      value={galleryData.heroHeadline || ''}
                      onChange={(e) =>
                        setGalleryData((prev) => ({ ...prev, heroHeadline: e.target.value }))
                      }
                      placeholder="Moments Captured Across Rift Valley Trails."
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                    />
                  </div>

                  <div className="md:col-span-2 space-y-1">
                    <label className="text-xs font-semibold text-[#68736F]">
                      Gallery Supporting Description
                    </label>
                    <textarea
                      rows={2}
                      value={galleryData.heroDescription || ''}
                      onChange={(e) =>
                        setGalleryData((prev) => ({ ...prev, heroDescription: e.target.value }))
                      }
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                    />
                  </div>

                  {/* Gallery Hero Background Image + Scrim Controls */}
                  <div className="md:col-span-2 pt-3 border-t border-[#E2E5E2] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-bold uppercase tracking-wider text-[#17201D] block">
                          Gallery Page Hero Cover Photo
                        </label>
                        <p className="text-[11px] text-[#68736F]">
                          Displayed behind the Gallery hero headline. Leave blank to auto-select a Gallery Hero frame.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-[#17201D] text-xs font-semibold rounded-lg border border-stone-200 cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-[#087F5B]" />
                          <span>
                            {uploadingKey === 'gallery-hero-bg'
                              ? `${uploadProgress['gallery-hero-bg'] || 0}%`
                              : 'Upload Cover'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.currentTarget.value = '';
                              if (f) {
                                handleImageFileUpload(f, 'gallery-hero-bg', (url) =>
                                  setGalleryData((prev) => ({ ...prev, heroCoverImage: url }))
                                );
                              }
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setCmsGalleryPickerTarget('galleryHero')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#EAF7F2] hover:bg-[#D5EFE5] text-[#087F5B] text-xs font-semibold rounded-lg border border-[#BFE6D7] cursor-pointer"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>Choose from Gallery</span>
                        </button>
                        {galleryData.heroCoverImage && (
                          <button
                            type="button"
                            onClick={() =>
                              setGalleryData((prev) => ({ ...prev, heroCoverImage: '' }))
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-rose-50 text-rose-600 text-xs font-semibold rounded-lg border border-stone-200 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                      <div className="h-24 rounded-lg overflow-hidden bg-stone-200 border border-[#E2E5E2] flex items-center justify-center">
                        {galleryData.heroCoverImage &&
                        !isDisallowedImageHost(galleryData.heroCoverImage) ? (
                          <img
                            src={galleryData.heroCoverImage}
                            alt="Gallery hero preview"
                            className="w-full h-full object-cover"
                            style={{ objectPosition: galleryData.heroFocalPoint || 'center center' }}
                          />
                        ) : (
                          <span className="text-[11px] font-medium text-stone-500 px-2 text-center">
                            No Cover Set (Auto Gallery/Gradient)
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">
                          Image URL (Firebase Storage)
                        </label>
                        <input
                          type="url"
                          value={galleryData.heroCoverImage || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setGalleryData((prev) => ({ ...prev, heroCoverImage: val }));
                          }}
                          placeholder="https://firebasestorage.googleapis.com/..."
                          className="w-full bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">Focal Point</label>
                        <select
                          value={galleryData.heroFocalPoint || 'center center'}
                          onChange={(e) => {
                            const val = e.target.value;
                            setGalleryData((prev) => ({ ...prev, heroFocalPoint: val }));
                          }}
                          className="w-full bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                        >
                          <option value="center center">Center</option>
                          <option value="center top">Top Center</option>
                          <option value="center bottom">Bottom Center</option>
                          <option value="left center">Left Focus</option>
                          <option value="right center">Right Focus</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">Scrim Contrast</label>
                        <select
                          value={galleryData.heroContrastMode || 'auto'}
                          onChange={(e) => {
                            const val = e.target.value as HeroContrastMode;
                            setGalleryData((prev) => ({ ...prev, heroContrastMode: val }));
                          }}
                          className="w-full bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                        >
                          <option value="auto">Auto (Luminance)</option>
                          <option value="medium">Medium Scrim</option>
                          <option value="high">High Contrast Scrim</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Category Taxonomy Manager */}
                  <div className="md:col-span-2 pt-2 border-t border-[#E2E5E2] space-y-2.5">
                    <label className="text-xs font-semibold text-[#17201D] block">
                      Gallery Album Categories ({normalizedGalleryCategories.length})
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {normalizedGalleryCategories.map((cat) => (
                        <span
                          key={`tax-${cat}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-100 border border-[#E2E5E2] text-xs font-medium text-[#17201D]"
                        >
                          <span>{cat}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setGalleryData((prev) => ({
                                ...prev,
                                categories: [
                                  'All',
                                  ...normalizedGalleryCategories.filter((c) => c !== cat),
                                ],
                              }))
                            }
                            className="text-stone-400 hover:text-rose-600 cursor-pointer"
                            title={`Remove category ${cat}`}
                          >
                            &times;
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-2 max-w-md">
                      <input
                        type="text"
                        value={newGalleryCategoryInput}
                        onChange={(e) => setNewGalleryCategoryInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const val = newGalleryCategoryInput.trim();
                            if (!val || val.toLowerCase() === 'all') return;
                            if (!normalizedGalleryCategories.includes(val)) {
                              setGalleryData((prev) => ({
                                ...prev,
                                categories: ['All', ...normalizedGalleryCategories, val],
                              }));
                            }
                            setNewGalleryCategoryInput('');
                          }
                        }}
                        placeholder="Add new photo category..."
                        className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-stone-50 border border-[#E2E5E2] text-xs text-[#17201D] outline-none focus:bg-white focus:border-[#087F5B]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const val = newGalleryCategoryInput.trim();
                          if (!val || val.toLowerCase() === 'all') return;
                          if (!normalizedGalleryCategories.includes(val)) {
                            setGalleryData((prev) => ({
                              ...prev,
                              categories: ['All', ...normalizedGalleryCategories, val],
                            }));
                          }
                          setNewGalleryCategoryInput('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#087F5B] text-white text-xs font-semibold hover:bg-[#075E4A] cursor-pointer shrink-0"
                      >
                        Add Category
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Upload Controls, Bulk Uploader & Filter Toolbar */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <div className="border-b border-[#E2E5E2] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#17201D] flex flex-wrap items-center gap-2">
                      <Camera className="w-5 h-5 text-[#087F5B]" />
                      <span>Photo Chronicles &amp; Media Frames</span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20">
                        {galleryData.items?.length || 0} Photos
                      </span>
                    </h3>
                    <p className="text-[13px] text-[#68736F] mt-1">
                      Manage visual chronicles. All files reside in Firebase Storage (`organisations/{activeOrgId}/website/gallery`).
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBulkUploader(!showBulkUploader)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold uppercase tracking-wider shadow-xs transition-all cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>{showBulkUploader ? 'Close Bulk Queue' : 'Bulk Upload (up to 500)'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const newItem: GalleryMediaItem = {
                          id: `photo-${Date.now()}`,
                          title: 'New Trail Expedition Frame',
                          caption: 'Documenting riders on campus singletrack...',
                          altText: 'Egerton Campus Cruisers cyclists on campus singletrack trail',
                          category: normalizedGalleryCategories[0] || 'Expeditions',
                          imageUrl: '',
                          photographer: 'Student Media Marshal',
                          location: 'Egerton University Main Campus',
                          aspectRatio: 'landscape',
                          focalPoint: 'center center',
                          placements: ['gallery_only'],
                          featured: false,
                          isPublished: true,
                          order: (galleryData.items?.length || 0) + 1,
                          createdAt: new Date().toISOString(),
                        };
                        setGalleryData((prev) => ({ ...prev, items: [newItem, ...(prev.items || [])] }));
                        showToast('Added photo slot to top of gallery.');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold uppercase tracking-wider border border-stone-200 shadow-xs cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#087F5B]" />
                      <span>Add Single Frame</span>
                    </button>
                  </div>
                </div>

                {/* Bulk Uploader Box */}
                {showBulkUploader && (
                  <div className="pt-2">
                    <BulkGalleryUploader
                      categories={normalizedGalleryCategories}
                      userEmail={user?.email || undefined}
                      orgId={activeOrgId}
                      onUploadSuccess={(newItems) => {
                        setGalleryData((prev) => ({
                          ...prev,
                          items: [...newItems, ...(prev.items || [])],
                        }));
                        showToast(`Successfully uploaded ${newItems.length} photos.`);
                        setShowBulkUploader(false);
                      }}
                      onClose={() => setShowBulkUploader(false)}
                    />
                  </div>
                )}

                {/* Filters & Search Row — Deduplicated Category Keys */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 min-w-0">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 sm:pb-0 min-w-0 max-w-full">
                    {galleryFilterTabs.map((cat) => {
                      const count =
                        cat === 'All'
                          ? galleryData.items?.length || 0
                          : (galleryData.items || []).filter((i) => i.category === cat).length;
                      return (
                        <button
                          key={`gal-filter-${cat}`}
                          type="button"
                          onClick={() => setGalleryCategoryFilter(cat)}
                          className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer ${
                            galleryCategoryFilter === cat
                              ? 'bg-[#087F5B] text-white'
                              : 'bg-white text-stone-700 hover:bg-stone-50 border border-[#E2E5E2]'
                          }`}
                        >
                          <span>{cat}</span>
                          <span className="text-[10px] opacity-75">({count})</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative w-full sm:w-64 shrink-0">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={gallerySearchQuery}
                      onChange={(e) => setGallerySearchQuery(e.target.value)}
                      placeholder="Search photos..."
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl pl-8 pr-3 py-1.5 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Gallery Items Grid */}
              <div className="space-y-3 min-w-0">
                {filteredGalleryItems.length === 0 ? (
                  <div className="p-10 text-center bg-white border border-[#E2E5E2] rounded-xl text-stone-500 text-sm">
                    No photo frames match your current filter or search criteria.
                  </div>
                ) : (
                  filteredGalleryItems.map((item) => {
                    const uploadKey = `gallery_photo_${item.id}`;
                    const heroReady = isHeroEligibleMedia(item);
                    const hasValidUrl = Boolean(item.imageUrl && !isDisallowedImageHost(item.imageUrl));
                    const currentPlacements = Array.isArray(item.placements) ? item.placements : [];
                    const updateItem = (patch: Partial<GalleryMediaItem>) => {
                      setGalleryData((prev) => ({
                        ...prev,
                        items: (prev.items || []).map((entry) =>
                          entry.id === item.id ? { ...entry, ...patch } : entry
                        ),
                      }));
                    };
                    return (
                      <div
                        key={item.id}
                        className="bg-white border border-[#E2E5E2] rounded-xl p-4 flex flex-col md:flex-row gap-4 items-start shadow-[0_1px_2px_rgba(0,0,0,0.02)] min-w-0"
                      >
                        <div className="w-full md:w-48 shrink-0 space-y-2">
                          <div className="relative aspect-[4/3] rounded-lg overflow-hidden bg-stone-100 border border-[#E2E5E2] flex items-center justify-center">
                            {hasValidUrl ? (
                              <img
                                src={item.imageUrl}
                                alt={item.altText || item.title}
                                className="w-full h-full object-cover"
                                style={{ objectPosition: item.focalPoint || 'center center' }}
                              />
                            ) : (
                              <div className="flex flex-col items-center justify-center gap-1 p-3 text-center text-stone-400">
                                <ImageIcon className="w-6 h-6" />
                                <span className="text-[11px] font-medium">
                                  Upload photo to Firebase Storage
                                </span>
                              </div>
                            )}
                            {heroReady && (
                              <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#087F5B]/95 text-white text-[10px] font-semibold shadow-xs">
                                <Sparkles className="w-2.5 h-2.5" />
                                <span>Hero Ready</span>
                              </span>
                            )}
                          </div>

                          {(item.width && item.height) || typeof item.luminance === 'number' ? (
                            <div className="flex items-center justify-between text-[10px] text-[#68736F] px-1">
                              <span>
                                {item.width && item.height ? `${item.width}x${item.height}px` : item.aspectRatio}
                              </span>
                              {typeof item.luminance === 'number' && (
                                <span>Lum {Math.round(item.luminance * 100)}%</span>
                              )}
                            </div>
                          ) : null}

                          <label className="flex items-center justify-center gap-1.5 w-full py-1.5 px-3 rounded-lg bg-white hover:bg-stone-50 text-xs text-stone-700 border border-stone-200 cursor-pointer shadow-xs transition-colors text-center">
                            <Upload className="w-3.5 h-3.5 text-[#087F5B]" />
                            <span>{uploadingKey === uploadKey ? `${uploadProgress[uploadKey] || 0}%` : 'Replace Photo'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.currentTarget.value = '';
                                if (file) {
                                  handleImageFileUpload(
                                    file,
                                    uploadKey,
                                    (url) => updateItem({ imageUrl: url }),
                                    (meta) => {
                                      const ratio = meta.width && meta.height ? meta.width / meta.height : 1;
                                      const derivedAspect: GalleryMediaItem['aspectRatio'] =
                                        ratio >= 1.7 ? 'wide' : ratio >= 1.15 ? 'landscape' : ratio <= 0.85 ? 'portrait' : 'square';
                                      updateItem({
                                        width: meta.width,
                                        height: meta.height,
                                        luminance: meta.luminance,
                                        aspectRatio: derivedAspect,
                                      });
                                    }
                                  );
                                }
                              }}
                            />
                          </label>
                        </div>

                        <div className="flex-1 w-full min-w-0 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            <div className="space-y-1 sm:col-span-2">
                              <label className="text-[11px] font-semibold text-[#68736F]">Photo Title</label>
                              <input
                                type="text"
                                value={item.title}
                                onChange={(e) => updateItem({ title: e.target.value })}
                                className="w-full bg-stone-50/60 border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-[#68736F]">Category</label>
                              <select
                                value={item.category}
                                onChange={(e) => updateItem({ category: e.target.value })}
                                className="w-full bg-stone-50/60 border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                              >
                                {normalizedGalleryCategories.map((cat) => (
                                  <option key={`opt-${item.id}-${cat}`} value={cat}>{cat}</option>
                                ))}
                              </select>
                            </div>

                            <div className="space-y-1 sm:col-span-3">
                              <label className="text-[11px] font-semibold text-[#68736F]">Caption / Narrative</label>
                              <textarea
                                rows={2}
                                value={item.caption}
                                onChange={(e) => updateItem({ caption: e.target.value })}
                                className="w-full bg-stone-50/60 border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-[#68736F]">Alt Text (Accessibility &amp; SEO)</label>
                              <input
                                type="text"
                                value={item.altText || ''}
                                onChange={(e) => updateItem({ altText: e.target.value })}
                                placeholder="Describe cyclists, location, and lighting..."
                                className="w-full bg-stone-50/60 border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-[#68736F]">Photographer</label>
                              <input
                                type="text"
                                value={item.photographer || ''}
                                onChange={(e) => updateItem({ photographer: e.target.value })}
                                className="w-full bg-stone-50/60 border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-[#68736F]">Location</label>
                              <input
                                type="text"
                                value={item.location || ''}
                                onChange={(e) => updateItem({ location: e.target.value })}
                                className="w-full bg-stone-50/60 border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-[#68736F]">Focal Point</label>
                              <select
                                value={item.focalPoint || 'center center'}
                                onChange={(e) => updateItem({ focalPoint: e.target.value })}
                                className="w-full bg-stone-50/60 border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                              >
                                <option value="center center">Center</option>
                                <option value="center top">Top Center</option>
                                <option value="center bottom">Bottom Center</option>
                                <option value="left center">Left Focus</option>
                                <option value="right center">Right Focus</option>
                              </select>
                            </div>

                            <div className="sm:col-span-2 space-y-1">
                              <label className="text-[11px] font-semibold text-[#68736F] block">
                                Eligible Hero &amp; Banner Placements
                              </label>
                              <div className="flex flex-wrap gap-1.5">
                                {GALLERY_PLACEMENT_LABELS.map((place) => {
                                  const checked = currentPlacements.includes(place.key);
                                  return (
                                    <label
                                      key={`${item.id}-place-${place.key}`}
                                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                                        checked
                                          ? 'bg-[#EAF7F2] border-[#087F5B]/40 text-[#087F5B]'
                                          : 'bg-stone-50 border-[#E2E5E2] text-[#68736F]'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) => {
                                          const base = currentPlacements.filter((p) => p !== 'gallery_only');
                                          const next = e.target.checked
                                            ? Array.from(new Set([...base, place.key]))
                                            : base.filter((p) => p !== place.key);
                                          updateItem({
                                            placements: (next.length > 0 ? next : ['gallery_only']) as GalleryPlacement[],
                                          });
                                        }}
                                        className="rounded border-[#E2E5E2] text-[#087F5B] focus:ring-[#087F5B]"
                                      />
                                      <span>{place.label}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-3 sm:col-span-3 border-t border-[#E2E5E2]/60">
                              <label className="flex items-center gap-2 cursor-pointer text-xs text-[#17201D]">
                                <input
                                  type="checkbox"
                                  checked={item.isPublished !== false}
                                  onChange={(e) => updateItem({ isPublished: e.target.checked })}
                                  className="rounded border-[#E2E5E2] text-[#087F5B] focus:ring-[#087F5B]"
                                />
                                <span>Published</span>
                              </label>

                              <button
                                type="button"
                                onClick={() => initiateDeleteGalleryItem(item)}
                                className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-stone-100 cursor-pointer transition-colors"
                                title="Delete photo"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 6: BLOG & STORIES
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'blog' && (
            <div className="space-y-6 min-w-0 max-w-full">
              {/* 1. Public Blog Page Hero & Newsletter Banner Settings */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <div className="border-b border-[#E2E5E2] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                      Public Stories &amp; Blog Page Intro &amp; Newsletter CTA
                    </h3>
                    <p className="text-xs text-[#68736F]">
                      Configure the page heading, supporting description, and bottom newsletter banner on /egerton/blog.
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#EAF7F2] text-[#087F5B] self-start sm:self-center">
                    Public Route: /egerton/blog
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#68736F]">Blog Hero Badge</label>
                    <input
                      type="text"
                      value={blogData.heroBadge || ''}
                      onChange={(e) => setBlogData((prev) => ({ ...prev, heroBadge: e.target.value }))}
                      placeholder="The Cruiser Dispatch & Stories"
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#68736F]">Blog Hero Headline</label>
                    <input
                      type="text"
                      value={blogData.heroHeadline || ''}
                      onChange={(e) =>
                        setBlogData((prev) => ({ ...prev, heroHeadline: e.target.value }))
                      }
                      placeholder="Highland Chronicles, Trail Wisdom & Club Dispatches."
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                    />
                  </div>

                  <div className="md:col-span-2 space-y-1">
                    <label className="text-xs font-semibold text-[#68736F]">
                      Blog Hero Supporting Description
                    </label>
                    <textarea
                      rows={2}
                      value={blogData.heroDescription || ''}
                      onChange={(e) =>
                        setBlogData((prev) => ({ ...prev, heroDescription: e.target.value }))
                      }
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                    />
                  </div>

                  {/* Blog Hero Background & Adaptive Scrim Controls */}
                  <div className="md:col-span-2 p-4 rounded-xl bg-stone-50/70 border border-[#E2E5E2] space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-semibold text-[#17201D] block">
                          Blog &amp; Stories Hero Background Photo
                        </label>
                        <p className="text-[11px] text-[#68736F]">
                          Pick a landscape photo from Firebase Gallery or upload directly for /egerton/blog.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold rounded-lg border border-stone-200 cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-[#087F5B]" />
                          <span>
                            {uploadingKey === 'blog-hero-bg'
                              ? `${uploadProgress['blog-hero-bg'] || 0}%`
                              : 'Upload Hero'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.currentTarget.value = '';
                              if (f) {
                                handleImageFileUpload(f, 'blog-hero-bg', (url) =>
                                  setBlogData((prev) => ({ ...prev, heroBackgroundImage: url }))
                                );
                              }
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setCmsGalleryPickerTarget('blogHero')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#EAF7F2] hover:bg-[#D5EFE5] text-[#087F5B] text-xs font-semibold rounded-lg border border-[#BFE6D7] cursor-pointer"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>Choose from Gallery</span>
                        </button>
                        {blogData.heroBackgroundImage && (
                          <button
                            type="button"
                            onClick={() =>
                              setBlogData((prev) => ({ ...prev, heroBackgroundImage: '' }))
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-rose-50 text-rose-600 text-xs font-semibold rounded-lg border border-stone-200 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
                      <div className="h-24 rounded-lg overflow-hidden bg-stone-200 border border-[#E2E5E2] flex items-center justify-center">
                        {blogData.heroBackgroundImage &&
                        !isDisallowedImageHost(blogData.heroBackgroundImage) ? (
                          <img
                            src={blogData.heroBackgroundImage}
                            alt="Blog hero preview"
                            className="w-full h-full object-cover"
                            style={{ objectPosition: blogData.heroFocalPoint || 'center center' }}
                          />
                        ) : (
                          <span className="text-[11px] font-medium text-stone-500 px-2 text-center">
                            No Hero Image (Gallery/Gradient Fallback)
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">
                          Image URL (Firebase Storage)
                        </label>
                        <input
                          type="url"
                          value={blogData.heroBackgroundImage || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setBlogData((prev) => ({ ...prev, heroBackgroundImage: val }));
                          }}
                          placeholder="https://firebasestorage.googleapis.com/..."
                          className="w-full bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">Focal Point</label>
                        <select
                          value={blogData.heroFocalPoint || 'center center'}
                          onChange={(e) => {
                            const val = e.target.value;
                            setBlogData((prev) => ({ ...prev, heroFocalPoint: val }));
                          }}
                          className="w-full bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                        >
                          <option value="center center">Center</option>
                          <option value="center top">Top Center</option>
                          <option value="center bottom">Bottom Center</option>
                          <option value="left center">Left Focus</option>
                          <option value="right center">Right Focus</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-[#68736F]">Scrim Contrast</label>
                        <select
                          value={blogData.heroContrastMode || 'auto'}
                          onChange={(e) => {
                            const val = e.target.value as HeroContrastMode;
                            setBlogData((prev) => ({ ...prev, heroContrastMode: val }));
                          }}
                          className="w-full bg-white border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs text-[#17201D]"
                        >
                          <option value="auto">Auto (Luminance)</option>
                          <option value="medium">Medium Scrim</option>
                          <option value="high">High Contrast Scrim</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="md:col-span-2 pt-3 border-t border-[#E2E5E2] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#17201D]">
                        Editorial Category Taxonomy ({normalizedBlogCategories.length - 1} Categories)
                      </label>
                      <span className="text-[11px] text-[#68736F]">
                        Note: &ldquo;All&rdquo; is reserved automatically for the public filter tab.
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {normalizedBlogCategories
                        .filter((cat) => cat.toLowerCase() !== 'all')
                        .map((cat) => (
                          <span
                            key={`blog-tax-${cat}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold border border-[#087F5B]/20"
                          >
                            <span>{cat}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setBlogData((prev) => ({
                                  ...prev,
                                  categories: (prev.categories || []).filter(
                                    (c) => c.toLowerCase() !== cat.toLowerCase()
                                  ),
                                }))
                              }
                              className="text-[#087F5B]/70 hover:text-rose-600 font-bold cursor-pointer"
                              title={`Remove category ${cat}`}
                            >
                              &times;
                            </button>
                          </span>
                        ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Header & Metrics Strip */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-4 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <div className="border-b border-[#E2E5E2] pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#17201D] flex flex-wrap items-center gap-2">
                      <BookOpen className="w-5 h-5 text-[#087F5B]" />
                      <span>Rider Chronicles &amp; Editorial Studio</span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20">
                        {blogData.posts?.length || 0} Total Articles
                      </span>
                    </h3>
                    <p className="text-[13px] text-[#68736F] mt-1">
                      Compose, edit, and publish trail dispatches, technical maintenance guides, and community bulletins.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingBlogPost(null);
                      setShowBlogEditor(true);
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold uppercase tracking-wider shadow-xs transition-all cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create New Article</span>
                  </button>
                </div>

                {/* Editorial Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-stone-50 border border-[#E2E5E2] rounded-xl p-3">
                    <span className="text-[11px] font-semibold text-[#68736F] uppercase tracking-wider block">
                      Published Live
                    </span>
                    <span className="text-xl font-bold text-[#087F5B]">
                      {(blogData.posts || []).filter((p) => p.status === 'published').length}
                    </span>
                  </div>

                  <div className="bg-stone-50 border border-[#E2E5E2] rounded-xl p-3">
                    <span className="text-[11px] font-semibold text-[#68736F] uppercase tracking-wider block">
                      Private Drafts
                    </span>
                    <span className="text-xl font-bold text-[#F47A20]">
                      {(blogData.posts || []).filter((p) => p.status === 'draft').length}
                    </span>
                  </div>

                  <div className="bg-stone-50 border border-[#E2E5E2] rounded-xl p-3">
                    <span className="text-[11px] font-semibold text-[#68736F] uppercase tracking-wider block">
                      Pending Draft Edits
                    </span>
                    <span className="text-xl font-bold text-amber-600">
                      {(blogData.posts || []).filter((p) => p.hasDraftChanges).length}
                    </span>
                  </div>

                  <div className="bg-stone-50 border border-[#E2E5E2] rounded-xl p-3">
                    <span className="text-[11px] font-semibold text-[#68736F] uppercase tracking-wider block">
                      Scheduled Posts
                    </span>
                    <span className="text-xl font-bold text-[#2563A6]">
                      {(blogData.posts || []).filter((p) => p.status === 'scheduled').length}
                    </span>
                  </div>
                </div>

                {/* Filter & Search Bar */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-[#E2E5E2] min-w-0">
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 min-w-0 max-w-full">
                    {[
                      { key: 'all', label: 'All Articles' },
                      { key: 'published', label: 'Published Live' },
                      { key: 'draft', label: 'Drafts' },
                      { key: 'scheduled', label: 'Scheduled' },
                    ].map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setBlogStatusFilter(tab.key as any)}
                        className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          blogStatusFilter === tab.key
                            ? 'bg-[#087F5B] text-white shadow-xs'
                            : 'bg-white text-stone-700 hover:bg-stone-50 border border-[#E2E5E2]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <select
                      value={blogCategoryFilter}
                      onChange={(e) => setBlogCategoryFilter(e.target.value)}
                      className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D] font-medium outline-none focus:border-[#087F5B]"
                    >
                      <option value="all">All Categories</option>
                      {normalizedBlogCategories.map((cat) => (
                        <option key={`blog-cat-filter-${cat}`} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>

                    <div className="relative w-full sm:w-56">
                      <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={blogSearchQuery}
                        onChange={(e) => setBlogSearchQuery(e.target.value)}
                        placeholder="Search articles..."
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl pl-8 pr-3 py-1.5 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Articles Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredBlogPosts.length === 0 ? (
                  <div className="md:col-span-2 p-12 text-center bg-white border border-[#E2E5E2] rounded-xl text-stone-500 text-sm space-y-3">
                    <BookOpen className="w-8 h-8 text-stone-300 mx-auto" />
                    <p className="font-semibold text-stone-700">No articles found matching your filters.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBlogPost(null);
                        setShowBlogEditor(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#087F5B] text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Create New Article</span>
                    </button>
                  </div>
                ) : (
                  filteredBlogPosts.map((post) => (
                    <div
                      key={post.id}
                      className="bg-white border border-[#E2E5E2] rounded-xl p-5 space-y-4 hover:border-stone-300 transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex flex-col justify-between"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                post.status === 'published'
                                  ? 'bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20'
                                  : post.status === 'scheduled'
                                  ? 'bg-[#EEF4FA] text-[#2563A6] border border-[#2563A6]/10'
                                  : 'bg-[#FFF6E3] text-[#B7791F] border border-[#B7791F]/20'
                              }`}
                            >
                              {post.status}
                            </span>

                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-stone-100 text-stone-600">
                              {post.postType || 'Story'}
                            </span>

                            {post.hasDraftChanges && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-300">
                                Draft Edits Pending
                              </span>
                            )}
                          </div>

                          <span className="text-xs text-[#68736F] font-medium">{post.readTime}</span>
                        </div>

                        <div className="flex gap-4 items-start">
                          <div className="w-20 h-20 rounded-xl overflow-hidden bg-stone-100 border border-[#E2E5E2] shrink-0">
                            <img src={post.coverImage} alt={post.title} className="w-full h-full object-cover" />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <span className="text-[10px] font-bold text-[#087F5B] uppercase tracking-wider">
                              {post.category}
                            </span>
                            <h4 className="text-sm font-semibold text-[#17201D] line-clamp-1">{post.title}</h4>
                            <p className="text-xs text-[#68736F] line-clamp-2 leading-relaxed">{post.excerpt}</p>
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-[#E2E5E2] pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#68736F]">
                        <div>
                          <span>By <strong className="text-[#17201D]">{post.authorName}</strong></span>
                          <span className="mx-1.5">•</span>
                          <span>{post.publishDate}</span>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                          {/* Live or Preview Link */}
                          <a
                            href={
                              post.status === 'published'
                                ? `/egerton/blog/${post.slug}`
                                : `/egerton/blog/${post.slug}?preview=true`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-50 hover:bg-stone-100 text-stone-700 text-xs font-semibold cursor-pointer transition-colors border border-stone-200"
                            title="Open Preview"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-stone-500" />
                            <span>Preview</span>
                          </a>

                          {/* Quick Publish / Unpublish Toggle */}
                          {post.status === 'published' ? (
                            <button
                              type="button"
                              onClick={async () => {
                                if (confirm(`Unpublish article "${post.title}"? It will be removed from public view.`)) {
                                  const unpublished = await unpublishBlogPost(post.id, user?.email || undefined, activeOrgId);
                                  if (unpublished) {
                                    setBlogData((prev) => ({
                                      ...prev,
                                      posts: prev.posts.map((p) => (p.id === post.id ? unpublished : p)),
                                    }));
                                    showToast('Article unpublished.');
                                  }
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold cursor-pointer transition-colors border border-amber-200"
                            >
                              Unpublish
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                const published = await saveBlogPost(post, user?.email || undefined, activeOrgId, true);
                                setBlogData((prev) => ({
                                  ...prev,
                                  posts: prev.posts.map((p) => (p.id === post.id ? published : p)),
                                }));
                                showToast(`Article "${post.title}" published live!`);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer transition-colors border border-emerald-200"
                            >
                              Publish Live
                            </button>
                          )}

                          {/* Edit in Studio */}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBlogPost(post);
                              setShowBlogEditor(true);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold cursor-pointer transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit Studio</span>
                          </button>

                          {/* Delete */}
                          <button
                            type="button"
                            onClick={async () => {
                              if (confirm(`Delete article "${post.title}"? This cannot be undone.`)) {
                                await deleteBlogPost(post.id, user?.email || undefined, activeOrgId);
                                setBlogData((prev) => ({
                                  ...prev,
                                  posts: prev.posts.filter((p) => p.id !== post.id),
                                }));
                                showToast('Article deleted.');
                              }
                            }}
                            className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                            title="Delete article"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {showBlogEditor && (
                <GoogleDocsBlogEditor
                  initialPost={editingBlogPost}
                  userEmail={user?.email || undefined}
                  orgId={activeOrgId}
                  onSave={(savedPost) => {
                    const existingIdx = (blogData.posts || []).findIndex(
                      (p) => p.id === savedPost.id || (p.slug && p.slug === savedPost.slug)
                    );
                    let updated: BlogPostItem[];
                    if (existingIdx >= 0) {
                      updated = [...(blogData.posts || [])];
                      updated[existingIdx] = savedPost;
                    } else {
                      updated = [savedPost, ...(blogData.posts || [])];
                    }
                    setBlogData({ ...blogData, posts: updated });
                    showToast(`Article "${savedPost.title}" saved.`);
                  }}
                  onClose={() => {
                    setShowBlogEditor(false);
                    setEditingBlogPost(null);
                  }}
                />
              )}
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 7: FOOTER & DISPATCH CONTACTS
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'footer' && (
            <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <div className="border-b border-[#E2E5E2] pb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#087F5B]" />
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                    Footer &amp; Student Dispatch Hotlines
                  </h3>
                </div>
                <span className="text-xs text-[#68736F] font-mono">egertonCms/footer</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2 space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Brand Manifesto Quote</label>
                  <input
                    type="text"
                    value={footerData.brandQuote || ''}
                    onChange={(e) => setFooterData({ ...footerData, brandQuote: e.target.value })}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Campus Emergency Hotline</label>
                  <input
                    type="text"
                    value={footerData.emergencyContactCampus || ''}
                    onChange={(e) => setFooterData({ ...footerData, emergencyContactCampus: e.target.value })}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Medical Dispatch Line</label>
                  <input
                    type="text"
                    value={footerData.emergencyContactMedical || ''}
                    onChange={(e) => setFooterData({ ...footerData, emergencyContactMedical: e.target.value })}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">WhatsApp Rider Hotline</label>
                  <input
                    type="text"
                    value={footerData.whatsappHotline || ''}
                    onChange={(e) => setFooterData({ ...footerData, whatsappHotline: e.target.value })}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#68736F]">Copyright Statement</label>
                  <input
                    type="text"
                    value={footerData.copyrightText || ''}
                    onChange={(e) => setFooterData({ ...footerData, copyrightText: e.target.value })}
                    className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                  />
                </div>

                {/* Top Banner Dispatch Notice */}
                <div className="md:col-span-2 pt-4 border-t border-[#E2E5E2] space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#087F5B]">
                    Top Banner Dispatch Notice
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Notice Badge</label>
                      <input
                        type="text"
                        value={footerData.topBannerBadge || ''}
                        onChange={(e) => setFooterData({ ...footerData, topBannerBadge: e.target.value })}
                        placeholder="Next Group Expedition:"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Notice Text</label>
                      <input
                        type="text"
                        value={footerData.topBannerNotice || ''}
                        onChange={(e) => setFooterData({ ...footerData, topBannerNotice: e.target.value })}
                        placeholder="Saturday 06:30 AM at Gate A Archways • Escort Marshals Provided"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Notice Button Text</label>
                      <input
                        type="text"
                        value={footerData.topBannerButtonText || ''}
                        onChange={(e) => setFooterData({ ...footerData, topBannerButtonText: e.target.value })}
                        placeholder="Book Loaner Bike"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Notice Button URL</label>
                      <input
                        type="text"
                        value={footerData.topBannerButtonLink || ''}
                        onChange={(e) => setFooterData({ ...footerData, topBannerButtonLink: e.target.value })}
                        placeholder="/portal/egerton"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>
                  </div>
                </div>

                {/* Location & Station Operating Details */}
                <div className="md:col-span-2 pt-4 border-t border-[#E2E5E2] space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#087F5B]">
                    Station Location &amp; Coordinates
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Station Address</label>
                      <input
                        type="text"
                        value={footerData.locationAddress || ''}
                        onChange={(e) => setFooterData({ ...footerData, locationAddress: e.target.value })}
                        placeholder="Njoro Main Campus, Nakuru County, Kenya"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Coordinates &amp; Altitude</label>
                      <input
                        type="text"
                        value={footerData.locationCoordinates || ''}
                        onChange={(e) => setFooterData({ ...footerData, locationCoordinates: e.target.value })}
                        placeholder="(0.3689° S, 35.9324° E • Elevation 2,238m ASL)"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Station Operating Hours</label>
                      <input
                        type="text"
                        value={footerData.stationHours || ''}
                        onChange={(e) => setFooterData({ ...footerData, stationHours: e.target.value })}
                        placeholder="Station Hours: Daily 07:00 – 19:30 EAT"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>
                  </div>
                </div>

                {/* Emergency Standby Card Settings */}
                <div className="md:col-span-2 pt-4 border-t border-[#E2E5E2] space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#087F5B]">
                    Footer Standby Dispatch Box
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Dispatch Card Title</label>
                      <input
                        type="text"
                        value={footerData.dispatchTitle || ''}
                        onChange={(e) => setFooterData({ ...footerData, dispatchTitle: e.target.value })}
                        placeholder="Student Safety & Emergency Contacts"
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Dispatch Button (Text / Link)</label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={footerData.dispatchButtonText || ''}
                          onChange={(e) => setFooterData({ ...footerData, dispatchButtonText: e.target.value })}
                          placeholder="Student Sign Up & Rentals"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                        />
                        <input
                          type="text"
                          value={footerData.dispatchButtonLink || ''}
                          onChange={(e) => setFooterData({ ...footerData, dispatchButtonLink: e.target.value })}
                          placeholder="/portal/egerton"
                          className="bg-white border border-[#E2E5E2] rounded-xl px-3 py-1.5 text-xs text-[#17201D]"
                        />
                      </div>
                    </div>
                    <div className="md:col-span-2 space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Dispatch Card Description</label>
                      <textarea
                        rows={2}
                        value={footerData.dispatchDescription || ''}
                        onChange={(e) => setFooterData({ ...footerData, dispatchDescription: e.target.value })}
                        placeholder="Immediate radio dispatch for mechanical sweepers, roadside first-aid marshals..."
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer Columns, Links, Bottom Utility Links & Social Channels CRUD */}
              <FooterColumnsCmsSection
                footerData={footerData}
                setFooterData={setFooterData}
              />
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 8: SEO & SOCIAL SHARING CARDS
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'seo' && (
            <div className="space-y-6">
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <div className="border-b border-[#E2E5E2] pb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Search className="w-4 h-4 text-[#087F5B]" />
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                      Search Engine Optimization (SEO) &amp; Google Preview
                    </h3>
                  </div>
                  <span className="text-xs text-[#68736F] font-mono">SERP Simulator</span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-[#68736F]">Meta Title</label>
                        <span className="text-[10px] font-mono text-[#68736F]">{settingsData.metaTitle?.length || 0} / 60</span>
                      </div>
                      <input
                        type="text"
                        value={settingsData.metaTitle || ''}
                        onChange={(e) => setSettingsData({ ...settingsData, metaTitle: e.target.value })}
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-[#68736F]">Meta Description</label>
                        <span className="text-[10px] font-mono text-[#68736F]">{settingsData.metaDescription?.length || 0} / 160</span>
                      </div>
                      <textarea
                        rows={3}
                        value={settingsData.metaDescription || ''}
                        onChange={(e) => setSettingsData({ ...settingsData, metaDescription: e.target.value })}
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-[#68736F]">Canonical Base URL</label>
                      <input
                        type="url"
                        value={settingsData.canonicalUrl || ''}
                        onChange={(e) => setSettingsData({ ...settingsData, canonicalUrl: e.target.value })}
                        className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D] font-mono"
                      />
                    </div>
                  </div>

                  {/* Search Card Mockup */}
                  <div className="space-y-3 bg-stone-50/70 p-4 rounded-xl border border-[#E2E5E2] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <Globe className="w-4 h-4 text-[#2563A6]" />
                        <span className="text-xs font-semibold uppercase tracking-wider text-[#2563A6]">Google Search Preview</span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-white border border-[#E2E5E2] space-y-1">
                        <span className="text-[11px] text-stone-500 block">{settingsData.canonicalUrl || 'https://cycleflow.co.ke/egerton'}</span>
                        <h4 className="text-base text-[#1a0dab] font-medium line-clamp-1">{settingsData.metaTitle || 'Egerton Campus Cruisers'}</h4>
                        <p className="text-xs text-[#4d5156] line-clamp-2">{settingsData.metaDescription || 'Student cycling collective in Njoro.'}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Social Sharing OpenGraph Card */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <div className="border-b border-[#E2E5E2] pb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Share2 className="w-4 h-4 text-[#087F5B]" />
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">OpenGraph Social Share Card</h3>
                  </div>
                  <span className="text-xs text-[#68736F]">1200 x 630 px</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <input
                      type="url"
                      value={settingsData.ogImageUrl || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSettingsData((prev) => ({ ...prev, ogImageUrl: val }));
                      }}
                      placeholder="https://... 1200x630 share image"
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl px-3.5 py-2 text-sm text-[#17201D]"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-2 px-4 py-2 bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold rounded-xl cursor-pointer border border-stone-200 shadow-xs transition-colors">
                        <Upload className="w-4 h-4 text-[#087F5B]" />
                        <span>Upload Social Share Banner</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.currentTarget.value = '';
                            if (f) {
                              handleImageFileUpload(f, 'og-image', (url) =>
                                setSettingsData((prev) => ({ ...prev, ogImageUrl: url }))
                              );
                            }
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setCmsGalleryPickerTarget('seoOg')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#EAF7F2] hover:bg-[#D5EFE5] text-[#087F5B] text-xs font-semibold rounded-xl border border-[#BFE6D7] transition-colors cursor-pointer"
                      >
                        <ImageIcon className="w-4 h-4" />
                        <span>Choose from Gallery</span>
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl overflow-hidden border border-[#E2E5E2] bg-stone-50">
                    <div className="h-32 bg-stone-100 relative">
                      {settingsData.ogImageUrl && (
                        <img src={settingsData.ogImageUrl} alt="OG Preview" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <div className="p-3">
                      <h5 className="text-xs font-semibold text-[#17201D] truncate">{settingsData.metaTitle || 'Egerton Campus Cruisers'}</h5>
                      <p className="text-[11px] text-[#68736F] line-clamp-1">{settingsData.metaDescription}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 9: DRAFTS & PUBLISHING
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'drafts' && (
            <div className="space-y-6">
              <div className="bg-[#EAF7F2] border border-[#087F5B]/20 rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#087F5B]" />
                    <h3 className="text-base font-semibold text-[#17201D]">Staging Drafts &amp; Live Deployment</h3>
                  </div>
                  <p className="text-xs sm:text-sm text-[#087F5B]/90 max-w-2xl leading-relaxed">
                    Preview changes safely in staging before pushing live. When you are ready, publish all pages to the public website with one click.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    try {
                      setSaving(true);
                      await Promise.all([
                        publishCmsDraft('home', user?.email || undefined),
                        publishCmsDraft('about', user?.email || undefined),
                        publishCmsDraft('rides', user?.email || undefined),
                        publishCmsDraft('events', user?.email || undefined),
                        publishCmsDraft('navigation', user?.email || undefined),
                        publishCmsDraft('footer', user?.email || undefined),
                        publishCmsDraft('gallery', user?.email || undefined),
                        publishCmsDraft('blog', user?.email || undefined),
                        publishCmsDraft('settings', user?.email || undefined),
                      ]);
                      await loadAllCmsContent();
                      showToast('All page drafts successfully published live.');
                    } catch (err: any) {
                      alert('Publish failed: ' + err?.message);
                    } finally {
                      setSaving(false);
                    }
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold uppercase tracking-wider shadow-xs transition-all cursor-pointer shrink-0"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Publish All Drafts Live</span>
                </button>
              </div>

              {/* Draft Status Matrix */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[#68736F]">
                  Page Draft Synchronization Matrix
                </h4>

                <div className="space-y-2">
                  {[
                    { key: 'home', label: 'Homepage Content (/egerton)' },
                    { key: 'about', label: 'About Us & Leadership (/egerton/about)' },
                    { key: 'rides', label: 'Trails & Signature Routes (/egerton/rides)' },
                    { key: 'events', label: 'Activities & Events Calendar (/egerton/events)' },
                    { key: 'gallery', label: 'Photo Chronicles Gallery (/egerton/gallery)' },
                    { key: 'blog', label: 'Stories & Articles (/egerton/blog)' },
                    { key: 'navigation', label: 'Floating Navbar & Primary CTA' },
                    { key: 'footer', label: 'Footer & Emergency Contacts' },
                    { key: 'settings', label: 'Branding Logos & Global SEO' },
                  ].map((row) => (
                    <div
                      key={row.key}
                      className="flex items-center justify-between p-3 rounded-xl bg-stone-50 border border-[#E2E5E2] text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-[#087F5B]" />
                        <span className="font-semibold text-[#17201D]">{row.label}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        <Link
                          href={`/egerton?preview=true`}
                          target="_blank"
                          className="text-[#68736F] hover:text-[#17201D] text-[11px] font-medium"
                        >
                          Preview Staging
                        </Link>
                        <button
                          type="button"
                          onClick={async () => {
                            await publishCmsDraft(row.key as CmsPageKey, user?.email || undefined);
                            showToast(`Published ${row.key.toUpperCase()} live.`);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white border border-stone-200 hover:bg-stone-50 text-[#087F5B] font-semibold cursor-pointer shadow-xs"
                        >
                          Publish Live
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 10: CENTRAL MEDIA LIBRARY
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'media' && (
            <div className="space-y-6">
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <div className="border-b border-[#E2E5E2] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#17201D] flex items-center gap-2">
                      <ImageIcon className="w-5 h-5 text-[#087F5B]" />
                      <span>Central Media Library</span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20">
                        {aggregatedMedia.length} Assets
                      </span>
                    </h3>
                    <p className="text-[13px] text-[#68736F] mt-1">
                      Browse all images across the website. Click any image card to copy its public HTTPS download URL.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold uppercase tracking-wider cursor-pointer shadow-xs transition-all">
                    <Upload className="w-4 h-4" />
                    <span>Upload Standalone Asset</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          try {
                            const res = await uploadCmsImage(file, 'media_library');
                            showToast(`Uploaded ${file.name}. URL copied.`);
                            navigator.clipboard.writeText(res.downloadUrl);
                          } catch (err: any) {
                            alert('Upload failed: ' + err?.message);
                          }
                        }
                      }}
                    />
                  </label>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                    {[
                      { key: 'all', label: 'All Media' },
                      { key: 'gallery', label: 'Gallery' },
                      { key: 'blog', label: 'Blog Covers' },
                      { key: 'fleet', label: 'Fleet & Trails' },
                      { key: 'pages', label: 'Page Assets' },
                      { key: 'branding', label: 'Branding & Logos' },
                    ].map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setMediaFilter(tab.key as any)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          mediaFilter === tab.key
                            ? 'bg-[#087F5B] text-white'
                            : 'bg-white text-stone-700 hover:bg-stone-50 border border-[#E2E5E2]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={mediaSearchQuery}
                      onChange={(e) => setMediaSearchQuery(e.target.value)}
                      placeholder="Search media..."
                      className="w-full bg-white border border-[#E2E5E2] rounded-xl pl-8 pr-3 py-1.5 text-xs text-[#17201D] outline-none focus:border-[#087F5B]"
                    />
                  </div>
                </div>
              </div>

              {/* Media Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4">
                {filteredMedia.map((m, idx) => (
                  <div
                    key={idx}
                    onClick={() => {
                      navigator.clipboard.writeText(m.url);
                      setCopiedMediaUrl(m.url);
                      showToast('Copied image URL to clipboard.');
                      setTimeout(() => setCopiedMediaUrl(null), 2500);
                    }}
                    className="group bg-white border border-[#E2E5E2] hover:border-[#087F5B] rounded-xl overflow-hidden p-2 space-y-1.5 cursor-pointer transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:shadow-xs"
                  >
                    <div className="relative aspect-square rounded-lg overflow-hidden bg-stone-100 border border-[#E2E5E2]">
                      <img src={m.url} alt={m.title} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-stone-900/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <span className="text-[11px] font-semibold text-white flex items-center gap-1">
                          {copiedMediaUrl === m.url ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                          <span>{copiedMediaUrl === m.url ? 'Copied!' : 'Copy URL'}</span>
                        </span>
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <span className="text-[10px] font-semibold text-[#087F5B] uppercase tracking-wider block">{m.source}</span>
                      <p className="text-xs font-semibold text-[#17201D] truncate">{m.title}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════════════
              TAB 11: REVISIONS & AUDIT LOGS
              ═══════════════════════════════════════════════════════════════════════ */}
          {activeTab === 'revisions' && (
            <div className="space-y-6">
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E5E2] pb-4">
                  <div className="flex items-center gap-2">
                    <span className="p-2 rounded-xl bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/10">
                      <History className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-base sm:text-lg font-semibold text-[#17201D]">
                        Version Revisions &amp; Rollback History
                      </h2>
                      <p className="text-xs text-[#68736F]">
                        Inspect historical published snapshots and restore previous content versions on demand.
                      </p>
                    </div>
                  </div>

                  {/* Page Key Selector */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#68736F] font-semibold uppercase">Section:</span>
                    <select
                      value={revisionsPageKey}
                      onChange={(e) => {
                        const newKey = e.target.value as CmsPageKey;
                        setRevisionsPageKey(newKey);
                        loadRevisionsAndAudits(newKey);
                      }}
                      className="bg-stone-50 border border-[#E2E5E2] rounded-lg px-3 py-1.5 text-xs font-semibold text-[#17201D] outline-none focus:border-[#087F5B]"
                    >
                      <option value="home">Homepage (home)</option>
                      <option value="about">About Us (about)</option>
                      <option value="rides">Rides &amp; Trails (rides)</option>
                      <option value="events">Activities &amp; Events (events)</option>
                      <option value="navigation">Navigation (navigation)</option>
                      <option value="footer">Footer &amp; Dispatch (footer)</option>
                      <option value="gallery">Gallery (gallery)</option>
                      <option value="blog">Blog (blog)</option>
                      <option value="settings">Branding &amp; SEO (settings)</option>
                    </select>
                  </div>
                </div>

                {loadingRevisions ? (
                  <div className="py-8 text-center text-xs text-[#68736F]">
                    Loading revision snapshots from Firestore...
                  </div>
                ) : revisions.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#68736F]">
                    No historical revisions found for section &quot;{revisionsPageKey}&quot;. Publish content to generate immutable recovery points.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-stone-50/80 border-b border-[#E2E5E2] text-[#68736F]">
                          <th className="py-2.5 px-4 font-semibold">Published At</th>
                          <th className="py-2.5 px-4 font-semibold">Published By</th>
                          <th className="py-2.5 px-4 font-semibold">Summary</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E5E2]/80 text-[#17201D]">
                        {revisions.map((rev) => (
                          <tr key={rev.id} className="hover:bg-stone-50/50 transition-colors">
                            <td className="py-3 px-4 font-mono text-[11px] text-stone-700">
                              {new Date(rev.publishedAt).toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-[#17201D] font-medium">
                              {rev.publishedBy}
                            </td>
                            <td className="py-3 px-4 text-[#68736F]">
                              {rev.summary}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={async () => {
                                  const confirm = window.confirm(
                                    `Are you sure you want to rollback "${revisionsPageKey.toUpperCase()}" to version published on ${new Date(rev.publishedAt).toLocaleString()}?`
                                  );
                                  if (!confirm) return;
                                  try {
                                    setSaving(true);
                                    await restoreCmsRevision(rev.id, revisionsPageKey, user?.email || undefined, activeOrgId);
                                    await loadAllCmsContent();
                                    await loadRevisionsAndAudits(revisionsPageKey);
                                    showToast(`Successfully restored "${revisionsPageKey}" to revision ${rev.id.slice(-6)}.`);
                                  } catch (err: any) {
                                    setErrorMessage(formatCmsError(err));
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EAF7F2] hover:bg-[#087F5B] text-[#087F5B] hover:text-white border border-[#087F5B]/20 text-xs font-semibold transition-all cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Restore Snapshot</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Audit Trail Card */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                <div className="border-b border-[#E2E5E2] pb-3">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D]">
                    Immutable Activity Audit Trail
                  </h3>
                  <p className="text-xs text-[#68736F]">
                    Audit log of content updates, draft saves, and media modifications for {currentBusiness?.name || 'Egerton Campus Cruisers'}.
                  </p>
                </div>

                {auditLogs.length === 0 ? (
                  <p className="text-xs text-[#68736F] py-4 text-center">No recent audit logs recorded.</p>
                ) : (
                  <div className="overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-stone-50/80 border-b border-[#E2E5E2] text-[#68736F]">
                          <th className="py-2.5 px-4 font-semibold">Timestamp</th>
                          <th className="py-2.5 px-4 font-semibold">Action</th>
                          <th className="py-2.5 px-4 font-semibold">Section</th>
                          <th className="py-2.5 px-4 font-semibold">Performed By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E5E2]/80 text-[#17201D]">
                        {auditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-stone-50/50">
                            <td className="py-2.5 px-4 font-mono text-[11px] text-stone-600">
                              {new Date(log.timestamp).toLocaleString()}
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-stone-100 text-stone-800">
                                {log.action}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 font-medium capitalize text-[#17201D]">
                              {log.pageKey}
                            </td>
                            <td className="py-2.5 px-4 text-[#68736F]">
                              {log.performedBy}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Unsaved Changes Confirmation Modal */}
          {showUnsavedModal && pendingTabSwitch && (
            <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white border border-[#E2E5E2] rounded-2xl max-w-md w-full p-6 shadow-xl space-y-5 animate-in fade-in zoom-in-95">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-[#17201D]">Unsaved Modifications Detected</h3>
                    <p className="text-xs text-[#68736F] mt-1">
                      You have unsaved changes in <span className="font-semibold text-[#17201D] capitalize">{activeTab}</span>. Switching tabs without saving will discard your recent edits.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowUnsavedModal(false);
                      setPendingTabSwitch(null);
                    }}
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-[#17201D] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Stay &amp; Keep Editing
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = pendingTabSwitch;
                      setShowUnsavedModal(false);
                      setPendingTabSwitch(null);
                      if (next) {
                        setActiveTab(next.tab);
                        if (next.subTab) setPagesSubTab(next.subTab);
                        const params = new URLSearchParams(window.location.search);
                        params.set('tab', next.tab);
                        if (next.subTab) params.set('subTab', next.subTab);
                        else if (next.tab !== 'pages') params.delete('subTab');
                        window.history.replaceState(null, '', `${pathname}?${params.toString()}`);
                      }
                    }}
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Discard &amp; Switch
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const next = pendingTabSwitch;
                      setShowUnsavedModal(false);
                      setPendingTabSwitch(null);
                      await handleSaveActiveTab();
                      if (next) {
                        setActiveTab(next.tab);
                        if (next.subTab) setPagesSubTab(next.subTab);
                        const params = new URLSearchParams(window.location.search);
                        params.set('tab', next.tab);
                        if (next.subTab) params.set('subTab', next.subTab);
                        else if (next.tab !== 'pages') params.delete('subTab');
                        window.history.replaceState(null, '', `${pathname}?${params.toString()}`);
                      }
                    }}
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    Save &amp; Switch
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Safe Media Deletion Confirmation Modal */}
          {deleteConfirmation && (
            <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white border border-[#E2E5E2] rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-5 animate-in fade-in zoom-in-95">
                <div className="flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    deleteConfirmation.usageResult?.isUsed
                      ? 'bg-rose-50 border border-rose-200 text-rose-700'
                      : 'bg-amber-50 border border-amber-200 text-amber-700'
                  }`}>
                    {deleteConfirmation.usageResult?.isUsed ? (
                      <AlertCircle className="w-5 h-5 text-rose-600" />
                    ) : (
                      <Trash2 className="w-5 h-5 text-amber-700" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-[#17201D]">
                      {deleteConfirmation.usageResult?.isUsed ? 'Warning: Active Media In Use' : 'Confirm Media Deletion'}
                    </h3>
                    <p className="text-xs text-[#68736F] mt-0.5">
                      Photo: <span className="font-semibold text-[#17201D]">{deleteConfirmation.itemTitle}</span>
                    </p>
                  </div>
                </div>

                {deleteConfirmation.isCheckingUsage ? (
                  <div className="p-3 bg-stone-50 rounded-xl text-xs text-[#68736F] flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#087F5B] animate-pulse" />
                    Checking if this image is actively referenced across website pages...
                  </div>
                ) : deleteConfirmation.usageResult?.isUsed ? (
                  <div className="space-y-3">
                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 space-y-2">
                      <p className="font-semibold">
                        This image is actively referenced on the following public sections:
                      </p>
                      <ul className="list-disc pl-4 space-y-1">
                        {deleteConfirmation.usageResult.usages.map((u, idx) => (
                          <li key={idx}>
                            <strong className="text-rose-900">{u.pageTitle}:</strong> {u.fieldName} ({u.context})
                          </li>
                        ))}
                      </ul>
                      <p className="pt-1 text-[11px] text-rose-700">
                        Deleting this file will result in broken images or missing content for website visitors on those pages.
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#68736F]">
                    This media item is not referenced by any other public page and can be safely deleted. Are you sure you wish to delete it?
                  </p>
                )}

                <div className="flex flex-col sm:flex-row items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmation(null)}
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-[#17201D] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    disabled={deleteConfirmation.isCheckingUsage || saving}
                    onClick={() => confirmDeleteGalleryItem(true)}
                    className={`w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer ${
                      deleteConfirmation.usageResult?.isUsed
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-stone-900 hover:bg-stone-800'
                    }`}
                  >
                    {deleteConfirmation.usageResult?.isUsed
                      ? 'Delete Anyway (Acknowledge Risk)'
                      : 'Delete Photo'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Bottom Action Footer Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[#E2E5E2]">
            <button
              type="button"
              disabled={saving}
              onClick={handleResetActiveTab}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold uppercase tracking-wider border border-rose-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset &quot;{activeTab.toUpperCase()}&quot; to Defaults</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving || loading}
                onClick={handleSaveDraftActiveTab}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs sm:text-sm font-semibold uppercase tracking-wider transition-colors cursor-pointer shadow-xs disabled:opacity-50"
              >
                <FileText className="w-4 h-4 text-[#B7791F]" />
                <span>Save as Draft</span>
              </button>

              <button
                type="button"
                disabled={saving || loading}
                onClick={handleSaveActiveTab}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs sm:text-sm font-semibold uppercase tracking-wider shadow-xs transition-all cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Publishing Updates...' : 'Publish Tab to Live Website'}</span>
              </button>
            </div>
          </div>
        </div>
        <GalleryPickerModal
          isOpen={cmsGalleryPickerTarget !== null}
          onClose={() => setCmsGalleryPickerTarget(null)}
          galleryItems={galleryData.items || []}
          orgId={activeOrgId}
          preferredPlacement={
            cmsGalleryPickerTarget === 'galleryHero'
              ? 'gallery_hero'
              : cmsGalleryPickerTarget === 'blogHero'
              ? 'blog_hero'
              : undefined
          }
          title={
            cmsGalleryPickerTarget === 'galleryHero'
              ? 'Choose Gallery Hero Background'
              : cmsGalleryPickerTarget === 'blogHero'
              ? 'Choose Blog Hero Background'
              : 'Choose Social Share (OG) Banner'
          }
          onSelect={(item) => {
            if (cmsGalleryPickerTarget === 'galleryHero') {
              setGalleryData((prev) => ({
                ...prev,
                heroCoverImage: item.imageUrl,
                heroFocalPoint: item.focalPoint || prev.heroFocalPoint || 'center center',
              }));
            } else if (cmsGalleryPickerTarget === 'blogHero') {
              setBlogData((prev) => ({
                ...prev,
                heroBackgroundImage: item.imageUrl,
                heroFocalPoint: item.focalPoint || prev.heroFocalPoint || 'center center',
              }));
            } else if (cmsGalleryPickerTarget === 'seoOg') {
              setSettingsData((prev) => ({ ...prev, ogImageUrl: item.imageUrl }));
            }
          }}
        />
      </SidebarLayout>
    </AdminGuard>
  );
}

export default function EgertonCmsAdminDashboardPage() {
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center">
          <div className="w-8 h-8 border-4 border-[#087F5B] border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <EgertonCmsAdminDashboardContent />
    </React.Suspense>
  );
}

