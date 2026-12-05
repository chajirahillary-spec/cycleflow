import type {
  WalletOrgSettings,
  WalletPlatformConfig,
  WalletStatus,
} from './types';

function normalizeGateBizStatus(raw: unknown): 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'DEACTIVATED' {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'APPROVED' || s === 'ACTIVE') return 'APPROVED';
  if (s === 'SUSPENDED') return 'SUSPENDED';
  if (s === 'REJECTED') return 'REJECTED';
  if (s === 'DEACTIVATED') return 'DEACTIVATED';
  return 'PENDING_APPROVAL';
}

function resolveWalletEntitlementApproved(bizDoc: Record<string, unknown> | undefined | null): boolean {
  if (!bizDoc) return false;
  const normStatus = normalizeGateBizStatus(bizDoc.status);
  if (normStatus !== 'APPROVED') return false;
  const rawEnt = bizDoc.walletEntitlement as { status?: unknown } | undefined;
  const legacyEnabled = Boolean(
    bizDoc.walletEnabled ||
      (bizDoc.settings as { modules?: { digitalWallet?: unknown } } | undefined)?.modules?.digitalWallet
  );
  if (rawEnt && typeof rawEnt.status === 'string') {
    const entStatus = rawEnt.status.trim().toUpperCase();
    if (entStatus === 'SUSPENDED' || entStatus === 'REJECTED' || entStatus === 'DISABLED') return false;
    if (entStatus === 'APPROVED') return bizDoc.walletEnabled !== false;
  }
  return legacyEnabled;
}

const SUPPORTED_WALLET_CURRENCY = 'KES' as const;

export const DEFAULT_WALLET_PLATFORM_CONFIG: WalletPlatformConfig = {
  platformEnabled: true,
  defaultMinDepositMinor: 5_000,            // KES 50
  defaultMaxDepositMinor: 1_000_000,        // KES 10,000
  defaultDailyDepositLimitMinor: 2_000_000, // KES 20,000
  defaultMonthlyDepositLimitMinor: 10_000_000, // KES 100,000
  hardMaxDepositMinor: 5_000_000,           // KES 50,000
  hardMaxDailyLimitMinor: 10_000_000,       // KES 100,000
  hardMaxMonthlyLimitMinor: 50_000_000,     // KES 500,000
  currentTermsVersion: '2026.11-v1',
};

export function defaultOrgWalletSettings(
  businessId: string,
  platformConfig: WalletPlatformConfig = DEFAULT_WALLET_PLATFORM_CONFIG
): WalletOrgSettings {
  return {
    businessId,
    enabled: false,
    depositsEnabled: true,
    spendingEnabled: true,
    currency: SUPPORTED_WALLET_CURRENCY,
    minimumDepositMinor: platformConfig.defaultMinDepositMinor,
    maximumDepositMinor: platformConfig.defaultMaxDepositMinor,
    dailyDepositLimitMinor: platformConfig.defaultDailyDepositLimitMinor,
    monthlyDepositLimitMinor: platformConfig.defaultMonthlyDepositLimitMinor,
    singleApprovalLimitMinor: 50_000, // KES 500
    requireIndependentApprovalForAllAdjustments: true,
    requireCustomerPinForStaffCheckout: false,
    termsVersion: platformConfig.currentTermsVersion,
  };
}

export function normalizeOrgWalletSettings(
  businessId: string,
  raw: Record<string, unknown> | undefined | null,
  bizDoc: Record<string, unknown> | undefined | null,
  platformConfig: WalletPlatformConfig
): WalletOrgSettings {
  const base = defaultOrgWalletSettings(businessId, platformConfig);
  const d = raw || {};
  const orgWalletEntitlement = resolveWalletEntitlementApproved(bizDoc);

  const minDep = Math.max(
    platformConfig.defaultMinDepositMinor,
    Number(d.minimumDepositMinor) || base.minimumDepositMinor
  );
  const maxDep = Math.min(
    platformConfig.hardMaxDepositMinor,
    Math.max(minDep, Number(d.maximumDepositMinor) || base.maximumDepositMinor)
  );
  const dailyLim = Math.min(
    platformConfig.hardMaxDailyLimitMinor,
    Math.max(maxDep, Number(d.dailyDepositLimitMinor) || base.dailyDepositLimitMinor)
  );
  const monthlyLim = Math.min(
    platformConfig.hardMaxMonthlyLimitMinor,
    Math.max(dailyLim, Number(d.monthlyDepositLimitMinor) || base.monthlyDepositLimitMinor)
  );

  return {
    businessId,
    enabled: d.enabled !== undefined ? Boolean(d.enabled) && orgWalletEntitlement : orgWalletEntitlement,
    depositsEnabled: d.depositsEnabled !== false,
    spendingEnabled: d.spendingEnabled !== false,
    currency: SUPPORTED_WALLET_CURRENCY,
    minimumDepositMinor: minDep,
    maximumDepositMinor: maxDep,
    dailyDepositLimitMinor: dailyLim,
    monthlyDepositLimitMinor: monthlyLim,
    singleApprovalLimitMinor: Math.min(
      platformConfig.hardMaxDepositMinor,
      Math.max(0, Number(d.singleApprovalLimitMinor ?? base.singleApprovalLimitMinor) || 0)
    ),
    requireIndependentApprovalForAllAdjustments:
      d.requireIndependentApprovalForAllAdjustments !== undefined
        ? Boolean(d.requireIndependentApprovalForAllAdjustments)
        : base.requireIndependentApprovalForAllAdjustments,
    requireCustomerPinForStaffCheckout: Boolean(d.requireCustomerPinForStaffCheckout),
    termsVersion: String(d.termsVersion || platformConfig.currentTermsVersion),
    updatedAt: d.updatedAt,
    updatedBy: (d.updatedBy as string | null) ?? null,
  };
}

export type WalletGateReason =
  | 'OK'
  | 'PLATFORM_DISABLED'
  | 'ORG_PENDING_APPROVAL'
  | 'ORG_REJECTED'
  | 'ORG_SUSPENDED'
  | 'ORG_DEACTIVATED'
  | 'ORG_WALLET_DISABLED'
  | 'ORG_WALLET_SUSPENDED'
  | 'DEPOSITS_DISABLED'
  | 'SPENDING_DISABLED'
  | 'WALLET_SUSPENDED'
  | 'WALLET_DEPOSITS_SUSPENDED'
  | 'WALLET_SPENDING_SUSPENDED';

/**
 * Pure evaluator distinguishing platform, organization lifecycle, org wallet entitlement,
 * org wallet operational settings, and customer-level suspension controls.
 */
export function evaluateWalletGate(params: {
  operation: 'VIEW' | 'DEPOSIT' | 'SPEND';
  platformConfig: WalletPlatformConfig;
  businessStatus: string;
  walletEntitled: boolean;
  walletEntitlementStatus?: string;
  orgSettings: WalletOrgSettings;
  walletStatus?: WalletStatus | null;
}): { allowed: boolean; reason: WalletGateReason; message?: string } {
  const {
    operation,
    platformConfig,
    businessStatus,
    walletEntitled,
    walletEntitlementStatus,
    orgSettings,
    walletStatus,
  } = params;

  if (operation === 'VIEW') {
    return { allowed: true, reason: 'OK' };
  }

  if (!platformConfig.platformEnabled) {
    return {
      allowed: false,
      reason: 'PLATFORM_DISABLED',
      message: 'Digital Wallet transactions are currently paused platform-wide.',
    };
  }

  const normBiz = normalizeGateBizStatus(businessStatus);
  if (normBiz === 'PENDING_APPROVAL') {
    return {
      allowed: false,
      reason: 'ORG_PENDING_APPROVAL',
      message: 'This organization is pending Super-Admin approval.',
    };
  }
  if (normBiz === 'REJECTED') {
    return {
      allowed: false,
      reason: 'ORG_REJECTED',
      message: 'This organization registration was rejected.',
    };
  }
  if (normBiz === 'SUSPENDED') {
    return {
      allowed: false,
      reason: 'ORG_SUSPENDED',
      message: 'This organization is currently suspended.',
    };
  }
  if (normBiz === 'DEACTIVATED') {
    return {
      allowed: false,
      reason: 'ORG_DEACTIVATED',
      message: 'This organization has been deactivated.',
    };
  }

  if (walletEntitlementStatus === 'SUSPENDED') {
    return {
      allowed: false,
      reason: 'ORG_WALLET_SUSPENDED',
      message: 'Digital Wallet access for this organization has been suspended by Platform Admin.',
    };
  }

  if (!walletEntitled || !orgSettings.enabled) {
    return {
      allowed: false,
      reason: 'ORG_WALLET_DISABLED',
      message: 'Digital Wallet is not enabled for this organization.',
    };
  }

  if (operation === 'DEPOSIT') {
    if (!orgSettings.depositsEnabled) {
      return {
        allowed: false,
        reason: 'DEPOSITS_DISABLED',
        message: 'New wallet deposits are currently disabled for this organization.',
      };
    }
    if (walletStatus === 'SUSPENDED') {
      return {
        allowed: false,
        reason: 'WALLET_SUSPENDED',
        message: 'This customer wallet is currently suspended. Contact station support.',
      };
    }
    if (walletStatus === 'DEPOSITS_SUSPENDED') {
      return {
        allowed: false,
        reason: 'WALLET_DEPOSITS_SUSPENDED',
        message: 'Deposits are currently suspended for this wallet.',
      };
    }
    return { allowed: true, reason: 'OK' };
  }

  if (!orgSettings.spendingEnabled) {
    return {
      allowed: false,
      reason: 'SPENDING_DISABLED',
      message: 'Wallet spending is temporarily disabled by this organization.',
    };
  }
  if (walletStatus === 'SUSPENDED') {
    return {
      allowed: false,
      reason: 'WALLET_SUSPENDED',
      message: 'This customer wallet is currently suspended. Contact station support.',
    };
  }
  if (walletStatus === 'SPENDING_SUSPENDED') {
    return {
      allowed: false,
      reason: 'WALLET_SPENDING_SUSPENDED',
      message: 'Wallet spending is currently suspended for this wallet.',
    };
  }
  return { allowed: true, reason: 'OK' };
}
