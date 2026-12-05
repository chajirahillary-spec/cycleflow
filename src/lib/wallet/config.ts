import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import type {
  WalletOrgSettings,
  WalletPlatformConfig,
} from './types';
import {
  DEFAULT_WALLET_PLATFORM_CONFIG,
  defaultOrgWalletSettings,
  normalizeOrgWalletSettings,
  evaluateWalletGate,
  type WalletGateReason,
} from './gatePure';
import {
  normalizeBusinessStatus,
  normalizeWalletEntitlement,
  type WalletEntitlementRecord,
} from '@/lib/governancePure';

export {
  DEFAULT_WALLET_PLATFORM_CONFIG,
  defaultOrgWalletSettings,
  normalizeOrgWalletSettings,
  evaluateWalletGate,
  type WalletGateReason,
};

export const WALLET_PLATFORM_CONFIG_COLLECTION = 'systemSettings';
export const WALLET_PLATFORM_CONFIG_DOC = 'walletPlatformConfig';

export async function getWalletPlatformConfig(): Promise<WalletPlatformConfig> {
  if (!adminDb) return { ...DEFAULT_WALLET_PLATFORM_CONFIG };
  const snap = await adminDb
    .collection(WALLET_PLATFORM_CONFIG_COLLECTION)
    .doc(WALLET_PLATFORM_CONFIG_DOC)
    .get();
  if (!snap.exists) return { ...DEFAULT_WALLET_PLATFORM_CONFIG };
  const d = snap.data() || {};
  return {
    platformEnabled: d.platformEnabled !== false,
    defaultMinDepositMinor: Number(d.defaultMinDepositMinor) || DEFAULT_WALLET_PLATFORM_CONFIG.defaultMinDepositMinor,
    defaultMaxDepositMinor: Number(d.defaultMaxDepositMinor) || DEFAULT_WALLET_PLATFORM_CONFIG.defaultMaxDepositMinor,
    defaultDailyDepositLimitMinor:
      Number(d.defaultDailyDepositLimitMinor) || DEFAULT_WALLET_PLATFORM_CONFIG.defaultDailyDepositLimitMinor,
    defaultMonthlyDepositLimitMinor:
      Number(d.defaultMonthlyDepositLimitMinor) || DEFAULT_WALLET_PLATFORM_CONFIG.defaultMonthlyDepositLimitMinor,
    hardMaxDepositMinor: Number(d.hardMaxDepositMinor) || DEFAULT_WALLET_PLATFORM_CONFIG.hardMaxDepositMinor,
    hardMaxDailyLimitMinor: Number(d.hardMaxDailyLimitMinor) || DEFAULT_WALLET_PLATFORM_CONFIG.hardMaxDailyLimitMinor,
    hardMaxMonthlyLimitMinor:
      Number(d.hardMaxMonthlyLimitMinor) || DEFAULT_WALLET_PLATFORM_CONFIG.hardMaxMonthlyLimitMinor,
    currentTermsVersion: String(d.currentTermsVersion || DEFAULT_WALLET_PLATFORM_CONFIG.currentTermsVersion),
    updatedAt: d.updatedAt,
    updatedBy: d.updatedBy ?? null,
  };
}

export async function getOrgWalletConfigBundle(businessId: string): Promise<{
  platformConfig: WalletPlatformConfig;
  orgSettings: WalletOrgSettings;
  businessExists: boolean;
  businessStatus: string;
  walletEntitled: boolean;
  walletEntitlement: WalletEntitlementRecord;
  businessName: string;
  businessSlug: string;
  codePrefix: string;
}> {
  if (!adminDb) throw new Error('Database not initialized');
  const [platSnap, bizSnap, cfgSnap] = await Promise.all([
    adminDb.collection(WALLET_PLATFORM_CONFIG_COLLECTION).doc(WALLET_PLATFORM_CONFIG_DOC).get(),
    adminDb.collection('businesses').doc(businessId).get(),
    adminDb.collection('businesses').doc(businessId).collection('walletSettings').doc('configuration').get(),
  ]);

  const platformConfig: WalletPlatformConfig = platSnap.exists
    ? {
        ...DEFAULT_WALLET_PLATFORM_CONFIG,
        ...(platSnap.data() as Partial<WalletPlatformConfig>),
      }
    : { ...DEFAULT_WALLET_PLATFORM_CONFIG };

  const bizData = bizSnap.exists ? (bizSnap.data() as Record<string, unknown>) : null;
  const normalizedStatus = normalizeBusinessStatus(bizData?.status);
  const walletEntitlement = normalizeWalletEntitlement(bizData);
  const walletEntitled =
    bizSnap.exists &&
    normalizedStatus === 'APPROVED' &&
    walletEntitlement.status === 'APPROVED';
  const orgSettings = normalizeOrgWalletSettings(
    businessId,
    cfgSnap.exists ? cfgSnap.data() : null,
    bizData,
    platformConfig
  );

  return {
    platformConfig,
    orgSettings,
    businessExists: bizSnap.exists,
    businessStatus: normalizedStatus,
    walletEntitled,
    walletEntitlement,
    businessName: String(bizData?.name || businessId),
    businessSlug: String(bizData?.slug || businessId),
    codePrefix: String(bizData?.codePrefix || (businessId === 'swift-pedals' ? 'SP' : 'CF')),
  };
}

export async function updateWalletPlatformConfig(params: {
  updates: Partial<WalletPlatformConfig>;
  actorUid: string;
  actorEmail: string;
}): Promise<WalletPlatformConfig> {
  if (!adminDb) throw new Error('Database not initialized');
  const current = await getWalletPlatformConfig();
  const next: WalletPlatformConfig = {
    ...current,
    ...(typeof params.updates.platformEnabled === 'boolean'
      ? { platformEnabled: params.updates.platformEnabled }
      : {}),
    ...(params.updates.defaultMinDepositMinor !== undefined
      ? { defaultMinDepositMinor: Math.max(100, Math.floor(Number(params.updates.defaultMinDepositMinor))) }
      : {}),
    ...(params.updates.defaultMaxDepositMinor !== undefined
      ? { defaultMaxDepositMinor: Math.max(100, Math.floor(Number(params.updates.defaultMaxDepositMinor))) }
      : {}),
    ...(params.updates.defaultDailyDepositLimitMinor !== undefined
      ? { defaultDailyDepositLimitMinor: Math.max(100, Math.floor(Number(params.updates.defaultDailyDepositLimitMinor))) }
      : {}),
    ...(params.updates.defaultMonthlyDepositLimitMinor !== undefined
      ? { defaultMonthlyDepositLimitMinor: Math.max(100, Math.floor(Number(params.updates.defaultMonthlyDepositLimitMinor))) }
      : {}),
    ...(params.updates.hardMaxDepositMinor !== undefined
      ? { hardMaxDepositMinor: Math.max(100, Math.floor(Number(params.updates.hardMaxDepositMinor))) }
      : {}),
    ...(params.updates.hardMaxDailyLimitMinor !== undefined
      ? { hardMaxDailyLimitMinor: Math.max(100, Math.floor(Number(params.updates.hardMaxDailyLimitMinor))) }
      : {}),
    ...(params.updates.hardMaxMonthlyLimitMinor !== undefined
      ? { hardMaxMonthlyLimitMinor: Math.max(100, Math.floor(Number(params.updates.hardMaxMonthlyLimitMinor))) }
      : {}),
    ...(params.updates.currentTermsVersion
      ? { currentTermsVersion: String(params.updates.currentTermsVersion).trim().slice(0, 40) }
      : {}),
    updatedBy: params.actorEmail || params.actorUid,
  };

  await adminDb.runTransaction(async (t) => {
    t.set(
      adminDb!.collection(WALLET_PLATFORM_CONFIG_COLLECTION).doc(WALLET_PLATFORM_CONFIG_DOC),
      {
        ...next,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    const auditRef = adminDb!.collection('auditLogs').doc();
    t.set(auditRef, {
      id: auditRef.id,
      businessId: 'platform',
      action: 'WALLET_SETTINGS_UPDATED',
      performedByUid: params.actorUid,
      performedByEmail: params.actorEmail,
      entityId: WALLET_PLATFORM_CONFIG_DOC,
      details: { scope: 'platform', before: current, after: next },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  return next;
}
