'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import AdminGuard from '@/components/layout/AdminGuard';
import SidebarLayout from '@/components/layout/SidebarLayout';
import { useAuth } from '@/context/AuthContext';
import {
  Globe,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Save,
  ShieldCheck,
  Eye,
  Rocket,
  Layers,
  Sliders,
  Image,
  BookOpen,
  Edit3,
} from 'lucide-react';
import {
  getWebsiteActivationClient,
  setWebsiteActivationState,
  updateWebsiteConfiguration,
} from '@/lib/cms/websiteService';
import { PublicWebsiteSettings } from '@/lib/cms/types';

export default function AdminWebsiteManagementPage() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<PublicWebsiteSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Form state
  const [comingSoonTitle, setComingSoonTitle] = useState('');
  const [comingSoonMessage, setComingSoonMessage] = useState('');
  const [launchDate, setLaunchDate] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [allowAdminPreview, setAllowAdminPreview] = useState(true);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 5000);
  };

  const loadSettings = async () => {
    try {
      setLoading(true);
      setErrorMessage(null);
      const data = await getWebsiteActivationClient();
      setSettings(data);
      setComingSoonTitle(data.comingSoonTitle || '');
      setComingSoonMessage(data.comingSoonMessage || '');
      setLaunchDate(data.launchDate || '');
      setContactEmail(data.contactEmail || '');
      setContactPhone(data.contactPhone || '');
      setAllowAdminPreview(data.allowAdminPreview !== false);
    } catch (err: any) {
      console.error('Failed to load website settings:', err);
      setErrorMessage(err?.message || 'Failed to load website activation state.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleToggleActivation = async () => {
    if (!settings) return;
    const nextState = !settings.isActive;
    const promptConfirm = window.confirm(
      nextState
        ? 'Are you ready to ACTIVATE the Egerton Campus Cruisers website live to the public? All visitors will see the full website.'
        : 'Are you sure you want to DEACTIVATE the public website? Visitors will see the Staging / Coming Soon gate.'
    );
    if (!promptConfirm) return;

    try {
      setToggling(true);
      await setWebsiteActivationState(nextState, user?.email || undefined);
      setSettings((prev) => (prev ? { ...prev, isActive: nextState } : null));
      showToast(
        nextState
          ? 'Website is now LIVE to the public!'
          : 'Website deactivated. Staging / Coming Soon screen is now visible.'
      );
    } catch (err: any) {
      alert('Error updating activation: ' + (err?.message || 'Unknown error'));
    } finally {
      setToggling(false);
    }
  };

  const handleSaveConfiguration = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const updated = await updateWebsiteConfiguration({
        comingSoonTitle,
        comingSoonMessage,
        launchDate,
        contactEmail,
        contactPhone,
        allowAdminPreview,
        lastUpdatedBy: user?.email || undefined,
      });
      setSettings(updated);
      showToast('Staging and website configuration saved successfully.');
    } catch (err: any) {
      alert('Error saving configuration: ' + (err?.message || 'Unknown error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminGuard requiredPermission="MANAGE_CMS" requiresCmsApproval={true}>
      <SidebarLayout>
        <div className="max-w-6xl mx-auto px-4 py-8 space-y-8">
          {/* Toast Notification */}
          {toastMessage && (
            <div className="fixed bottom-6 right-6 z-50 bg-white border border-emerald-300 text-[#17201D] px-4 py-3 rounded-xl shadow-xl flex items-center gap-3 animate-in slide-in-from-bottom-2 duration-200">
              <CheckCircle2 className="w-5 h-5 text-[#087F5B] shrink-0" />
              <p className="text-sm font-medium">{toastMessage}</p>
            </div>
          )}

          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#E2E5E2] pb-6">
            <div>
              <div className="flex items-center gap-2 text-[#087F5B] text-xs font-semibold uppercase tracking-wider mb-1">
                <Globe className="w-4 h-4" />
                <span>Public CMS &amp; Gateway Management</span>
              </div>
              <h1 className="text-[1.35rem] font-semibold text-[#17201D] tracking-tight">
                Egerton Website Activation &amp; Staging
              </h1>
              <p className="text-[13px] text-[#68736F] mt-1">
                Control live public visibility, manage the staging gate screen, and preview website pages.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/admin/website/cms"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold uppercase tracking-wider shadow-xs transition-colors"
              >
                <Sliders className="w-4 h-4" />
                <span>Open CMS Dashboard</span>
              </Link>
              <Link
                href="/egerton?preview=true&visualEdit=true"
                target="_blank"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#087F5B]/30 hover:bg-[#EAF7F2] text-[#087F5B] text-xs font-semibold uppercase tracking-wider shadow-xs transition-colors"
              >
                <Edit3 className="w-4 h-4 text-[#087F5B]" />
                <span>Visual Edit Website</span>
                <ExternalLink className="w-3.5 h-3.5 text-[#087F5B]/60" />
              </Link>
              <Link
                href="/egerton?preview=true"
                target="_blank"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold uppercase tracking-wider shadow-xs transition-colors"
              >
                <Eye className="w-4 h-4 text-[#087F5B]" />
                <span>Preview Website</span>
                <ExternalLink className="w-3.5 h-3.5 text-stone-400" />
              </Link>
              <Link
                href="/portal/egerton"
                target="_blank"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold uppercase tracking-wider shadow-xs transition-colors"
              >
                <span>Rental Portal</span>
                <ExternalLink className="w-3.5 h-3.5 text-stone-400" />
              </Link>
            </div>
          </div>

          {errorMessage && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center gap-3 text-sm">
              <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Live Activation Status Hero Card */}
          <div className="relative bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] p-6 sm:p-7 overflow-hidden">
            <div
              className={`w-1.5 absolute left-0 top-0 bottom-0 ${
                settings?.isActive ? 'bg-[#087F5B]' : 'bg-[#B7791F]'
              }`}
            />
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pl-2">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      settings?.isActive ? 'bg-[#087F5B] animate-pulse' : 'bg-[#B7791F]'
                    }`}
                  ></span>
                  <span
                    className={`text-xs font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                      settings?.isActive
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    {settings?.isActive ? 'LIVE & PUBLICLY ACCESSIBLE' : 'STAGING / COMING-SOON ACTIVE'}
                  </span>
                </div>

                <h2 className="text-lg font-semibold text-[#17201D]">
                  {settings?.isActive
                    ? 'The Egerton Campus Cruisers website is LIVE!'
                    : 'The public website is currently in Staging Mode.'}
                </h2>

                <p className="text-sm text-[#68736F] max-w-2xl leading-relaxed">
                  {settings?.isActive
                    ? 'All public visitors arriving at /egerton have full access to the Home, About, Rides, Events, Gallery, and Blog pages. Rental booking links seamlessly route students to /portal/egerton.'
                    : 'Standard visitors arriving at /egerton will see the Staging / Coming Soon notice with station hours and a link to the booking portal. Admins can preview the live site using preview mode.'}
                </p>

                {settings?.activatedAt && (
                  <p className="text-xs text-[#68736F] font-mono">
                    Last state change:{' '}
                    <span className="text-[#17201D] font-semibold">{settings.activatedAt}</span> by{' '}
                    <span className="text-[#17201D]">{settings.activatedBy || 'Administrator'}</span>
                  </p>
                )}
              </div>

              <div className="shrink-0 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={toggling || loading}
                  onClick={handleToggleActivation}
                  className={`px-6 py-3 rounded-xl text-xs font-semibold uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-xs cursor-pointer ${
                    settings?.isActive
                      ? 'bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700'
                      : 'bg-[#087F5B] hover:bg-[#075E4A] text-white shadow-xs'
                  }`}
                >
                  {toggling ? (
                    <span>Processing...</span>
                  ) : settings?.isActive ? (
                    <>
                      <AlertTriangle className="w-4 h-4" />
                      <span>Deactivate Website (Switch to Staging)</span>
                    </>
                  ) : (
                    <>
                      <Rocket className="w-4 h-4" />
                      <span>Activate Website Live Now</span>
                    </>
                  )}
                </button>

                <div className="text-center text-xs text-[#68736F]">
                  {settings?.isActive ? 'Reverts to coming-soon screen' : 'Instant live release across domain'}
                </div>
              </div>
            </div>
          </div>

          {/* Staging Content Configuration */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] p-6 sm:p-7 space-y-6">
            <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-4">
              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#087F5B]" />
                  <span>Staging &amp; Coming Soon Gate Customization</span>
                </h3>
                <p className="text-xs text-[#68736F] mt-0.5">
                  Customize the messaging shown when the website is inactive.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveConfiguration} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2 md:col-span-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[#68736F]">
                    Coming Soon Title
                  </label>
                  <input
                    type="text"
                    value={comingSoonTitle}
                    onChange={(e) => setComingSoonTitle(e.target.value)}
                    placeholder="e.g. The New Egerton Campus Cruisers Website is Arriving Soon"
                    className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-2.5 text-sm text-[#17201D] placeholder-stone-400 outline-none transition-colors"
                  />
                </div>

                <div className="space-y-2 md:col-span-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[#68736F]">
                    Coming Soon Announcement Message
                  </label>
                  <textarea
                    rows={3}
                    value={comingSoonMessage}
                    onChange={(e) => setComingSoonMessage(e.target.value)}
                    placeholder="Explain what is coming, how students can still rent bikes, etc."
                    className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-2.5 text-sm text-[#17201D] placeholder-stone-400 outline-none transition-colors"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[#68736F]">
                    Projected Launch Date
                  </label>
                  <input
                    type="text"
                    value={launchDate}
                    onChange={(e) => setLaunchDate(e.target.value)}
                    placeholder="e.g. Semester 2, 2025"
                    className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-2.5 text-sm text-[#17201D] placeholder-stone-400 outline-none transition-colors"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[#68736F]">
                    Contact Email
                  </label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="e.g. cruisers@egerton.ac.ke"
                    className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-2.5 text-sm text-[#17201D] placeholder-stone-400 outline-none transition-colors"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[#68736F]">
                    Support Phone Number
                  </label>
                  <input
                    type="text"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="e.g. +254 700 000 000"
                    className="w-full bg-white border border-[#E2E5E2] focus:border-[#087F5B] focus:ring-1 focus:ring-[#087F5B] rounded-xl px-4 py-2.5 text-sm text-[#17201D] placeholder-stone-400 outline-none transition-colors"
                  />
                </div>

                <div className="flex items-center space-x-3 pt-6">
                  <input
                    id="adminPreviewCheck"
                    type="checkbox"
                    checked={allowAdminPreview}
                    onChange={(e) => setAllowAdminPreview(e.target.checked)}
                    className="w-4 h-4 rounded text-[#087F5B] focus:ring-[#087F5B] border-[#E2E5E2]"
                  />
                  <label htmlFor="adminPreviewCheck" className="text-sm text-[#17201D] cursor-pointer">
                    Enable <strong>Admin Preview Mode</strong> via <code className="text-[#087F5B] font-mono">?preview=true</code>
                  </label>
                </div>
              </div>

              <div className="flex justify-end pt-4 border-t border-[#E2E5E2]">
                <button
                  type="submit"
                  disabled={saving || loading}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#075E4A] text-white text-xs font-semibold tracking-wider uppercase transition-colors shadow-xs disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Page Directory & Direct Preview Registry */}
          <div className="bg-white border border-[#E2E5E2] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.02)] p-6 sm:p-7 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2E5E2] pb-3">
              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wider text-[#17201D] flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#087F5B]" />
                  <span>Published Pages &amp; Direct Preview Links</span>
                </h3>
                <p className="text-xs text-[#68736F] mt-0.5">
                  Quick links to review each live page.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-stone-50/60 border border-[#E2E5E2] flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-[#17201D]">Home Page</h4>
                  <p className="text-xs text-[#68736F] font-mono">/egerton</p>
                </div>
                <Link
                  href="/egerton?preview=true"
                  target="_blank"
                  className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <span>Preview</span>
                  <ExternalLink className="w-3 h-3 text-stone-400" />
                </Link>
              </div>

              <div className="p-4 rounded-xl bg-stone-50/60 border border-[#E2E5E2] flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-[#17201D]">About the Club</h4>
                  <p className="text-xs text-[#68736F] font-mono">/egerton/about</p>
                </div>
                <Link
                  href="/egerton/about?preview=true"
                  target="_blank"
                  className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <span>Preview</span>
                  <ExternalLink className="w-3 h-3 text-stone-400" />
                </Link>
              </div>

              <div className="p-4 rounded-xl bg-stone-50/60 border border-[#E2E5E2] flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-[#17201D]">Rides &amp; Adventures</h4>
                  <p className="text-xs text-[#68736F] font-mono">/egerton/rides</p>
                </div>
                <Link
                  href="/egerton/rides?preview=true"
                  target="_blank"
                  className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <span>Preview</span>
                  <ExternalLink className="w-3 h-3 text-stone-400" />
                </Link>
              </div>

              <div className="p-4 rounded-xl bg-stone-50/60 border border-[#E2E5E2] flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-[#17201D]">Activities &amp; Events</h4>
                  <p className="text-xs text-[#68736F] font-mono">/egerton/events</p>
                </div>
                <Link
                  href="/egerton/events?preview=true"
                  target="_blank"
                  className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <span>Preview</span>
                  <ExternalLink className="w-3 h-3 text-stone-400" />
                </Link>
              </div>

              <div className="p-4 rounded-xl bg-stone-50/60 border border-[#E2E5E2] flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-[#17201D]">Public Gallery</h4>
                  <p className="text-xs text-[#68736F] font-mono">/egerton/gallery</p>
                </div>
                <Link
                  href="/egerton/gallery?preview=true"
                  target="_blank"
                  className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <span>Preview</span>
                  <ExternalLink className="w-3 h-3 text-stone-400" />
                </Link>
              </div>

              <div className="p-4 rounded-xl bg-stone-50/60 border border-[#E2E5E2] flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-[#17201D]">Stories &amp; Blog</h4>
                  <p className="text-xs text-[#68736F] font-mono">/egerton/blog</p>
                </div>
                <Link
                  href="/egerton/blog?preview=true"
                  target="_blank"
                  className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <span>Preview</span>
                  <ExternalLink className="w-3 h-3 text-stone-400" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </SidebarLayout>
    </AdminGuard>
  );
}
