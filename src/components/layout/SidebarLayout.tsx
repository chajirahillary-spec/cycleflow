'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useOperationalData } from '@/context/OperationalDataContext';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Bike,
  LayoutDashboard,
  CalendarCheck,
  Users,
  Wrench,
  BarChart3,
  FileBarChart,
  Bell,
  Settings,
  LogOut,
  Menu,
  X,
  UserCheck,
  Building2,
  ChevronDown,
  Shield,
  PlusCircle,
  Sparkles,
  ShoppingCart,
  Package,
  Receipt,
  Eye,
  EyeOff,
  ShieldCheck,
  Trophy,
  ExternalLink,
  Globe,
  Wallet,
} from 'lucide-react';
import { useFinancialPrivacy } from '@/context/FinancialPrivacyContext';
import { normalizeBusinessStatus } from '@/lib/governancePure';
import PlatformLogo from '@/components/common/PlatformLogo';

interface NavItem {
  name: string;
  href: string;
  icon: any;
  visible: boolean;
  badge?: boolean;
  external?: boolean;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

interface SidebarLayoutProps {
  children: React.ReactNode;
}

export default function SidebarLayout({ children }: SidebarLayoutProps) {
  const { user, isPlatformAdmin, logout } = useAuth();
  const { currentBusiness, currentRole, memberships, switchBusiness, hasPerm } = useTenant();
  const { unreadCount, allPlatformBusinesses } = useOperationalData();
  const { isRevealed, toggleReveal } = useFinancialPrivacy();
  const pathname = usePathname();
  const router = useRouter();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [orgSwitcherOpen, setOrgSwitcherOpen] = useState(false);

  // Lock body scroll reliably on mobile devices when mobile menu is open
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
        if (top) {
          window.scrollTo(0, parseInt(top || '0', 10) * -1);
        }
      };
    }
  }, [mobileMenuOpen]);

  // Close mobile drawer on Escape key press
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    try {
      await logout();
      router.push('/login');
    } catch (error) {
      console.error('Failed to log out:', error);
    }
  };

  const isLinkActive = (href: string) => {
    if (href === '/dashboard') {
      return pathname === '/dashboard';
    }
    return pathname.startsWith(href);
  };

  // Build dynamic navigation groups based on role & custom permissions
  const navigationGroups: NavGroup[] = [
    {
      title: 'OPERATIONS',
      items: [
        { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, visible: hasPerm('VIEW_DASHBOARD') },
        { name: 'Fleet', href: '/fleet', icon: Bike, visible: hasPerm('VIEW_FLEET') },
        { name: 'Bookings', href: '/bookings', icon: CalendarCheck, visible: hasPerm('VIEW_BOOKINGS') },
        { name: 'POS & Sales', href: '/pos', icon: ShoppingCart, visible: hasPerm('VIEW_POS') },
        { name: 'Customers', href: '/customers', icon: Users, visible: hasPerm('VIEW_CUSTOMERS') },
        { name: 'Group Rides', href: '/group-rides', icon: Users, visible: hasPerm('VIEW_GROUP_RIDES') },
        {
          name: 'Customer Portal',
          href: currentBusiness?.slug ? `/portal/${currentBusiness.slug}` : '#',
          icon: ExternalLink,
          external: true,
          visible: Boolean(currentBusiness?.slug),
        },
      ],
    },
    {
      title: 'MANAGEMENT',
      items: [
        { name: 'Inventory', href: '/inventory', icon: Package, visible: hasPerm('VIEW_INVENTORY') },
        { name: 'Expenses', href: '/expenses', icon: Receipt, visible: hasPerm('VIEW_EXPENSES') },
        { name: 'Maintenance', href: '/maintenance', icon: Wrench, visible: hasPerm('VIEW_MAINTENANCE') },
        { name: 'Analytics', href: '/analytics', icon: BarChart3, visible: hasPerm('VIEW_ANALYTICS') },
        { name: 'Reports', href: '/reports', icon: FileBarChart, visible: hasPerm('VIEW_REPORTS') },
        { name: 'Staff Team', href: '/staff', icon: UserCheck, visible: hasPerm('MANAGE_STAFF') || hasPerm('MANAGE_ACCESS_CONTROL') },
        { name: 'Loyalty & Rewards', href: '/loyalty', icon: Trophy, visible: hasPerm('VIEW_LOYALTY') },
        { name: 'Digital Wallet', href: '/wallet', icon: Wallet, visible: hasPerm('VIEW_WALLET_OVERVIEW') },
      ],
    },
    {
      title: 'SYSTEM',
      items: [
        { name: 'Notifications', href: '/notifications', icon: Bell, badge: true, visible: hasPerm('VIEW_NOTIFICATIONS') },
        { name: 'Settings', href: '/settings', icon: Settings, visible: hasPerm('MANAGE_BUSINESS_SETTINGS') },
        {
          name: 'Public Website',
          href: '/admin/website',
          icon: Globe,
          visible:
            isPlatformAdmin ||
            (Boolean(currentBusiness?.cmsApproved || currentBusiness?.settings?.modules?.websiteCms) &&
              (hasPerm('MANAGE_CMS') || hasPerm('PUBLISH_CMS'))),
        },
        { name: 'Safety Code', href: '/settings/safety-guidelines', icon: ShieldCheck, visible: hasPerm('MANAGE_BUSINESS_SETTINGS') },
        { name: 'Platform Admin', href: '/platform', icon: Shield, visible: isPlatformAdmin },
      ],
    },
  ];

  // List of switchable businesses: for super-admins, all businesses; otherwise user's memberships
  const switchableList = isPlatformAdmin
    ? (allPlatformBusinesses.length > 0
        ? allPlatformBusinesses.map((b) => ({
            businessId: b.id,
            businessName: b.name,
            role: 'Super-Admin',
            codePrefix: b.codePrefix,
          }))
        : memberships)
    : memberships.map((m) => ({
        businessId: m.businessId,
        businessName: m.businessName || m.businessId,
        role: m.role,
        codePrefix: '',
      }));

  const canSwitch = isPlatformAdmin || switchableList.length > 1;

  const renderNavGroups = (mobile: boolean) => (
    <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6 sidebar-scrollbar overscroll-contain touch-pan-y">
      {/* Organization Switcher / Display */}
      <div className="relative">
        <button
          onClick={() => setOrgSwitcherOpen(!orgSwitcherOpen)}
          className="w-full flex items-center justify-between p-2.5 rounded-lg bg-white/5 hover:bg-white/10 transition-colors text-left border border-white/10 cursor-pointer"
        >
          <div className="flex items-center space-x-2.5 min-w-0">
            <PlatformLogo
              tenantLogoUrl={currentBusiness?.logoUrl}
              size="sm"
              fallbackIcon={<Building2 className="w-4 h-4" />}
              className="w-7 h-7 rounded bg-[#21634D] text-white shrink-0 p-1 flex items-center justify-center overflow-hidden"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white truncate">
                {currentBusiness?.name || 'Loading organization...'}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className={`text-[10px] font-mono uppercase px-1 py-0.2 rounded ${
                  isPlatformAdmin ? 'bg-amber-400/20 text-amber-300 font-bold' : 'text-[#DCEBE4]/70'
                }`}>
                  {isPlatformAdmin ? 'Super-Admin' : (currentRole || 'Member')}
                </span>
                {currentBusiness?.codePrefix && (
                  <span className="text-[9px] font-mono bg-white/10 text-[#DCEBE4] px-1 py-0.2 rounded">
                    {currentBusiness.codePrefix}
                  </span>
                )}
              </div>
            </div>
          </div>
          {canSwitch && (
            <ChevronDown className="w-4 h-4 text-[#DCEBE4]/70 shrink-0 ml-1" />
          )}
        </button>

        {/* Dropdown for multi-org users & Super-Admins */}
        {orgSwitcherOpen && canSwitch && (
          <div className="absolute top-full left-0 right-0 mt-1.5 bg-[#123B30] border border-white/15 rounded-lg shadow-xl py-1.5 z-50 max-h-64 overflow-y-auto sidebar-scrollbar">
            <div className="px-3 py-1 flex items-center justify-between">
              <span className="text-[10px] font-semibold text-[#DCEBE4]/60 uppercase tracking-wider">
                {isPlatformAdmin ? '⚡ Switch Organization (Super-Admin)' : 'Switch Organization'}
              </span>
            </div>
            {switchableList.map((item) => (
              <button
                key={item.businessId}
                onClick={() => {
                  switchBusiness(item.businessId);
                  setOrgSwitcherOpen(false);
                  if (mobile) setMobileMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-white/10 transition-colors ${
                  item.businessId === currentBusiness?.id
                    ? 'text-white font-bold bg-white/15'
                    : 'text-[#DCEBE4]'
                }`}
              >
                <span className="truncate">{item.businessName || item.businessId}</span>
                <span className="text-[10px] uppercase font-mono opacity-70 ml-2">
                  {item.role}
                </span>
              </button>
            ))}
            <div className="border-t border-white/10 mt-1 pt-1">
              <Link
                href="/onboarding"
                onClick={() => {
                  setOrgSwitcherOpen(false);
                  if (mobile) setMobileMenuOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-xs text-[#DCEBE4] hover:text-white hover:bg-white/10 flex items-center gap-1.5"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>Add / Register Organization</span>
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Quick Customer Portal Access */}
      {currentBusiness?.slug && (
        <a
          href={`/portal/${currentBusiness.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between p-2.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/80 border border-emerald-500/30 text-emerald-200 hover:text-white transition-all text-xs font-semibold group cursor-pointer shadow-xs"
          title="Open Customer Rental Portal for this business in a new tab"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="truncate">Customer Portal</span>
          </div>
          <ExternalLink className="w-3.5 h-3.5 opacity-70 group-hover:opacity-100 transition-opacity shrink-0" />
        </a>
      )}

      {/* Nav items */}
      {navigationGroups.map((group) => {
        const visibleItems = group.items.filter((item) => item.visible);
        if (visibleItems.length === 0) return null;

        return (
          <div key={group.title}>
            <h3 className="px-3 text-[11px] font-semibold text-[#DCEBE4]/60 uppercase tracking-wider mb-2">
              {group.title}
            </h3>
            <nav className="space-y-1">
              {visibleItems.map((item) => {
                const ActiveIcon = item.icon;
                const active = isLinkActive(item.href);

                if ((item as any).external) {
                  return (
                    <a
                      key={item.name}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors text-emerald-300 hover:bg-white/10 hover:text-white"
                    >
                      <div className="flex items-center space-x-3">
                        <ActiveIcon className="w-4 h-4 text-emerald-400" />
                        <span>{item.name}</span>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-emerald-400/80" />
                    </a>
                  );
                }

                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    prefetch={true}
                    onMouseEnter={() => router.prefetch(item.href)}
                    onTouchStart={() => router.prefetch(item.href)}
                    onClick={() => mobile && setMobileMenuOpen(false)}
                    className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? 'bg-white/15 text-white shadow-sm'
                        : 'text-[#DCEBE4] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center space-x-3">
                      <ActiveIcon className="w-4 h-4 text-[#DCEBE4]" />
                      <span>{item.name}</span>
                    </div>
                    {item.badge && unreadCount > 0 && (
                      <span className="inline-flex items-center justify-center px-1.5 py-0.5 text-xs font-bold bg-amber-400 text-[#0E2E25] rounded-full">
                        {unreadCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FDFBF7] flex flex-col md:flex-row">
      {/* Mobile Top Bar */}
      <div className="md:hidden bg-[#0E2E25] text-white px-4 py-3 flex items-center justify-between border-b border-[#21634D] sticky top-0 z-40">
        <div className="flex items-center space-x-2.5">
          <PlatformLogo
            forcePlatform={true}
            size="sm"
            className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 text-white p-1 flex items-center justify-center overflow-hidden shrink-0 shadow-xs"
          />
          <div>
            <span className="font-heading font-bold text-sm tracking-tight text-white block">
              {currentBusiness?.name || 'CycleFlow'}
            </span>
            <span className="text-[10px] text-[#DCEBE4]/70 font-mono">
              {currentBusiness?.codePrefix ? `${currentBusiness.codePrefix} • ` : ''}Powered by CycleFlow
            </span>
          </div>
        </div>
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 rounded-lg text-[#DCEBE4] hover:text-white hover:bg-[#21634D] focus:outline-none"
        >
          {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 overflow-hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileMenuOpen(false)}
            onTouchEnd={(e) => {
              e.preventDefault();
              setMobileMenuOpen(false);
            }}
            className="fixed inset-0 w-full h-full bg-stone-900/60 backdrop-blur-sm cursor-pointer border-0 p-0 m-0 z-40 animate-in fade-in duration-200"
          />
          <aside className="fixed top-0 left-0 h-full flex flex-col max-w-xs w-full bg-[#0E2E25] text-white z-50 overflow-hidden touch-auto animate-in slide-in-from-left duration-200">
            <div className="p-4 flex items-center justify-between border-b border-[#21634D]">
              <div className="flex items-center space-x-2.5">
                <PlatformLogo
                  forcePlatform={true}
                  size="sm"
                  className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 text-white p-1 flex items-center justify-center overflow-hidden shrink-0 shadow-xs"
                />
                <span className="font-heading font-bold text-base tracking-tight text-white">
                  CycleFlow
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                onTouchEnd={(e) => {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                }}
                className="w-8 h-8 rounded-lg text-[#DCEBE4] hover:text-white hover:bg-[#21634D] active:scale-95 flex items-center justify-center cursor-pointer"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavGroups(true)}
            <div className="p-4 border-t border-[#21634D]">
              <div className="flex items-center space-x-3 mb-3 px-2">
                <div className="w-8 h-8 rounded-full bg-[#21634D] flex items-center justify-center font-bold text-xs text-white">
                  {user?.email?.[0].toUpperCase()}
                </div>
                <div className="truncate">
                  <p className="text-xs font-semibold text-white truncate">{user?.displayName || user?.email}</p>
                  <p className="text-[10px] text-[#DCEBE4]/70 truncate">{user?.email}</p>
                </div>
              </div>
              {hasPerm('VIEW_FINANCIAL_METRICS') && (
                <button
                  onClick={toggleReveal}
                  title={isRevealed ? 'Hide financial figures' : 'Show financial figures'}
                  className={`w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors border mb-2 cursor-pointer ${
                    isRevealed
                      ? 'text-amber-300 hover:bg-amber-900/30 hover:text-amber-200 border-amber-800/30'
                      : 'text-[#DCEBE4]/70 hover:bg-white/10 hover:text-white border-white/10'
                  }`}
                >
                  {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  <span>{isRevealed ? 'Hide Figures' : 'Show Figures'}</span>
                </button>
              )}
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-lg text-xs font-semibold text-rose-300 hover:bg-rose-900/30 hover:text-rose-200 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
              <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-center gap-1.5 text-[10px] text-[#DCEBE4]/60">
                <PlatformLogo forcePlatform={true} size="xs" className="w-3.5 h-3.5 rounded-xs" />
                <span>CycleFlow Operations</span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Persistent Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-[#0E2E25] text-white border-r border-[#21634D] z-30">
        {/* Brand Header */}
        <div className="p-5 flex items-center space-x-3 border-b border-[#21634D]">
          <PlatformLogo
            forcePlatform={true}
            size="md"
            className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 text-white shadow-sm flex items-center justify-center p-1.5 overflow-hidden shrink-0"
          />
          <div>
            <h1 className="font-heading font-bold text-base tracking-tight text-white leading-none">
              CycleFlow
            </h1>
            <span className="text-[11px] text-[#DCEBE4]/80 font-mono tracking-wider">
              Rental Operations Platform
            </span>
          </div>
        </div>

        {/* Dynamic Nav Groups */}
        {renderNavGroups(false)}

        {/* Footer Admin User / Logout */}
        <div className="p-4 border-t border-[#21634D] bg-[#0A241D]">
          <div className="flex items-center justify-between mb-3 px-1">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#21634D] flex items-center justify-center font-bold text-xs text-white shrink-0">
                {user?.email?.[0].toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white truncate">
                  {user?.displayName || user?.email?.split('@')[0]}
                </p>
                <p className="text-[10px] text-[#DCEBE4]/70 truncate font-mono">
                  {user?.email}
                </p>
              </div>
            </div>
          </div>
          {/* Financial Privacy Toggle */}
          {hasPerm('VIEW_FINANCIAL_METRICS') && (
            <button
              onClick={toggleReveal}
              title={isRevealed ? 'Hide financial figures' : 'Show financial figures'}
              className={`w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-lg text-xs font-semibold transition-colors border mb-2 cursor-pointer ${
                isRevealed
                  ? 'text-amber-300 hover:bg-amber-900/30 hover:text-amber-200 border-amber-800/30'
                  : 'text-[#DCEBE4]/70 hover:bg-white/10 hover:text-white border-white/10'
              }`}
            >
              {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              <span>{isRevealed ? 'Hide Figures' : 'Show Figures'}</span>
            </button>
          )}
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center space-x-2 px-3 py-2 rounded-lg text-xs font-semibold text-rose-300 hover:bg-rose-900/30 hover:text-rose-200 transition-colors border border-rose-800/30 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>

          <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-center gap-1.5 text-[10px] text-[#DCEBE4]/60">
            <PlatformLogo forcePlatform={true} size="xs" className="w-3.5 h-3.5 rounded-xs" />
            <span>CycleFlow Operations</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        {currentBusiness && !isPlatformAdmin && (() => {
          const st = normalizeBusinessStatus(currentBusiness.status);
          if (st === 'APPROVED') return null;
          const bannerConfig =
            st === 'PENDING_APPROVAL'
              ? {
                  cls: 'bg-amber-50 border-amber-200 text-amber-900',
                  title: 'Pending Platform Approval — Read-Only Onboarding Mode',
                  msg: 'Your organization is awaiting Super-Admin verification. You can complete station details and staff setup in Settings, while live rentals, bookings, M-Pesa, Digital Wallet, and public portal access remain locked until approved.',
                }
              : st === 'SUSPENDED'
              ? {
                  cls: 'bg-rose-50 border-rose-200 text-rose-900',
                  title: 'Organization Suspended',
                  msg: `${currentBusiness.suspensionReason ? `Reason: ${currentBusiness.suspensionReason}. ` : ''}New bookings, rentals, POS sales, Digital Wallet deposits/spending, and portal access are disabled. Read-only inspection and settlement of pre-existing active rentals remain available.`,
                }
              : st === 'REJECTED'
              ? {
                  cls: 'bg-red-50 border-red-200 text-red-900',
                  title: 'Organization Application Rejected',
                  msg: `${currentBusiness.rejectedReason ? `Reason: ${currentBusiness.rejectedReason}. ` : ''}Your organization application was not approved. Operational and portal access are disabled.`,
                }
              : {
                  cls: 'bg-stone-100 border-stone-300 text-stone-800',
                  title: 'Organization Deactivated',
                  msg: `${currentBusiness.deactivationReason ? `Reason: ${currentBusiness.deactivationReason}. ` : ''}Operational and portal access are closed while historical records remain preserved.`,
                };
          return (
            <div className={`border-b px-4 sm:px-6 lg:px-8 py-3 text-xs ${bannerConfig.cls}`}>
              <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="font-bold">{bannerConfig.title}: </span>
                  <span>{bannerConfig.msg}</span>
                </div>
                {st === 'PENDING_APPROVAL' && hasPerm('MANAGE_BUSINESS_SETTINGS') && (
                  <Link
                    href="/settings"
                    className="px-3 py-1 rounded-lg bg-amber-900 text-white font-semibold text-[11px] whitespace-nowrap self-start sm:self-auto"
                  >
                    Review Onboarding Profile
                  </Link>
                )}
              </div>
            </div>
          );
        })()}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
