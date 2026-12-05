'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { doc, onSnapshot, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { Business, BusinessMember, BusinessRole, BusinessSettings } from '@/lib/types';
import { Permission, hasPermission, checkMemberPermission } from '@/lib/permissions';
import { normalizeBusinessStatus, normalizeWalletEntitlement } from '@/lib/governancePure';

export interface TenantContextType {
  currentBusiness: Business | null;
  currentMembership: BusinessMember | null;
  currentRole: BusinessRole | null;
  memberships: BusinessMember[];
  loadingBusiness: boolean;
  switchBusiness: (businessId: string) => Promise<void>;
  hasPerm: (permission: Permission) => boolean;
  formatCurrency: (amount: number | null | undefined) => string;
  refreshBusiness: () => Promise<void>;
}

const BUSINESS_CACHE_PREFIX = 'cycleflow_business_snapshot_v1:';

function readCachedBusiness(businessId: string | null): Business | null {
  if (!businessId || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BUSINESS_CACHE_PREFIX + businessId);
    if (!raw) return null;
    return JSON.parse(raw) as Business;
  } catch {
    return null;
  }
}

function writeCachedBusiness(businessId: string, business: Business): void {
  if (!businessId || typeof window === 'undefined') return;
  try {
    localStorage.setItem(BUSINESS_CACHE_PREFIX + businessId, JSON.stringify(business));
  } catch {
    // Ignore storage quota errors
  }
}

const DEFAULT_SETTINGS: BusinessSettings = {
  pricing: {
    hourlyRate: 60,
    dailyRate: 300,
    billingModel: 'exact',
  },
  rental: {
    requirePaymentBeforeRental: false,
    allowOvernightRentals: true,
    lateReturnEnabled: true,
    defaultLocation: 'Main Station',
    defaultCondition: 'Excellent',
  },
  branding: {
    primaryColor: '#087F5B',
  },
  notifications: {
    bookingNotifications: true,
    paymentNotifications: true,
    returnNotifications: true,
    maintenanceAlerts: true,
  },
};

const TenantContext = createContext<TenantContextType>({
  currentBusiness: null,
  currentMembership: null,
  currentRole: null,
  memberships: [],
  loadingBusiness: true,
  switchBusiness: async () => {},
  hasPerm: () => false,
  formatCurrency: () => '0.00',
  refreshBusiness: async () => {},
});

interface TenantProviderProps {
  children: React.ReactNode;
  activeBusinessId: string | null;
  memberships: BusinessMember[];
  isPlatformAdmin?: boolean;
  onSwitchBusiness: (businessId: string) => Promise<void> | void;
}

export const TenantProvider: React.FC<TenantProviderProps> = ({
  children,
  activeBusinessId,
  memberships,
  isPlatformAdmin = false,
  onSwitchBusiness,
}) => {
  const [currentBusiness, setCurrentBusiness] = useState<Business | null>(null);
  const [loadingBusiness, setLoadingBusiness] = useState<boolean>(Boolean(activeBusinessId));

  // Derive exact membership matching activeBusinessId (never fall back to another org's membership!)
  const currentMembership = React.useMemo(() => {
    if (!memberships.length) return null;
    if (activeBusinessId) {
      return memberships.find((m) => m.businessId === activeBusinessId) || null;
    }
    return memberships[0] || null;
  }, [activeBusinessId, memberships]);

  // Super-Admins always possess Owner rights on any active organization
  const currentRole: BusinessRole | null = isPlatformAdmin ? 'owner' : (currentMembership?.role || null);

  // Listen to active business document changes in Firestore
  useEffect(() => {
    let cancelled = false;
    if (!activeBusinessId) {
      setCurrentBusiness(null);
      setLoadingBusiness(false);
      return;
    }

    // Optimistic 0ms hydration if cached snapshot exists for this businessId
    const cached = readCachedBusiness(activeBusinessId);
    if (cached) {
      setCurrentBusiness(cached);
      setLoadingBusiness(false);
    } else {
      setLoadingBusiness(true);
    }

    const busRef = doc(db, 'businesses', activeBusinessId);

    const unsubscribe = onSnapshot(
      busRef,
      (docSnap) => {
        if (cancelled) return;
        if (docSnap.exists()) {
          const data = docSnap.data();
          const normalizedStatus = normalizeBusinessStatus(data.status);
          const walletEntitlement = normalizeWalletEntitlement(data as Record<string, unknown>);
          const business: Business = {
            id: docSnap.id,
            name: data.name || 'CycleFlow Organization',
            slug: data.slug || docSnap.id,
            codePrefix: data.codePrefix || 'BK',
            logoUrl: data.logoUrl || '',
            description: data.description || '',
            portalEnabled: data.portalEnabled ?? false,
            cmsApproved: Boolean(data.cmsApproved || data.settings?.modules?.websiteCms),
            groupCheckoutEnabled: Boolean(data.groupCheckoutEnabled || data.settings?.modules?.groupCheckout),
            walletEnabled: Boolean(data.walletEnabled || data.settings?.modules?.digitalWallet),
            walletEntitlement,
            rejectedReason: data.rejectedReason || data.rejectionReason || undefined,
            suspensionReason: data.suspensionReason || undefined,
            deactivationReason: data.deactivationReason || undefined,
            phone: data.phone || '',
            email: data.email || '',
            location: data.location || 'Main Station',
            currency: data.currency || 'KES',
            timezone: data.timezone || 'Africa/Nairobi',
            status: normalizedStatus,
            subscriptionPlan: data.subscriptionPlan || 'starter',
            settings: {
              ...DEFAULT_SETTINGS,
              ...data.settings,
              pricing: { ...DEFAULT_SETTINGS.pricing, ...(data.settings?.pricing || {}) },
              rental: { ...DEFAULT_SETTINGS.rental, ...(data.settings?.rental || {}) },
              branding: { ...DEFAULT_SETTINGS.branding, ...(data.settings?.branding || {}) },
              notifications: { ...DEFAULT_SETTINGS.notifications, ...(data.settings?.notifications || {}) },
              modules: {
                ...(DEFAULT_SETTINGS.modules || {}),
                ...(data.settings?.modules || {}),
                websiteCms: Boolean(data.cmsApproved || data.settings?.modules?.websiteCms),
                groupCheckout: Boolean(data.groupCheckoutEnabled || data.settings?.modules?.groupCheckout),
              },
            },
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
          setCurrentBusiness(business);
          writeCachedBusiness(activeBusinessId, business);
        } else {
          // If the business doc doesn't exist yet, construct unapproved fallback
          const fallbackName = activeBusinessId
            .split('-')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');

          const fallbackBusiness: Business = {
            id: activeBusinessId,
            name: fallbackName || 'Organization',
            slug: activeBusinessId,
            codePrefix: (activeBusinessId.slice(0, 2) || 'BK').toUpperCase(),
            phone: '',
            email: '',
            location: 'Main Station',
            currency: 'KES',
            timezone: 'Africa/Nairobi',
            status: 'PENDING_APPROVAL',
            subscriptionPlan: 'starter',
            portalEnabled: false,
            cmsApproved: false,
            settings: DEFAULT_SETTINGS,
            createdAt: {} as any,
            updatedAt: {} as any,
          };
          setCurrentBusiness(fallbackBusiness);
        }
        if (!cancelled) {
          setLoadingBusiness(false);
        }
      },
      (error) => {
        if (cancelled) return;
        console.error('Error fetching business:', error);
        setLoadingBusiness(false);
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [activeBusinessId]);

  const refreshBusiness = useCallback(async () => {
    if (!activeBusinessId) return;
    try {
      const snap = await getDoc(doc(db, 'businesses', activeBusinessId));
      if (snap.exists()) {
        const data = snap.data();
        const updated: Business = {
          id: snap.id,
          name: data.name,
          slug: data.slug,
          codePrefix: data.codePrefix || 'BK',
          logoUrl: data.logoUrl || '',
          description: data.description || '',
          portalEnabled: data.portalEnabled ?? false,
          cmsApproved: Boolean(data.cmsApproved || data.settings?.modules?.websiteCms),
          groupCheckoutEnabled: Boolean(data.groupCheckoutEnabled || data.settings?.modules?.groupCheckout),
          walletEnabled: Boolean(data.walletEnabled || data.settings?.modules?.digitalWallet),
          walletEntitlement: normalizeWalletEntitlement(data as Record<string, unknown>),
          rejectedReason: data.rejectedReason || data.rejectionReason || undefined,
          suspensionReason: data.suspensionReason || undefined,
          deactivationReason: data.deactivationReason || undefined,
          phone: data.phone,
          email: data.email,
          location: data.location,
          currency: data.currency || 'KES',
          timezone: data.timezone || 'Africa/Nairobi',
          status: normalizeBusinessStatus(data.status),
          subscriptionPlan: data.subscriptionPlan || 'starter',
          settings: {
            ...DEFAULT_SETTINGS,
            ...data.settings,
            modules: {
              ...(DEFAULT_SETTINGS.modules || {}),
              ...(data.settings?.modules || {}),
              websiteCms: Boolean(data.cmsApproved || data.settings?.modules?.websiteCms),
              groupCheckout: Boolean(data.groupCheckoutEnabled || data.settings?.modules?.groupCheckout),
            },
          },
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
        setCurrentBusiness(updated);
        writeCachedBusiness(activeBusinessId, updated);
      }
    } catch (err) {
      console.error('Failed to refresh business:', err);
    }
  }, [activeBusinessId]);

  const switchBusiness = useCallback(
    async (businessId: string) => {
      await onSwitchBusiness(businessId);
    },
    [onSwitchBusiness]
  );

  const hasPerm = useCallback(
    (permission: Permission): boolean => {
      if (isPlatformAdmin) return true; // Super-Admin has all platform permissions
      if (currentMembership) {
        return checkMemberPermission(
          currentMembership,
          permission,
          currentBusiness?.settings?.rolePermissions
        );
      }
      return hasPermission(currentRole, permission, currentBusiness?.settings?.rolePermissions);
    },
    [currentMembership, currentRole, currentBusiness?.settings?.rolePermissions, isPlatformAdmin]
  );

  const formatCurrency = useCallback(
    (amount: number | null | undefined): string => {
      const val = amount || 0;
      const currency = currentBusiness?.currency || 'KES';
      return `${currency} ${val.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
    },
    [currentBusiness]
  );

  const contextValue = React.useMemo(
    () => ({
      currentBusiness,
      currentMembership,
      currentRole,
      memberships,
      loadingBusiness,
      switchBusiness,
      hasPerm,
      formatCurrency,
      refreshBusiness,
    }),
    [
      currentBusiness,
      currentMembership,
      currentRole,
      memberships,
      loadingBusiness,
      switchBusiness,
      hasPerm,
      formatCurrency,
      refreshBusiness,
    ]
  );

  return (
    <TenantContext.Provider value={contextValue}>
      {children}
    </TenantContext.Provider>
  );
};

export const useTenant = () => useContext(TenantContext);
export default TenantContext;
