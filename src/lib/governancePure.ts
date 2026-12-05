/**
 * Pure Cycleflow Organization Governance, Wallet Entitlement & Role Template Rules.
 * Zero framework or database imports so it can be shared cleanly across Next.js server
 * routes, React client components, and native Node.js unit tests.
 */

export type BusinessLifecycleStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'DEACTIVATED';

export type WalletEntitlementStatus =
  | 'NOT_REQUESTED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUSPENDED'
  | 'DISABLED';

export interface WalletEntitlementRecord {
  status: WalletEntitlementStatus;
  requestedAt?: string | null;
  requestedByUid?: string | null;
  requestedByEmail?: string | null;
  requestedNote?: string | null;
  approvedAt?: string | null;
  approvedByUid?: string | null;
  approvedByEmail?: string | null;
  rejectedAt?: string | null;
  rejectedByUid?: string | null;
  rejectedReason?: string | null;
  enabledAt?: string | null;
  disabledAt?: string | null;
  suspendedAt?: string | null;
  suspensionReason?: string | null;
  lastUpdatedAt?: string | null;
  lastUpdatedByUid?: string | null;
  lastUpdatedByEmail?: string | null;
}

export function normalizeBusinessStatus(raw: unknown): BusinessLifecycleStatus {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'APPROVED' || s === 'ACTIVE') return 'APPROVED';
  if (s === 'SUSPENDED') return 'SUSPENDED';
  if (s === 'REJECTED') return 'REJECTED';
  if (s === 'DEACTIVATED') return 'DEACTIVATED';
  if (s === 'PENDING_APPROVAL' || s === 'PENDING' || s === 'TRIAL') {
    return 'PENDING_APPROVAL';
  }
  return 'PENDING_APPROVAL';
}

export function isBusinessApproved(raw: unknown): boolean {
  return normalizeBusinessStatus(raw) === 'APPROVED';
}

function toIsoMaybe(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val;
  const maybeTs = val as { toDate?: () => Date };
  if (typeof maybeTs.toDate === 'function') {
    return maybeTs.toDate().toISOString();
  }
  return null;
}

export function normalizeWalletEntitlement(
  bizDoc: Record<string, unknown> | null | undefined
): WalletEntitlementRecord {
  if (!bizDoc) {
    return { status: 'NOT_REQUESTED' };
  }

  const rawEnt = bizDoc.walletEntitlement as Record<string, unknown> | undefined;
  const legacyEnabled = Boolean(
    bizDoc.walletEnabled ||
      (bizDoc.settings as { modules?: { digitalWallet?: unknown } } | undefined)?.modules?.digitalWallet
  );

  let status: WalletEntitlementStatus = legacyEnabled ? 'APPROVED' : 'NOT_REQUESTED';
  if (rawEnt && typeof rawEnt.status === 'string') {
    const candidate = rawEnt.status.trim().toUpperCase();
    if (
      candidate === 'NOT_REQUESTED' ||
      candidate === 'PENDING_APPROVAL' ||
      candidate === 'APPROVED' ||
      candidate === 'REJECTED' ||
      candidate === 'SUSPENDED' ||
      candidate === 'DISABLED'
    ) {
      status = candidate;
    }
  }

  // Compatibility: if Super-Admin previously enabled walletEnabled directly via toggle without updating subdoc
  if (legacyEnabled && (status === 'NOT_REQUESTED' || status === 'PENDING_APPROVAL')) {
    status = 'APPROVED';
  }
  // If walletEnabled was explicitly turned off on an APPROVED entitlement without setting SUSPENDED/REJECTED
  if (bizDoc.walletEnabled === false && status === 'APPROVED') {
    status = 'DISABLED';
  }

  return {
    status,
    requestedAt: toIsoMaybe(rawEnt?.requestedAt),
    requestedByUid: typeof rawEnt?.requestedByUid === 'string' ? rawEnt.requestedByUid : null,
    requestedByEmail: typeof rawEnt?.requestedByEmail === 'string' ? rawEnt.requestedByEmail : null,
    requestedNote: typeof rawEnt?.requestedNote === 'string' ? rawEnt.requestedNote : null,
    approvedAt: toIsoMaybe(rawEnt?.approvedAt),
    approvedByUid: typeof rawEnt?.approvedByUid === 'string' ? rawEnt.approvedByUid : null,
    approvedByEmail: typeof rawEnt?.approvedByEmail === 'string' ? rawEnt.approvedByEmail : null,
    rejectedAt: toIsoMaybe(rawEnt?.rejectedAt),
    rejectedByUid: typeof rawEnt?.rejectedByUid === 'string' ? rawEnt.rejectedByUid : null,
    rejectedReason: typeof rawEnt?.rejectedReason === 'string' ? rawEnt.rejectedReason : null,
    enabledAt: toIsoMaybe(rawEnt?.enabledAt),
    disabledAt: toIsoMaybe(rawEnt?.disabledAt),
    suspendedAt: toIsoMaybe(rawEnt?.suspendedAt),
    suspensionReason: typeof rawEnt?.suspensionReason === 'string' ? rawEnt.suspensionReason : null,
    lastUpdatedAt: toIsoMaybe(rawEnt?.lastUpdatedAt) || toIsoMaybe(bizDoc.updatedAt),
    lastUpdatedByUid: typeof rawEnt?.lastUpdatedByUid === 'string' ? rawEnt.lastUpdatedByUid : null,
    lastUpdatedByEmail: typeof rawEnt?.lastUpdatedByEmail === 'string' ? rawEnt.lastUpdatedByEmail : null,
  };
}

export type OrgAccessMode =
  | 'PLATFORM'
  | 'ONBOARDING_PROFILE'
  | 'READ'
  | 'OPERATION'
  | 'SETTLE_EXISTING_RENTAL'
  | 'PORTAL_PUBLIC'
  | 'PORTAL_OPERATION';

export type OrgAccessDenialCode =
  | 'ORG_NOT_FOUND'
  | 'ORG_PENDING_APPROVAL'
  | 'ORG_REJECTED'
  | 'ORG_SUSPENDED'
  | 'ORG_DEACTIVATED'
  | 'PORTAL_DISABLED';

export type OrgAccessEvaluation =
  | { allowed: true; normalizedStatus: BusinessLifecycleStatus }
  | {
      allowed: false;
      normalizedStatus: BusinessLifecycleStatus;
      code: OrgAccessDenialCode;
      httpStatus: number;
      message: string;
    };

/**
 * Evaluates whether an organization's lifecycle status permits a requested mode of access.
 *
 * Matrix:
 * - APPROVED: permits all modes (subject to feature entitlements & RBAC)
 * - PENDING_APPROVAL: permits ONBOARDING_PROFILE & READ only; blocks all live ops & customer portal
 * - REJECTED: permits READ only (owner sees rejection decision & reason); blocks all mutations & portal
 * - SUSPENDED: permits READ & SETTLE_EXISTING_RENTAL (finishing pre-existing ACTIVE rides without stranding);
 *              blocks all new dispatches, bookings, POS, portal, M-Pesa STK pushes, & wallet deposits/spend
 * - DEACTIVATED: terminal archive; blocks all portal & operator mutations; preserves historical financial data
 */
export function evaluateOrgOperationAccess(params: {
  businessExists: boolean;
  rawStatus: unknown;
  accessMode: OrgAccessMode;
  isPlatformAdmin?: boolean;
  portalEnabled?: boolean;
}): OrgAccessEvaluation {
  if (!params.businessExists) {
    return {
      allowed: false,
      normalizedStatus: 'DEACTIVATED',
      code: 'ORG_NOT_FOUND',
      httpStatus: 404,
      message: 'Organization not found.',
    };
  }

  const normalizedStatus = normalizeBusinessStatus(params.rawStatus);

  if (params.isPlatformAdmin || params.accessMode === 'PLATFORM') {
    return { allowed: true, normalizedStatus };
  }

  if (normalizedStatus === 'APPROVED') {
    if (
      (params.accessMode === 'PORTAL_PUBLIC' || params.accessMode === 'PORTAL_OPERATION') &&
      params.portalEnabled === false
    ) {
      return {
        allowed: false,
        normalizedStatus,
        code: 'PORTAL_DISABLED',
        httpStatus: 403,
        message: 'Online customer portal is not enabled for this organization.',
      };
    }
    return { allowed: true, normalizedStatus };
  }

  if (normalizedStatus === 'PENDING_APPROVAL') {
    if (params.accessMode === 'ONBOARDING_PROFILE' || params.accessMode === 'READ') {
      return { allowed: true, normalizedStatus };
    }
    return {
      allowed: false,
      normalizedStatus,
      code: 'ORG_PENDING_APPROVAL',
      httpStatus: 403,
      message:
        'This organization is pending Cycleflow Super-Admin approval. Operational features and portals remain locked until approved.',
    };
  }

  if (normalizedStatus === 'REJECTED') {
    if (params.accessMode === 'READ') {
      return { allowed: true, normalizedStatus };
    }
    return {
      allowed: false,
      normalizedStatus,
      code: 'ORG_REJECTED',
      httpStatus: 403,
      message: 'This organization registration was rejected and cannot perform operational actions.',
    };
  }

  if (normalizedStatus === 'SUSPENDED') {
    if (params.accessMode === 'READ' || params.accessMode === 'SETTLE_EXISTING_RENTAL') {
      return { allowed: true, normalizedStatus };
    }
    return {
      allowed: false,
      normalizedStatus,
      code: 'ORG_SUSPENDED',
      httpStatus: 403,
      message:
        'This organization is currently suspended. New rentals, payments, deposits, and customer portal actions are paused while historical records are preserved.',
    };
  }

  // DEACTIVATED
  return {
    allowed: false,
    normalizedStatus,
    code: 'ORG_DEACTIVATED',
    httpStatus: 403,
    message: 'This organization has been deactivated. All operational access is closed while historical records remain archived.',
  };
}
