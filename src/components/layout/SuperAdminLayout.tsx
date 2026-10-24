'use client';

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import {
  Shield,
  Building2,
  BarChart3,
  CreditCard,
  Users,
  Activity,
  KeyRound,
  LogOut,
  ChevronDown,
  ExternalLink,
  Zap,
  Layers,
  Menu,
  X,
  Server,
  PlusCircle,
  Database,
  ArrowRight,
  Sparkles,
  Globe,
  Smartphone,
  ShieldAlert,
} from 'lucide-react';
import PlatformLogo from '@/components/common/PlatformLogo';

interface SuperAdminLayoutProps {
  children: React.ReactNode;
  activeTab?: string;
  onTabChange?: (tab: string) => void;
}

export default function SuperAdminLayout({
  children,
  activeTab = 'organizations',
  onTabChange,
}: SuperAdminLayoutProps) {
  const { user, logout } = useAuth();
  const { switchBusiness } = useTenant();
  const router = useRouter();
  const pathname = usePathname();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tenantDropdownOpen, setTenantDropdownOpen] = useState(false);
  const [businesses, setBusinesses] = useState<Array<{ id: string; name: string; codePrefix?: string }>>([]);

  // Fetch all businesses for the quick-switch launcher
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'businesses'), (snapshot) => {
      const list = snapshot.docs.map((doc) => ({
        id: doc.id,
        name: doc.data().name || doc.id,
        codePrefix: doc.data().codePrefix || '',
      }));
      setBusinesses(list);
    });
    return () => unsubscribe();
  }, []);

  const handleLogout = async () => {
    try {
      await logout();
      router.push('/login');
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  const handleLaunchTenant = async (businessId: string) => {
    setTenantDropdownOpen(false);
    await switchBusiness(businessId);
    router.push('/');
  };

  const navigationItems: Array<{
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    description: string;
    /** When set, the item navigates to a dedicated route instead of switching an in-page tab. */
    href?: string;
  }> = [
    {
      id: 'organizations',
      label: 'Organizations',
      icon: Building2,
      description: 'Tenants & Fleets',
    },
    {
      id: 'diagnostics',
      label: 'Error Diagnostics',
      icon: ShieldAlert,
      description: 'Issues, Diagnosis & Fixes',
      href: '/platform/diagnostics',
    },
    {
      id: 'mpesa',
      label: 'M-Pesa Integration',
      icon: Smartphone,
      description: 'Daraja STK Push Toggles',
    },
    {
      id: 'analytics',
      label: 'Global Analytics',
      icon: BarChart3,
      description: 'Platform Revenue & KPIs',
    },
    {
      id: 'plans',
      label: 'Plans & Pricing',
      icon: CreditCard,
      description: 'SaaS Tier Limits',
    },
    {
      id: 'users',
      label: 'Global Users',
      icon: Users,
      description: 'Staff & Role Manager',
    },
    {
      id: 'system',
      label: 'System Health',
      icon: Activity,
      description: 'Database & API Status',
    },
    {
      id: 'branding',
      label: 'Platform Branding',
      icon: Sparkles,
      description: 'Favicon & Browser Tab',
    },
    {
      id: 'seo',
      label: 'SEO & AI Search (GEO)',
      icon: Globe,
      description: 'Search Rankings & AI Directives',
    },
  ];

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col antialiased">
      {/* Top Banner: Super-Admin Environment Indicator */}
      <div className="bg-[#0A241D] border-b border-[#21634D]/80 px-4 py-2 text-xs text-[#DCEBE4] flex items-center justify-between z-40">
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
          <span className="font-bold text-white tracking-wider">CYCLEFLOW CLOUD HQ</span>
          <span className="text-[#21634D]">/</span>
          <span className="text-[#DCEBE4]/80 hidden sm:inline">Platform Operations &amp; Diagnostic Control</span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono">
          <span className="text-[#DCEBE4]/80 hidden md:inline">
            Signed in as: <strong className="text-white">{user?.email}</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 font-bold uppercase tracking-wider text-[9px]">
            Super-Admin
          </span>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Super-Admin Specialized Sidebar */}
        <aside
          className={`fixed inset-y-0 left-0 top-[33px] z-50 w-72 bg-[#0E2E25] border-r border-[#21634D] flex flex-col transition-transform duration-200 ease-in-out lg:translate-x-0 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {/* Header Brand */}
          <div className="p-4 border-b border-[#21634D]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <PlatformLogo
                  forcePlatform={true}
                  size="sm"
                  className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 text-white p-1.5 flex items-center justify-center overflow-hidden shrink-0 shadow-xs"
                />
                <div>
                  <h1 className="text-sm font-bold text-white tracking-tight flex items-center gap-1.5 font-heading">
                    CycleFlow <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono font-semibold">HQ</span>
                  </h1>
                  <p className="text-[10px] text-[#DCEBE4]/70 font-mono mt-0.5">Platform Super-Admin</p>
                </div>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="lg:hidden p-1.5 rounded-lg text-[#DCEBE4] hover:text-white hover:bg-[#21634D]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Tenant Switcher Dropdown */}
            <div className="mt-3.5 relative">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-[#DCEBE4]/70 mb-1.5 font-mono">
                Jump to Tenant Operations
              </label>
              <button
                type="button"
                onClick={() => setTenantDropdownOpen(!tenantDropdownOpen)}
                className="w-full px-3 py-2 bg-[#0A241D] border border-[#21634D] rounded-xl text-xs flex items-center justify-between hover:border-emerald-500/50 transition-colors text-[#DCEBE4] font-medium"
              >
                <span className="flex items-center gap-2 truncate">
                  <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Select Organization...</span>
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#DCEBE4]/70 shrink-0" />
              </button>

              {tenantDropdownOpen && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-[#0A241D] border border-[#21634D] rounded-xl shadow-2xl z-50 overflow-hidden py-1 max-h-56 overflow-y-auto">
                  <div className="px-3 py-1.5 text-[10px] font-bold text-[#DCEBE4]/70 uppercase tracking-wider font-mono border-b border-[#21634D]">
                    Switch to Tenant Portal
                  </div>
                  {businesses.map((b) => (
                    <button
                      key={b.id}
                      onClick={() => handleLaunchTenant(b.id)}
                      className="w-full px-3 py-2 text-left text-xs hover:bg-[#21634D]/60 hover:text-white flex items-center justify-between transition-colors group cursor-pointer text-[#DCEBE4]"
                    >
                      <div className="truncate">
                        <span className="font-semibold text-white group-hover:text-emerald-300">{b.name}</span>
                        <span className="text-[10px] text-[#DCEBE4]/60 font-mono ml-2">({b.codePrefix || b.id})</span>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-[#DCEBE4]/60 group-hover:text-emerald-400" />
                    </button>
                  ))}
                  <div className="p-1 border-t border-[#21634D]">
                    <Link
                      href="/signup"
                      className="w-full px-3 py-1.5 text-xs text-emerald-400 hover:bg-[#21634D]/40 rounded-lg flex items-center gap-1.5 font-semibold"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      Register New Organization
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Super-Admin Main Navigation */}
          <div className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
            <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#DCEBE4]/60 font-mono">
              Platform Controls
            </div>

            {navigationItems.map((item) => {
              const Icon = item.icon;
              const isActive = (item.href && pathname === item.href) || (!item.href && activeTab === item.id);
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    if (item.href) {
                      if (pathname !== item.href) router.push(item.href);
                    } else if (onTabChange) {
                      onTabChange(item.id);
                    }
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left text-xs font-semibold transition-all cursor-pointer group ${
                    isActive
                      ? 'bg-white/15 text-white shadow-xs border-l-2 border-emerald-400 font-bold'
                      : 'text-[#DCEBE4] hover:text-white hover:bg-white/10'
                  }`}
                >
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                      isActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-black/20 text-[#DCEBE4] group-hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 truncate">
                    <div className="leading-tight">{item.label}</div>
                    <div className={`text-[10px] mt-0.5 font-normal ${isActive ? 'text-emerald-200' : 'text-[#DCEBE4]/60'}`}>
                      {item.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Egerton Public Website Quick Gateway */}
          <div className="p-3 border-t border-[#21634D]">
            <Link
              href="/admin/website"
              className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#DCEBE4] hover:text-white hover:bg-white/10 transition-all group border border-[#21634D]/60"
            >
              <div className="w-7 h-7 rounded-lg flex items-center justify-center bg-black/20 text-emerald-400 group-hover:bg-emerald-500/20">
                <Globe className="w-3.5 h-3.5" />
              </div>
              <div className="flex-1 truncate">
                <div className="leading-none text-white group-hover:text-emerald-300">Egerton Website</div>
                <div className="text-[10px] mt-0.5 text-[#DCEBE4]/60 font-normal">Public CMS &amp; Staging</div>
              </div>
              <ExternalLink className="w-3 h-3 text-[#DCEBE4]/60 group-hover:text-emerald-400" />
            </Link>
          </div>

          {/* Super-Admin User Profile & Sign Out Footer */}
          <div className="p-4 border-t border-[#21634D] bg-[#0A241D]">
            <div className="flex items-center justify-between">
              <div className="min-w-0 pr-2">
                <div className="font-semibold text-xs text-white truncate">{user?.displayName || user?.email?.split('@')[0] || 'Super-Admin'}</div>
                <div className="text-[10px] text-emerald-400 font-mono truncate">{user?.email}</div>
              </div>
              <button
                onClick={handleLogout}
                className="p-2 text-rose-300 hover:text-white hover:bg-rose-900/40 rounded-lg transition-colors cursor-pointer"
                title="Sign out of Super-Admin Console"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Header Bar */}
        <div className="lg:hidden fixed top-[33px] left-0 right-0 z-30 bg-[#0E2E25] border-b border-[#21634D] px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PlatformLogo forcePlatform={true} size="xs" className="w-6 h-6 rounded" />
            <span className="font-bold text-sm text-white font-heading">CycleFlow HQ</span>
          </div>
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 rounded-lg text-[#DCEBE4] hover:bg-[#21634D]"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Main Content Area */}
        <main className="flex-1 lg:pl-72 flex flex-col min-w-0 bg-[#FDFBF7] overflow-y-auto">
          <div className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto mt-12 lg:mt-0">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
