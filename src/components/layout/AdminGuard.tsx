'use client';

import { useAuth } from '@/context/AuthContext';
import { useTenant } from '@/context/TenantContext';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Permission, resolveDefaultOperatorRoute } from '@/lib/permissions';
import { normalizeBusinessStatus } from '@/lib/governancePure';
import { BusinessRole } from '@/lib/types';
import { Bike, Building2, ArrowRight, ArrowLeft, LogOut, KeyRound, ShieldAlert } from 'lucide-react';
import PlatformLogo from '@/components/common/PlatformLogo';

interface AdminGuardProps {
  children: React.ReactNode;
  requiredPermission?: Permission;
  requiredRole?: BusinessRole;
  platformOnly?: boolean;
  requiresCmsApproval?: boolean;
}

const ROUTE_PERMISSION_MAP: Array<{ prefix: string; permission: Permission }> = [
  { prefix: '/dashboard', permission: 'VIEW_DASHBOARD' },
  { prefix: '/fleet', permission: 'VIEW_FLEET' },
  { prefix: '/bookings', permission: 'VIEW_BOOKINGS' },
  { prefix: '/pos', permission: 'VIEW_POS' },
  { prefix: '/customers', permission: 'VIEW_CUSTOMERS' },
  { prefix: '/group-rides', permission: 'VIEW_GROUP_RIDES' },
  { prefix: '/inventory', permission: 'VIEW_INVENTORY' },
  { prefix: '/expenses', permission: 'VIEW_EXPENSES' },
  { prefix: '/maintenance', permission: 'VIEW_MAINTENANCE' },
  { prefix: '/analytics', permission: 'VIEW_ANALYTICS' },
  { prefix: '/reports', permission: 'VIEW_REPORTS' },
  { prefix: '/staff', permission: 'MANAGE_STAFF' },
  { prefix: '/loyalty', permission: 'VIEW_LOYALTY' },
  { prefix: '/wallet', permission: 'VIEW_WALLET_OVERVIEW' },
  { prefix: '/notifications', permission: 'VIEW_NOTIFICATIONS' },
  { prefix: '/settings', permission: 'MANAGE_BUSINESS_SETTINGS' },
  { prefix: '/admin/website', permission: 'MANAGE_CMS' },
];

export default function AdminGuard({
  children,
  requiredPermission,
  requiredRole,
  platformOnly,
  requiresCmsApproval,
}: AdminGuardProps) {
  const { user, isAdmin, isPlatformAdmin, logout, loading: authLoading } = useAuth();
  const { loadingBusiness, hasPerm, currentRole, currentBusiness } = useTenant();
  const router = useRouter();
  const pathname = usePathname();

  const [inviteInput, setInviteInput] = useState('');

  const loading = authLoading || loadingBusiness;

  const effectivePermission: Permission | undefined =
    requiredPermission ||
    ROUTE_PERMISSION_MAP.find((r) => pathname === r.prefix || pathname?.startsWith(`${r.prefix}/`))?.permission;

  const hasCmsAccess =
    isPlatformAdmin ||
    (Boolean(currentBusiness?.cmsApproved || currentBusiness?.settings?.modules?.websiteCms) &&
      (hasPerm('MANAGE_CMS') || hasPerm('PUBLISH_CMS')));

  const defaultAllowedRoute = resolveDefaultOperatorRoute(hasPerm, currentBusiness, isPlatformAdmin);

  useEffect(() => {
    if (!loading) {
      if (!user) {
        const redirectUrl = pathname ? `/login?redirect=${encodeURIComponent(pathname)}` : '/login';
        router.replace(redirectUrl);
        return;
      }

      // If user is authenticated but belongs to zero organizations, check invite
      if (!isAdmin && !isPlatformAdmin) {
        const searchParams = new URLSearchParams(window.location.search);
        if (!searchParams.has('invite')) {
          router.replace('/login?reason=no-access');
          return;
        }
      }

      // Auto-redirect staff without VIEW_DASHBOARD from /dashboard straight to their permitted workspace
      if (
        (isAdmin || isPlatformAdmin) &&
        pathname === '/dashboard' &&
        !hasPerm('VIEW_DASHBOARD') &&
        defaultAllowedRoute !== '/dashboard'
      ) {
        router.replace(defaultAllowedRoute);
      }
    }
  }, [user, isAdmin, isPlatformAdmin, loading, router, pathname, hasPerm, defaultAllowedRoute]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FDFBF7] px-4 selection:bg-emerald-800 selection:text-white">
        <div className="max-w-sm w-full bg-white/90 backdrop-blur-md border border-stone-200/80 rounded-3xl p-8 shadow-sm text-center space-y-5 animate-in fade-in zoom-in-95 duration-200">
          {/* Emblem with breathing glow ring */}
          <div className="relative mx-auto w-14 h-14 flex items-center justify-center">
            <div className="absolute inset-0 rounded-2xl bg-emerald-600/20 animate-ping opacity-75" />
            <div className="relative w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#174A3A] to-[#087F5B] text-white flex items-center justify-center shadow-md shadow-emerald-900/10 overflow-hidden p-2">
              <PlatformLogo
                tenantLogoUrl={currentBusiness?.logoUrl}
                size="lg"
                fallbackIcon={<Bike className="w-7 h-7 text-white" />}
                className="w-full h-full flex items-center justify-center"
              />
            </div>
          </div>

          {/* Heading & Subtitle */}
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-stone-900 tracking-tight font-heading">
              Verifying Access
            </h2>
            <p className="text-xs text-stone-500 leading-relaxed">
              Securing connection and loading organization workspace...
            </p>
          </div>

          {/* Sleek Gradient Shimmer Progress Bar */}
          <div className="w-full bg-stone-100 rounded-full h-1.5 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-emerald-700 via-teal-500 to-emerald-600 rounded-full animate-pulse w-3/4 mx-auto" />
          </div>

          {/* Security Indicator */}
          <div className="pt-1 flex items-center justify-center gap-1.5 text-[10px] font-mono font-semibold text-emerald-800/80">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
            <span>ENCRYPTED TENANT SESSION</span>
          </div>
        </div>
      </div>
    );
  }

  // Not logged in (redirect handled by useEffect)
  if (!user) {
    return null;
  }

  // Logged in, but belongs to zero organizations
  if (!isAdmin && !isPlatformAdmin) {
    const searchParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
    if (!searchParams.has('invite')) {
      return null;
    }
    
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-3xl p-8 shadow-sm text-center space-y-6">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto overflow-hidden p-2">
            <PlatformLogo
              size="lg"
              fallbackIcon={<Building2 className="w-7 h-7 text-amber-800" />}
              className="w-full h-full flex items-center justify-center"
            />
          </div>

          <div className="space-y-2">
            <h1 className="text-xl font-bold text-stone-900">No Active Organization</h1>
            <p className="text-xs text-stone-600 leading-relaxed">
              Hello <strong className="text-stone-800">{user.displayName || user.email}</strong>. Your account is not currently assigned to any rental organization.
            </p>
          </div>

          <div className="space-y-3 pt-2">
            <Link
              href="/signup"
              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-xs font-bold shadow-xs transition-colors"
            >
              <span>Register a New Organization</span>
              <ArrowRight className="w-4 h-4 text-emerald-200" />
            </Link>

            <div className="relative flex items-center justify-center pt-2">
              <div className="border-t border-stone-200 w-full" />
              <span className="bg-white px-2 text-[10px] font-mono text-stone-400 uppercase tracking-wider shrink-0">
                Or enter invite link / code
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                placeholder="Enter invite code or token"
                className="flex-1 px-3 py-2 text-xs border border-stone-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
              />
              <button
                type="button"
                onClick={() => {
                  const cleaned = inviteInput.trim().replace(/^.*\/join\//, '');
                  if (cleaned) {
                    router.push(`/join/${cleaned}`);
                  }
                }}
                disabled={!inviteInput.trim()}
                className="px-4 py-2 bg-stone-900 text-white text-xs font-semibold rounded-xl hover:bg-stone-800 disabled:opacity-40 cursor-pointer"
              >
                Join
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-stone-100 flex justify-center">
            <button
              onClick={() => logout().then(() => router.push('/login'))}
              className="inline-flex items-center gap-1.5 text-xs text-stone-500 hover:text-stone-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Permission & Lifecycle Gate Denials with clear Access Denied state
  let accessRestriction: { title: string; message: string; requirement: string } | null = null;
  const orgLifecycleStatus = normalizeBusinessStatus(currentBusiness?.status);

  if (platformOnly && !isPlatformAdmin) {
    accessRestriction = {
      title: 'Platform Administrator Access Required',
      message: 'This area is restricted to global platform administrators. Your account does not have platform-level governance privileges.',
      requirement: 'Platform Admin Privilege',
    };
  } else if (!platformOnly && !isPlatformAdmin && currentBusiness && orgLifecycleStatus === 'DEACTIVATED') {
    accessRestriction = {
      title: 'Organization Deactivated',
      message:
        currentBusiness.deactivationReason ||
        `${currentBusiness.name} has been deactivated by the CycleFlow Platform Administrator. Operational and portal access are closed while historical financial and audit records remain preserved.`,
      requirement: 'Organization Status: DEACTIVATED',
    };
  } else if (requiresCmsApproval && !hasCmsAccess) {
    accessRestriction = {
      title: 'Website CMS Module Restricted',
      message: 'Website CMS management is not enabled for this organization or your account does not hold the MANAGE_CMS permission.',
      requirement: 'Module: Website CMS (Approval Required)',
    };
  } else if (
    effectivePermission &&
    !(
      hasPerm(effectivePermission) ||
      (effectivePermission === 'MANAGE_STAFF' && hasPerm('MANAGE_ACCESS_CONTROL'))
    ) &&
    !isPlatformAdmin
  ) {
    accessRestriction = {
      title: 'Administrative Permission Required',
      message: `Your current role in ${currentBusiness?.name || 'this organization'} does not hold the required authorization to view or modify this resource.`,
      requirement: `Permission: ${effectivePermission}`,
    };
  } else if (requiredRole && currentRole !== 'owner' && currentRole !== requiredRole && !isPlatformAdmin) {
    accessRestriction = {
      title: 'Elevated Role Required',
      message: `Access to this section requires the "${requiredRole}" role or organization ownership.`,
      requirement: `Role: ${requiredRole}`,
    };
  }

  if (accessRestriction) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-white border border-stone-200 rounded-3xl p-8 shadow-sm space-y-6 text-left">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6 text-amber-700" />
            </div>
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-amber-700 font-semibold">
                Access Restricted
              </div>
              <h1 className="text-lg font-bold text-stone-900 font-heading">
                {accessRestriction.title}
              </h1>
            </div>
          </div>

          <p className="text-xs text-stone-600 leading-relaxed">
            {accessRestriction.message}
          </p>

          <div className="bg-stone-50 border border-stone-200/80 rounded-2xl p-4 space-y-2.5 text-xs">
            <div className="flex justify-between items-center text-stone-600">
              <span className="text-stone-400">Required Requirement:</span>
              <span className="font-mono font-medium text-stone-900 bg-stone-200/60 px-2 py-0.5 rounded text-[11px]">
                {accessRestriction.requirement}
              </span>
            </div>
            <div className="flex justify-between items-center text-stone-600">
              <span className="text-stone-400">Active Organization:</span>
              <span className="font-medium text-stone-900">
                {currentBusiness?.name || 'Egerton Campus Cruisers'}
              </span>
            </div>
            <div className="flex justify-between items-center text-stone-600">
              <span className="text-stone-400">Authenticated Account:</span>
              <span className="font-mono text-stone-800 text-[11px]">
                {user.email}
              </span>
            </div>
            <div className="flex justify-between items-center text-stone-600">
              <span className="text-stone-400">Current Assigned Role:</span>
              <span className="font-medium text-stone-900 capitalize">
                {currentRole || 'Member'}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            <Link
              href={defaultAllowedRoute}
              className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#087F5B] hover:bg-[#066749] text-white rounded-xl text-xs font-semibold shadow-xs transition-colors"
            >
              <span>{defaultAllowedRoute === '/dashboard' ? 'Return to Dashboard' : 'Go to Permitted Workspace'}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => router.back()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-medium transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Go Back</span>
            </button>
          </div>

          <div className="pt-4 border-t border-stone-100 flex items-center justify-between text-xs text-stone-400">
            <span>Need expanded permissions? Contact your organization administrator.</span>
            <button
              onClick={() => logout().then(() => router.push('/login'))}
              className="inline-flex items-center gap-1.5 text-stone-500 hover:text-stone-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
