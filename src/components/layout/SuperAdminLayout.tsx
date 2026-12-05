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
  LogOut,
  ChevronDown,
  ExternalLink,
  Zap,
  Menu,
  X,
  PlusCircle,
  ArrowRight,
  Sparkles,
  Globe,
  Smartphone,
  ShieldAlert,
  Wallet,
  LayoutDashboard,
  Scale,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import PlatformLogo from '@/components/common/PlatformLogo';

interface SuperAdminLayoutProps {
  children: React.ReactNode;
  activeTab?: string;
  onTabChange?: (tab: string) => void;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  description?: string;
  href?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

export default function SuperAdminLayout({
  children,
  activeTab = 'overview',
  onTabChange,
}: SuperAdminLayoutProps) {
  const { user, logout } = useAuth();
  const { switchBusiness } = useTenant();
  const router = useRouter();
  const pathname = usePathname();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [tenantDropdownOpen, setTenantDropdownOpen] = useState(false);
  const [businesses, setBusinesses] = useState<
    Array<{ id: string; name: string; codePrefix?: string }>
  >([]);

  // Fetch organizations for quick tenant workspace launcher
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, 'businesses'), (snapshot) => {
      const list = snapshot.docs.map((doc) => ({
        id: doc.id,
        name: doc.data().name || doc.id,
        codePrefix: doc.data().codePrefix || '',
      }));
      list.sort((a, b) => a.name.localeCompare(b.name));
      setBusinesses(list);
    });
    return () => unsubscribe();
  }, []);

  // Reliable mobile body scroll lock
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (mobileMenuOpen) {
      const scrollY = window.scrollY;
      document.body.style.position = 'fixed';
      document.body.style.top = `-${scrollY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';
      document.body.style.overflow = 'hidden';
      document.body.style.touchAction = 'none';
      return () => {
        const top = document.body.style.top;
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.style.right = '';
        document.body.style.overflow = '';
        document.body.style.touchAction = '';
        if (top) window.scrollTo(0, parseInt(top || '0', 10) * -1);
      };
    }
  }, [mobileMenuOpen]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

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
    setMobileMenuOpen(false);
    await switchBusiness(businessId);
    router.push('/');
  };

  const navGroups: NavGroup[] = [
    {
      title: 'Platform Command',
      items: [
        {
          id: 'overview',
          label: 'Platform Overview',
          icon: LayoutDashboard,
          description: 'Command & KPIs',
        },
        {
          id: 'organizations',
          label: 'Organizations',
          icon: Building2,
          description: 'Tenants & Approvals',
        },
        {
          id: 'analytics',
          label: 'Global Analytics',
          icon: BarChart3,
          description: 'Revenue & Utilization',
        },
      ],
    },
    {
      title: 'Payments & Reliability',
      items: [
        {
          id: 'mpesa',
          label: 'M-Pesa Integration',
          icon: Smartphone,
          description: 'Encrypted Gateways',
        },
        {
          id: 'wallet',
          label: 'Digital Wallet',
          icon: Wallet,
          description: 'Platform Wallet Control',
        },
        {
          id: 'diagnostics',
          label: 'Error Diagnostics',
          icon: ShieldAlert,
          description: 'Issues & Triage',
          href: '/platform/diagnostics',
        },
        {
          id: 'reconciliation',
          label: 'Reconciliation & Integrity',
          icon: Scale,
          description: 'Ledgers & Repair',
        },
      ],
    },
    {
      title: 'Infrastructure & Brand',
      items: [
        {
          id: 'plans',
          label: 'Plans & Pricing',
          icon: CreditCard,
          description: 'SaaS Tier Entitlements',
        },
        {
          id: 'users',
          label: 'Global Users',
          icon: Users,
          description: 'Access & Super-Admins',
        },
        {
          id: 'system',
          label: 'System Health',
          icon: Activity,
          description: 'Services & Region',
        },
        {
          id: 'branding',
          label: 'Platform Branding',
          icon: Sparkles,
          description: 'Logo & Favicon',
        },
        {
          id: 'seo',
          label: 'SEO & AI Search',
          icon: Globe,
          description: 'Search & GEO Rules',
        },
      ],
    },
  ];

  const handleSelectNav = (item: NavItem) => {
    if (item.href) {
      if (pathname !== item.href) router.push(item.href);
    } else if (onTabChange && pathname === '/platform') {
      onTabChange(item.id);
    } else {
      router.push(`/platform?tab=${encodeURIComponent(item.id)}`);
    }
    setMobileMenuOpen(false);
  };

  const renderSidebarBody = (mobile = false, collapsed = false) => (
    <div className="flex flex-col h-full">
      {/* Brand Header */}
      <div className={`p-4 border-b border-[#21634D] shrink-0 ${collapsed ? 'px-3' : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <PlatformLogo
              forcePlatform={true}
              size="sm"
              className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 text-white p-1.5 flex items-center justify-center overflow-hidden shrink-0 shadow-xs"
            />
            {!collapsed && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold text-white tracking-tight truncate">
                    CycleFlow
                  </span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/25 font-mono font-bold uppercase">
                    HQ
                  </span>
                </div>
                <p className="text-[10px] text-[#DCEBE4]/70 font-mono truncate">
                  Super-Admin Console
                </p>
              </div>
            )}
          </div>

          {mobile ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="p-2 rounded-lg text-[#DCEBE4] hover:text-white hover:bg-[#21634D]"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="hidden md:flex p-1.5 rounded-lg text-[#DCEBE4]/75 hover:text-white hover:bg-white/10 transition-colors"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* Tenant Switcher */}
        {!collapsed && (
          <div className="mt-3.5 relative">
            <button
              type="button"
              onClick={() => setTenantDropdownOpen((o) => !o)}
              className="w-full px-3 py-2 bg-[#0A241D] border border-[#21634D] rounded-xl text-xs flex items-center justify-between hover:border-emerald-500/50 transition-colors text-[#DCEBE4] font-medium"
            >
              <span className="flex items-center gap-2 truncate">
                <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">Open Org Workspace...</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#DCEBE4]/70 shrink-0 transition-transform ${
                  tenantDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {tenantDropdownOpen && (
              <div className="absolute top-full left-0 right-0 mt-1.5 bg-[#0A241D] border border-[#21634D] rounded-xl shadow-2xl z-50 overflow-hidden py-1 max-h-60 overflow-y-auto">
                <div className="px-3 py-1.5 text-[10px] font-bold text-[#DCEBE4]/65 uppercase tracking-wider font-mono border-b border-[#21634D]">
                  Switch Active Tenant
                </div>
                {businesses.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleLaunchTenant(b.id)}
                    className="w-full px-3 py-2 text-left text-xs hover:bg-[#21634D]/60 hover:text-white flex items-center justify-between transition-colors group cursor-pointer text-[#DCEBE4]"
                  >
                    <div className="truncate pr-2">
                      <span className="font-semibold text-white group-hover:text-emerald-300">
                        {b.name}
                      </span>
                      {b.codePrefix && (
                        <span className="text-[10px] text-[#DCEBE4]/60 font-mono ml-1.5">
                          ({b.codePrefix})
                        </span>
                      )}
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-[#DCEBE4]/60 group-hover:text-emerald-400 shrink-0" />
                  </button>
                ))}
                <div className="p-1 border-t border-[#21634D]">
                  <Link
                    href="/signup"
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-full px-3 py-1.5 text-xs text-emerald-400 hover:bg-[#21634D]/40 rounded-lg flex items-center gap-1.5 font-semibold"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    Register Organization
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Grouped Navigation (mirrors SidebarLayout.tsx) */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.title}>
            {!collapsed && (
              <h3 className="px-3 text-[11px] font-semibold text-[#DCEBE4]/55 uppercase tracking-wider mb-1.5">
                {group.title}
              </h3>
            )}
            <nav className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  (item.href && pathname === item.href) ||
                  (!item.href && pathname === '/platform' && activeTab === item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={collapsed ? item.label : undefined}
                    onClick={() => handleSelectNav(item)}
                    className={`w-full flex items-center ${
                      collapsed ? 'justify-center px-2' : 'justify-between px-3'
                    } py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-white/15 text-white shadow-sm'
                        : 'text-[#DCEBE4] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 text-[#DCEBE4] shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </div>
                  </button>
                );
              })}
            </nav>
          </div>
        ))}
      </div>

      {/* Footer Quick Actions + Profile */}
      <div className="p-3 border-t border-[#21634D] space-y-2 shrink-0 bg-[#0A241D]">
        {!collapsed && (
          <Link
            href="/admin/website"
            onClick={() => setMobileMenuOpen(false)}
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/80 border border-emerald-500/30 text-emerald-200 hover:text-white transition-all text-xs font-semibold"
          >
            <span className="flex items-center gap-2 truncate">
              <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">Public CMS Staging</span>
            </span>
            <ExternalLink className="w-3 h-3 opacity-80 shrink-0" />
          </Link>
        )}

        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between gap-2 px-1 pt-1'}`}>
          {!collapsed && (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Shield className="w-3 h-3 text-emerald-400 shrink-0" />
                <span className="font-semibold text-xs text-white truncate">
                  {user?.displayName || user?.email?.split('@')[0] || 'Super-Admin'}
                </span>
              </div>
              <p className="text-[10px] text-[#DCEBE4]/70 font-mono truncate">{user?.email}</p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="p-2 text-rose-300 hover:text-white hover:bg-rose-900/40 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#17201D] flex flex-col md:flex-row antialiased">
      {/* Mobile Top Header Bar (matches SidebarLayout.tsx) */}
      <div className="md:hidden bg-[#0E2E25] text-white px-4 py-3 flex items-center justify-between border-b border-[#21634D] sticky top-0 z-40">
        <div className="flex items-center gap-2.5 min-w-0">
          <PlatformLogo
            forcePlatform={true}
            size="xs"
            className="w-7 h-7 rounded-lg bg-white/10 p-1 shrink-0"
          />
          <div className="min-w-0">
            <span className="font-bold text-sm text-white block leading-none truncate">
              CycleFlow HQ
            </span>
            <span className="text-[10px] text-emerald-300/90 font-mono block mt-0.5">
              Platform Super-Admin
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="p-2 rounded-lg text-[#DCEBE4] hover:text-white hover:bg-[#21634D]"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      {/* Mobile Drawer Scrim & Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#0E2E25] border-r border-[#21634D] h-full shadow-2xl">
            {renderSidebarBody(true, false)}
          </aside>
        </div>
      )}

      {/* Desktop Left Sidebar Rail */}
      <aside
        className={`hidden md:flex flex-col shrink-0 bg-[#0E2E25] border-r border-[#21634D] sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {renderSidebarBody(false, sidebarCollapsed)}
      </aside>

      {/* Main Content Workspace */}
      <main className="flex-1 min-w-0 bg-[#FDFBF7]">
        <div className="max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">{children}</div>
      </main>
    </div>
  );
}
