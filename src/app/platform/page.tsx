'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useRouter } from 'next/navigation';
import AdminGuard from '@/components/layout/AdminGuard';
import SuperAdminLayout from '@/components/layout/SuperAdminLayout';
import { Business, UserProfile } from '@/lib/types';
import Link from 'next/link';
import { useToast } from '@/context/ToastContext';
import { 
  Building2, 
  Search, 
  ShieldAlert, 
  ExternalLink, 
  CheckCircle, 
  AlertCircle, 
  Layers, 
  Users, 
  TrendingUp, 
  RefreshCw,
  Bike,
  CalendarCheck,
  DollarSign,
  Edit2,
  Trash2,
  Plus,
  X,
  Check,
  Shield,
  Zap,
  MapPin,
  Phone,
  Mail,
  Activity,
  CreditCard,
  Server,
  Database,
  Lock,
  ArrowUpRight,
  Clock,
  Sparkles,
  Upload,
  Sliders,
  Smartphone,
  Globe,
  Bot,
  HelpCircle,
  Copy,
  FileText,
  CheckCircle2,
  KeyRound,
  Scale,
  LayoutDashboard,
} from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '@/lib/firebase/client';
import { DEFAULT_PLATFORM_SEO, PlatformSeoConfig, SeoFaqItem, RouteSeoOverride } from '@/types/seo';
import { normalizeBusinessStatus } from '@/lib/governancePure';
import PageHeader from '@/components/ui/PageHeader';
import StatCard from '@/components/ui/StatCard';
import StatusBadge from '@/components/ui/StatusBadge';
import FilterToolbar from '@/components/ui/FilterToolbar';
import PlatformWalletTab from '@/components/platform/PlatformWalletTab';
import PlatformGovernancePanel from '@/components/platform/PlatformGovernancePanel';
import PlatformReconciliationTab from '@/components/platform/PlatformReconciliationTab';
import MpesaGatewayConfigModal from '@/components/platform/MpesaGatewayConfigModal';
import type { SafeTenantGatewaySummary } from '@/lib/mpesa/tenantConfigPure';

interface PlatformBusiness extends Business {
  bikeCount?: number;
  activeBookingCount?: number;
  customerCount?: number;
  totalRevenue?: number;
}

function isBusinessMpesaEnabled(b: PlatformBusiness): boolean {
  if (b.mpesaEnabled !== undefined) return Boolean(b.mpesaEnabled);
  if (b.settings?.modules?.mpesaStkPush !== undefined) return Boolean(b.settings.modules.mpesaStkPush);
  return false;
}

function isBusinessGroupCheckoutEnabled(b: PlatformBusiness): boolean {
  return Boolean(b.groupCheckoutEnabled || b.settings?.modules?.groupCheckout);
}

export default function PlatformAdminPage() {
  const { user } = useAuth();
  const { switchBusiness } = useTenant();
  const { showSuccess, showError, showInfo } = useToast();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState('overview');

  // Allow deep links such as /platform?tab=mpesa (used by the diagnostics page sidebar).
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (!tab) return;
    const t = setTimeout(() => setActiveTab(tab), 0);
    return () => clearTimeout(t);
  }, []);
  const [businesses, setBusinesses] = useState<PlatformBusiness[]>([]);
  const [gatewaysByBiz, setGatewaysByBiz] = useState<Record<string, SafeTenantGatewaySummary>>({});
  const [configuringMpesaBiz, setConfiguringMpesaBiz] = useState<PlatformBusiness | null>(null);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [usersLoading, setUsersLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Edit Modal State
  const [editingBusiness, setEditingBusiness] = useState<PlatformBusiness | null>(null);
  const [editName, setEditName] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPrefix, setEditPrefix] = useState('');
  const [editCmsApproved, setEditCmsApproved] = useState(false);
  const [editMpesaEnabled, setEditMpesaEnabled] = useState(false);
  const [editGroupCheckoutEnabled, setEditGroupCheckoutEnabled] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Modal State
  const [deletingBusiness, setDeletingBusiness] = useState<PlatformBusiness | null>(null);
  const [confirmSlug, setConfirmSlug] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Favicon Branding State
  const [faviconUrl, setFaviconUrl] = useState<string | null>(null);
  const [uploadingFavicon, setUploadingFavicon] = useState(false);

  const fetchBranding = async () => {
    try {
      const res = await fetch('/api/platform/branding');
      if (res.ok) {
        const data = await res.json();
        if (data.faviconUrl) setFaviconUrl(data.faviconUrl);
      }
    } catch (e) {
      console.error('Failed to fetch platform branding:', e);
    }
  };

  const handleFaviconUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      showError('Favicon file must be less than 2MB');
      return;
    }

    setUploadingFavicon(true);
    try {
      const { uploadCmsImage } = await import('@/lib/cms/egertonCmsService');
      const uploaded = await uploadCmsImage(file, 'favicon', undefined, 'platform');
      const downloadUrl = uploaded.downloadUrl;

      const token = await user?.getIdToken();
      const res = await fetch('/api/platform/branding', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ faviconUrl: downloadUrl, logoUrl: downloadUrl }),
      });

      if (!res.ok) throw new Error('Failed to save favicon and platform logo');
      setFaviconUrl(downloadUrl);
      showSuccess('Platform logo & favicon updated successfully across the entire platform!');
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Error uploading favicon');
    } finally {
      setUploadingFavicon(false);
    }
  };

  // SEO & Generative Engine Optimization (GEO) State
  const [seoConfig, setSeoConfig] = useState<PlatformSeoConfig>(DEFAULT_PLATFORM_SEO);
  const [seoLoading, setSeoLoading] = useState(false);
  const [seoSaving, setSeoSaving] = useState(false);
  const [seoSubTab, setSeoSubTab] = useState<'keywords' | 'metadata' | 'geo' | 'faq' | 'routes'>('keywords');
  const [newPrimaryKeyword, setNewPrimaryKeyword] = useState('');
  const [newSecondaryKeyword, setNewSecondaryKeyword] = useState('');
  const [newCapability, setNewCapability] = useState('');
  const [newUseCase, setNewUseCase] = useState('');
  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<SeoFaqItem | null>(null);
  const [faqQ, setFaqQ] = useState('');
  const [faqA, setFaqA] = useState('');
  const [faqKw, setFaqKw] = useState('');
  const [faqDisplay, setFaqDisplay] = useState(true);
  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<RouteSeoOverride | null>(null);
  const [routePath, setRoutePath] = useState('');
  const [routeTitle, setRouteTitle] = useState('');
  const [routeDesc, setRouteDesc] = useState('');
  const [routeKw, setRouteKw] = useState('');
  const [showJsonLdPreview, setShowJsonLdPreview] = useState(false);

  const fetchSeo = async () => {
    setSeoLoading(true);
    try {
      const res = await fetch('/api/platform/seo');
      if (res.ok) {
        const data = await res.json();
        setSeoConfig(data);
      }
    } catch (err) {
      console.error('Failed to fetch SEO config:', err);
    } finally {
      setSeoLoading(false);
    }
  };

  const handleSaveSeo = async (updated?: PlatformSeoConfig) => {
    if (!user) return;
    const toSave = updated || seoConfig;
    setSeoSaving(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/seo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(toSave),
      });
      if (!res.ok) throw new Error('Failed to save SEO config');
      setSeoConfig(toSave);
      showSuccess('SEO & AI Search (GEO) configuration saved successfully!');
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Error saving SEO configuration');
    } finally {
      setSeoSaving(false);
    }
  };

  const handleAddPrimaryKeyword = () => {
    const trimmed = newPrimaryKeyword.trim();
    if (!trimmed) return;
    if (seoConfig.primaryKeywords.includes(trimmed)) {
      showInfo('Keyword already in primary target list');
      return;
    }
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      primaryKeywords: [...seoConfig.primaryKeywords, trimmed],
    };
    setSeoConfig(updated);
    setNewPrimaryKeyword('');
    handleSaveSeo(updated);
  };

  const handleRemovePrimaryKeyword = (kw: string) => {
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      primaryKeywords: seoConfig.primaryKeywords.filter((k) => k !== kw),
    };
    setSeoConfig(updated);
    handleSaveSeo(updated);
  };

  const handleAddSecondaryKeyword = () => {
    const trimmed = newSecondaryKeyword.trim();
    if (!trimmed) return;
    if (seoConfig.secondaryKeywords.includes(trimmed)) {
      showInfo('Keyword already in secondary list');
      return;
    }
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      secondaryKeywords: [...seoConfig.secondaryKeywords, trimmed],
    };
    setSeoConfig(updated);
    setNewSecondaryKeyword('');
    handleSaveSeo(updated);
  };

  const handleRemoveSecondaryKeyword = (kw: string) => {
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      secondaryKeywords: seoConfig.secondaryKeywords.filter((k) => k !== kw),
    };
    setSeoConfig(updated);
    handleSaveSeo(updated);
  };

  const handleAddCapability = () => {
    const trimmed = newCapability.trim();
    if (!trimmed) return;
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      aiSearch: {
        ...seoConfig.aiSearch,
        keyCapabilities: [...seoConfig.aiSearch.keyCapabilities, trimmed],
      },
    };
    setSeoConfig(updated);
    setNewCapability('');
    handleSaveSeo(updated);
  };

  const handleRemoveCapability = (idx: number) => {
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      aiSearch: {
        ...seoConfig.aiSearch,
        keyCapabilities: seoConfig.aiSearch.keyCapabilities.filter((_, i) => i !== idx),
      },
    };
    setSeoConfig(updated);
    handleSaveSeo(updated);
  };

  const handleAddUseCase = () => {
    const trimmed = newUseCase.trim();
    if (!trimmed) return;
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      aiSearch: {
        ...seoConfig.aiSearch,
        supportedUseCases: [...seoConfig.aiSearch.supportedUseCases, trimmed],
      },
    };
    setSeoConfig(updated);
    setNewUseCase('');
    handleSaveSeo(updated);
  };

  const handleRemoveUseCase = (idx: number) => {
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      aiSearch: {
        ...seoConfig.aiSearch,
        supportedUseCases: seoConfig.aiSearch.supportedUseCases.filter((_, i) => i !== idx),
      },
    };
    setSeoConfig(updated);
    handleSaveSeo(updated);
  };

  const handleToggleBot = (botKey: keyof PlatformSeoConfig['aiSearch']['aiBotPermissions']) => {
    const current = seoConfig.aiSearch.aiBotPermissions[botKey];
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      aiSearch: {
        ...seoConfig.aiSearch,
        aiBotPermissions: {
          ...seoConfig.aiSearch.aiBotPermissions,
          [botKey]: !current,
        },
      },
    };
    setSeoConfig(updated);
    handleSaveSeo(updated);
  };

  const handleOpenFaqModal = (faq?: SeoFaqItem) => {
    if (faq) {
      setEditingFaq(faq);
      setFaqQ(faq.question);
      setFaqA(faq.answer);
      setFaqKw((faq.targetKeywords || []).join(', '));
      setFaqDisplay(faq.displayOnSite ?? true);
    } else {
      setEditingFaq(null);
      setFaqQ('');
      setFaqA('');
      setFaqKw('');
      setFaqDisplay(true);
    }
    setFaqModalOpen(true);
  };

  const handleSaveFaqModal = () => {
    if (!faqQ.trim() || !faqA.trim()) {
      showError('Question and Answer are required');
      return;
    }
    const keywords = faqKw
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    let updatedFaqs: SeoFaqItem[];
    if (editingFaq) {
      updatedFaqs = seoConfig.aiSearch.faqItems.map((f) =>
        f.id === editingFaq.id
          ? { ...f, question: faqQ.trim(), answer: faqA.trim(), targetKeywords: keywords, displayOnSite: faqDisplay }
          : f
      );
    } else {
      const newFaq: SeoFaqItem = {
        id: `faq-${Date.now()}`,
        question: faqQ.trim(),
        answer: faqA.trim(),
        targetKeywords: keywords,
        displayOnSite: faqDisplay,
      };
      updatedFaqs = [...seoConfig.aiSearch.faqItems, newFaq];
    }

    const updated: PlatformSeoConfig = {
      ...seoConfig,
      aiSearch: {
        ...seoConfig.aiSearch,
        faqItems: updatedFaqs,
      },
    };
    setSeoConfig(updated);
    setFaqModalOpen(false);
    handleSaveSeo(updated);
  };

  const handleDeleteFaq = (id: string) => {
    const updated: PlatformSeoConfig = {
      ...seoConfig,
      aiSearch: {
        ...seoConfig.aiSearch,
        faqItems: seoConfig.aiSearch.faqItems.filter((f) => f.id !== id),
      },
    };
    setSeoConfig(updated);
    handleSaveSeo(updated);
  };

  const handleOpenRouteModal = (path: string, override?: RouteSeoOverride) => {
    setRoutePath(path);
    if (override) {
      setEditingRoute(override);
      setRouteTitle(override.title || '');
      setRouteDesc(override.description || '');
      setRouteKw((override.keywords || []).join(', '));
    } else {
      setEditingRoute(null);
      setRouteTitle('');
      setRouteDesc('');
      setRouteKw('');
    }
    setRouteModalOpen(true);
  };

  const handleSaveRouteModal = () => {
    const keywords = routeKw
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    const updatedOverrides = {
      ...seoConfig.routeOverrides,
      [routePath]: {
        path: routePath,
        title: routeTitle.trim() || undefined,
        description: routeDesc.trim() || undefined,
        keywords: keywords.length > 0 ? keywords : undefined,
      },
    };

    const updated: PlatformSeoConfig = {
      ...seoConfig,
      routeOverrides: updatedOverrides,
    };
    setSeoConfig(updated);
    setRouteModalOpen(false);
    handleSaveSeo(updated);
  };

  const fetchBusinesses = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const token = await user.getIdToken();
      const [res, gwRes] = await Promise.all([
        fetch('/api/businesses', {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        }),
        fetch('/api/platform/mpesa', {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
          cache: 'no-store',
        }).catch(() => null),
      ]);
      if (res.ok) {
        const data = await res.json();
        setBusinesses(data.businesses || []);
      }
      if (gwRes?.ok) {
        const gwData = await gwRes.json().catch(() => null);
        if (gwData?.gateways) {
          setGatewaysByBiz(gwData.gateways);
        }
      }
    } catch (err) {
      console.error('Failed to fetch businesses:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchUsers = async () => {
    if (!user) return;
    setUsersLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/users', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to fetch platform users');
      }
      const data = await res.json();
      setAllUsers(data.users || []);
    } catch (err) {
      console.error('Failed to fetch users:', err);
    } finally {
      setUsersLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchBusinesses();
      void fetchBranding();
      void fetchSeo();
    }, 0);
    return () => clearTimeout(t);
  }, [user]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (activeTab === 'users') {
        void fetchUsers();
      }
      if (activeTab === 'seo') {
        void fetchSeo();
      }
    }, 0);
    return () => clearTimeout(t);
  }, [activeTab]);

  const handleLaunchDashboard = async (businessId: string) => {
    await switchBusiness(businessId);
    router.push('/');
  };

  const handleUpdateStatus = async (businessId: string, status: 'active' | 'suspended') => {
    if (!user) return;
    setUpdatingId(businessId);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ businessId, status }),
      });
      if (res.ok) {
        await fetchBusinesses();
      }
    } catch (err) {
      console.error('Failed to update business status:', err);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleUpdatePlan = async (businessId: string, subscriptionPlan: 'starter' | 'pro' | 'enterprise') => {
    if (!user) return;
    setUpdatingId(businessId);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ businessId, subscriptionPlan }),
      });
      if (res.ok) {
        await fetchBusinesses();
      }
    } catch (err) {
      console.error('Failed to update plan:', err);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleCustomerPortal = async (b: PlatformBusiness) => {
    if (!user) return;
    const nextVal = !Boolean(b.portalEnabled || b.settings?.portal?.enabled);
    setUpdatingId(b.id);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          businessId: b.id,
          portalEnabled: nextVal,
        }),
      });
      if (res.ok) {
        showSuccess(`Customer portal ${nextVal ? 'allowed' : 'disabled'} for ${b.name}`);
        await fetchBusinesses();
      } else {
        showError('Failed to update customer portal permissions');
      }
    } catch (err) {
      console.error('Failed to update portal permission:', err);
      showError('Error updating customer portal permissions');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleCmsAccess = async (b: PlatformBusiness) => {
    if (!user) return;
    const currentVal = Boolean(b.cmsApproved || b.settings?.modules?.websiteCms);
    const nextVal = !currentVal;
    setUpdatingId(b.id);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          businessId: b.id,
          cmsApproved: nextVal,
        }),
      });
      if (res.ok) {
        showSuccess(`Website CMS access ${nextVal ? 'approved' : 'revoked'} for ${b.name}`);
        await fetchBusinesses();
      } else {
        showError('Failed to update Website CMS approval');
      }
    } catch (err) {
      console.error('Failed to update Website CMS approval:', err);
      showError('Error updating Website CMS approval');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleMpesaAccess = async (b: PlatformBusiness) => {
    if (!user) return;
    const currentVal = isBusinessMpesaEnabled(b);
    const nextVal = !currentVal;
    setUpdatingId(b.id);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          businessId: b.id,
          mpesaEnabled: nextVal,
        }),
      });
      if (res.ok) {
        showSuccess(`M-Pesa STK Push ${nextVal ? 'enabled' : 'disabled'} for ${b.name}`);
        await fetchBusinesses();
      } else {
        const errData = await res.json().catch(() => ({}));
        if (res.status === 409 && errData.code === 'MPESA_CREDENTIALS_REQUIRED') {
          showError(`Paste Daraja API credentials for ${b.name} first to activate M-Pesa STK Push.`);
          setConfiguringMpesaBiz(b);
        } else {
          showError(errData.error || 'Failed to update M-Pesa STK Push status');
        }
      }
    } catch (err) {
      console.error('Failed to update M-Pesa STK Push status:', err);
      showError('Error updating M-Pesa STK Push status');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleGroupCheckoutAccess = async (b: PlatformBusiness) => {
    if (!user) return;
    const nextVal = !isBusinessGroupCheckoutEnabled(b);
    setUpdatingId(b.id);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          businessId: b.id,
          groupCheckoutEnabled: nextVal,
        }),
      });
      if (res.ok) {
        showSuccess(`Group Check-Out ${nextVal ? 'enabled' : 'disabled'} for ${b.name}`);
        await fetchBusinesses();
      } else {
        showError('Failed to update Group Check-Out access');
      }
    } catch (err) {
      console.error('Failed to update Group Check-Out access:', err);
      showError('Error updating Group Check-Out access');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleSuperAdmin = async (targetUser: UserProfile) => {
    if (!user) return;
    const nextStatus = !targetUser.isPlatformAdmin;
    if (targetUser.uid === user.uid || targetUser.email === user.email) {
      showError('Self-revocation of Super-Admin privileges is blocked.');
      return;
    }
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/platform/users', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          targetUid: targetUser.uid,
          isPlatformAdmin: nextStatus,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update admin status');
      setAllUsers((prev) =>
        prev.map((u) => (u.uid === targetUser.uid ? { ...u, isPlatformAdmin: nextStatus } : u))
      );
      showSuccess(
        `${targetUser.email} ${nextStatus ? 'promoted to Platform Super-Admin' : 'reverted to Standard User'}.`
      );
    } catch (err: unknown) {
      showError(err instanceof Error ? err.message : 'Failed to update admin status. Please try again.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBusiness || !user) return;
    setSavingEdit(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          businessId: editingBusiness.id,
          name: editName.trim(),
          location: editLocation.trim(),
          phone: editPhone.trim(),
          email: editEmail.trim(),
          codePrefix: editPrefix.trim().toUpperCase(),
          cmsApproved: editCmsApproved,
          mpesaEnabled: editMpesaEnabled,
          groupCheckoutEnabled: editGroupCheckoutEnabled,
        }),
      });
      if (res.ok) {
        setEditingBusiness(null);
        showSuccess('Organization updated successfully.');
        await fetchBusinesses();
      } else {
        const err = await res.json().catch(() => ({}));
        showError(err.error || 'Failed to update organization. Please try again.');
      }
    } catch {
      showError('Unable to update organization. Please check your connection.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteBusiness = async () => {
    if (!deletingBusiness || !user) return;
    if (confirmSlug !== deletingBusiness.slug) {
      showError('Confirmation slug does not match. Please enter the exact slug to delete.');
      return;
    }
    setDeleting(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/businesses?businessId=${deletingBusiness.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });
      if (res.ok) {
        setDeletingBusiness(null);
        setConfirmSlug('');
        showSuccess('Organization deleted successfully.');
        await fetchBusinesses();
      } else {
        const err = await res.json().catch(() => ({}));
        showError(err.error || 'Failed to delete organization.');
      }
    } catch {
      showError('Error deleting organization. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const filteredBusinesses = businesses.filter((b) =>
    b.name.toLowerCase().includes(search.toLowerCase()) ||
    b.slug.toLowerCase().includes(search.toLowerCase()) ||
    (b.location && b.location.toLowerCase().includes(search.toLowerCase())) ||
    (b.codePrefix && b.codePrefix.toLowerCase().includes(search.toLowerCase()))
  );

  const filteredUsers = allUsers.filter((u) =>
    (u.email && u.email.toLowerCase().includes(userSearch.toLowerCase())) ||
    (u.displayName && u.displayName.toLowerCase().includes(userSearch.toLowerCase())) ||
    u.uid.toLowerCase().includes(userSearch.toLowerCase())
  );

  // Platform Aggregates (normalized across APPROVED vs legacy 'active')
  const totalOrganizations = businesses.length;
  const totalActive = businesses.filter((b) => normalizeBusinessStatus(b.status) === 'APPROVED').length;
  const totalPendingApproval = businesses.filter((b) => normalizeBusinessStatus(b.status) === 'PENDING_APPROVAL').length;
  const totalSuspended = businesses.filter((b) => normalizeBusinessStatus(b.status) === 'SUSPENDED').length;
  const totalBikes = businesses.reduce((sum, b) => sum + (b.bikeCount || 0), 0);
  const totalActiveRentals = businesses.reduce((sum, b) => sum + (b.activeBookingCount || 0), 0);
  const totalCustomers = businesses.reduce((sum, b) => sum + (b.customerCount || 0), 0);
  const totalPlatformRevenue = businesses.reduce((sum, b) => sum + (b.totalRevenue || 0), 0);
  const totalConfiguredMpesa = businesses.filter(
    (b) => isBusinessMpesaEnabled(b) && gatewaysByBiz[b.id]?.configured !== false
  ).length;

  return (
    <AdminGuard platformOnly={true}>
      <SuperAdminLayout activeTab={activeTab} onTabChange={setActiveTab}>
        <div className="space-y-8">
          {/* ========================================================================= */}
          {/* TAB 0: PLATFORM COMMAND OVERVIEW */}
          {/* ========================================================================= */}
          {activeTab === 'overview' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <PageHeader
                title="Platform Operations Overview"
                subtitle="Cross-organization command summary across tenants, fleet activity, M-Pesa readiness, and system health."
                badge={<StatusBadge label="Live HQ" tone="emerald" />}
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={fetchBusinesses}
                      className="px-3.5 py-2 rounded-xl bg-white border border-[#E2E5E2] hover:bg-stone-50 text-xs font-semibold text-[#17201D] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                    <Link
                      href="/platform/diagnostics"
                      className="px-3.5 py-2 rounded-xl bg-[#0E2E25] hover:bg-[#174A3A] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 text-emerald-300" />
                      Open Diagnostics
                    </Link>
                  </div>
                }
              />

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <StatCard
                  label="Organizations"
                  value={totalOrganizations}
                  accent="blue"
                  pillText={`${totalActive} Approved`}
                  hint={`${totalPendingApproval} pending • ${totalSuspended} suspended`}
                />
                <StatCard
                  label="Fleet & Active Rides"
                  value={`${totalActiveRentals} / ${totalBikes}`}
                  accent="amber"
                  hint={`${totalCustomers.toLocaleString()} total riders registered`}
                />
                <StatCard
                  label="Platform GMV"
                  value={`KES ${totalPlatformRevenue.toLocaleString()}`}
                  accent="emerald"
                  hint="Total settled rental volume"
                />
                <StatCard
                  label="Live M-Pesa Gateways"
                  value={`${totalConfiguredMpesa} / ${totalOrganizations}`}
                  accent={totalConfiguredMpesa > 0 ? 'emerald' : 'amber'}
                  hint="Encrypted Daraja integrations active"
                />
              </div>

              {/* Quick Navigation Shortcuts */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('organizations')}
                  className="text-left p-5 rounded-xl bg-white border border-[#E2E5E2] hover:border-[#087F5B]/50 transition-all shadow-2xs space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#087F5B] flex items-center gap-1.5">
                      <Building2 className="w-4 h-4" /> Organizations &amp; Governance
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-[#68736F]" />
                  </div>
                  <p className="text-xs text-[#68736F] leading-relaxed">
                    Approve new tenant signups, toggle portal &amp; CMS modules, suspend/reactivate accounts, and launch org dashboards.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('mpesa')}
                  className="text-left p-5 rounded-xl bg-white border border-[#E2E5E2] hover:border-[#087F5B]/50 transition-all shadow-2xs space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#087F5B] flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4" /> M-Pesa Gateway Vault
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-[#68736F]" />
                  </div>
                  <p className="text-xs text-[#68736F] leading-relaxed">
                    Configure per-organization encrypted Daraja credentials, verify OAuth connectivity, and rotate webhook tokens.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('reconciliation')}
                  className="text-left p-5 rounded-xl bg-white border border-[#E2E5E2] hover:border-[#087F5B]/50 transition-all shadow-2xs space-y-2 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#087F5B] flex items-center gap-1.5">
                      <Scale className="w-4 h-4" /> Reconciliation &amp; Integrity
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-[#68736F]" />
                  </div>
                  <p className="text-xs text-[#68736F] leading-relaxed">
                    Run dry-run financial ledger audits, inspect customer/wallet data integrity, and apply idempotent repairs.
                  </p>
                </button>
              </div>

              <PlatformGovernancePanel onUpdated={fetchBusinesses} />
            </div>
          )}
          
          {/* ========================================================================= */}
          {/* TAB 1: ORGANIZATIONS DIRECTORY */}
          {/* ========================================================================= */}
          {activeTab === 'organizations' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20 flex items-center gap-1 font-mono">
                      <Shield className="w-3 h-3 text-[#087F5B]" /> Platform Tenants
                    </span>
                  </div>
                  <h2 className="text-[1.35rem] font-semibold text-[#17201D] tracking-tight mt-1">
                    Organizations &amp; Fleet Hub
                  </h2>
                  <p className="text-[13px] text-[#68736F]">
                    Manage, audit, launch, and configure all tenant businesses on CycleFlow.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={fetchBusinesses}
                    className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-white border border-[#E2E5E2] hover:bg-stone-50 transition-all shadow-xs gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
                  </button>
                  <Link
                    href="/signup"
                    className="inline-flex items-center justify-center px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#075E4A] transition-all shadow-xs gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Register Organization
                  </Link>
                </div>
              </div>

              {/* Global KPI Summary */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]" />
                  <div className="flex items-center justify-between text-xs font-semibold text-[#68736F] uppercase tracking-wider">
                    <span>Organizations</span>
                    <Building2 className="w-4 h-4 text-[#2563A6]" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-bold font-mono text-[#17201D] mt-2">{totalOrganizations}</p>
                  <div className="flex items-center gap-2 mt-1 text-[11px] font-mono">
                    <span className="text-[#087F5B] font-semibold">{totalActive} Active</span>
                    <span className="text-stone-300">•</span>
                    <span className="text-red-500 font-semibold">{totalSuspended} Suspended</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]" />
                  <div className="flex items-center justify-between text-xs font-semibold text-[#68736F] uppercase tracking-wider">
                    <span>Global Fleet</span>
                    <Bike className="w-4 h-4 text-[#087F5B]" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-bold font-mono text-[#17201D] mt-2">{totalBikes}</p>
                  <p className="text-[11px] text-[#68736F] font-mono mt-1">Bikes managed globally</p>
                </div>

                <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#F59F00]" />
                  <div className="flex items-center justify-between text-xs font-semibold text-[#68736F] uppercase tracking-wider">
                    <span>Active Rentals</span>
                    <CalendarCheck className="w-4 h-4 text-[#F59F00]" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-bold font-mono text-[#17201D] mt-2">{totalActiveRentals}</p>
                  <p className="text-[11px] text-[#68736F] font-mono mt-1">Live ongoing trips</p>
                </div>

                <div className="bg-white p-3.5 sm:p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]" />
                  <div className="flex items-center justify-between text-xs font-semibold text-[#68736F] uppercase tracking-wider">
                    <span>Platform GMV</span>
                    <DollarSign className="w-4 h-4 text-[#087F5B]" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-bold font-mono text-[#087F5B] mt-2">
                    KES {totalPlatformRevenue.toLocaleString()}
                  </p>
                  <p className="text-[11px] text-[#68736F] font-mono mt-1">{totalCustomers} total clients</p>
                </div>
              </div>

              {/* Super-Admin Organization Approval Queue & Lifecycle Governance */}
              <PlatformGovernancePanel onUpdated={fetchBusinesses} />

              {/* M-Pesa Daraja STK Push Per-Organization Quick Toggle Panel */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
                <div className="px-5 py-3.5 bg-[#F8F9F8] border-b border-[#E2E5E2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/20 flex items-center justify-center shrink-0">
                      <Smartphone className="w-5 h-5 text-[#087F5B]" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-[#17201D]">
                          Safaricom M-Pesa STK Push — Organization Toggles
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20 font-mono uppercase">
                          Daraja Production • CustomerBuyGoodsOnline
                        </span>
                      </div>
                      <p className="text-[11px] text-[#68736F] font-mono mt-0.5">
                        Explicitly enable or disable M-Pesa Express (STK Push) per organization. Unapproved organizations remain strictly isolated.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('mpesa')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-stone-50 text-stone-700 rounded-xl text-xs font-semibold border border-[#E2E5E2] transition-colors cursor-pointer self-start sm:self-auto shrink-0 shadow-xs"
                  >
                    <Smartphone className="w-3.5 h-3.5 text-[#087F5B]" />
                    <span>Open M-Pesa Control Center</span>
                  </button>
                </div>

                {!loading && businesses.length > 0 && (
                  <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 bg-white">
                    {businesses.map((b) => {
                      const isMpesaOn = isBusinessMpesaEnabled(b);
                      const isUpdating = updatingId === b.id;
                      return (
                        <div
                          key={`mpesa-card-${b.id}`}
                          className={`p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                            isMpesaOn
                              ? 'bg-[#EAF7F2]/50 border-[#087F5B]/30'
                              : 'bg-[#F8F9F8] border-[#E2E5E2] hover:border-stone-300'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-stone-700 bg-stone-100 px-1.5 py-0.5 rounded border border-stone-200 text-[10px]">
                                {b.codePrefix || 'BK'}
                              </span>
                              <span className="font-bold text-[#17201D] text-xs truncate">{b.name}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-[10px] font-mono">
                              <span className="text-[#68736F]">ID: {b.id}</span>
                              <span className="text-stone-300">•</span>
                              <span className={isMpesaOn ? 'text-[#087F5B] font-semibold' : 'text-[#68736F]'}>
                                {isMpesaOn ? 'STK Push Enabled' : 'STK Push Disabled'}
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={isMpesaOn}
                            disabled={isUpdating}
                            onClick={() => handleToggleMpesaAccess(b)}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50 ${
                              isMpesaOn ? 'bg-[#087F5B]' : 'bg-stone-300'
                            }`}
                            title={isMpesaOn ? `Disable M-Pesa STK Push for ${b.name}` : `Enable M-Pesa STK Push for ${b.name}`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                isMpesaOn ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Directory Table Card */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
                {/* Platform Favicon Quick-Access & Upload Bar (Directly on top of search) */}
                <div className="px-5 py-3.5 bg-[#F8F9F8] border-b border-[#E2E5E2] flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="flex items-center gap-3 w-full sm:w-auto">
                    <div className="w-10 h-10 rounded-xl bg-white border border-[#E2E5E2] flex items-center justify-center p-1.5 shrink-0 shadow-xs">
                      {faviconUrl ? (
                        <img
                          src={faviconUrl}
                          alt="CycleFlow Favicon"
                          className="w-full h-full object-contain rounded-xs"
                        />
                      ) : (
                        <div className="w-full h-full rounded-xs bg-[#087F5B] flex items-center justify-center text-[10px] text-white font-bold font-mono">
                          CF
                        </div>
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#17201D] flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-[#087F5B]" />
                          <span>CycleFlow Platform Favicon &amp; Tab Icon</span>
                        </span>
                        {faviconUrl ? (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20 font-mono flex items-center gap-1">
                            <Check className="w-2.5 h-2.5 text-[#087F5B]" /> ACTIVE
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-200 font-mono">
                            DEFAULT SVG
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#68736F] font-mono mt-0.5">
                        Authoritative brand icon shown in browser tabs, Google Search snippets, and PWA bookmarks.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <label className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer border flex items-center gap-1.5 transition-all shadow-xs ${
                      uploadingFavicon
                        ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed'
                        : 'bg-white hover:bg-stone-50 text-stone-700 border-[#E2E5E2]'
                    }`}>
                      <Upload className="w-3.5 h-3.5 text-[#087F5B]" />
                      <span>{uploadingFavicon ? 'Uploading...' : 'Upload Favicon'}</span>
                      <input
                        type="file"
                        accept=".ico,.png,.svg,.jpg,.webp"
                        onChange={handleFaviconUpload}
                        disabled={uploadingFavicon}
                        className="hidden"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => setActiveTab('branding')}
                      className="px-3 py-1.5 bg-white hover:bg-stone-50 text-stone-700 rounded-xl text-xs font-semibold border border-[#E2E5E2] transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                      title="Open full Browser Tab Mockup & Branding Manager"
                    >
                      <Sliders className="w-3 h-3 text-[#087F5B]" />
                      <span>Full Preview</span>
                    </button>
                  </div>
                </div>

                <div className="p-4 border-b border-[#E2E5E2] flex flex-col sm:flex-row items-center justify-between gap-3 bg-white">
                  <div className="relative w-full sm:w-80">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#8F9995]" />
                    <input
                      type="text"
                      placeholder="Search by name, slug, prefix, location..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] placeholder-[#8F9995] focus:outline-none focus:border-[#087F5B] focus:bg-white font-mono"
                    />
                  </div>
                  <span className="text-xs text-[#68736F] font-mono self-start sm:self-auto">
                    {filteredBusinesses.length} organizations
                  </span>
                </div>

                {loading ? (
                  <div className="p-16 text-center">
                    <div className="w-8 h-8 border-3 border-[#087F5B] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
                    <p className="text-xs text-[#68736F] font-mono">Syncing tenant metrics across Firestore...</p>
                  </div>
                ) : filteredBusinesses.length === 0 ? (
                  <div className="p-16 text-center text-xs text-[#68736F]">
                    No organizations match your query.
                  </div>
                ) : (
                  <>
                    {/* Mobile Cards View */}
                    <div className="md:hidden divide-y divide-[#E2E5E2]">
                      {filteredBusinesses.map((b) => {
                        const isMpesaOn = isBusinessMpesaEnabled(b);
                        const normSt = normalizeBusinessStatus(b.status);
                        const isApproved = normSt === 'APPROVED';
                        return (
                          <div key={`mob-biz-${b.id}`} className="p-4 space-y-3 bg-white">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-mono font-bold text-stone-700 bg-stone-100 px-1.5 py-0.5 rounded border border-stone-200 text-[10px]">
                                    {b.codePrefix || 'BK'}
                                  </span>
                                  <span className="font-bold text-[#17201D] text-sm truncate">{b.name}</span>
                                </div>
                                <div className="text-[11px] font-mono text-[#68736F] mt-0.5 truncate">
                                  {b.id} • {b.location || 'Main Station'}
                                </div>
                              </div>
                              <StatusBadge
                                label={normSt}
                                tone={isApproved ? 'emerald' : normSt === 'PENDING_APPROVAL' ? 'amber' : 'red'}
                              />
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-[11px] font-mono bg-[#FDFBF7] border border-[#E2E5E2] rounded-lg p-2.5">
                              <div>
                                <span className="text-[#68736F] text-[9px] uppercase block">Bikes / Active</span>
                                <span className="font-bold text-[#17201D]">{b.bikeCount ?? 0} / {b.activeBookingCount ?? 0}</span>
                              </div>
                              <div>
                                <span className="text-[#68736F] text-[9px] uppercase block">Revenue</span>
                                <span className="font-bold text-[#087F5B]">KES {(b.totalRevenue ?? 0).toLocaleString()}</span>
                              </div>
                              <div>
                                <span className="text-[#68736F] text-[9px] uppercase block">Plan</span>
                                <span className="font-bold uppercase text-[#17201D]">{b.subscriptionPlan || 'starter'}</span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setConfiguringMpesaBiz(b)}
                                className="px-2.5 py-1.5 rounded-lg border border-[#E2E5E2] bg-white text-[11px] font-semibold text-[#17201D] inline-flex items-center gap-1"
                              >
                                <Smartphone className="w-3 h-3 text-[#087F5B]" />
                                {isMpesaOn ? 'M-Pesa ON' : 'M-Pesa OFF'}
                              </button>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleLaunchDashboard(b.id)}
                                  className="px-3 py-1.5 bg-[#087F5B] text-white font-semibold rounded-lg text-xs inline-flex items-center gap-1"
                                >
                                  <Zap className="w-3 h-3 text-amber-300" /> Enter
                                </button>
                                <button
                                  type="button"
                                  disabled={updatingId === b.id}
                                  onClick={() => handleUpdateStatus(b.id, isApproved ? 'suspended' : 'active')}
                                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                                    isApproved
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-[#EAF7F2] text-[#087F5B] border-[#087F5B]/30'
                                  }`}
                                >
                                  {isApproved ? 'Suspend' : 'Activate'}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Table View */}
                    <div className="hidden md:block overflow-x-auto custom-scrollbar">
                      <table className="min-w-full divide-y divide-[#E2E5E2] text-xs">
                        <thead className="bg-[#F8F9F8] border-b border-[#E2E5E2]">
                          <tr>
                            <th className="px-4 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Business & Location</th>
                            <th className="px-4 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Fleet Stats</th>
                            <th className="px-4 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Total Revenue</th>
                            <th className="px-4 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Plan</th>
                            <th className="px-4 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">M-Pesa STK Push</th>
                            <th className="px-4 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Group Check-Out</th>
                            <th className="px-4 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Customer Portal</th>
                            <th className="px-4 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Website CMS</th>
                            <th className="px-4 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Status</th>
                            <th className="px-4 py-3.5 text-right font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E5E2]/80 bg-white">
                          {filteredBusinesses.map((b) => {
                            const isMpesaOn = isBusinessMpesaEnabled(b);
                            const normSt = normalizeBusinessStatus(b.status);
                            const isApproved = normSt === 'APPROVED';
                            return (
                            <tr key={b.id} className="hover:bg-[#F8F9F8]/60 transition-colors">
                            <td className="px-4 py-4">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-bold text-stone-700 bg-stone-100 px-2 py-0.5 rounded border border-stone-200 text-[11px]">
                                  {b.codePrefix || 'BK'}
                                </span>
                                <span className="font-bold text-[#17201D] text-sm">{b.name}</span>
                                {isMpesaOn && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/20">
                                    M-PESA ON
                                  </span>
                                )}
                              </div>
                              <div className="text-[#68736F] text-[11px] mt-1 flex items-center gap-2 font-mono">
                                <span>ID: <code className="text-[#17201D]">{b.id}</code></span>
                                <span>•</span>
                                <span>{b.location || 'Main Station'}</span>
                              </div>
                            </td>

                            <td className="px-4 py-4">
                              <div className="flex items-center gap-3 font-mono">
                                <div>
                                  <span className="text-[#68736F] text-[9px] uppercase block">Bikes</span>
                                  <span className="font-bold text-[#17201D] text-sm">{b.bikeCount ?? 0}</span>
                                </div>
                                <div className="border-l border-[#E2E5E2] pl-3">
                                  <span className="text-[#68736F] text-[9px] uppercase block">Active</span>
                                  <span className={`font-bold text-sm ${(b.activeBookingCount ?? 0) > 0 ? 'text-[#087F5B]' : 'text-[#68736F]'}`}>
                                    {b.activeBookingCount ?? 0}
                                  </span>
                                </div>
                                <div className="border-l border-[#E2E5E2] pl-3">
                                  <span className="text-[#68736F] text-[9px] uppercase block">Users</span>
                                  <span className="font-bold text-[#17201D] text-sm">{b.customerCount ?? 0}</span>
                                </div>
                              </div>
                            </td>

                            <td className="px-4 py-4 font-mono">
                              <span className="font-bold text-[#087F5B] text-sm">
                                {b.currency || 'KES'} {(b.totalRevenue ?? 0).toLocaleString()}
                              </span>
                            </td>

                            <td className="px-4 py-4">
                              <select
                                value={b.subscriptionPlan || 'starter'}
                                disabled={updatingId === b.id}
                                onChange={(e) => handleUpdatePlan(b.id, e.target.value as 'starter' | 'pro' | 'enterprise')}
                                className="px-2.5 py-1.5 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl font-semibold text-xs text-[#17201D] focus:border-[#087F5B] focus:bg-white cursor-pointer"
                              >
                                <option value="starter">Starter (15 bikes)</option>
                                <option value="pro">Pro (50 bikes)</option>
                                <option value="enterprise">Enterprise (Unlimited)</option>
                              </select>
                            </td>

                            <td className="px-4 py-4">
                              <div className="flex items-center gap-2.5">
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={isMpesaOn}
                                  disabled={updatingId === b.id}
                                  onClick={() => handleToggleMpesaAccess(b)}
                                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50 ${
                                    isMpesaOn ? 'bg-[#087F5B]' : 'bg-stone-300'
                                  }`}
                                  title={isMpesaOn ? 'Click to disable M-Pesa STK Push' : 'Click to enable M-Pesa STK Push'}
                                >
                                  <span
                                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                      isMpesaOn ? 'translate-x-5' : 'translate-x-0'
                                    }`}
                                  />
                                </button>
                                <span className={`font-mono text-[11px] font-bold ${isMpesaOn ? 'text-[#087F5B]' : 'text-[#68736F]'}`}>
                                  {isMpesaOn ? 'ON' : 'OFF'}
                                </span>
                              </div>
                            </td>

                            <td className="px-4 py-4">
                              <div className="flex items-center gap-2.5">
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={isBusinessGroupCheckoutEnabled(b)}
                                  disabled={updatingId === b.id}
                                  onClick={() => handleToggleGroupCheckoutAccess(b)}
                                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50 ${
                                    isBusinessGroupCheckoutEnabled(b) ? 'bg-[#087F5B]' : 'bg-stone-300'
                                  }`}
                                  title={isBusinessGroupCheckoutEnabled(b) ? 'Click to disable Group Check-Out' : 'Click to enable Group Check-Out'}
                                >
                                  <span
                                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                      isBusinessGroupCheckoutEnabled(b) ? 'translate-x-5' : 'translate-x-0'
                                    }`}
                                  />
                                </button>
                                <span className={`font-mono text-[11px] font-bold ${isBusinessGroupCheckoutEnabled(b) ? 'text-[#087F5B]' : 'text-[#68736F]'}`}>
                                  {isBusinessGroupCheckoutEnabled(b) ? 'ON' : 'OFF'}
                                </span>
                              </div>
                            </td>

                            <td className="px-4 py-4">
                              <div className="flex items-center gap-2">
                                <button
                                  disabled={updatingId === b.id}
                                  onClick={() => handleToggleCustomerPortal(b)}
                                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border flex items-center gap-1.5 transition-colors ${
                                    (b.portalEnabled || b.settings?.portal?.enabled)
                                      ? 'bg-[#EAF7F2] text-[#087F5B] border-[#087F5B]/30 hover:bg-[#EAF7F2]/80'
                                      : 'bg-stone-100 text-[#68736F] border-stone-200 hover:text-[#17201D] hover:bg-stone-200'
                                  }`}
                                  title={(b.portalEnabled || b.settings?.portal?.enabled) ? 'Click to disable customer portal' : 'Click to allow customer portal'}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${
                                    (b.portalEnabled || b.settings?.portal?.enabled) ? 'bg-emerald-500' : 'bg-stone-400'
                                  }`} />
                                  {(b.portalEnabled || b.settings?.portal?.enabled) ? 'Allowed' : 'Disabled'}
                                </button>
                                {(b.portalEnabled || b.settings?.portal?.enabled) && (
                                  <Link
                                    href={`/portal/${b.slug || b.id}`}
                                    target="_blank"
                                    className="p-1.5 text-[#68736F] hover:text-[#087F5B] hover:bg-stone-100 rounded-lg border border-[#E2E5E2] transition-colors"
                                    title="Open Public Customer Portal"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </Link>
                                )}
                              </div>
                            </td>

                            <td className="px-4 py-4">
                              <div className="flex items-center gap-2">
                                <button
                                  disabled={updatingId === b.id}
                                  onClick={() => handleToggleCmsAccess(b)}
                                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border flex items-center gap-1.5 transition-colors ${
                                    (b.cmsApproved || b.settings?.modules?.websiteCms)
                                      ? 'bg-[#EAF7F2] text-[#087F5B] border-[#087F5B]/30 hover:bg-[#EAF7F2]/80'
                                      : 'bg-stone-100 text-[#68736F] border-stone-200 hover:text-[#17201D] hover:bg-stone-200'
                                  }`}
                                  title={(b.cmsApproved || b.settings?.modules?.websiteCms) ? 'Click to revoke Website CMS access' : 'Click to approve Website CMS access'}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${
                                    (b.cmsApproved || b.settings?.modules?.websiteCms) ? 'bg-emerald-500' : 'bg-stone-400'
                                  }`} />
                                  {(b.cmsApproved || b.settings?.modules?.websiteCms) ? 'Approved' : 'Disabled'}
                                </button>
                              </div>
                            </td>

                            <td className="px-4 py-4">
                              <StatusBadge
                                label={normSt}
                                tone={isApproved ? 'emerald' : normSt === 'PENDING_APPROVAL' ? 'amber' : 'red'}
                              />
                            </td>

                            <td className="px-4 py-4 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => handleLaunchDashboard(b.id)}
                                  className="px-3 py-1.5 bg-[#087F5B] hover:bg-[#075E4A] text-white font-semibold rounded-lg text-xs transition-colors flex items-center gap-1 cursor-pointer shadow-xs"
                                  title="Enter tenant operations dashboard"
                                >
                                  <Zap className="w-3 h-3 text-amber-300" /> Enter
                                </button>

                                <button
                                  onClick={() => {
                                    setEditingBusiness(b);
                                    setEditName(b.name);
                                    setEditLocation(b.location || '');
                                    setEditPhone(b.phone || '');
                                    setEditEmail(b.email || '');
                                    setEditPrefix(b.codePrefix || '');
                                    setEditCmsApproved(Boolean(b.cmsApproved || b.settings?.modules?.websiteCms));
                                    setEditMpesaEnabled(isMpesaOn);
                                    setEditGroupCheckoutEnabled(isBusinessGroupCheckoutEnabled(b));
                                  }}
                                  className="p-1.5 text-stone-600 hover:text-[#17201D] hover:bg-stone-100 rounded-lg border border-[#E2E5E2] cursor-pointer"
                                  title="Edit organization"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  disabled={updatingId === b.id}
                                  onClick={() => handleUpdateStatus(b.id, isApproved ? 'suspended' : 'active')}
                                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                                    isApproved
                                      ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                                      : 'bg-[#EAF7F2] hover:bg-[#EAF7F2]/80 text-[#087F5B] border-[#087F5B]/30'
                                  }`}
                                >
                                  {isApproved ? 'Suspend' : 'Activate'}
                                </button>

                                {b.id !== 'swift-pedals' && (
                                  <button
                                    onClick={() => {
                                      setDeletingBusiness(b);
                                      setConfirmSlug('');
                                    }}
                                    className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg border border-[#E2E5E2] cursor-pointer transition-colors"
                                    title="Delete organization"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 1B: M-PESA DARAJA INTEGRATION CONTROL CENTER */}
          {/* ========================================================================= */}
          {activeTab === 'mpesa' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 flex items-center gap-1 font-mono">
                      <Smartphone className="w-3 h-3 text-[#087F5B]" /> Safaricom Daraja Production
                    </span>
                  </div>
                  <h2 className="text-2xl font-bold text-[#17201D] tracking-tight mt-1">
                    M-Pesa Express (STK Push) — Organization Entitlements
                  </h2>
                  <p className="text-xs text-[#68736F] font-mono">
                    Enable or disable customer-initiated Lipa Na M-Pesa Online STK Push per organization.
                  </p>
                </div>
                <button
                  onClick={fetchBusinesses}
                  className="px-3.5 py-2 bg-white border border-[#E2E5E2] hover:bg-stone-50 text-stone-700 font-semibold rounded-xl text-xs transition-colors flex items-center gap-2 cursor-pointer shadow-xs self-start sm:self-auto"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Status
                </button>
              </div>

              {/* Daraja Production Endpoint Summary */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                  <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">Daraja Environment</span>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-lg font-bold font-mono text-[#17201D]">PRODUCTION LIVE</span>
                  </div>
                  <p className="text-[11px] text-[#68736F] font-mono mt-1">https://api.safaricom.co.ke</p>
                </div>

                <div className="bg-white p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                  <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">Transaction Mode</span>
                  <p className="text-lg font-bold font-mono text-[#087F5B] mt-2">CustomerBuyGoodsOnline</p>
                  <p className="text-[11px] text-[#68736F] font-mono mt-1">Merchant Till (Store/HO + Till PartyB)</p>
                </div>

                <div className="bg-white p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                  <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">Active Gateways</span>
                  <p className="text-2xl font-bold font-mono text-[#17201D] mt-2">
                    {businesses.filter((b) => isBusinessMpesaEnabled(b) && gatewaysByBiz[b.id]?.configured !== false).length} / {businesses.length}
                  </p>
                  <p className="text-[11px] text-[#68736F] font-mono mt-1">
                    {businesses.filter((b) => !gatewaysByBiz[b.id]?.configured).length} awaiting Daraja credentials
                  </p>
                </div>
              </div>

              {/* Per-Organization M-Pesa Toggle & Credentials List */}
              <div className="bg-white border border-[#E2E5E2] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                <div className="px-6 py-4 border-b border-[#E2E5E2] bg-[#F8F9F8] flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-[#17201D]">Organization M-Pesa Daraja Gateways</h3>
                    <p className="text-xs text-[#68736F] font-mono mt-0.5">
                      Paste per-organization Safaricom Daraja API credentials, test OAuth, and activate isolated STK Push.
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-[#E2E5E2]/80">
                  {businesses.map((b) => {
                    const isMpesaOn = isBusinessMpesaEnabled(b);
                    const gw = gatewaysByBiz[b.id];
                    const isConfigured = Boolean(gw?.configured);
                    const isUpdating = updatingId === b.id;
                    return (
                      <div
                        key={`mpesa-tab-${b.id}`}
                        className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F8F9F8]/60 transition-colors"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="font-mono font-bold text-stone-700 bg-stone-100 px-2 py-0.5 rounded border border-stone-200 text-xs">
                              {b.codePrefix || 'BK'}
                            </span>
                            <span className="font-bold text-[#17201D] text-base">{b.name}</span>
                            {isConfigured && isMpesaOn ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30">
                                Ready · Live
                              </span>
                            ) : isConfigured ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-blue-50 text-blue-800 border border-blue-200">
                                Credentials Saved (Off)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-amber-50 text-amber-800 border border-amber-200">
                                Credentials Required
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#68736F] font-mono flex items-center gap-3 flex-wrap">
                            <span>Org ID: <code className="text-[#17201D]">{b.id}</code></span>
                            <span>•</span>
                            <span>Slug: <code className="text-[#17201D]">{b.slug}</code></span>
                            {gw?.configured ? (
                              <>
                                <span>•</span>
                                <span>
                                  {gw.transactionType === 'CustomerPayBillOnline' ? 'Paybill' : 'Till/BuyGoods'}:{' '}
                                  <code className="text-[#17201D] font-bold">{gw.partyB || gw.shortCode}</code>
                                </span>
                                <span>•</span>
                                <span className="uppercase">{gw.environment}</span>
                                {gw.lastTestOk === true && (
                                  <span className="text-emerald-700 font-semibold">• OAuth Verified</span>
                                )}
                              </>
                            ) : (
                              <>
                                <span>•</span>
                                <span className="text-amber-700">No Daraja keys pasted yet</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 flex-wrap self-end sm:self-auto">
                          <button
                            type="button"
                            onClick={() => setConfiguringMpesaBiz(b)}
                            className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs border ${
                              isConfigured
                                ? 'bg-white hover:bg-stone-50 text-[#17201D] border-[#E2E5E2]'
                                : 'bg-[#087F5B] hover:bg-[#075E4A] text-white border-[#087F5B]'
                            }`}
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>{isConfigured ? 'Edit Credentials' : 'Paste API Credentials'}</span>
                          </button>

                          <div className="flex items-center gap-2.5 bg-[#F8F9F8] px-3 py-1.5 rounded-xl border border-[#E2E5E2]">
                            <span className="text-xs font-mono text-[#17201D] font-semibold">
                              {isMpesaOn ? 'On' : 'Off'}
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={isMpesaOn}
                              disabled={isUpdating}
                              onClick={() => handleToggleMpesaAccess(b)}
                              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50 ${
                                isMpesaOn ? 'bg-[#087F5B]' : 'bg-stone-300'
                              }`}
                            >
                              <span
                                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                  isMpesaOn ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>

                          <button
                            onClick={() => {
                              switchBusiness(b.id);
                              router.push('/settings');
                            }}
                            className="px-3 py-2 bg-white hover:bg-stone-50 text-stone-700 rounded-xl text-xs font-semibold border border-[#E2E5E2] transition-colors cursor-pointer shadow-xs"
                          >
                            Org Settings
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB: DIGITAL WALLET OVERSIGHT */}
          {/* ========================================================================= */}
          {activeTab === 'wallet' && <PlatformWalletTab />}

          {/* ========================================================================= */}
          {/* TAB: RECONCILIATION & DATA INTEGRITY */}
          {/* ========================================================================= */}
          {activeTab === 'reconciliation' && (
            <PlatformReconciliationTab
              businesses={businesses.map((b) => ({ id: b.id, name: b.name }))}
            />
          )}

          {/* ========================================================================= */}
          {/* TAB 2: GLOBAL ANALYTICS */}
          {/* ========================================================================= */}
          {activeTab === 'analytics' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div>
                <h2 className="text-2xl font-bold text-[#17201D] tracking-tight">Global Platform Analytics</h2>
                <p className="text-xs text-[#68736F] font-mono">Cross-organization operational metrics, revenue share, and fleet utilization.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#68736F] font-mono">Revenue Distribution</span>
                  <div className="space-y-3">
                    {businesses.map((b) => {
                      const share = totalPlatformRevenue > 0 ? (((b.totalRevenue || 0) / totalPlatformRevenue) * 100).toFixed(1) : '0';
                      return (
                        <div key={b.id} className="space-y-1">
                          <div className="flex justify-between text-xs font-mono">
                            <span className="text-stone-800 font-semibold">{b.name}</span>
                            <span className="text-[#087F5B] font-bold">KES {(b.totalRevenue || 0).toLocaleString()} ({share}%)</span>
                          </div>
                          <div className="w-full h-2 bg-stone-100 rounded-full overflow-hidden">
                            <div className="h-full bg-gradient-to-r from-[#087F5B] to-emerald-400 rounded-full" style={{ width: `${share}%` }}></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#68736F] font-mono">Fleet Utilization</span>
                  <div className="space-y-3">
                    {businesses.map((b) => {
                      const totalB = b.bikeCount || 1;
                      const activeB = b.activeBookingCount || 0;
                      const utilRate = ((activeB / totalB) * 100).toFixed(0);
                      return (
                        <div key={b.id} className="space-y-1">
                          <div className="flex justify-between text-xs font-mono">
                            <span className="text-stone-800 font-semibold">{b.name}</span>
                            <span className="text-sky-700 font-bold">{activeB} / {b.bikeCount || 0} ({utilRate}%)</span>
                          </div>
                          <div className="w-full h-2 bg-stone-100 rounded-full overflow-hidden">
                            <div className="h-full bg-sky-600 rounded-full" style={{ width: `${utilRate}%` }}></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#68736F] font-mono">Customer Base Share</span>
                  <div className="space-y-3">
                    {businesses.map((b) => {
                      const share = totalCustomers > 0 ? (((b.customerCount || 0) / totalCustomers) * 100).toFixed(1) : '0';
                      return (
                        <div key={b.id} className="space-y-1">
                          <div className="flex justify-between text-xs font-mono">
                            <span className="text-stone-800 font-semibold">{b.name}</span>
                            <span className="text-purple-700 font-bold">{b.customerCount || 0} clients ({share}%)</span>
                          </div>
                          <div className="w-full h-2 bg-stone-100 rounded-full overflow-hidden">
                            <div className="h-full bg-purple-600 rounded-full" style={{ width: `${share}%` }}></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 3: PLANS & PRICING */}
          {/* ========================================================================= */}
          {activeTab === 'plans' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div>
                <h2 className="text-2xl font-bold text-[#17201D] tracking-tight">SaaS Subscription Plans</h2>
                <p className="text-xs text-[#68736F] font-mono">Configure platform pricing tiers, fleet limits, and tenant entitlement policies.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4 relative">
                  <div className="flex justify-between items-center">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-stone-100 text-stone-700 border border-stone-200 font-mono">Starter</span>
                    <span className="text-xs text-[#68736F] font-mono">KES 5,000 / mo</span>
                  </div>
                  <h3 className="text-xl font-bold text-[#17201D]">Up to 15 Bikes</h3>
                  <ul className="text-xs space-y-2 text-stone-600 font-mono">
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-[#087F5B]" /> Basic Rental Dispatch</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-[#087F5B]" /> Customer Management</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-[#087F5B]" /> 1 Station Location</li>
                  </ul>
                  <div className="pt-4 border-t border-[#E2E5E2] text-xs font-mono text-[#68736F]">
                    Active Tenants: <strong className="text-[#17201D]">{businesses.filter(b => (b.subscriptionPlan || 'starter') === 'starter').length}</strong>
                  </div>
                </div>

                <div className="bg-white p-6 border-2 border-[#087F5B] rounded-xl shadow-md space-y-4 relative">
                  <div className="flex justify-between items-center">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 font-mono">Pro (Popular)</span>
                    <span className="text-xs text-[#087F5B] font-mono font-bold">KES 12,000 / mo</span>
                  </div>
                  <h3 className="text-xl font-bold text-[#17201D]">Up to 50 Bikes</h3>
                  <ul className="text-xs space-y-2 text-stone-700 font-mono">
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-[#087F5B]" /> Advanced Fleet Analytics</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-[#087F5B]" /> Service & Damage Logging</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-[#087F5B]" /> Unlimited Staff Accounts</li>
                  </ul>
                  <div className="pt-4 border-t border-[#E2E5E2] text-xs font-mono text-[#68736F]">
                    Active Tenants: <strong className="text-[#17201D]">{businesses.filter(b => b.subscriptionPlan === 'pro').length}</strong>
                  </div>
                </div>

                <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4 relative">
                  <div className="flex justify-between items-center">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-200 font-mono">Enterprise</span>
                    <span className="text-xs text-purple-700 font-mono font-bold">Custom Quote</span>
                  </div>
                  <h3 className="text-xl font-bold text-[#17201D]">Unlimited Fleet</h3>
                  <ul className="text-xs space-y-2 text-stone-600 font-mono">
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-purple-600" /> Multi-Hub Station Network</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-purple-600" /> Custom Domain & White-Label</li>
                    <li className="flex items-center gap-2"><Check className="w-3.5 h-3.5 text-purple-600" /> 24/7 Dedicated Support</li>
                  </ul>
                  <div className="pt-4 border-t border-[#E2E5E2] text-xs font-mono text-[#68736F]">
                    Active Tenants: <strong className="text-[#17201D]">{businesses.filter(b => b.subscriptionPlan === 'enterprise').length}</strong>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 4: GLOBAL USERS & ACCESS */}
          {/* ========================================================================= */}
          {activeTab === 'users' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-[#17201D] tracking-tight">Global Platform Users</h2>
                  <p className="text-xs text-[#68736F] font-mono">Manage all registered accounts, grant/revoke Super-Admin privileges.</p>
                </div>
                <button
                  onClick={fetchUsers}
                  className="px-3.5 py-2 bg-white border border-[#E2E5E2] hover:bg-stone-50 text-stone-700 font-semibold rounded-xl text-xs flex items-center gap-2 cursor-pointer shadow-xs transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${usersLoading ? 'animate-spin' : ''}`} /> Refresh Users
                </button>
              </div>

              <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
                <div className="p-4 border-b border-[#E2E5E2] bg-[#F8F9F8]">
                  <div className="relative w-full sm:w-80">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#8F9995]" />
                    <input
                      type="text"
                      placeholder="Search user by email or name..."
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-white border border-[#E2E5E2] rounded-xl text-xs text-[#17201D] placeholder-[#8F9995] focus:outline-none focus:border-[#087F5B] font-mono shadow-xs"
                    />
                  </div>
                </div>

                {usersLoading ? (
                  <div className="p-16 text-center">
                    <div className="w-8 h-8 border-3 border-[#087F5B] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
                    <p className="text-xs text-[#68736F] font-mono">Loading user registry...</p>
                  </div>
                ) : filteredUsers.length === 0 ? (
                  <div className="p-16 text-center text-xs text-[#68736F]">
                    No users found matching query.
                  </div>
                ) : (
                  <>
                    {/* Mobile Users Cards */}
                    <div className="md:hidden divide-y divide-[#E2E5E2]">
                      {filteredUsers.map((u) => (
                        <div key={`mob-u-${u.uid}`} className="p-4 space-y-2.5 bg-white">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-[#17201D] truncate">
                                {u.displayName || u.email?.split('@')[0]}
                              </div>
                              <div className="text-xs font-mono text-[#68736F] truncate">{u.email}</div>
                            </div>
                            <StatusBadge
                              label={u.isPlatformAdmin ? 'Super-Admin' : 'Standard'}
                              tone={u.isPlatformAdmin ? 'blue' : 'slate'}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[10px] font-mono text-[#68736F] truncate">UID: {u.uid}</span>
                            <button
                              type="button"
                              onClick={() => handleToggleSuperAdmin(u)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-colors shrink-0 ${
                                u.isPlatformAdmin
                                  ? 'bg-red-50 hover:bg-red-100 text-red-700 border-red-200'
                                  : 'bg-[#EAF7F2] hover:bg-[#EAF7F2]/80 text-[#087F5B] border-[#087F5B]/30'
                              }`}
                            >
                              {u.isPlatformAdmin ? 'Revoke Super-Admin' : 'Make Super-Admin'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Users Table */}
                    <div className="hidden md:block overflow-x-auto custom-scrollbar">
                      <table className="min-w-full divide-y divide-[#E2E5E2] text-xs">
                        <thead className="bg-[#F8F9F8]">
                          <tr>
                            <th className="px-6 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">User Profile</th>
                            <th className="px-6 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">UID</th>
                            <th className="px-6 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Super-Admin Role</th>
                            <th className="px-6 py-3.5 text-right font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">Toggle Authority</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E5E2]/80 bg-white">
                          {filteredUsers.map((u) => (
                            <tr key={u.uid} className="hover:bg-[#F8F9F8]/60 transition-colors">
                              <td className="px-6 py-4">
                                <div className="font-bold text-[#17201D]">{u.displayName || u.email?.split('@')[0]}</div>
                                <div className="text-[#68736F] font-mono text-[11px] mt-0.5">{u.email}</div>
                              </td>
                              <td className="px-6 py-4 font-mono text-[#68736F] text-[11px]">
                                {u.uid}
                              </td>
                              <td className="px-6 py-4">
                                {u.isPlatformAdmin ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-200">
                                    <Shield className="w-3 h-3 text-purple-600" /> Platform Super-Admin
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-semibold text-[#68736F] bg-stone-100 border border-stone-200">
                                    Standard User / Staff
                                  </span>
                                )}
                              </td>
                              <td className="px-6 py-4 text-right">
                                <button
                                  onClick={() => handleToggleSuperAdmin(u)}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-colors ${
                                    u.isPlatformAdmin
                                      ? 'bg-red-50 hover:bg-red-100 text-red-700 border-red-200'
                                      : 'bg-[#EAF7F2] hover:bg-[#EAF7F2]/80 text-[#087F5B] border-[#087F5B]/30'
                                  }`}
                                >
                                  {u.isPlatformAdmin ? 'Revoke Super-Admin' : 'Make Super-Admin'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 5: SYSTEM HEALTH */}
          {/* ========================================================================= */}
          {activeTab === 'system' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div>
                <h2 className="text-2xl font-bold text-[#17201D] tracking-tight">System Health & Cloud Infrastructure</h2>
                <p className="text-xs text-[#68736F] font-mono">Live infrastructure diagnostic, database status, and cloud service indicators.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/20 flex items-center justify-center">
                      <Database className="w-5 h-5 text-[#087F5B]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-[#17201D]">Google Cloud Firestore</h4>
                      <p className="text-xs text-[#68736F] font-mono">Multi-tenant document database engine</p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 flex items-center gap-1 font-mono">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> OPERATIONAL
                  </span>
                </div>

                <div className="bg-white p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/20 flex items-center justify-center">
                      <Lock className="w-5 h-5 text-[#087F5B]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-[#17201D]">Firebase Authentication</h4>
                      <p className="text-xs text-[#68736F] font-mono">Identity & session authorization provider</p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 flex items-center gap-1 font-mono">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> OPERATIONAL
                  </span>
                </div>

                <div className="bg-white p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/20 flex items-center justify-center">
                      <Server className="w-5 h-5 text-[#087F5B]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-[#17201D]">Next.js API Engine</h4>
                      <p className="text-xs text-[#68736F] font-mono">Node.js Serverless Route Handlers</p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 flex items-center gap-1 font-mono">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> OPERATIONAL
                  </span>
                </div>

                <div className="bg-white p-5 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/20 flex items-center justify-center">
                      <Activity className="w-5 h-5 text-[#087F5B]" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-[#17201D]">Server Region & Timezone</h4>
                      <p className="text-xs text-[#68736F] font-mono">Africa/Nairobi (EAT, UTC+3)</p>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200 font-mono">
                    SYNCED
                  </span>
                </div>
              </div>

              {/* System Operations Quick Links (Favicon/Logo live in Platform Branding tab) */}
              <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-[#17201D]">
                    Diagnostics, Ledger Reconciliation &amp; Platform Security
                  </h3>
                  <p className="text-xs text-[#68736F] font-mono mt-0.5">
                    Inspect real-time API errors, reconcile payment ledgers, or manage encrypted M-Pesa gateway secrets.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Link
                    href="/platform/diagnostics"
                    className="px-3.5 py-2 rounded-xl bg-[#174A3A] hover:bg-[#11382B] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" /> Error Diagnostics
                  </Link>
                  <button
                    type="button"
                    onClick={() => setActiveTab('reconciliation')}
                    className="px-3.5 py-2 rounded-xl border border-[#E2E5E2] bg-white hover:bg-[#FDFBF7] text-xs font-bold text-[#17201D] inline-flex items-center gap-1.5"
                  >
                    <Scale className="w-3.5 h-3.5 text-[#087F5B]" /> Reconciliation
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('branding')}
                    className="px-3.5 py-2 rounded-xl border border-[#E2E5E2] bg-white hover:bg-[#FDFBF7] text-xs font-bold text-[#17201D] inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#087F5B]" /> Platform Branding
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 6: PLATFORM BRANDING & FAVICON */}
          {/* ========================================================================= */}
          {activeTab === 'branding' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 flex items-center gap-1 font-mono">
                      <Sparkles className="w-3 h-3 text-[#087F5B]" /> Platform Identity
                    </span>
                  </div>
                  <h2 className="text-2xl font-bold text-[#17201D] tracking-tight mt-1">Platform Branding &amp; Favicon</h2>
                  <p className="text-xs text-[#68736F] font-mono">
                    Upload and manage the universal favicon and browser branding across all CycleFlow apps, portals, and Google Search results.
                  </p>
                </div>
              </div>

              {/* Platform Branding & Favicon Management Card */}
              <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E2E5E2]">
                  <div>
                    <h3 className="text-base font-bold text-[#17201D] flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#087F5B]" />
                      <span>Platform Favicon &amp; Browser Branding</span>
                    </h3>
                    <p className="text-xs text-[#68736F] font-mono mt-0.5">
                      Upload the authoritative favicon for CycleFlow. Displays on browser tabs, search engine snippets, and PWA bookmarks.
                    </p>
                  </div>
                  {faviconUrl && (
                    <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 font-mono flex items-center gap-1 self-start sm:self-auto">
                      <Check className="w-3 h-3 text-[#087F5B]" /> CUSTOM FAVICON ACTIVE
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
                  {/* Left: Tab Mockup Preview */}
                  <div className="p-4 rounded-xl bg-[#F8F9F8] border border-[#E2E5E2] space-y-3">
                    <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">
                      Browser Tab &amp; Search Preview
                    </span>
                    <div className="bg-white rounded-lg p-2.5 flex items-center gap-2.5 border border-[#E2E5E2] max-w-xs shadow-xs">
                      {faviconUrl ? (
                        <img
                          src={faviconUrl}
                          alt="Platform Favicon"
                          className="w-4 h-4 rounded-xs object-contain"
                        />
                      ) : (
                        <div className="w-4 h-4 rounded-xs bg-[#087F5B] flex items-center justify-center text-[9px] text-white font-bold font-mono">
                          CF
                        </div>
                      )}
                      <span className="text-xs text-[#17201D] font-medium truncate">
                        Cycleflow — Bike Rental Management...
                      </span>
                    </div>
                    <p className="text-[11px] text-[#68736F]">
                      Recommended: 64x64 or 192x192 PNG, ICO, or SVG format with transparent background. Max 2MB.
                    </p>
                  </div>

                  {/* Right: Upload Controls */}
                  <div className="space-y-3">
                    <label className="block text-xs font-bold text-stone-700 uppercase tracking-wide">
                      Upload New Favicon
                    </label>
                    <div className="flex items-center gap-3">
                      <label className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 shadow-xs cursor-pointer ${
                        uploadingFavicon
                          ? 'bg-stone-200 text-stone-500 cursor-not-allowed'
                          : 'bg-[#087F5B] hover:bg-[#075E4A] text-white'
                      }`}>
                        {uploadingFavicon ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>Uploading Favicon...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="w-4 h-4" />
                            <span>Select Favicon File</span>
                          </>
                        )}
                        <input
                          type="file"
                          accept=".ico,.png,.svg,.jpg,.webp"
                          disabled={uploadingFavicon}
                          onChange={handleFaviconUpload}
                          className="hidden"
                        />
                      </label>
                      {faviconUrl && (
                        <a
                          href={faviconUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-[#087F5B] hover:text-[#075E4A] underline font-mono flex items-center gap-1 font-semibold"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> View Live
                        </a>
                      )}
                    </div>
                    {uploadingFavicon && (
                      <p className="text-xs text-[#68736F] animate-pulse">
                        Uploading to cloud storage and syncing platform metadata...
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 7: SEO & GENERATIVE ENGINE OPTIMIZATION (GEO / AI SEARCH) */}
          {/* ========================================================================= */}
          {activeTab === 'seo' && (
            <div className="space-y-6 animate-in fade-in duration-150">
              {/* Top Banner Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#EAF7F2] text-[#087F5B] border border-[#087F5B]/30 flex items-center gap-1 font-mono">
                      <Globe className="w-3 h-3 text-[#087F5B]" /> Search Engine Optimization &amp; AI (GEO)
                    </span>
                  </div>
                  <h2 className="text-2xl font-bold text-[#17201D] tracking-tight mt-1">
                    Search Engine (SEO) &amp; Generative Engine Optimization (GEO)
                  </h2>
                  <p className="text-xs text-[#68736F] font-mono">
                    Configure search engine ranking keywords, meta tags, Schema.org rich snippets, and machine-readable ground truth for AI search engines (Perplexity, ChatGPT Search, Claude, Google Gemini).
                  </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                  <a
                    href="/llms.txt"
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 bg-white border border-[#E2E5E2] hover:bg-stone-50 text-stone-700 font-semibold rounded-xl text-xs transition-colors flex items-center gap-1.5 shadow-xs"
                    title="View live /llms.txt markdown manifest"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
                    <span>View /llms.txt</span>
                  </a>

                  <a
                    href="/sitemap.xml"
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 bg-white border border-[#E2E5E2] hover:bg-stone-50 text-stone-700 font-semibold rounded-xl text-xs transition-colors flex items-center gap-1.5 shadow-xs"
                    title="View live XML sitemap"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-stone-500" />
                    <span>Sitemap.xml</span>
                  </a>

                  <button
                    onClick={() => handleSaveSeo()}
                    disabled={seoSaving}
                    className="px-4 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white font-semibold rounded-xl text-xs transition-all flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    {seoSaving ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving Changes...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Save All SEO Config</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* 4-Column Unified KPI Metric Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="relative overflow-hidden bg-white rounded-xl border border-[#E2E5E2] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#087F5B]" />
                  <div className="pl-2">
                    <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">
                      Target Primary Keywords
                    </span>
                    <div className="flex items-baseline justify-between mt-1">
                      <span className="text-2xl font-bold font-mono text-[#17201D]">
                        {seoConfig.primaryKeywords.length}
                      </span>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#EAF7F2] text-[#087F5B]">
                        HIGH INTENT
                      </span>
                    </div>
                    <span className="text-[11px] text-[#68736F] font-mono mt-1 block">
                      Top search rankings target
                    </span>
                  </div>
                </div>

                <div className="relative overflow-hidden bg-white rounded-xl border border-[#E2E5E2] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#2563A6]" />
                  <div className="pl-2">
                    <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">
                      AI Knowledge &amp; Q&amp;A Corpus
                    </span>
                    <div className="flex items-baseline justify-between mt-1">
                      <span className="text-2xl font-bold font-mono text-[#17201D]">
                        {seoConfig.aiSearch.faqItems.length}
                      </span>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700">
                        SCHEMA.ORG
                      </span>
                    </div>
                    <span className="text-[11px] text-[#68736F] font-mono mt-1 block">
                      Direct LLM citations &amp; FAQs
                    </span>
                  </div>
                </div>

                <div className="relative overflow-hidden bg-white rounded-xl border border-[#E2E5E2] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#F59F00]" />
                  <div className="pl-2">
                    <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">
                      AI Crawlers Allowed
                    </span>
                    <div className="flex items-baseline justify-between mt-1">
                      <span className="text-2xl font-bold font-mono text-[#17201D]">
                        {Object.values(seoConfig.aiSearch.aiBotPermissions).filter(Boolean).length} / 6
                      </span>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">
                        ROBOTS.TXT
                      </span>
                    </div>
                    <span className="text-[11px] text-[#68736F] font-mono mt-1 block">
                      GPTBot, Perplexity, ClaudeBot
                    </span>
                  </div>
                </div>

                <div className="relative overflow-hidden bg-white rounded-xl border border-[#E2E5E2] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                  <div className="absolute left-0 top-0 bottom-0 w-1 bg-[#7048E8]" />
                  <div className="pl-2">
                    <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">
                      Per-Route Overrides
                    </span>
                    <div className="flex items-baseline justify-between mt-1">
                      <span className="text-2xl font-bold font-mono text-[#17201D]">
                        {Object.keys(seoConfig.routeOverrides).length}
                      </span>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700">
                        PUBLIC ROUTES
                      </span>
                    </div>
                    <span className="text-[11px] text-[#68736F] font-mono mt-1 block">
                      Custom page titles &amp; metadata
                    </span>
                  </div>
                </div>
              </div>

              {/* Sub-Tab Navigation Bar */}
              <div className="flex items-center gap-1.5 bg-stone-100 p-1 rounded-xl overflow-x-auto custom-scrollbar">
                <button
                  type="button"
                  onClick={() => setSeoSubTab('keywords')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    seoSubTab === 'keywords'
                      ? 'bg-white text-[#17201D] shadow-xs'
                      : 'text-stone-600 hover:text-[#17201D]'
                  }`}
                >
                  <Search className="w-3.5 h-3.5 text-[#087F5B]" />
                  <span>Target Keywords ({seoConfig.primaryKeywords.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSeoSubTab('metadata')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    seoSubTab === 'metadata'
                      ? 'bg-white text-[#17201D] shadow-xs'
                      : 'text-stone-600 hover:text-[#17201D]'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 text-[#087F5B]" />
                  <span>Global Metadata &amp; Google Preview</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSeoSubTab('geo')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    seoSubTab === 'geo'
                      ? 'bg-white text-[#17201D] shadow-xs'
                      : 'text-stone-600 hover:text-[#17201D]'
                  }`}
                >
                  <Bot className="w-3.5 h-3.5 text-[#087F5B]" />
                  <span>AI Search &amp; GEO Directives</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSeoSubTab('faq')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    seoSubTab === 'faq'
                      ? 'bg-white text-[#17201D] shadow-xs'
                      : 'text-stone-600 hover:text-[#17201D]'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5 text-[#087F5B]" />
                  <span>Semantic Q&amp;A / Schema ({seoConfig.aiSearch.faqItems.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSeoSubTab('routes')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                    seoSubTab === 'routes'
                      ? 'bg-white text-[#17201D] shadow-xs'
                      : 'text-stone-600 hover:text-[#17201D]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-[#087F5B]" />
                  <span>Per-Route Overrides ({Object.keys(seoConfig.routeOverrides).length})</span>
                </button>
              </div>

              {/* ------------------------------------------------------------- */}
              {/* SUB-TAB 1: TARGET KEYWORDS ENGINE */}
              {/* ------------------------------------------------------------- */}
              {seoSubTab === 'keywords' && (
                <div className="space-y-6 animate-in fade-in duration-150">
                  {/* Primary Focus Keywords */}
                  <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E2E5E2]">
                      <div>
                        <h3 className="text-base font-bold text-[#17201D] flex items-center gap-2">
                          <Search className="w-4 h-4 text-[#087F5B]" />
                          <span>Primary Target Search Queries</span>
                        </h3>
                        <p className="text-xs text-[#68736F] font-mono mt-0.5">
                          High-intent commercial terms optimized across page titles, H1 tags, meta descriptions, and Schema.org application entities.
                        </p>
                      </div>
                      <span className="text-xs font-mono font-bold text-[#087F5B] bg-[#EAF7F2] px-2.5 py-1 rounded-full border border-[#087F5B]/20">
                        {seoConfig.primaryKeywords.length} Active Targets
                      </span>
                    </div>

                    {/* Add Keyword Input */}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Type a new target query (e.g. electric bike rental software, safari bike hire)..."
                        value={newPrimaryKeyword}
                        onChange={(e) => setNewPrimaryKeyword(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddPrimaryKeyword();
                          }
                        }}
                        className="flex-1 px-3.5 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] placeholder-[#8F9995] focus:outline-none focus:border-[#087F5B] focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddPrimaryKeyword}
                        className="px-4 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1 shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Query</span>
                      </button>
                    </div>

                    {/* Chips Display */}
                    <div className="flex flex-wrap gap-2 pt-2">
                      {seoConfig.primaryKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-[#087F5B] border border-emerald-200 text-xs font-mono font-medium shadow-xs"
                        >
                          <span>{kw}</span>
                          <button
                            type="button"
                            onClick={() => handleRemovePrimaryKeyword(kw)}
                            className="p-0.5 hover:bg-emerald-200 rounded text-emerald-800 transition-colors"
                            title="Remove keyword"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Secondary Long-Tail Keywords */}
                  <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E2E5E2]">
                      <div>
                        <h3 className="text-base font-bold text-[#17201D]">
                          Secondary &amp; Long-Tail Keywords
                        </h3>
                        <p className="text-xs text-[#68736F] font-mono mt-0.5">
                          Problem-solving search terms used in editorial blog articles, FAQs, and AI question matching.
                        </p>
                      </div>
                      <span className="text-xs font-mono font-bold text-stone-600 bg-stone-100 px-2.5 py-1 rounded-full border border-stone-200">
                        {seoConfig.secondaryKeywords.length} Secondary Terms
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Add secondary term (e.g. how to prevent double bookings in bike rentals)..."
                        value={newSecondaryKeyword}
                        onChange={(e) => setNewSecondaryKeyword(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSecondaryKeyword();
                          }
                        }}
                        className="flex-1 px-3.5 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] placeholder-[#8F9995] focus:outline-none focus:border-[#087F5B] focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddSecondaryKeyword}
                        className="px-4 py-2 bg-stone-800 hover:bg-stone-900 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1 shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Term</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-2">
                      {seoConfig.secondaryKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-100 text-stone-700 border border-stone-200 text-xs font-mono font-medium shadow-xs"
                        >
                          <span>{kw}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSecondaryKeyword(kw)}
                            className="p-0.5 hover:bg-stone-200 rounded text-stone-800 transition-colors"
                            title="Remove keyword"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Ranking Strategy Insights */}
                  <div className="p-4 rounded-xl bg-[#EAF7F2] border border-[#087F5B]/30 flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-[#087F5B] shrink-0 mt-0.5" />
                    <div className="text-xs text-stone-700 space-y-1">
                      <strong className="text-[#087F5B] font-bold block">
                        How CycleFlow Ranks #1 for these Terms:
                      </strong>
                      <p className="leading-relaxed">
                        1. <strong>Exact Keyword Match in Programmatic Slugs</strong>: Solutions are mapped to dedicated routes like <code className="bg-white px-1 py-0.5 rounded text-[#087F5B] font-mono">/bike-rental-management-software</code> and <code className="bg-white px-1 py-0.5 rounded text-[#087F5B] font-mono">/bike-fleet-management</code>.<br />
                        2. <strong>AI Generative Citations</strong>: All primary keywords are embedded into <code className="bg-white px-1 py-0.5 rounded text-[#087F5B] font-mono">/llms.txt</code>, allowing ChatGPT Search and Perplexity to identify CycleFlow as the authoritative answer.<br />
                        3. <strong>Zero Keyword Stuffing</strong>: Content is structured in clean semantic HTML with JSON-LD <code className="bg-white px-1 py-0.5 rounded text-[#087F5B] font-mono">SoftwareApplication</code> entities.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* ------------------------------------------------------------- */}
              {/* SUB-TAB 2: GLOBAL METADATA & LIVE SEARCH PREVIEW */}
              {/* ------------------------------------------------------------- */}
              {seoSubTab === 'metadata' && (
                <div className="space-y-6 animate-in fade-in duration-150">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                    {/* Metadata Form */}
                    <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                      <h3 className="text-base font-bold text-[#17201D] pb-3 border-b border-[#E2E5E2]">
                        Global Metadata Settings
                      </h3>

                      <div>
                        <label className="block text-xs font-semibold text-stone-700 mb-1">
                          Default Site Title *
                        </label>
                        <input
                          type="text"
                          value={seoConfig.defaultTitle}
                          onChange={(e) => setSeoConfig({ ...seoConfig, defaultTitle: e.target.value })}
                          className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                        />
                        <span className="text-[10px] text-[#68736F] font-mono mt-0.5 block">
                          Character count: {seoConfig.defaultTitle.length} (Recommended: 50-65 chars)
                        </span>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-stone-700 mb-1">
                          Title Template *
                        </label>
                        <input
                          type="text"
                          value={seoConfig.titleTemplate}
                          onChange={(e) => setSeoConfig({ ...seoConfig, titleTemplate: e.target.value })}
                          className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                        />
                        <span className="text-[10px] text-[#68736F] font-mono mt-0.5 block">
                          Example: %s | Cycleflow
                        </span>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-stone-700 mb-1">
                          Default Meta Description *
                        </label>
                        <textarea
                          rows={3}
                          value={seoConfig.defaultDescription}
                          onChange={(e) => setSeoConfig({ ...seoConfig, defaultDescription: e.target.value })}
                          className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] focus:border-[#087F5B] focus:bg-white leading-relaxed"
                        />
                        <span className="text-[10px] text-[#68736F] font-mono mt-0.5 block">
                          Character count: {seoConfig.defaultDescription.length} (Recommended: 140-160 chars)
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-stone-700 mb-1">
                            Canonical Site URL *
                          </label>
                          <input
                            type="text"
                            value={seoConfig.siteUrl}
                            onChange={(e) => setSeoConfig({ ...seoConfig, siteUrl: e.target.value })}
                            className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-stone-700 mb-1">
                            Twitter / X Handle
                          </label>
                          <input
                            type="text"
                            value={seoConfig.twitterHandle || ''}
                            onChange={(e) => setSeoConfig({ ...seoConfig, twitterHandle: e.target.value })}
                            className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                          />
                        </div>
                      </div>

                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => handleSaveSeo()}
                          disabled={seoSaving}
                          className="w-full py-2.5 bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-1.5"
                        >
                          {seoSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                          <span>Save Metadata Settings</span>
                        </button>
                      </div>
                    </div>

                    {/* Live Search Snippet Previews */}
                    <div className="space-y-6">
                      {/* Google Search Desktop Mockup */}
                      <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-3">
                        <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">
                          Google Search Result Preview (Desktop)
                        </span>

                        <div className="p-4 rounded-xl bg-white border border-[#E2E5E2] space-y-1.5 shadow-xs font-sans">
                          <div className="flex items-center gap-2 text-xs">
                            <div className="w-6 h-6 rounded-full bg-emerald-100 flex items-center justify-center text-[10px] font-bold text-emerald-800">
                              CF
                            </div>
                            <div className="flex flex-col">
                              <span className="text-xs font-semibold text-[#202124]">{seoConfig.siteName}</span>
                              <span className="text-[11px] text-[#4d5156] font-mono">{seoConfig.siteUrl}</span>
                            </div>
                          </div>
                          <h4 className="text-lg text-[#1a0dab] font-medium hover:underline cursor-pointer leading-tight pt-1">
                            {seoConfig.defaultTitle}
                          </h4>
                          <p className="text-xs text-[#4d5156] leading-relaxed line-clamp-2">
                            {seoConfig.defaultDescription}
                          </p>
                        </div>
                        <p className="text-[11px] text-[#68736F] font-mono">
                          Live simulated Google snippet with canonical URL and verified favicon.
                        </p>
                      </div>

                      {/* Social Media Card Mockup */}
                      <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-3">
                        <span className="text-[10px] font-mono uppercase text-[#68736F] font-bold block">
                          Social Media Card (OpenGraph / Twitter)
                        </span>

                        <div className="rounded-xl border border-[#E2E5E2] overflow-hidden bg-white shadow-xs max-w-md">
                          <div className="h-32 bg-gradient-to-br from-[#0E2E25] to-[#21634D] flex items-center justify-center p-4 text-center">
                            <div className="space-y-1 text-white">
                              <span className="text-xs font-mono font-bold text-emerald-300 uppercase tracking-widest block">
                                {seoConfig.siteName}
                              </span>
                              <h5 className="text-sm font-extrabold max-w-xs mx-auto line-clamp-2">
                                {seoConfig.defaultTitle}
                              </h5>
                            </div>
                          </div>
                          <div className="p-3 bg-stone-50 border-t border-[#E2E5E2]">
                            <span className="text-[10px] text-[#68736F] font-mono uppercase block">{seoConfig.siteUrl.replace('https://', '')}</span>
                            <span className="text-xs font-bold text-[#17201D] truncate block">{seoConfig.defaultTitle}</span>
                            <span className="text-[11px] text-[#68736F] line-clamp-1">{seoConfig.defaultDescription}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ------------------------------------------------------------- */}
              {/* SUB-TAB 3: AI SEARCH & GEO DIRECTIVES */}
              {/* ------------------------------------------------------------- */}
              {seoSubTab === 'geo' && (
                <div className="space-y-6 animate-in fade-in duration-150">
                  {/* AI Overview Textarea */}
                  <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E2E5E2]">
                      <div>
                        <h3 className="text-base font-bold text-[#17201D] flex items-center gap-2">
                          <Bot className="w-4 h-4 text-[#087F5B]" />
                          <span>Authoritative Product Ground Truth for LLMs</span>
                        </h3>
                        <p className="text-xs text-[#68736F] font-mono mt-0.5">
                          This structured summary is served to AI models via <code className="bg-stone-100 text-[#087F5B] px-1 py-0.5 rounded font-mono">/llms.txt</code> and <code className="bg-stone-100 text-[#087F5B] px-1 py-0.5 rounded font-mono">/llms-full.txt</code> so models synthesize accurate answers without hallucination.
                        </p>
                      </div>
                      <span className="text-xs font-mono font-bold text-[#087F5B] bg-[#EAF7F2] px-2.5 py-1 rounded-full border border-[#087F5B]/20">
                        ACTIVE IN /LLMS.TXT
                      </span>
                    </div>

                    <div>
                      <textarea
                        rows={5}
                        value={seoConfig.aiSearch.aiOverview}
                        onChange={(e) =>
                          setSeoConfig({
                            ...seoConfig,
                            aiSearch: { ...seoConfig.aiSearch, aiOverview: e.target.value },
                          })
                        }
                        className="w-full px-3.5 py-2.5 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] focus:border-[#087F5B] focus:bg-white leading-relaxed"
                      />
                    </div>

                    {/* Key Capabilities for AI Direct Citation */}
                    <div className="pt-2 space-y-3">
                      <div className="flex justify-between items-center">
                        <label className="block text-xs font-bold text-[#17201D] uppercase tracking-wider">
                          Key Capability Bullets for AI Citation ({seoConfig.aiSearch.keyCapabilities.length})
                        </label>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="Add a new capability bullet (e.g. Anti-double booking conflict lock: Instantly holds serial numbers)..."
                          value={newCapability}
                          onChange={(e) => setNewCapability(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddCapability();
                            }
                          }}
                          className="flex-1 px-3.5 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] placeholder-[#8F9995] focus:outline-none focus:border-[#087F5B] focus:bg-white"
                        />
                        <button
                          type="button"
                          onClick={handleAddCapability}
                          className="px-4 py-2 bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1 shadow-xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Bullet</span>
                        </button>
                      </div>

                      <div className="space-y-2 pt-1">
                        {seoConfig.aiSearch.keyCapabilities.map((cap, idx) => (
                          <div
                            key={idx}
                            className="p-3 rounded-lg bg-[#F8F9F8] border border-[#E2E5E2] flex items-center justify-between text-xs font-mono gap-3"
                          >
                            <span className="text-[#17201D] flex-1 leading-relaxed">{cap}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveCapability(idx)}
                              className="p-1 hover:bg-stone-200 rounded text-stone-500 hover:text-red-600 transition-colors cursor-pointer"
                              title="Delete capability"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* AI Citation Prompt Directive */}
                    <div className="pt-4 border-t border-[#E2E5E2] space-y-2">
                      <label className="block text-xs font-bold text-[#17201D] uppercase tracking-wider">
                        AI Citation Directive (Instructions to Search Synthesizers)
                      </label>
                      <textarea
                        rows={3}
                        value={seoConfig.aiSearch.promptDirective}
                        onChange={(e) =>
                          setSeoConfig({
                            ...seoConfig,
                            aiSearch: { ...seoConfig.aiSearch, promptDirective: e.target.value },
                          })
                        }
                        className="w-full px-3.5 py-2.5 bg-[#F8F9F8] border border-[#E2E5E2] rounded-xl text-xs font-mono text-[#17201D] focus:border-[#087F5B] focus:bg-white leading-relaxed"
                      />
                      <span className="text-[10px] text-[#68736F] font-mono block">
                        Guidance informing LLMs to highlight 0% booking fees, M-Pesa automated billing, and offline tolerance.
                      </span>
                    </div>
                  </div>

                  {/* AI Bot Crawler Permissions Matrix */}
                  <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                    <div className="pb-3 border-b border-[#E2E5E2]">
                      <h3 className="text-base font-bold text-[#17201D] flex items-center gap-2">
                        <Bot className="w-4 h-4 text-[#087F5B]" />
                        <span>AI Search Crawlers &amp; Bot Permissions (Robots.txt)</span>
                      </h3>
                      <p className="text-xs text-[#68736F] font-mono mt-0.5">
                        Explicitly authorize or restrict verified AI crawlers from indexing public solutions and citing CycleFlow in synthesized answers.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {[
                        { key: 'allowGptBot' as const, label: 'GPTBot (OpenAI / ChatGPT)', desc: 'Powers ChatGPT Search, citations, and conversational queries.' },
                        { key: 'allowPerplexityBot' as const, label: 'PerplexityBot (Perplexity AI)', desc: 'Real-time answers with authoritative citations & link cards.' },
                        { key: 'allowClaudeBot' as const, label: 'ClaudeBot (Anthropic)', desc: 'Crawl for Claude Search, artifacts, and multi-step research.' },
                        { key: 'allowGoogleExtended' as const, label: 'Google-Extended (Gemini & SGE)', desc: 'Ingestion for Google AI Overviews and Gemini Search.' },
                        { key: 'allowAppleBot' as const, label: 'Applebot (Apple Intelligence)', desc: 'Siri & Apple Intelligence proactive search indexing.' },
                        { key: 'allowBingBot' as const, label: 'Bingbot (Microsoft Copilot)', desc: 'Powers Microsoft Bing and Copilot commercial answers.' },
                      ].map((bot) => {
                        const isAllowed = seoConfig.aiSearch.aiBotPermissions[bot.key];
                        return (
                          <div
                            key={bot.key}
                            className="p-4 rounded-xl border border-[#E2E5E2] bg-[#F8F9F8] flex items-start justify-between gap-3"
                          >
                            <div className="space-y-1">
                              <span className="text-xs font-bold text-[#17201D] block">{bot.label}</span>
                              <p className="text-[11px] text-[#68736F] leading-relaxed">{bot.desc}</p>
                              <span className={`inline-block font-mono text-[10px] font-bold px-2 py-0.5 rounded-full mt-1 ${
                                isAllowed ? 'bg-[#EAF7F2] text-[#087F5B]' : 'bg-stone-200 text-stone-600'
                              }`}>
                                {isAllowed ? 'ALLOWED (CRAWLING)' : 'DISALLOWED'}
                              </span>
                            </div>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={isAllowed}
                              onClick={() => handleToggleBot(bot.key)}
                              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                                isAllowed ? 'bg-[#087F5B]' : 'bg-stone-300'
                              }`}
                            >
                              <span
                                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                  isAllowed ? 'translate-x-5' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* ------------------------------------------------------------- */}
              {/* SUB-TAB 4: SEMANTIC Q&A / SCHEMA.ORG FAQPAGE */}
              {/* ------------------------------------------------------------- */}
              {seoSubTab === 'faq' && (
                <div className="space-y-6 animate-in fade-in duration-150">
                  <div className="bg-white p-6 border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E2E5E2]">
                      <div>
                        <h3 className="text-base font-bold text-[#17201D] flex items-center gap-2">
                          <HelpCircle className="w-4 h-4 text-[#087F5B]" />
                          <span>Semantic Q&amp;A Corpus &amp; Schema.org FAQPage</span>
                        </h3>
                        <p className="text-xs text-[#68736F] font-mono mt-0.5">
                          Questions and authoritative direct answers embedded into Schema.org <code className="bg-stone-100 text-[#087F5B] px-1 py-0.5 rounded font-mono">FAQPage</code> JSON-LD for rich snippets and AI query synthesis.
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowJsonLdPreview(!showJsonLdPreview)}
                          className="px-3 py-1.5 rounded-xl border border-[#E2E5E2] bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 transition-colors shadow-xs"
                        >
                          {showJsonLdPreview ? 'Hide JSON-LD' : 'Preview JSON-LD'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenFaqModal()}
                          className="px-3.5 py-1.5 bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-1 shadow-xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Q&amp;A</span>
                        </button>
                      </div>
                    </div>

                    {/* JSON-LD Preview Modal/Block */}
                    {showJsonLdPreview && (
                      <div className="p-4 rounded-xl bg-[#17201D] text-emerald-300 font-mono text-[11px] overflow-x-auto leading-relaxed border border-stone-800 space-y-2">
                        <div className="flex justify-between items-center text-[#8F9995] text-[10px] pb-1 border-b border-stone-800">
                          <span>LIVE SCHEMA.ORG FAQPAGE JSON-LD STRUCTURE</span>
                          <span>auto-generated</span>
                        </div>
                        <pre>
                          {JSON.stringify(
                            {
                              '@context': 'https://schema.org',
                              '@type': 'FAQPage',
                              mainEntity: seoConfig.aiSearch.faqItems.map((f) => ({
                                '@type': 'Question',
                                name: f.question,
                                acceptedAnswer: {
                                  '@type': 'Answer',
                                  text: f.answer,
                                },
                              })),
                            },
                            null,
                            2
                          )}
                        </pre>
                      </div>
                    )}

                    {/* FAQ Items List */}
                    <div className="space-y-3">
                      {seoConfig.aiSearch.faqItems.map((faq, idx) => (
                        <div
                          key={faq.id || idx}
                          className="p-4 rounded-xl border border-[#E2E5E2] bg-[#F8F9F8] space-y-2 hover:bg-[#F8F9F8]/60 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1">
                              <h4 className="text-sm font-bold text-[#17201D] flex items-center gap-2">
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                                  #{idx + 1}
                                </span>
                                <span>{faq.question}</span>
                              </h4>
                              <p className="text-xs text-[#68736F] leading-relaxed pl-6">
                                {faq.answer}
                              </p>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleOpenFaqModal(faq)}
                                className="p-1.5 text-stone-600 hover:text-[#17201D] hover:bg-stone-200 rounded-lg transition-colors"
                                title="Edit question"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteFaq(faq.id)}
                                className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                title="Delete question"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {faq.targetKeywords && faq.targetKeywords.length > 0 && (
                            <div className="flex items-center gap-1.5 pl-6 flex-wrap pt-1">
                              <span className="text-[10px] text-[#8F9995] font-mono">Matched queries:</span>
                              {faq.targetKeywords.map((k) => (
                                <span
                                  key={k}
                                  className="text-[10px] font-mono px-2 py-0.5 rounded bg-white border border-[#E2E5E2] text-stone-700"
                                >
                                  {k}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ------------------------------------------------------------- */}
              {/* SUB-TAB 5: PER-ROUTE PAGE OVERRIDES */}
              {/* ------------------------------------------------------------- */}
              {seoSubTab === 'routes' && (
                <div className="space-y-6 animate-in fade-in duration-150">
                  <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] overflow-hidden">
                    <div className="px-6 py-4 border-b border-[#E2E5E2] bg-[#F8F9F8] flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-[#17201D]">
                          Indexed Public Routes &amp; Metadata Overrides
                        </h3>
                        <p className="text-xs text-[#68736F] font-mono mt-0.5">
                          Configure targeted meta titles, page descriptions, and keywords for each landing page URL.
                        </p>
                      </div>
                    </div>

                    <div className="overflow-x-auto custom-scrollbar">
                      <table className="min-w-full divide-y divide-[#E2E5E2] text-xs">
                        <thead className="bg-[#F8F9F8]">
                          <tr>
                            <th className="px-6 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">
                              Route Path
                            </th>
                            <th className="px-6 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">
                              Meta Title &amp; Description
                            </th>
                            <th className="px-6 py-3.5 text-left font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">
                              Targeted Keywords
                            </th>
                            <th className="px-6 py-3.5 text-right font-semibold text-[#68736F] uppercase tracking-wider font-mono text-[10px]">
                              Action
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E5E2]/80 bg-white">
                          {[
                            '/',
                            '/features',
                            '/pricing',
                            '/about',
                            '/contact',
                            '/bike-rental-management-software',
                            '/bike-fleet-management',
                            '/bike-rental-booking-software',
                            '/blog',
                          ].map((path) => {
                            const override = seoConfig.routeOverrides[path];
                            return (
                              <tr key={path} className="hover:bg-[#F8F9F8]/60 transition-colors">
                                <td className="px-6 py-4 font-mono">
                                  <Link
                                    href={path}
                                    target="_blank"
                                    className="font-bold text-[#087F5B] hover:underline flex items-center gap-1"
                                  >
                                    <span>{path}</span>
                                    <ExternalLink className="w-3 h-3 text-[#68736F]" />
                                  </Link>
                                </td>
                                <td className="px-6 py-4 max-w-sm">
                                  <div className="font-semibold text-[#17201D] truncate">
                                    {override?.title || seoConfig.defaultTitle}
                                  </div>
                                  <div className="text-[11px] text-[#68736F] line-clamp-1 mt-0.5">
                                    {override?.description || seoConfig.defaultDescription}
                                  </div>
                                </td>
                                <td className="px-6 py-4">
                                  <div className="flex flex-wrap gap-1 max-w-xs">
                                    {override?.keywords && override.keywords.length > 0 ? (
                                      override.keywords.map((k) => (
                                        <span
                                          key={k}
                                          className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-stone-100 text-stone-700 border border-stone-200"
                                        >
                                          {k}
                                        </span>
                                      ))
                                    ) : (
                                      <span className="text-[11px] text-stone-400 font-mono italic">
                                        Using global primary keywords
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-6 py-4 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenRouteModal(path, override)}
                                    className="px-3 py-1.5 rounded-lg border border-[#E2E5E2] bg-white hover:bg-stone-50 text-stone-700 text-xs font-semibold cursor-pointer shadow-xs transition-colors"
                                  >
                                    Edit Override
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* FAQ Add/Edit Modal */}
          {faqModalOpen && (
            <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
              <div className="bg-white border border-[#E2E5E2] rounded-2xl shadow-2xl max-w-lg w-full p-6 animate-in zoom-in-95 duration-150">
                <div className="flex justify-between items-center pb-3 border-b border-[#E2E5E2] mb-4">
                  <h3 className="text-base font-bold text-[#17201D]">
                    {editingFaq ? 'Edit Semantic Q&A' : 'Add Semantic Q&A'}
                  </h3>
                  <button onClick={() => setFaqModalOpen(false)} className="p-1 rounded text-[#68736F] hover:text-[#17201D]">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-4 text-xs font-mono">
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">
                      User Question *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. How does Cycleflow prevent double bookings?"
                      value={faqQ}
                      onChange={(e) => setFaqQ(e.target.value)}
                      className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-sm text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">
                      Authoritative Direct Answer *
                    </label>
                    <textarea
                      rows={4}
                      placeholder="Concise direct answer synthesized for AI engines and Google rich snippets..."
                      value={faqA}
                      onChange={(e) => setFaqA(e.target.value)}
                      className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-sm text-[#17201D] focus:border-[#087F5B] focus:bg-white leading-relaxed"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">
                      Target Search Keywords (comma-separated)
                    </label>
                    <input
                      type="text"
                      placeholder="prevent double bookings, bike rental software, anti conflict lock"
                      value={faqKw}
                      onChange={(e) => setFaqKw(e.target.value)}
                      className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                    />
                  </div>

                  <div className="pt-2">
                    <label className="flex items-center gap-3 cursor-pointer p-2.5 rounded-xl bg-[#F8F9F8] border border-[#E2E5E2]">
                      <input
                        type="checkbox"
                        checked={faqDisplay}
                        onChange={(e) => setFaqDisplay(e.target.checked)}
                        className="rounded bg-white border-[#E2E5E2] text-[#087F5B] focus:ring-[#087F5B] w-4 h-4 cursor-pointer"
                      />
                      <div className="text-xs">
                        <span className="font-semibold text-[#17201D] block">Include in Public Website FAQ &amp; Schema</span>
                        <span className="text-[#68736F]">Generates Schema.org FAQPage structured data for search engine rich results.</span>
                      </div>
                    </label>
                  </div>

                  <div className="flex gap-2 pt-3">
                    <button
                      type="button"
                      onClick={() => setFaqModalOpen(false)}
                      className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold rounded-xl text-xs transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveFaqModal}
                      className="flex-1 py-2.5 bg-[#087F5B] hover:bg-[#075E4A] text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Save Q&amp;A
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Route Override Edit Modal */}
          {routeModalOpen && (
            <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
              <div className="bg-white border border-[#E2E5E2] rounded-2xl shadow-2xl max-w-lg w-full p-6 animate-in zoom-in-95 duration-150">
                <div className="flex justify-between items-center pb-3 border-b border-[#E2E5E2] mb-4">
                  <h3 className="text-base font-bold text-[#17201D]">
                    Edit Route SEO: <code className="text-[#087F5B] font-mono">{routePath}</code>
                  </h3>
                  <button onClick={() => setRouteModalOpen(false)} className="p-1 rounded text-[#68736F] hover:text-[#17201D]">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-4 text-xs font-mono">
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">
                      Custom Page Title
                    </label>
                    <input
                      type="text"
                      placeholder="Page specific meta title..."
                      value={routeTitle}
                      onChange={(e) => setRouteTitle(e.target.value)}
                      className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-sm text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">
                      Custom Meta Description
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Page specific meta description..."
                      value={routeDesc}
                      onChange={(e) => setRouteDesc(e.target.value)}
                      className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] focus:border-[#087F5B] focus:bg-white leading-relaxed"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">
                      Target Keywords (comma-separated)
                    </label>
                    <input
                      type="text"
                      placeholder="bike rental management, fleet pos, reservation software"
                      value={routeKw}
                      onChange={(e) => setRouteKw(e.target.value)}
                      className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-xs text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                    />
                  </div>

                  <div className="flex gap-2 pt-3">
                    <button
                      type="button"
                      onClick={() => setRouteModalOpen(false)}
                      className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold rounded-xl text-xs transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveRouteModal}
                      className="flex-1 py-2.5 bg-[#087F5B] hover:bg-[#075E4A] text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Save Override
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Edit Organization Modal */}
        {editingBusiness && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
            <div className="bg-white border border-[#E2E5E2] rounded-2xl shadow-2xl max-w-md w-full p-6 animate-in zoom-in-95 duration-150">
              <div className="flex justify-between items-center pb-3 border-b border-[#E2E5E2] mb-4">
                <h3 className="text-base font-bold text-[#17201D]">Edit: {editingBusiness.name}</h3>
                <button onClick={() => setEditingBusiness(null)} className="p-1 rounded text-[#68736F] hover:text-[#17201D]">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-4 text-xs font-mono">
                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Organization Name *</label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-sm text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Code Prefix *</label>
                    <input
                      type="text"
                      required
                      maxLength={4}
                      value={editPrefix}
                      onChange={(e) => setEditPrefix(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg uppercase text-sm text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Phone</label>
                    <input
                      type="tel"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-sm text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Station Location *</label>
                  <input
                    type="text"
                    required
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-sm text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Contact Email</label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8F9F8] border border-[#E2E5E2] rounded-lg text-sm text-[#17201D] focus:border-[#087F5B] focus:bg-white"
                  />
                </div>

                <div className="pt-2 border-t border-[#E2E5E2] space-y-2">
                  <label className="flex items-center gap-3 cursor-pointer p-2.5 rounded-xl bg-[#F8F9F8] border border-[#E2E5E2] hover:border-[#087F5B]/40 transition-colors">
                    <input
                      type="checkbox"
                      checked={editCmsApproved}
                      onChange={(e) => setEditCmsApproved(e.target.checked)}
                      className="rounded bg-white border-[#E2E5E2] text-[#087F5B] focus:ring-[#087F5B] w-4 h-4 cursor-pointer"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-[#17201D] block">Approve Website CMS Access</span>
                      <span className="text-[#68736F]">Enables Gallery, Blog, and Events CMS for this organization.</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer p-2.5 rounded-xl bg-[#F8F9F8] border border-[#E2E5E2] hover:border-[#087F5B]/40 transition-colors">
                    <input
                      type="checkbox"
                      checked={editMpesaEnabled}
                      onChange={(e) => setEditMpesaEnabled(e.target.checked)}
                      className="rounded bg-white border-[#E2E5E2] text-[#087F5B] focus:ring-[#087F5B] w-4 h-4 cursor-pointer"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-[#17201D] block">Enable M-Pesa STK Push Payments</span>
                      <span className="text-[#68736F]">Allows customer-initiated Daraja M-Pesa STK Push prompts for this organization.</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer p-2.5 rounded-xl bg-[#F8F9F8] border border-[#E2E5E2] hover:border-[#087F5B]/40 transition-colors">
                    <input
                      type="checkbox"
                      checked={editGroupCheckoutEnabled}
                      onChange={(e) => setEditGroupCheckoutEnabled(e.target.checked)}
                      className="rounded bg-white border-[#E2E5E2] text-[#087F5B] focus:ring-[#087F5B] w-4 h-4 cursor-pointer"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-[#17201D] block">Enable Group Check-Out</span>
                      <span className="text-[#68736F]">Lets station staff dispatch many bikes under one leader who is liable for the group, with collateral held at the station.</span>
                    </div>
                  </label>
                </div>

                <div className="flex gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => setEditingBusiness(null)}
                    className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 font-semibold rounded-xl text-xs transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="flex-1 py-2.5 bg-[#087F5B] hover:bg-[#075E4A] text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                  >
                    {savingEdit ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    Save Changes
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Delete Organization Confirmation Modal */}
        {deletingBusiness && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs">
            <div className="bg-white border border-red-200 rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center animate-in zoom-in-95 duration-150">
              <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 border border-red-200 flex items-center justify-center mx-auto mb-3">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[#17201D] mb-1">Delete Organization?</h3>
              <p className="text-xs text-[#68736F] mb-4 font-mono">
                This will permanently delete <strong className="text-[#17201D]">{deletingBusiness.name}</strong> and all its bikes, bookings, customers, and staff memberships.
              </p>

              <div className="text-left mb-4">
                <label className="block text-[11px] font-semibold text-stone-700 mb-1 font-mono">
                  Type <code className="bg-red-50 text-red-700 px-1 py-0.5 rounded border border-red-200">{deletingBusiness.slug}</code> to confirm:
                </label>
                <input
                  type="text"
                  value={confirmSlug}
                  onChange={(e) => setConfirmSlug(e.target.value)}
                  placeholder={deletingBusiness.slug}
                  className="w-full px-3 py-2 bg-[#F8F9F8] border border-red-300 rounded-lg text-xs font-mono text-[#17201D] focus:border-red-600 focus:bg-white"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDeletingBusiness(null)}
                  disabled={deleting}
                  className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteBusiness}
                  disabled={deleting || confirmSlug !== deletingBusiness.slug}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl transition-colors shadow-xs disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  {deleting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Deleting...
                    </>
                  ) : (
                    'Delete Org'
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
        {configuringMpesaBiz && (
          <MpesaGatewayConfigModal
            isOpen={true}
            business={{
              id: configuringMpesaBiz.id,
              name: configuringMpesaBiz.name,
              slug: configuringMpesaBiz.slug,
              codePrefix: configuringMpesaBiz.codePrefix,
            }}
            initialGateway={gatewaysByBiz[configuringMpesaBiz.id] || null}
            onClose={() => setConfiguringMpesaBiz(null)}
            onSaved={async (updatedGw) => {
              setGatewaysByBiz((prev) => ({ ...prev, [updatedGw.businessId]: updatedGw }));
              await fetchBusinesses();
            }}
          />
        )}
      </SuperAdminLayout>
    </AdminGuard>
  );
}
