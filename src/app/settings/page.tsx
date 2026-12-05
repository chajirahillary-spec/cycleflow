'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { 
  Check, 
  Settings as SettingsIcon, 
  RefreshCw, 
  Building2, 
  DollarSign, 
  Clock, 
  Sliders, 
  AlertCircle,
  Palette,
  Upload,
  Image as ImageIcon,
  ExternalLink,
  Copy,
  Smartphone,
  Sparkles,
  CheckCircle2,
  Globe,
  Lock,
  Share2,
  Shield,
  Users,
  KeyRound
} from 'lucide-react';
import Link from 'next/link';
import { compressImage } from '@/lib/imageCompressor';
import IntelligencePolicyCard from '@/components/intelligence/IntelligencePolicyCard';
import MpesaGatewayConfigModal from '@/components/platform/MpesaGatewayConfigModal';
import type { SafeTenantGatewaySummary } from '@/lib/mpesa/tenantConfigPure';

interface SettingsFormData {
  name: string;
  codePrefix: string;
  phone: string;
  email: string;
  location: string;
  currency: string;
  timezone: string;
  defaultHourlyRate: number;
  defaultDailyRate: number;
  billingModel: 'exact' | 'round_half_hour' | 'round_hour';
  requirePaymentBeforeRental: boolean;
  allowOvernightRentals: boolean;
  defaultCondition: string;
  // Portal & Branding
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  themePreset: string;
  holdWindowMinutes: number;
  operatingHoursStart: string;
  operatingHoursEnd: string;
  welcomeBanner: string;
  requireReturnPhoto: boolean;
  // Group Check-Out
  groupCheckoutMaxBikes: number;
  groupCheckoutMinCollateral: number;
}

const THEME_PRESETS = [
  { id: 'emerald', name: 'CycleFlow Emerald', primary: '#087F5B', secondary: '#174A3A', accent: '#10B981' },
  { id: 'indigo', name: 'Royal Indigo', primary: '#4F46E5', secondary: '#312E81', accent: '#6366F1' },
  { id: 'azure', name: 'Ocean Azure', primary: '#0284C7', secondary: '#0C4A6E', accent: '#38BDF8' },
  { id: 'amber', name: 'Sunset Amber', primary: '#D97706', secondary: '#78350F', accent: '#F59E0B' },
  { id: 'crimson', name: 'Crimson Speed', primary: '#DC2626', secondary: '#7F1D1D', accent: '#EF4444' },
  { id: 'obsidian', name: 'Midnight Slate', primary: '#334155', secondary: '#0F172A', accent: '#64748B' },
];

export default function SettingsPage() {
  const { user, isPlatformAdmin } = useAuth();
  const { currentBusiness, refreshBusiness, hasPerm } = useTenant();
  const canManageGateway =
    isPlatformAdmin ||
    hasPerm('MANAGE_PAYMENT_GATEWAY') ||
    hasPerm('MANAGE_BUSINESS_SETTINGS');

  const [form, setForm] = useState<SettingsFormData>({
    name: '',
    codePrefix: 'SP',
    phone: '',
    email: '',
    location: '',
    currency: 'KES',
    timezone: 'Africa/Nairobi',
    defaultHourlyRate: 60,
    defaultDailyRate: 300,
    billingModel: 'exact',
    requirePaymentBeforeRental: false,
    allowOvernightRentals: true,
    defaultCondition: 'Excellent',
    logoUrl: '',
    primaryColor: '#087F5B',
    secondaryColor: '#174A3A',
    accentColor: '#10B981',
    themePreset: 'emerald',
    holdWindowMinutes: 25,
    operatingHoursStart: '07:00',
    operatingHoursEnd: '20:00',
    welcomeBanner: 'Welcome! Reserve your bike online with our express hold pass.',
    requireReturnPhoto: false,
    groupCheckoutMaxBikes: 10,
    groupCheckoutMinCollateral: 1,
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [togglingMpesa, setTogglingMpesa] = useState(false);
  const [togglingGroupCheckout, setTogglingGroupCheckout] = useState(false);
  const [gatewaySummary, setGatewaySummary] = useState<SafeTenantGatewaySummary | null>(null);
  const [mpesaModalOpen, setMpesaModalOpen] = useState(false);

  // Logo upload state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const isPortalAllowed = Boolean(currentBusiness?.portalEnabled || currentBusiness?.settings?.portal?.enabled);
  const isMpesaAllowed =
    currentBusiness?.mpesaEnabled !== undefined
      ? Boolean(currentBusiness.mpesaEnabled)
      : currentBusiness?.settings?.modules?.mpesaStkPush !== undefined
      ? Boolean(currentBusiness.settings.modules.mpesaStkPush)
      : false;

  const isGroupCheckoutAllowed =
    currentBusiness?.groupCheckoutEnabled !== undefined
      ? Boolean(currentBusiness.groupCheckoutEnabled)
      : currentBusiness?.settings?.modules?.groupCheckout !== undefined
      ? Boolean(currentBusiness.settings.modules.groupCheckout)
      : false;

  const handleToggleMpesa = async () => {
    if (!user || !currentBusiness || !isPlatformAdmin) return;
    setTogglingMpesa(true);
    setError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': currentBusiness.id,
        },
        body: JSON.stringify({
          businessId: currentBusiness.id,
          mpesaEnabled: !isMpesaAllowed,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (res.status === 409 && errData.code === 'MPESA_CREDENTIALS_REQUIRED') {
          setMpesaModalOpen(true);
        }
        throw new Error(errData.error || 'Failed to update M-Pesa integration status');
      }
      await refreshBusiness();
      const gwRes = await fetch(
        `/api/platform/mpesa?businessId=${encodeURIComponent(currentBusiness.id)}`,
        {
          headers: { Authorization: `Bearer ${token}`, 'x-business-id': currentBusiness.id },
          cache: 'no-store',
        }
      ).catch(() => null);
      if (gwRes?.ok) {
        const gwJson = await gwRes.json().catch(() => null);
        if (gwJson?.gateway) setGatewaySummary(gwJson.gateway);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to update M-Pesa integration status');
    } finally {
      setTogglingMpesa(false);
    }
  };

  const handleToggleGroupCheckout = async () => {
    if (!user || !currentBusiness || !isPlatformAdmin) return;
    setTogglingGroupCheckout(true);
    setError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'x-business-id': currentBusiness.id,
        },
        body: JSON.stringify({
          businessId: currentBusiness.id,
          groupCheckoutEnabled: !isGroupCheckoutAllowed,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to update Group Check-Out module status');
      }
      await refreshBusiness();
    } catch (err: any) {
      setError(err.message || 'Failed to update Group Check-Out module status');
    } finally {
      setTogglingGroupCheckout(false);
    }
  };

  useEffect(() => {
    if (!currentBusiness?.id || !user) return;
    let active = true;
    user
      .getIdToken()
      .then((token) =>
        fetch(`/api/platform/mpesa?businessId=${encodeURIComponent(currentBusiness.id)}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'x-business-id': currentBusiness.id,
          },
          cache: 'no-store',
        })
      )
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.gateway) setGatewaySummary(json.gateway as SafeTenantGatewaySummary);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentBusiness?.id, user]);

  useEffect(() => {
    if (currentBusiness) {
      const bSettings = currentBusiness.settings || ({} as any);
      const branding: any = bSettings.branding || {};
      const portal: any = bSettings.portal || {};

      setForm({
        name: currentBusiness.name || '',
        codePrefix: currentBusiness.codePrefix || 'SP',
        phone: currentBusiness.phone || '',
        email: currentBusiness.email || '',
        location: currentBusiness.location || '',
        currency: currentBusiness.currency || 'KES',
        timezone: currentBusiness.timezone || 'Africa/Nairobi',
        defaultHourlyRate: bSettings.pricing?.hourlyRate ?? 60,
        defaultDailyRate: bSettings.pricing?.dailyRate ?? 300,
        billingModel: bSettings.pricing?.billingModel ?? 'exact',
        requirePaymentBeforeRental: bSettings.rental?.requirePaymentBeforeRental ?? false,
        allowOvernightRentals: bSettings.rental?.allowOvernightRentals ?? true,
        defaultCondition: bSettings.rental?.defaultCondition ?? 'Excellent',
        logoUrl: branding.logoUrl || currentBusiness.logoUrl || '',
        primaryColor: branding.primaryColor || '#087F5B',
        secondaryColor: branding.secondaryColor || '#174A3A',
        accentColor: branding.accentColor || '#10B981',
        themePreset: branding.themePreset || 'emerald',
        holdWindowMinutes: portal.holdWindowMinutes ?? 25,
        operatingHoursStart: portal.operatingHoursStart || '07:00',
        operatingHoursEnd: portal.operatingHoursEnd || '20:00',
        welcomeBanner: portal.welcomeBanner || `Welcome to ${currentBusiness.name}! Reserve bikes live from home.`,
        requireReturnPhoto: portal.requireReturnPhoto ?? false,
        groupCheckoutMaxBikes: bSettings.groupCheckout?.maxBikes ?? 10,
        groupCheckoutMinCollateral: bSettings.groupCheckout?.minCollateralItems ?? 1,
      });
      setLoading(false);
    }
  }, [currentBusiness]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    if (type === 'checkbox') {
      const { checked } = e.target as HTMLInputElement;
      setForm((prev) => ({ ...prev, [name]: checked }));
    } else {
      setForm((prev) => ({
        ...prev,
        [name]: name.includes('Rate') || name === 'holdWindowMinutes' || name.startsWith('groupCheckout') ? Number(value) : value,
      }));
    }
  };

  const handleApplyPreset = (preset: typeof THEME_PRESETS[0]) => {
    setForm((prev) => ({
      ...prev,
      primaryColor: preset.primary,
      secondaryColor: preset.secondary,
      accentColor: preset.accent,
      themePreset: preset.id,
    }));
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user || !currentBusiness) return;

    if (!file.type.startsWith('image/')) {
      setError('Please select an image file (PNG, JPG, SVG, WEBP).');
      return;
    }

    setUploadingLogo(true);
    setError(null);

    try {
      let fileToUpload = file;
      try {
        const compressed = await compressImage(file, 800, 0.9);
        fileToUpload = compressed.file;
      } catch (cErr) {
        console.warn('Logo compression fallback:', cErr);
      }

      const token = await user.getIdToken();
      const fd = new FormData();
      fd.append('logo', fileToUpload);
      fd.append('businessId', currentBusiness.id);

      const res = await fetch('/api/businesses/branding', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'x-business-id': currentBusiness.id,
        },
        body: fd,
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to upload logo');
      }

      const { logoUrl } = await res.json();
      setForm((prev) => ({ ...prev, logoUrl }));
      await refreshBusiness();
    } catch (err: any) {
      console.error('Logo upload error:', err);
      setError(err.message || 'Failed to upload logo');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleCopyPortalUrl = () => {
    if (typeof window === 'undefined' || !currentBusiness) return;
    const url = `${window.location.origin}/portal/${currentBusiness.slug || currentBusiness.id}`;
    navigator.clipboard.writeText(url);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2500);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !currentBusiness?.id) return;
    setSaving(true);
    setError(null);

    try {
      const token = await user.getIdToken();
      const payload = {
        name: form.name,
        codePrefix: form.codePrefix,
        phone: form.phone,
        email: form.email,
        location: form.location,
        currency: form.currency,
        timezone: form.timezone,
        logoUrl: form.logoUrl,
        settings: {
          pricing: {
            hourlyRate: form.defaultHourlyRate,
            dailyRate: form.defaultDailyRate,
            billingModel: form.billingModel,
          },
          rental: {
            requirePaymentBeforeRental: form.requirePaymentBeforeRental,
            allowOvernightRentals: form.allowOvernightRentals,
            defaultLocation: form.location,
            defaultCondition: form.defaultCondition,
          },
          branding: {
            primaryColor: form.primaryColor,
            secondaryColor: form.secondaryColor,
            accentColor: form.accentColor,
            logoUrl: form.logoUrl,
            themePreset: form.themePreset,
          },
          portal: {
            enabled: isPortalAllowed,
            holdWindowMinutes: form.holdWindowMinutes,
            operatingHoursStart: form.operatingHoursStart,
            operatingHoursEnd: form.operatingHoursEnd,
            welcomeBanner: form.welcomeBanner,
            requireReturnPhoto: form.requireReturnPhoto,
          },
          groupCheckout: {
            maxBikes: Number(form.groupCheckoutMaxBikes) || 10,
            minCollateralItems: Number(form.groupCheckoutMinCollateral) || 1,
          },
        },
      };

      const res = await fetch('/api/businesses', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'x-business-id': currentBusiness.id,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to save organization settings.');
      }

      await refreshBusiness();
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      console.error('Failed to save settings:', err);
      setError(err.message || 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminGuard requiredPermission="MANAGE_BUSINESS_SETTINGS">
      <SidebarLayout>
        <div className="space-y-6 max-w-4xl">
          <div>
            <h1 className="text-2xl font-bold text-stone-900 font-heading">
              Organization Settings — {currentBusiness?.name}
            </h1>
            <p className="text-sm text-stone-500 font-mono">
              Configure business profile, currency, timezone, rates, and operational defaults.
            </p>
          </div>

          {loading ? (
            <div className="py-16 text-center">
              <div className="w-8 h-8 border-3 border-[#087F5B] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
              <p className="text-sm text-stone-500 font-mono">Loading organization settings...</p>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-6">
              {/* Business Profile Section */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs space-y-5">
                <div className="flex items-center gap-2 border-b border-stone-100 pb-3">
                  <Building2 className="w-4 h-4 text-[#087F5B]" />
                  <h2 className="text-sm font-bold text-stone-800 uppercase tracking-wider">
                    Business Profile & Identity
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">
                      Business / Organization Name *
                    </label>
                    <input
                      type="text"
                      name="name"
                      required
                      value={form.name}
                      onChange={handleChange}
                      className="block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                      placeholder="e.g. Swift Pedals"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">
                      Bike Code Prefix (2-4 letters) *
                    </label>
                    <input
                      type="text"
                      name="codePrefix"
                      required
                      maxLength={4}
                      value={form.codePrefix}
                      onChange={handleChange}
                      className="block w-full px-3 py-2 border border-stone-300 rounded-md text-sm font-mono uppercase focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                      placeholder="e.g. SP"
                    />
                    <p className="text-[10px] text-stone-400 mt-1">Used to generate bike IDs (e.g. {form.codePrefix}-001).</p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Contact Phone</label>
                    <input
                      type="tel"
                      name="phone"
                      value={form.phone}
                      onChange={handleChange}
                      className="block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                      placeholder="0712345678"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Contact Email</label>
                    <input
                      type="email"
                      name="email"
                      value={form.email}
                      onChange={handleChange}
                      className="block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                      placeholder="rentals@organization.com"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Primary Station Location *</label>
                    <input
                      type="text"
                      name="location"
                      required
                      value={form.location}
                      onChange={handleChange}
                      className="block w-full px-3 py-2 border border-stone-300 rounded-md text-sm focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                      placeholder="e.g. Right Egerton University Gate"
                    />
                  </div>
                </div>
              </div>

              {/* Regional & Financial Settings */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs space-y-5">
                <div className="flex items-center gap-2 border-b border-stone-100 pb-3">
                  <DollarSign className="w-4 h-4 text-[#087F5B]" />
                  <h2 className="text-sm font-bold text-stone-800 uppercase tracking-wider">
                    Regional & Pricing Configuration
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Currency Code</label>
                    <select
                      name="currency"
                      value={form.currency}
                      onChange={handleChange}
                      className="block w-full px-3 py-2 border border-stone-300 rounded-md text-sm bg-white focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                    >
                      <option value="KES">KES — Kenyan Shilling</option>
                      <option value="USD">USD — US Dollar</option>
                      <option value="EUR">EUR — Euro</option>
                      <option value="GBP">GBP — British Pound</option>
                      <option value="UGX">UGX — Ugandan Shilling</option>
                      <option value="TZS">TZS — Tanzanian Shilling</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Timezone</label>
                    <select
                      name="timezone"
                      value={form.timezone}
                      onChange={handleChange}
                      className="block w-full px-3 py-2 border border-stone-300 rounded-md text-sm bg-white focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                    >
                      <option value="Africa/Nairobi">Africa/Nairobi (EAT, UTC+3)</option>
                      <option value="UTC">UTC (Universal Coordinated Time)</option>
                      <option value="Africa/Johannesburg">Africa/Johannesburg (SAST, UTC+2)</option>
                      <option value="Africa/Lagos">Africa/Lagos (WAT, UTC+1)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">
                      Default Hourly Rate ({form.currency})
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-stone-400 text-sm font-mono">
                        {form.currency}
                      </span>
                      <input
                        type="number"
                        name="defaultHourlyRate"
                        min="0"
                        required
                        value={form.defaultHourlyRate}
                        onChange={handleChange}
                        className="block w-full pl-14 pr-3 py-2 border border-stone-300 rounded-md text-sm font-mono focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-600 mb-1">
                      Default Daily Rate ({form.currency})
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-stone-400 text-sm font-mono">
                        {form.currency}
                      </span>
                      <input
                        type="number"
                        name="defaultDailyRate"
                        min="0"
                        required
                        value={form.defaultDailyRate}
                        onChange={handleChange}
                        className="block w-full pl-14 pr-3 py-2 border border-stone-300 rounded-md text-sm font-mono focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                      />
                    </div>
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-stone-600 mb-1">Billing Model</label>
                    <select
                      name="billingModel"
                      value={form.billingModel}
                      onChange={handleChange}
                      className="block w-full px-3 py-2 border border-stone-300 rounded-md text-sm bg-white font-medium focus:ring-1 focus:ring-[#087F5B] focus:border-[#087F5B]"
                    >
                      <option value="exact">Exact Minutes (Strict per-minute usage)</option>
                      <option value="round_half_hour">Round to Nearest 30 Mins (Minimum 30 min block)</option>
                      <option value="round_hour">Round Up to Full Hour (Minimum 1 hour block)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Operational Policies Section */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs space-y-5">
                <div className="flex items-center gap-2 border-b border-stone-100 pb-3">
                  <Sliders className="w-4 h-4 text-[#087F5B]" />
                  <h2 className="text-sm font-bold text-stone-800 uppercase tracking-wider">
                    Rental Policies
                  </h2>
                </div>

                <div className="space-y-4">
                  <label className="flex items-center space-x-3 cursor-pointer">
                    <input
                      type="checkbox"
                      name="requirePaymentBeforeRental"
                      checked={form.requirePaymentBeforeRental}
                      onChange={handleChange}
                      className="w-4 h-4 text-[#087F5B] rounded border-stone-300 focus:ring-[#087F5B]"
                    />
                    <div>
                      <p className="text-sm font-semibold text-stone-800">Require Pre-Payment Before Dispatch</p>
                      <p className="text-xs text-stone-500">
                        When enabled, bike cannot transition to ACTIVE status until marked PAID.
                      </p>
                    </div>
                  </label>

                  <label className="flex items-center space-x-3 cursor-pointer">
                    <input
                      type="checkbox"
                      name="allowOvernightRentals"
                      checked={form.allowOvernightRentals}
                      onChange={handleChange}
                      className="w-4 h-4 text-[#087F5B] rounded border-stone-300 focus:ring-[#087F5B]"
                    />
                    <div>
                      <p className="text-sm font-semibold text-stone-800">Allow Overnight Rentals</p>
                      <p className="text-xs text-stone-500">
                        Permits rentals to span past 20:00 without triggering automatic critical alarms.
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              {/* Safaricom M-Pesa Daraja STK Push Integration Section */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                      <Smartphone className="w-5 h-5 text-[#087F5B]" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-stone-800 uppercase tracking-wider">
                        Safaricom M-Pesa Daraja STK Push Integration
                      </h2>
                      <p className="text-xs text-stone-500">
                        Customer-initiated Lipa Na M-Pesa Online (CustomerBuyGoodsOnline Till) prompts and automatic receipt reconciliation.
                      </p>
                    </div>
                  </div>
                  <div>
                    {isMpesaAllowed ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> STK Push Enabled
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-stone-100 text-stone-600 border border-stone-300">
                        <Lock className="w-3.5 h-3.5 text-stone-500" /> Disabled by Super-Admin
                      </span>
                    )}
                  </div>
                </div>

                {isPlatformAdmin && (
                  <div className="p-4 rounded-xl bg-slate-900 text-white border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                          <Shield className="w-3 h-3 text-purple-400" /> Super-Admin Control
                        </span>
                        <span className="text-xs font-bold text-white">
                          Enable M-Pesa STK Push for {currentBusiness?.name}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 font-mono">
                        Toggle to immediately enable or disable customer M-Pesa STK Push prompts for this organization.
                      </p>
                    </div>

                    <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
                      <span className={`text-xs font-mono font-bold ${isMpesaAllowed ? 'text-emerald-400' : 'text-slate-400'}`}>
                        {isMpesaAllowed ? 'ENABLED' : 'DISABLED'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isMpesaAllowed}
                        disabled={togglingMpesa}
                        onClick={handleToggleMpesa}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50 ${
                          isMpesaAllowed ? 'bg-emerald-500' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            isMpesaAllowed ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMpesaModalOpen(true)}
                        className="px-3 py-1.5 bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>{gatewaySummary?.configured ? 'Edit API Credentials' : 'Paste API Credentials'}</span>
                      </button>
                      <Link
                        href="/platform"
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors"
                      >
                        Platform HQ
                      </Link>
                    </div>
                  </div>
                )}

                {gatewaySummary && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs bg-[#FDFBF7] border border-[#E2E5E2] rounded-xl p-3.5">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#68736F] block">Credentials</span>
                      <span className={`font-bold mt-0.5 inline-block ${gatewaySummary.configured ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {gatewaySummary.configured ? 'Configured (Encrypted)' : 'Not Configured Yet'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#68736F] block">API Keys</span>
                      <span className="font-mono font-semibold text-[#17201D] mt-0.5 inline-block">
                        {gatewaySummary.hasConsumerKey && gatewaySummary.hasConsumerSecret && gatewaySummary.hasPasskey
                          ? 'Key • Secret • Passkey'
                          : 'Incomplete'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#68736F] block">Channel</span>
                      <span className="font-mono font-bold text-[#17201D] mt-0.5 inline-block">
                        {gatewaySummary.transactionType === 'CustomerPayBillOnline' ? 'Paybill' : 'Buy Goods Till'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#68736F] block">Shortcode / Till</span>
                      <span className="font-mono font-bold text-[#17201D] mt-0.5 inline-block">
                        {gatewaySummary.configured ? (gatewaySummary.partyB || gatewaySummary.shortCode) : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-[#68736F] block">Environment</span>
                      <span className="font-mono font-bold uppercase text-[#17201D] mt-0.5 inline-block">
                        {gatewaySummary.environment}
                      </span>
                    </div>
                  </div>
                )}

                {!isPlatformAdmin && canManageGateway && currentBusiness && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-[#FDFBF7] border border-[#E2E5E2]">
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-[#17201D]">
                        Organization Daraja Credentials & Health Check
                      </p>
                      <p className="text-xs text-[#68736F]">
                        Safely configure or test {currentBusiness.name}&apos;s isolated M-Pesa Consumer Key, Secret, Passkey, and Till/Paybill.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMpesaModalOpen(true)}
                      className="px-4 py-2 bg-[#174A3A] hover:bg-[#11382B] text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{gatewaySummary?.configured ? 'Manage Credentials & Test' : 'Configure M-Pesa API'}</span>
                    </button>
                  </div>
                )}

                {isMpesaAllowed && gatewaySummary?.configured !== false ? (
                  <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-stone-700 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="font-bold text-emerald-900 flex items-center gap-1.5 text-sm">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        Live M-Pesa Express (STK Push) Active
                      </span>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white border border-emerald-200 text-emerald-800 font-semibold">
                        {(gatewaySummary?.transactionType || 'CustomerBuyGoodsOnline')} • {(gatewaySummary?.environment || 'production').toUpperCase()}
                      </span>
                    </div>
                    <p className="text-stone-600">
                      Riders returning bikes on the Customer Portal and staff at checkout can trigger automated M-Pesa prompts to this organization&apos;s dedicated account.
                    </p>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-stone-700 space-y-1.5">
                    <p className="font-semibold text-amber-950">
                      {gatewaySummary?.configured === false
                        ? `Daraja API credentials have not been pasted for ${currentBusiness?.name} yet.`
                        : `M-Pesa STK Push is currently disabled for ${currentBusiness?.name}.`}
                    </p>
                    <p className="text-amber-900/90">
                      {gatewaySummary?.configured === false
                        ? 'Customers and staff use Cash / Digital Wallet / manual reference recording until the CycleFlow Super-Admin pastes Daraja Consumer Key, Consumer Secret, Passkey, and Till/Paybill details.'
                        : 'Customers and staff will use Cash / Digital Wallet / manual M-Pesa verification until a CycleFlow Super-Admin enables Daraja STK Push for this organization.'}
                    </p>
                  </div>
                )}
              </div>

              {/* Group Check-Out & Multi-Bike Fleet Dispatch Section */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Users className="w-5 h-5 text-[#174A3A]" />
                    <div>
                      <h2 className="text-sm font-bold text-stone-800 uppercase tracking-wider">
                        Group Check-Out & Multi-Bike Rides
                      </h2>
                      <p className="text-xs text-stone-500">
                        Dispatch multiple bikes under one liable group leader with physical collateral holding and verified presence return.
                      </p>
                    </div>
                  </div>
                  <div>
                    {isGroupCheckoutAllowed ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Super-Admin Authorized
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-stone-100 text-stone-600 border border-stone-300">
                        <Lock className="w-3.5 h-3.5 text-stone-500" /> Disabled by Super-Admin
                      </span>
                    )}
                  </div>
                </div>

                {isPlatformAdmin && (
                  <div className="p-4 rounded-xl bg-slate-900 text-white border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                          <Shield className="w-3 h-3 text-purple-400" /> Super-Admin Control
                        </span>
                        <span className="text-xs font-bold text-white">
                          Enable Group Rides for {currentBusiness?.name}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 font-mono">
                        Grant this organization access to group check-outs, multi-bike selection, and physical collateral custody flows.
                      </p>
                    </div>

                    <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
                      <span className={`text-xs font-mono font-bold ${isGroupCheckoutAllowed ? 'text-emerald-400' : 'text-slate-400'}`}>
                        {isGroupCheckoutAllowed ? 'ENABLED' : 'DISABLED'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isGroupCheckoutAllowed}
                        disabled={togglingGroupCheckout}
                        onClick={handleToggleGroupCheckout}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-50 ${
                          isGroupCheckoutAllowed ? 'bg-emerald-500' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            isGroupCheckoutAllowed ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                      <Link
                        href="/platform"
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 transition-colors"
                      >
                        Platform HQ
                      </Link>
                    </div>
                  </div>
                )}

                {isGroupCheckoutAllowed ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-stone-700 space-y-2">
                      <div className="flex items-center gap-1.5 font-bold text-amber-900 text-sm">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                        Station Manager Fraud & Loss Prevention Protocol
                      </div>
                      <p className="text-stone-700 leading-relaxed">
                        Group rides enable fast dispatch during peak station congestion by registering only <strong>one group leader</strong> who is legally and financially responsible for all bikes. To eliminate impostor fraud and bike theft, station managers must hold the leader&apos;s physical credentials plus guarantee items, and return check-in strictly requires the group leader to be physically present.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                      <div>
                        <label className="block text-xs font-bold text-stone-700 mb-1">
                          Max Bikes per Group Ride
                        </label>
                        <input
                          type="number"
                          min={2}
                          max={30}
                          name="groupCheckoutMaxBikes"
                          value={form.groupCheckoutMaxBikes}
                          onChange={handleChange}
                          className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A]"
                        />
                        <p className="text-[11px] text-stone-400 mt-1">
                          Default is 10 bikes (allowed range: 2 to 30 bikes per single group).
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-700 mb-1">
                          Min Collateral Items Required
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={5}
                          name="groupCheckoutMinCollateral"
                          value={form.groupCheckoutMinCollateral}
                          onChange={handleChange}
                          className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#174A3A]/20 focus:border-[#174A3A]"
                        />
                        <p className="text-[11px] text-stone-400 mt-1">
                          Possessions held in safe custody beyond National/Student ID (1 to 5 items).
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-600 space-y-1.5">
                    <p className="font-semibold text-stone-800">
                      Group Check-Out is currently disabled for {currentBusiness?.name}.
                    </p>
                    <p>
                      A CycleFlow platform Super-Admin must authorize Group Check-Out access for this organization before station managers can perform multi-bike dispatches under a single group leader.
                    </p>
                  </div>
                )}
              </div>

              {/* Customer-Facing Portal & Branding Section */}
              <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-xs space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Palette className="w-5 h-5 text-[#087F5B]" />
                    <div>
                      <h2 className="text-sm font-bold text-stone-800 uppercase tracking-wider">
                        Customer Portal & Brand Customization
                      </h2>
                      <p className="text-xs text-stone-500">
                        Customize your public booking portal: upload logo, select colors, and set operational rules.
                      </p>
                    </div>
                  </div>
                  <div>
                    {isPortalAllowed ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <Sparkles className="w-3.5 h-3.5 text-emerald-600" /> Super-Admin Authorized
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
                        <Lock className="w-3.5 h-3.5 text-amber-600" /> Pending Admin Approval
                      </span>
                    )}
                  </div>
                </div>

                {!isPortalAllowed ? (
                  <div className="p-5 rounded-xl bg-stone-50 border border-stone-200 text-stone-600 text-xs space-y-2">
                    <div className="flex items-center gap-2 font-semibold text-stone-800 text-sm">
                      <Lock className="w-4 h-4 text-amber-600" /> Public Customer Booking Portal is Inactive
                    </div>
                    <p>
                      The front-facing customer side allows riders to view available bikes and reserve them from home without requiring start and end time pickers. This automated capability must be enabled by a platform Super-Admin.
                    </p>
                    <p className="text-[11px] text-stone-500">
                      Once approved in the Super-Admin dashboard, you will be able to upload your custom logo, input your brand color palette, and distribute your portal link.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* Shareable Portal URL Banner */}
                    <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-50/70 to-teal-50/50 border border-emerald-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Globe className="w-4 h-4 text-[#087F5B] shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-stone-800">Your Live Customer Portal</p>
                          <p className="text-[11px] text-stone-500 font-mono">
                            {typeof window !== 'undefined' ? `${window.location.origin}/portal/${currentBusiness?.slug || currentBusiness?.id}` : `/portal/${currentBusiness?.slug}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCopyPortalUrl}
                          className="px-3 py-1.5 bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                        >
                          {copiedUrl ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied!
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-stone-500" /> Copy Link
                            </>
                          )}
                        </button>
                        <a
                          href={`/portal/${currentBusiness?.slug || currentBusiness?.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Visit Portal
                        </a>
                        {(() => {
                          const orgName = currentBusiness?.name || 'Our Bike Station';
                          const orgDesc = currentBusiness?.description || (currentBusiness?.settings as any)?.portal?.welcomeBanner || 'Official bicycle sharing & rental service';
                          const portalUrl = typeof window !== 'undefined' ? `${window.location.origin}/portal/${currentBusiness?.slug || currentBusiness?.id}` : `/portal/${currentBusiness?.slug}`;
                          const waText = `🚲 *${orgName}*\n_${orgDesc}_\n\nReserve bikes live from our station:\n👉 ${portalUrl}\n\n⚡ Fast, affordable, and eco-friendly rides!`;
                          return (
                            <a
                              href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 bg-[#25D366] hover:bg-[#20ba5a] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                              title="Share portal on WhatsApp"
                            >
                              <Share2 className="w-3.5 h-3.5" /> Share WhatsApp
                            </a>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                      {/* Left Column: Branding Controls (7 cols) */}
                      <div className="lg:col-span-7 space-y-6">
                        {/* 1. Logo Upload */}
                        <div>
                          <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-2">
                            Organization Logo
                          </label>
                          <div className="flex items-center gap-4">
                            <div className="w-20 h-20 rounded-xl border-2 border-dashed border-stone-300 flex items-center justify-center bg-stone-50 overflow-hidden relative group">
                              {form.logoUrl ? (
                                <img
                                  src={form.logoUrl}
                                  alt="Organization Logo"
                                  className="w-full h-full object-contain p-1"
                                />
                              ) : (
                                <div className="text-center p-2">
                                  <ImageIcon className="w-6 h-6 text-stone-300 mx-auto" />
                                  <span className="text-[9px] text-stone-400 block font-mono mt-1">No Logo</span>
                                </div>
                              )}
                            </div>

                            <div className="space-y-2 flex-1">
                              <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={handleLogoFileChange}
                              />
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={uploadingLogo}
                                  onClick={() => fileInputRef.current?.click()}
                                  className="px-3 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                                >
                                  {uploadingLogo ? (
                                    <>
                                      <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Uploading...
                                    </>
                                  ) : (
                                    <>
                                      <Upload className="w-3.5 h-3.5" /> Upload Logo
                                    </>
                                  )}
                                </button>
                                {form.logoUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setForm((p) => ({ ...p, logoUrl: '' }))}
                                    className="px-2.5 py-2 text-stone-500 hover:text-red-600 text-xs font-medium cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                              <p className="text-[11px] text-stone-400">
                                Recommended: Square or wide transparent PNG/SVG, at least 400x400px.
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* 2. Color Scheme & Presets */}
                        <div className="border-t border-stone-100 pt-5">
                          <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-2">
                            Brand Color Scheme
                          </label>

                          {/* Preset buttons */}
                          <div className="mb-4">
                            <p className="text-[11px] text-stone-500 mb-2 font-medium">Quick Preset Themes:</p>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {THEME_PRESETS.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => handleApplyPreset(p)}
                                  className={`p-2 rounded-lg border text-left flex items-center gap-2 transition-all cursor-pointer ${
                                    form.themePreset === p.id
                                      ? 'border-stone-900 bg-stone-50 ring-1 ring-stone-900 shadow-2xs'
                                      : 'border-stone-200 hover:border-stone-300'
                                  }`}
                                >
                                  <span
                                    className="w-4 h-4 rounded-full shrink-0 shadow-2xs"
                                    style={{ backgroundColor: p.primary }}
                                  />
                                  <span className="text-xs text-stone-800 font-medium truncate">{p.name}</span>
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Custom Hex Inputs */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs text-stone-600 font-medium mb-1">
                                Primary Brand Color (Buttons & Highlights)
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  type="color"
                                  name="primaryColor"
                                  value={form.primaryColor}
                                  onChange={handleChange}
                                  className="w-9 h-9 rounded-lg border border-stone-300 p-0.5 cursor-pointer"
                                />
                                <input
                                  type="text"
                                  name="primaryColor"
                                  value={form.primaryColor}
                                  onChange={handleChange}
                                  className="flex-1 px-3 py-1.5 border border-stone-300 rounded-md text-xs font-mono uppercase focus:ring-1 focus:ring-stone-800"
                                  placeholder="#087F5B"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-xs text-stone-600 font-medium mb-1">
                                Secondary Color (Navbar & Headers)
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  type="color"
                                  name="secondaryColor"
                                  value={form.secondaryColor}
                                  onChange={handleChange}
                                  className="w-9 h-9 rounded-lg border border-stone-300 p-0.5 cursor-pointer"
                                />
                                <input
                                  type="text"
                                  name="secondaryColor"
                                  value={form.secondaryColor}
                                  onChange={handleChange}
                                  className="flex-1 px-3 py-1.5 border border-stone-300 rounded-md text-xs font-mono uppercase focus:ring-1 focus:ring-stone-800"
                                  placeholder="#174A3A"
                                />
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* 3. Operational Policies */}
                        <div className="border-t border-stone-100 pt-5 space-y-4">
                          <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                            Portal Operational Policies
                          </label>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="block text-xs text-stone-600 font-medium mb-1">
                                Express Hold Window (Arrival Grace Time)
                              </label>
                              <select
                                name="holdWindowMinutes"
                                value={form.holdWindowMinutes}
                                onChange={handleChange}
                                className="block w-full px-3 py-2 border border-stone-300 rounded-md text-xs bg-white font-medium focus:ring-1 focus:ring-[#087F5B]"
                              >
                                <option value={15}>15 Minutes (Fast turnover)</option>
                                <option value={20}>20 Minutes</option>
                                <option value={25}>25 Minutes (Recommended)</option>
                                <option value={30}>30 Minutes (Generous walking time)</option>
                              </select>
                              <p className="text-[10px] text-stone-400 mt-1">
                                How long a bike is held after reserving from home before auto-releasing.
                              </p>
                            </div>

                            <div>
                              <label className="block text-xs text-stone-600 font-medium mb-1">
                                Station Operating Hours
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  type="time"
                                  name="operatingHoursStart"
                                  value={form.operatingHoursStart}
                                  onChange={handleChange}
                                  className="px-2.5 py-1.5 border border-stone-300 rounded-md text-xs font-mono focus:ring-1 focus:ring-[#087F5B]"
                                />
                                <span className="text-xs text-stone-400">to</span>
                                <input
                                  type="time"
                                  name="operatingHoursEnd"
                                  value={form.operatingHoursEnd}
                                  onChange={handleChange}
                                  className="px-2.5 py-1.5 border border-stone-300 rounded-md text-xs font-mono focus:ring-1 focus:ring-[#087F5B]"
                                />
                              </div>
                              <p className="text-[10px] text-stone-400 mt-1">Reservations disable outside these hours.</p>
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs text-stone-600 font-medium mb-1">
                              Welcome Announcement / Banner Note
                            </label>
                            <textarea
                              name="welcomeBanner"
                              rows={2}
                              value={form.welcomeBanner}
                              onChange={handleChange}
                              className="block w-full px-3 py-2 border border-stone-300 rounded-md text-xs focus:ring-1 focus:ring-[#087F5B]"
                              placeholder="e.g. Welcome to Swift Pedals! Reserve your bike now."
                            />
                          </div>

                          <label className="flex items-center space-x-3 cursor-pointer pt-1">
                            <input
                              type="checkbox"
                              name="requireReturnPhoto"
                              checked={form.requireReturnPhoto}
                              onChange={handleChange}
                              className="w-4 h-4 text-[#087F5B] rounded border-stone-300 focus:ring-[#087F5B]"
                            />
                            <div>
                              <p className="text-xs font-semibold text-stone-800">Require Return Photo Snapshot</p>
                              <p className="text-[11px] text-stone-500">
                                When ending a ride from their phone, riders must snap a photo of the parked bike for condition verification.
                              </p>
                            </div>
                          </label>
                        </div>
                      </div>

                      {/* Right Column: Live Mobile Simulator (5 cols) */}
                      <div className="lg:col-span-5 flex flex-col items-center">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-stone-700 uppercase tracking-wider mb-2">
                          <Smartphone className="w-4 h-4 text-stone-500" />
                          <span>Live Customer Preview</span>
                        </div>
                        <p className="text-[11px] text-stone-400 text-center mb-3">
                          Changes to logo and colors reflect instantly on mobile.
                        </p>

                        {/* Phone Mockup Frame */}
                        <div className="w-[280px] sm:w-[300px] border-4 border-stone-800 rounded-3xl bg-stone-900 shadow-2xl overflow-hidden p-2 text-stone-800">
                          {/* Top notch */}
                          <div className="w-20 h-3 bg-stone-800 rounded-full mx-auto mb-2" />

                          {/* Inner Screen */}
                          <div className="bg-stone-50 rounded-2xl overflow-hidden text-xs pb-4 border border-stone-200 min-h-[460px] flex flex-col">
                            {/* Branded Header */}
                            <div
                              className="p-3 text-white transition-colors flex items-center justify-between"
                              style={{ backgroundColor: form.secondaryColor }}
                            >
                              <div className="flex items-center gap-2">
                                {form.logoUrl ? (
                                  <img
                                    src={form.logoUrl}
                                    alt="logo preview"
                                    className="w-6 h-6 object-contain rounded bg-white/10 p-0.5"
                                  />
                                ) : (
                                  <span
                                    className="w-6 h-6 rounded flex items-center justify-center font-bold text-[10px]"
                                    style={{ backgroundColor: form.primaryColor }}
                                  >
                                    {form.codePrefix || 'SP'}
                                  </span>
                                )}
                                <span className="font-bold truncate max-w-[130px]">{form.name || 'Swift Pedals'}</span>
                              </div>
                              <span className="text-[9px] bg-emerald-500/90 text-white font-bold px-1.5 py-0.5 rounded-full uppercase">
                                Open
                              </span>
                            </div>

                            {/* Welcome Banner */}
                            <div className="p-2.5 bg-amber-50 border-b border-amber-100 text-[10px] text-amber-900 flex items-start gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">{form.welcomeBanner || 'Reserve live without time pickers!'}</span>
                            </div>

                            {/* Station & Hold Info */}
                            <div className="p-3 space-y-3 flex-1">
                              <div className="flex items-center justify-between text-[11px] font-semibold text-stone-600">
                                <span>Available Fleet (5 Ready)</span>
                                <span className="text-[10px] text-stone-400 font-mono">
                                  {form.holdWindowMinutes}m Hold
                                </span>
                              </div>

                              {/* Sample Bike Card */}
                              <div className="bg-white border border-stone-200 rounded-xl p-2.5 shadow-2xs space-y-2">
                                <div className="h-24 bg-stone-100 rounded-lg flex items-center justify-center relative overflow-hidden">
                                  <span className="text-[10px] text-stone-400 font-mono">Live Bike Photo</span>
                                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-stone-900/80 text-white text-[9px] font-mono">
                                    {form.codePrefix}-001
                                  </span>
                                </div>

                                <div>
                                  <div className="flex items-center justify-between">
                                    <h4 className="font-bold text-stone-900 text-xs">Trail Master 29"</h4>
                                    <span className="font-bold font-mono text-[11px]" style={{ color: form.primaryColor }}>
                                      {form.currency} {form.defaultHourlyRate}/hr
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-stone-500">21-Speed • Disc Brakes</p>
                                </div>

                                <button
                                  type="button"
                                  className="w-full py-2 rounded-lg text-white font-bold text-xs shadow-2xs flex items-center justify-center gap-1 cursor-default transition-colors"
                                  style={{ backgroundColor: form.primaryColor }}
                                >
                                  Reserve Bike
                                </button>
                              </div>

                              <div className="p-2 rounded-lg bg-emerald-50/60 border border-emerald-100 text-[10px] text-emerald-800">
                                <span className="font-semibold">✓ Automated Express Hold:</span> No start/end time pickers needed.
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <div className="p-4 rounded-lg bg-red-50 border border-red-100 text-red-800 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center justify-end space-x-4 pt-2">
                {saved && (
                  <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
                    <Check className="w-4 h-4" /> Settings updated successfully
                  </span>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 bg-[#087F5B] text-white font-semibold rounded-lg shadow-sm hover:bg-[#075E4A] transition-colors disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                >
                  {saving ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> Saving...
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" /> Save Settings
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {!loading && <IntelligencePolicyCard />}
        </div>

        {canManageGateway && currentBusiness && (
          <MpesaGatewayConfigModal
            isOpen={mpesaModalOpen}
            business={{
              id: currentBusiness.id,
              name: currentBusiness.name,
              slug: currentBusiness.slug,
              codePrefix: currentBusiness.codePrefix,
            }}
            initialGateway={gatewaySummary}
            onClose={() => setMpesaModalOpen(false)}
            onSaved={async (updatedGw) => {
              setGatewaySummary(updatedGw);
              await refreshBusiness();
            }}
          />
        )}
      </SidebarLayout>
    </AdminGuard>
  );
}
