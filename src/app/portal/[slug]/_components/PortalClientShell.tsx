'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import {
  Bike,
  CalendarCheck,
  Users,
  Gift,
  Wallet,
  MapPin,
  ShieldAlert,
  Menu,
  X,
  Star,
  ChevronRight,
  Clock,
  Sparkles,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowRight,
  LogIn,
  LogOut,
  User as UserIcon,
  LayoutDashboard,
} from 'lucide-react';
import { generateThemeVariants } from '@/lib/theme';
import { useAuth } from '@/context/AuthContext';
import PlatformLogo from '@/components/common/PlatformLogo';

interface PortalClientShellProps {
  children: React.ReactNode;
  slug: string;
  orgName: string;
  orgLocation: string;
  orgPhone: string;
  logoUrl: string | null;
  codePrefix: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  isOpen: boolean;
  operatingHoursStart: string;
  operatingHoursEnd: string;
}

interface CustomerState {
  name: string;
  phone: string;
  points: number;
  walletBalance: number;
  tier: string;
}

const TIER_COLORS: Record<string, string> = {
  Bronze: '#CD7F32',
  Silver: '#9CA3AF',
  Gold: '#F59E0B',
  Platinum: '#818CF8',
};

export function PortalClientShell({
  children,
  slug,
  orgName,
  orgLocation,
  logoUrl,
  codePrefix,
  primaryColor,
  secondaryColor,
  accentColor,
  isOpen,
  operatingHoursStart,
  operatingHoursEnd,
}: PortalClientShellProps) {
  const pathname = usePathname();
  const { user, userProfile, logout, isAdmin, isPlatformAdmin } = useAuth();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [customer, setCustomer] = useState<CustomerState | null>(null);
  const [activeBooking, setActiveBooking] = useState<{
    bookingId: string;
    bookingCode?: string;
    bikeCode?: string;
    status?: string;
  } | null>(null);
  const [upcomingRideAlert, setUpcomingRideAlert] = useState<{
    rideId: string;
    title: string;
    startsInMinutes: number;
  } | null>(null);
  const lastFetchedRef = useRef<{ key: string; timestamp: number }>({ key: '', timestamp: 0 });

  // Derive theme tokens
  const theme = useMemo(
    () => generateThemeVariants(primaryColor, secondaryColor, accentColor),
    [primaryColor, secondaryColor, accentColor]
  );

  // Register offline pass service worker (production only)
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      const isLocal =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1';
      if (!isLocal) {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    try {
      const saved = localStorage.getItem('cycleflow_customer');
      const parsedSaved = saved ? JSON.parse(saved) : null;
      if (parsedSaved?.name && parsedSaved?.phone) {
        const savedPhone = String(parsedSaved.phone);
        setCustomer((prev) => ({
          name: parsedSaved.name,
          phone: savedPhone,
          points: prev && prev.phone === savedPhone ? prev.points : (parsedSaved.points || 0),
          walletBalance: prev && prev.phone === savedPhone ? prev.walletBalance : (parsedSaved.walletBalance || 0),
          tier: prev && prev.phone === savedPhone ? prev.tier : (parsedSaved.tier || 'Bronze'),
        }));
      } else if (userProfile?.phone) {
        const profilePhone = userProfile.phone;
        setCustomer((prev) => ({
          name: userProfile.displayName || user?.displayName || 'Rider',
          phone: profilePhone,
          points: prev && prev.phone === profilePhone ? prev.points : 0,
          walletBalance: prev && prev.phone === profilePhone ? prev.walletBalance : 0,
          tier: prev && prev.phone === profilePhone ? prev.tier : 'Bronze',
        }));
      }
      const activeStr = localStorage.getItem(`cycleflow_active_booking_${slug}`);
      if (activeStr) {
        const parsed = JSON.parse(activeStr);
        if (parsed?.bookingId) {
          setActiveBooking(parsed);
        } else {
          setActiveBooking(null);
        }
      } else {
        setActiveBooking(null);
      }

      const phoneToFetch = userProfile?.phone || parsedSaved?.phone || null;
      if (phoneToFetch) {
        const fetchKey = `${slug}:${phoneToFetch}`;
        const now = Date.now();
        // Gate network fetches with a 60s staleness window so route changes don't re-fetch every click
        if (
          lastFetchedRef.current.key !== fetchKey ||
          now - lastFetchedRef.current.timestamp > 60_000
        ) {
          lastFetchedRef.current = { key: fetchKey, timestamp: now };

          fetch(`/api/portal/${slug}/group-rides?phone=${encodeURIComponent(phoneToFetch)}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              if (cancelled || !data?.rides) return;
              const currentMs = Date.now();
              const soonRide = data.rides.find((r: { scheduledAt: string; status?: string }) => {
                const startMs = new Date(r.scheduledAt).getTime();
                const diffMin = (startMs - currentMs) / 60000;
                return diffMin <= 25 && diffMin > -60 && r.status !== 'COMPLETED' && r.status !== 'CANCELLED';
              });
              if (soonRide) {
                const startMs = new Date(soonRide.scheduledAt).getTime();
                setUpcomingRideAlert({
                  rideId: soonRide.id,
                  title: soonRide.title,
                  startsInMinutes: Math.max(1, Math.round((startMs - currentMs) / 60000)),
                });
              }
            })
            .catch(() => {});

          fetch(`/api/portal/${slug}/rewards?phone=${encodeURIComponent(phoneToFetch)}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              if (cancelled || !data) return;
              setCustomer((prev) => ({
                name: prev?.name || userProfile?.displayName || user?.displayName || parsedSaved?.name || 'Rider',
                phone: phoneToFetch,
                points: data.loyaltyPoints || 0,
                walletBalance: data.walletBalance || 0,
                tier: data.membershipTier || 'Bronze',
              }));
            })
            .catch(() => {});
        }
      }
    } catch {
      // ignore
    }
    return () => {
      cancelled = true;
    };
  }, [slug, pathname, userProfile, user]);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [pathname]);

  // Lock body scroll reliably on mobile devices when drawer is open
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (mobileDrawerOpen) {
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
  }, [mobileDrawerOpen]);


  const navItems = [
    ...(user || customer || isAdmin || isPlatformAdmin
      ? [{ label: 'My Dashboard', href: `/portal/${slug}/dashboard`, icon: LayoutDashboard, exact: false }]
      : []),
    { label: 'Fleet & Bikes', href: `/portal/${slug}`, icon: Bike, exact: true },
    { label: 'Group Rides', href: `/portal/${slug}/group-rides`, icon: Users, exact: false },
    { label: 'My Bookings', href: `/portal/${slug}/bookings`, icon: CalendarCheck, exact: false },
    { label: 'My Profile', href: `/portal/${slug}/profile`, icon: UserIcon, exact: false },
    { label: 'Rewards & Points', href: `/portal/${slug}/rewards`, icon: Gift, exact: false },
    { label: 'Wallet', href: `/portal/${slug}/wallet`, icon: Wallet, exact: false },
    { label: 'Stations', href: `/portal/${slug}/stations`, icon: MapPin, exact: false },
    { label: 'Safety Guidelines', href: `/portal/${slug}/safety`, icon: ShieldAlert, exact: false },
  ];

  const isActive = useCallback(
    (item: { href: string; exact: boolean }) => {
      if (item.exact) return pathname === item.href;
      return pathname.startsWith(item.href);
    },
    [pathname]
  );

  const activeBookingHref = activeBooking?.status === 'ACTIVE'
    ? `/portal/${slug}/ride/${activeBooking.bookingId}`
    : `/portal/${slug}/hold/${activeBooking?.bookingId}`;

  // Reusable Sidebar Body
  const renderSidebarContent = (isCollapsed: boolean, isMobile: boolean = false) => (
    <div className="flex flex-col h-full select-none">
      {/* Station Header / Logo */}
      <div
        className={`border-b shrink-0 transition-all ${
          isCollapsed ? 'p-3 flex flex-col items-center' : 'px-4 py-4'
        }`}
        style={{ borderColor: 'rgba(255,255,255,0.1)' }}
      >
        <Link
          href={`/portal/${slug}`}
          className={`flex group transition-all ${isCollapsed ? 'items-center justify-center' : 'flex-col items-center text-center gap-2'}`}
          onClick={() => isMobile && setMobileDrawerOpen(false)}
          title={orgName}
        >
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={orgName}
              className={`${isCollapsed ? 'w-11 h-11' : 'w-14 h-14 rounded-2xl bg-white/15 p-1.5 shadow-sm ring-1 ring-white/20'} object-contain shrink-0`}
            />
          ) : (
            <div
              className={`${isCollapsed ? 'w-10 h-10 rounded-xl text-sm' : 'w-14 h-14 rounded-2xl text-lg bg-white/15 p-1.5 shadow-sm ring-1 ring-white/20 flex items-center justify-center'} font-bold text-white shrink-0 shadow-xs`}
              style={!logoUrl ? { backgroundColor: theme.primary } : undefined}
            >
              {codePrefix || 'CF'}
            </div>
          )}
          {!isCollapsed && (
            <div className="min-w-0 w-full px-1">
              <p className="text-sm font-bold text-white truncate leading-tight group-hover:text-emerald-300 transition-colors">
                {orgName}
              </p>
              <p className="text-[11px] text-white/60 truncate mt-1">
                {orgLocation || 'CycleFlow Station'}
              </p>
            </div>
          )}
        </Link>

        {!isCollapsed && (
          <div className="mt-3 flex items-center gap-1.5 px-1 py-0.5">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
              }`}
            />
            <span className="text-[10px] text-white/70">
              {isOpen ? 'Open Now' : 'Closed'} ({operatingHoursStart}-{operatingHoursEnd})
            </span>
          </div>
        )}
      </div>

      {/* Active Ride / Pass Indicator */}
      {activeBooking && (
        <div className={`shrink-0 ${isCollapsed ? 'p-2' : 'px-3 pt-3'}`}>
          <Link
            href={activeBookingHref}
            onClick={() => isMobile && setMobileDrawerOpen(false)}
            className={`rounded-xl flex items-center transition-all shadow-xs ${
              isCollapsed
                ? 'w-10 h-10 mx-auto justify-center'
                : 'px-3 py-2.5 gap-2 text-xs font-semibold'
            }`}
            style={{
              backgroundColor: theme.primarySoft,
              border: `1px solid ${theme.primaryBorder}`,
              color: '#FFFFFF',
            }}
            title={`Active Pass #${activeBooking.bookingCode || activeBooking.bookingId.slice(0, 6)}`}
          >
            <Clock className="w-4 h-4 shrink-0 text-emerald-300 animate-pulse" />
            {!isCollapsed && (
              <>
                <div className="min-w-0 flex-1 text-left">
                  <p className="text-[11px] font-bold text-white leading-tight">
                    {activeBooking.status === 'ACTIVE' ? 'Trip in Progress' : 'Active Bike Hold'}
                  </p>
                  <p className="text-[9px] text-emerald-200/90 font-mono">
                    Pass #{activeBooking.bookingCode || activeBooking.bookingId.slice(0, 6)}
                  </p>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-white/70 shrink-0" />
              </>
            )}
          </Link>
        </div>
      )}

      {/* Admin Dashboard Shortcut */}
      {(isAdmin || isPlatformAdmin) && (
        <div className={`shrink-0 ${isCollapsed ? 'p-2' : 'px-3 pt-3 pb-2'}`}>
          <Link
            href="/dashboard"
            onClick={() => isMobile && setMobileDrawerOpen(false)}
            className={`flex items-center rounded-xl text-xs font-bold transition-all group ${
              isCollapsed ? 'w-10 h-10 mx-auto justify-center' : 'px-3 py-2.5 gap-2'
            }`}
            style={{
              backgroundColor: `${theme.accent}22`,
              border: `1px solid ${theme.accent}44`,
              color: theme.accent,
            }}
            title="Back to Admin Dashboard"
          >
            <LayoutDashboard className="w-4 h-4 shrink-0" />
            {!isCollapsed && <span className="truncate">Admin Dashboard</span>}
          </Link>
        </div>
      )}

      {/* Independent Scrollable Navigation Area */}
      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-1 custom-scrollbar overscroll-contain touch-pan-y">
        {navItems.map((item) => {
          const active = isActive(item);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => isMobile && setMobileDrawerOpen(false)}
              className={`flex items-center rounded-xl text-xs font-semibold transition-all group ${
                isCollapsed
                  ? 'w-10 h-10 mx-auto justify-center'
                  : 'px-3 py-2.5 gap-3'
              } ${
                active
                  ? 'text-white shadow-xs'
                  : 'text-white/70 hover:text-white hover:bg-white/8'
              }`}
              style={{
                backgroundColor: active ? 'rgba(255, 255, 255, 0.14)' : undefined,
                borderLeft: !isCollapsed && active ? `3px solid ${theme.accent}` : undefined,
                color: active ? theme.accent : undefined,
              }}
              title={isCollapsed ? item.label : undefined}
            >
              <Icon
                className={`w-4 h-4 shrink-0 transition-colors ${
                  active ? '' : 'text-white/60 group-hover:text-white'
                }`}
                style={active ? { color: theme.accent } : undefined}
              />
              {!isCollapsed && (
                <>
                  <span className="truncate flex-1">{item.label}</span>
                  {item.label.includes('Rewards') && customer && customer.points > 0 && (
                    <span
                      className="text-[10px] font-bold font-mono px-1.5 py-0.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: `${theme.accent}33`,
                        color: '#6EE7B7',
                      }}
                    >
                      {customer.points.toLocaleString()}
                    </span>
                  )}
                </>
              )}
            </Link>
          );
        })}
      </div>

      {/* User / Loyalty Section */}
      <div
        className="p-3 border-t shrink-0"
        style={{
          borderColor: 'rgba(255,255,255,0.08)',
          backgroundColor: 'rgba(0,0,0,0.12)',
        }}
      >
        {user ? (
          <div
            className={`rounded-xl transition-all ${
              isCollapsed ? 'p-1.5 text-center' : 'p-2.5'
            }`}
            style={{
              backgroundColor: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.1)',
            }}
          >
            <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'gap-2.5'}`}>
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={userProfile?.displayName || user.displayName || 'Rider'}
                  className="w-7 h-7 rounded-lg object-cover shrink-0 border border-white/20"
                />
              ) : (
                <div
                  className="w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs text-white shrink-0 shadow-xs"
                  style={{ backgroundColor: TIER_COLORS[customer?.tier || 'Bronze'] || theme.primary }}
                >
                  {(userProfile?.displayName || user.displayName || user.email || 'R').charAt(0).toUpperCase()}
                </div>
              )}
              {!isCollapsed && (
                <div className="min-w-0 flex-1 text-left">
                  <p className="text-xs font-semibold text-white truncate leading-tight">
                    {userProfile?.displayName || user.displayName || user.email?.split('@')[0] || 'Rider'}
                  </p>
                  <p className="text-[10px] text-amber-300 flex items-center gap-1 font-medium">
                    <Star className="w-2.5 h-2.5 fill-amber-300 text-amber-300" />
                    <span>{customer?.tier || 'Bronze'} Member</span>
                  </p>
                </div>
              )}
            </div>

            {!isCollapsed && (
              <>
                {!isMobile && (
                  <div className="grid grid-cols-2 gap-1.5 mt-2.5 text-center pt-2 border-t border-white/5">
                    <div className="rounded-lg py-1 bg-white/5">
                      <p className="text-[9px] text-white/50 uppercase tracking-wider">Points</p>
                      <p className="text-xs font-bold font-mono text-emerald-300">
                        {(customer?.points || 0).toLocaleString()}
                      </p>
                    </div>
                    <div className="rounded-lg py-1 bg-white/5">
                      <p className="text-[9px] text-white/50 uppercase tracking-wider">Wallet</p>
                      <p className="text-xs font-bold font-mono text-white">
                        KES {customer?.walletBalance || 0}
                      </p>
                    </div>
                  </div>
                )}

                <div className="mt-2.5 pt-2 border-t border-white/5 flex items-center justify-between text-[11px]">
                  <Link
                    href={`/portal/${slug}/profile`}
                    onClick={() => isMobile && setMobileDrawerOpen(false)}
                    className="text-white/70 hover:text-white font-medium flex items-center gap-1 hover:underline"
                  >
                    <UserIcon className="w-3 h-3" />
                    <span>Profile</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => logout()}
                    className="text-red-300 hover:text-red-200 flex items-center gap-1 cursor-pointer"
                    title="Sign Out"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div
            className={`rounded-xl text-center ${
              isCollapsed ? 'p-1.5' : 'p-2.5'
            }`}
            style={{ backgroundColor: 'rgba(255,255,255,0.04)' }}
          >
            <Link
              href={`/login?tenant=${slug}&redirect=${encodeURIComponent(pathname)}`}
              onClick={() => isMobile && setMobileDrawerOpen(false)}
              className="w-full py-2 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs"
              title="Sign In with Google"
            >
              <LogIn className="w-3.5 h-3.5 text-emerald-300" />
              {!isCollapsed && <span>Sign In with Google</span>}
            </Link>
          </div>
        )}

        {/* Desktop Collapse / Expand Trigger */}
        {!isMobile ? (
          <div className="mt-2 pt-2 border-t border-white/5 flex items-center justify-between">
            {!isCollapsed && (
              <div className="flex items-center gap-1.5 text-[10px] text-white/50 tracking-wider">
                <PlatformLogo forcePlatform={true} size="xs" className="w-3.5 h-3.5 rounded-xs" />
                <span>Powered by CycleFlow</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setDesktopCollapsed(!desktopCollapsed)}
              className={`p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors ${
                isCollapsed ? 'mx-auto' : ''
              }`}
              title={desktopCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {desktopCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>
        ) : (
          <div className="mt-3 pt-2.5 border-t border-white/5 flex items-center justify-center gap-1.5 text-[10px] text-white/50">
            <PlatformLogo forcePlatform={true} size="xs" className="w-3.5 h-3.5 rounded-xs" />
            <span>Powered by CycleFlow</span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className="min-h-screen bg-[#FDFBF7] text-[#17201D] font-sans antialiased overflow-x-hidden"
      style={
        {
          '--brand-primary': theme.primary,
          '--brand-primary-hover': theme.primaryHover,
          '--brand-primary-soft': theme.primarySoft,
          '--brand-primary-border': theme.primaryBorder,
          '--brand-secondary': theme.secondary,
          '--brand-accent': theme.accent,
        } as React.CSSProperties
      }
    >
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden md:flex md:flex-col md:fixed md:inset-y-0 md:left-0 md:z-30 transition-all duration-200 shadow-md ${
          desktopCollapsed ? 'md:w-20' : 'md:w-64'
        }`}
        style={{ backgroundColor: theme.secondary }}
      >
        {renderSidebarContent(desktopCollapsed, false)}
      </aside>

      {/* Mobile Top App Bar (Header with Menu Trigger) */}
      <header
        className="md:hidden sticky top-0 z-40 flex items-center justify-between px-4 py-3 shadow-sm text-white"
        style={{ backgroundColor: theme.secondary }}
      >
        <Link href={`/portal/${slug}`} className="flex items-center gap-2.5">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={orgName}
              className="w-8 h-8 object-contain rounded-lg bg-white/10 p-0.5"
            />
          ) : (
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs text-white"
              style={{ backgroundColor: theme.primary }}
            >
              {codePrefix || 'CF'}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight truncate max-w-[170px] sm:max-w-[240px]">
              {orgName}
            </p>
            <p className="text-[10px] text-white/70 leading-tight truncate">
              {orgLocation || 'CycleFlow Station'}
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
              isOpen ? 'bg-emerald-500/90 text-white' : 'bg-red-500/90 text-white'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isOpen ? 'bg-white animate-pulse' : 'bg-white/80'
              }`}
            />
            {isOpen ? 'Open' : 'Closed'}
          </span>

          <Link
            href={user ? `/portal/${slug}/profile` : `/login?tenant=${slug}&redirect=${encodeURIComponent(pathname)}`}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 transition-all text-white flex items-center justify-center"
            title={user ? 'My Profile' : 'Sign In with Google'}
          >
            {user?.photoURL ? (
              <img src={user.photoURL} alt="Profile" className="w-5 h-5 rounded-md object-cover" />
            ) : (
              <UserIcon className="w-5 h-5 text-emerald-300" />
            )}
          </Link>

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 transition-all cursor-pointer"
            aria-label="Open Navigation Menu"
          >
            <Menu className="w-5 h-5 text-white" />
          </button>
        </div>
      </header>

      {/* Mobile Slide-in Drawer */}
      {mobileDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-50 overflow-hidden">
          {/* Backdrop - interactive button to guarantee mobile click/tap dispatch */}
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileDrawerOpen(false)}
            onTouchEnd={(e) => {
              e.preventDefault();
              setMobileDrawerOpen(false);
            }}
            className="fixed inset-0 w-full h-full bg-black/60 backdrop-blur-sm z-40 cursor-pointer border-0 p-0 m-0 animate-in fade-in duration-200"
          />
          {/* Drawer Panel */}
          <aside
            className="fixed top-0 left-0 h-full flex flex-col w-72 max-w-[85vw] shadow-2xl z-50 overflow-hidden touch-auto animate-in slide-in-from-left duration-200"
            style={{ backgroundColor: theme.secondary }}
          >
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              onTouchEnd={(e) => {
                e.preventDefault();
                setMobileDrawerOpen(false);
              }}
              className="absolute top-3.5 right-3 w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer z-30"
              aria-label="Close menu"
            >
              <X className="w-5 h-5" />
            </button>
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}

      {/* Main Content Area (Responsive padding adapting to desktop sidebar width) */}
      <main
        className={`flex flex-col min-h-screen transition-all duration-200 ${
          desktopCollapsed ? 'md:pl-20' : 'md:pl-64'
        }`}
      >
        <div className="flex-1 px-4 sm:px-6 lg:px-8 py-5 max-w-7xl mx-auto w-full">
          {/* 25-Minute In-App Notification (Section 45) */}
          {upcomingRideAlert && (
            <div className="mb-5 p-4 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-center justify-between gap-3 text-xs text-indigo-900 shadow-2xs animate-in fade-in">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-bold leading-tight">
                    Your group ride starts in {upcomingRideAlert.startsInMinutes} minutes
                  </p>
                  <p className="text-[11px] text-indigo-700 mt-0.5">
                    &quot;{upcomingRideAlert.title}&quot; — Your selected bicycle has been reserved for the ride.
                  </p>
                </div>
              </div>
              <Link
                href={`/portal/${slug}/group-rides/${upcomingRideAlert.rideId}`}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shrink-0 transition-colors shadow-2xs"
              >
                View Ride
              </Link>
            </div>
          )}

          {children}
        </div>
      </main>
    </div>
  );
}