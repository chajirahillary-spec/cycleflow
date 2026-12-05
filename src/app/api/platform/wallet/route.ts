import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import {
  getOrgWalletConfigBundle,
  getWalletPlatformConfig,
  updateWalletPlatformConfig,
} from '@/lib/wallet/config';
import {
  computeOrgWalletFinancialOverview,
  executeWalletRecoveryAction,
  formatWalletOverviewForUi,
  runOrgWalletReconciliation,
} from '@/lib/wallet/reconciliation';
import { minorToKes, parseKesToMinor } from '@/lib/wallet/money';
import {
  normalizeBusinessStatus,
  normalizeWalletEntitlement,
} from '@/lib/governancePure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'platform-wallet-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { errorResponse } = await verifyApiAuth(req, {
    allowPlatformAdminOnly: true,
    skipBusinessCheck: true,
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const [platformConfig, businessesSnap] = await Promise.all([
    getWalletPlatformConfig(),
    adminDb.collection('businesses').get(),
  ]);

  const orgSummaries = await Promise.all(
    businessesSnap.docs.map(async (bDoc) => {
      const b = bDoc.data();
      const [overview, bundle] = await Promise.all([
        computeOrgWalletFinancialOverview(bDoc.id),
        getOrgWalletConfigBundle(bDoc.id),
      ]);
      const normalizedStatus = normalizeBusinessStatus(b.status);
      const walletEntitlement = normalizeWalletEntitlement(b as Record<string, unknown>);
      return {
        businessId: bDoc.id,
        name: b.name || bDoc.id,
        slug: b.slug || bDoc.id,
        status: b.status || 'PENDING_APPROVAL',
        normalizedOrgStatus: normalizedStatus,
        mpesaEnabled: Boolean(b.mpesaEnabled || b.settings?.modules?.mpesaStkPush),
        walletEnabled: Boolean(b.walletEnabled || b.settings?.modules?.digitalWallet),
        walletEntitled: bundle.walletEntitled,
        walletEntitlement,
        orgSettings: {
          enabled: bundle.orgSettings.enabled,
          depositsEnabled: bundle.orgSettings.depositsEnabled,
          spendingEnabled: bundle.orgSettings.spendingEnabled,
        },
        overview: formatWalletOverviewForUi(overview),
      };
    })
  );

  const orgCounts = orgSummaries.reduce(
    (acc, org) => {
      if (org.walletEntitlement.status === 'APPROVED') acc.approvedForWallet++;
      if (org.walletEntitlement.status === 'PENDING_APPROVAL') acc.pendingRequests++;
      if (org.walletEntitlement.status === 'SUSPENDED') acc.walletSuspended++;
      if (org.walletEntitlement.status === 'DISABLED') acc.walletDisabled++;
      if (org.walletEntitled && org.orgSettings.enabled) acc.walletEnabled++;
      if (org.overview.counts.openExceptions > 0 || !org.overview.journalsBalanced) {
        acc.orgsWithReconciliationIssues++;
      }
      return acc;
    },
    {
      approvedForWallet: 0,
      walletEnabled: 0,
      walletDisabled: 0,
      walletSuspended: 0,
      pendingRequests: 0,
      orgsWithReconciliationIssues: 0,
    }
  );

  const platformTotals = orgSummaries.reduce(
    (acc, org) => {
      acc.totalMpesaCollectionsMinor += org.overview.totalMpesaCollectionsMinor;
      acc.totalPrepaidCreditIssuedMinor += org.overview.totalPrepaidCreditIssuedMinor;
      acc.totalRentalCreditConsumedMinor += org.overview.totalRentalCreditConsumedMinor;
      acc.outstandingPrepaidLiabilityMinor += org.overview.outstandingPrepaidLiabilityMinor;
      acc.openExceptions += org.overview.counts.openExceptions;
      acc.pendingDeposits += org.overview.counts.pendingDeposits;
      acc.failedDeposits += org.overview.counts.failedDeposits;
      acc.totalWallets += org.overview.counts.totalWallets;
      return acc;
    },
    {
      totalMpesaCollectionsMinor: 0,
      totalPrepaidCreditIssuedMinor: 0,
      totalRentalCreditConsumedMinor: 0,
      outstandingPrepaidLiabilityMinor: 0,
      openExceptions: 0,
      pendingDeposits: 0,
      failedDeposits: 0,
      totalWallets: 0,
    }
  );

  return NextResponse.json({
    success: true,
    platformConfig: {
      ...platformConfig,
      defaultMinDepositKes: minorToKes(platformConfig.defaultMinDepositMinor),
      defaultMaxDepositKes: minorToKes(platformConfig.defaultMaxDepositMinor),
      defaultDailyDepositLimitKes: minorToKes(platformConfig.defaultDailyDepositLimitMinor),
      defaultMonthlyDepositLimitKes: minorToKes(platformConfig.defaultMonthlyDepositLimitMinor),
      hardMaxDepositKes: minorToKes(platformConfig.hardMaxDepositMinor),
      hardMaxDailyLimitKes: minorToKes(platformConfig.hardMaxDailyLimitMinor),
      hardMaxMonthlyLimitKes: minorToKes(platformConfig.hardMaxMonthlyLimitMinor),
    },
    orgCounts,
    platformTotals: {
      ...platformTotals,
      totalMpesaCollectionsKes: minorToKes(platformTotals.totalMpesaCollectionsMinor),
      totalPrepaidCreditIssuedKes: minorToKes(platformTotals.totalPrepaidCreditIssuedMinor),
      totalRentalCreditConsumedKes: minorToKes(platformTotals.totalRentalCreditConsumedMinor),
      outstandingPrepaidLiabilityKes: minorToKes(platformTotals.outstandingPrepaidLiabilityMinor),
    },
    organizations: orgSummaries,
  });
}

export async function PATCH(req: NextRequest) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'platform-wallet-patch' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    allowPlatformAdminOnly: true,
    skipBusinessCheck: true,
  });
  if (errorResponse) return errorResponse;

  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

  try {
    const updates: Record<string, unknown> = {};
    if (typeof body.platformEnabled === 'boolean') updates.platformEnabled = body.platformEnabled;
    if (body.defaultMinDepositKes !== undefined) updates.defaultMinDepositMinor = parseKesToMinor(body.defaultMinDepositKes);
    if (body.defaultMaxDepositKes !== undefined) updates.defaultMaxDepositMinor = parseKesToMinor(body.defaultMaxDepositKes);
    if (body.defaultDailyDepositLimitKes !== undefined) updates.defaultDailyDepositLimitMinor = parseKesToMinor(body.defaultDailyDepositLimitKes);
    if (body.defaultMonthlyDepositLimitKes !== undefined) updates.defaultMonthlyDepositLimitMinor = parseKesToMinor(body.defaultMonthlyDepositLimitKes);
    if (body.hardMaxDepositKes !== undefined) updates.hardMaxDepositMinor = parseKesToMinor(body.hardMaxDepositKes);
    if (body.hardMaxDailyLimitKes !== undefined) updates.hardMaxDailyLimitMinor = parseKesToMinor(body.hardMaxDailyLimitKes);
    if (body.hardMaxMonthlyLimitKes !== undefined) updates.hardMaxMonthlyLimitMinor = parseKesToMinor(body.hardMaxMonthlyLimitKes);
    if (typeof body.currentTermsVersion === 'string') updates.currentTermsVersion = body.currentTermsVersion;

    const updated = await updateWalletPlatformConfig({
      updates,
      actorUid: authContext!.uid,
      actorEmail: authContext!.email,
    });
    return NextResponse.json({ success: true, platformConfig: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to update platform wallet config';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  const rl = rateLimit(req, { limit: 15, windowMs: 60_000, keyPrefix: 'platform-wallet-recovery' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    allowPlatformAdminOnly: true,
    skipBusinessCheck: true,
  });
  if (errorResponse) return errorResponse;

  const body = await req.json().catch(() => null);
  const businessId = String(body?.businessId || '').trim();
  const action = String(body?.action || '').trim();
  if (!businessId || !action) {
    return NextResponse.json({ error: 'businessId and action are required' }, { status: 400 });
  }

  try {
    if (action === 'reconcile-org') {
      const report = await runOrgWalletReconciliation({
        businessId,
        triggeredBy: authContext!.email || authContext!.uid,
        autoRetryPostings: true,
        recordRun: true,
      });
      return NextResponse.json({ success: true, report });
    }

    if (
      action === 'retry-posting' ||
      action === 'check-mpesa-deposit' ||
      action === 'rebuild-projection'
    ) {
      const res = await executeWalletRecoveryAction({
        businessId,
        action,
        depositId: body?.depositId,
        walletId: body?.walletId,
        actorUid: authContext!.uid,
        actorEmail: authContext!.email,
      });
      return NextResponse.json({ success: true, result: res });
    }

    return NextResponse.json({ error: 'Unknown recovery action' }, { status: 400 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Recovery action failed';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
