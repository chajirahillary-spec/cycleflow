import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { getOrgWalletConfigBundle, normalizeOrgWalletSettings } from '@/lib/wallet/config';
import { walletSettingsDocRef } from '@/lib/wallet/accounts';
import { computeOrgWalletFinancialOverview, formatWalletOverviewForUi } from '@/lib/wallet/reconciliation';
import { depositsCollectionRef } from '@/lib/wallet/deposits';
import { minorToKes, parseKesToMinor } from '@/lib/wallet/money';
import type { WalletDeposit } from '@/lib/wallet/types';
import { isSafeDocId } from '@/lib/customers/searchPure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 40, windowMs: 60_000, keyPrefix: 'org-wallet-overview' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'VIEW_WALLET_OVERVIEW',
    orgAccessMode: 'READ',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const businessId = authContext!.businessId;
  const [bundle, overview, recentDepositsSnap] = await Promise.all([
    getOrgWalletConfigBundle(businessId),
    computeOrgWalletFinancialOverview(businessId),
    depositsCollectionRef(businessId)
      .orderBy('createdAt', 'desc')
      .limit(25)
      .get()
      .catch(() => depositsCollectionRef(businessId).limit(25).get()),
  ]);

  // Resolve authoritative customer identities for all recent deposits in a single batched read
  const depositDocs = recentDepositsSnap.docs.map((d) => d.data() as WalletDeposit);
  const custIdsToFetch = Array.from(
    new Set(depositDocs.map((d) => String(d.customerId || d.walletId || '').trim()).filter(isSafeDocId))
  );
  const walletIdsToFetch = Array.from(
    new Set(depositDocs.map((d) => String(d.walletId || '').trim()).filter(isSafeDocId))
  );

  const [customerSnaps, walletSnaps] = await Promise.all([
    custIdsToFetch.length > 0
      ? adminDb.getAll(...custIdsToFetch.map((id) => adminDb!.collection('customers').doc(id)))
      : Promise.resolve([]),
    walletIdsToFetch.length > 0
      ? adminDb.getAll(
          ...walletIdsToFetch.map((id) =>
            adminDb!.collection('businesses').doc(businessId).collection('wallets').doc(id)
          )
        )
      : Promise.resolve([]),
  ]);

  const customerById = new Map<string, { name: string; regNo: string | null }>();
  for (const s of customerSnaps) {
    if (!s.exists || s.data()?.businessId !== businessId) continue;
    const cd = s.data()!;
    customerById.set(s.id, {
      name: String(cd.name || cd.customerName || '').trim(),
      regNo: String(cd.registrationNumber || cd.customerRegNumber || '').trim() || null,
    });
  }
  const walletNameById = new Map<string, string>();
  for (const s of walletSnaps) {
    if (!s.exists) continue;
    const wn = String(s.data()?.customerName || '').trim();
    if (wn) walletNameById.set(s.id, wn);
  }

  const recentDeposits = depositDocs.map((dep) => {
    const cid = String(dep.customerId || dep.walletId || '').trim();
    const cust = customerById.get(cid);
    const resolvedName =
      (cust?.name && cust.name !== 'Portal Customer' ? cust.name : '') ||
      String(dep.customerName || '').trim() ||
      walletNameById.get(String(dep.walletId || '').trim()) ||
      '';
    const customerResolutionStatus: 'RESOLVED' | 'UNRESOLVED' = resolvedName ? 'RESOLVED' : 'UNRESOLVED';

    return {
      depositId: dep.depositId,
      walletId: dep.walletId,
      customerId: cid || null,
      customerName: resolvedName || null,
      customerRegistrationNumber: cust?.regNo || dep.customerRegistrationNumber || null,
      customerResolutionStatus,
      customerPhone: dep.customerPhone,
      phoneNumber: dep.phoneNumber,
      amountKes: minorToKes(dep.amountMinor),
      paymentStatus: dep.paymentStatus,
      verificationStatus: dep.verificationStatus,
      postingStatus: dep.postingStatus,
      mpesaReceiptNumber: dep.mpesaReceiptNumber || null,
      checkoutRequestId: dep.checkoutRequestId || null,
      merchantAccountId: dep.merchantAccountId,
      createdAt: (dep.createdAt as { toDate?: () => Date } | undefined)?.toDate?.()?.toISOString?.() || null,
      postedAt: (dep.postedAt as { toDate?: () => Date } | undefined)?.toDate?.()?.toISOString?.() || null,
    };
  });

  return NextResponse.json({
    success: true,
    businessId,
    businessName: bundle.businessName,
    businessStatus: bundle.businessStatus,
    walletEntitled: bundle.walletEntitled,
    walletEntitlement: bundle.walletEntitlement,
    platformEnabled: bundle.platformConfig.platformEnabled,
    settings: {
      ...bundle.orgSettings,
      minimumDepositKes: minorToKes(bundle.orgSettings.minimumDepositMinor),
      maximumDepositKes: minorToKes(bundle.orgSettings.maximumDepositMinor),
      dailyDepositLimitKes: minorToKes(bundle.orgSettings.dailyDepositLimitMinor),
      monthlyDepositLimitKes: minorToKes(bundle.orgSettings.monthlyDepositLimitMinor),
      singleApprovalLimitKes: minorToKes(bundle.orgSettings.singleApprovalLimitMinor),
      platformHardMaxDepositKes: minorToKes(bundle.platformConfig.hardMaxDepositMinor),
      platformHardMaxDailyKes: minorToKes(bundle.platformConfig.hardMaxDailyLimitMinor),
      platformHardMaxMonthlyKes: minorToKes(bundle.platformConfig.hardMaxMonthlyLimitMinor),
    },
    overview: formatWalletOverviewForUi(overview),
    recentDeposits,
  });
}

export async function PATCH(req: NextRequest) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'org-wallet-settings' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'MANAGE_WALLET_SETTINGS',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { businessId, uid, email } = authContext!;
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

  const bundle = await getOrgWalletConfigBundle(businessId);
  if (!bundle.walletEntitled) {
    return NextResponse.json(
      { error: 'Digital Wallet has not been activated for this organization by Platform Admin.' },
      { status: 403 }
    );
  }

  try {
    const rawUpdate: Record<string, unknown> = { ...bundle.orgSettings };
    if (typeof body.enabled === 'boolean') rawUpdate.enabled = body.enabled;
    if (typeof body.depositsEnabled === 'boolean') rawUpdate.depositsEnabled = body.depositsEnabled;
    if (typeof body.spendingEnabled === 'boolean') rawUpdate.spendingEnabled = body.spendingEnabled;
    if (typeof body.requireIndependentApprovalForAllAdjustments === 'boolean') {
      rawUpdate.requireIndependentApprovalForAllAdjustments = body.requireIndependentApprovalForAllAdjustments;
    }
    if (typeof body.requireCustomerPinForStaffCheckout === 'boolean') {
      rawUpdate.requireCustomerPinForStaffCheckout = body.requireCustomerPinForStaffCheckout;
    }
    if (body.minimumDepositKes !== undefined) rawUpdate.minimumDepositMinor = parseKesToMinor(body.minimumDepositKes);
    if (body.maximumDepositKes !== undefined) rawUpdate.maximumDepositMinor = parseKesToMinor(body.maximumDepositKes);
    if (body.dailyDepositLimitKes !== undefined) rawUpdate.dailyDepositLimitMinor = parseKesToMinor(body.dailyDepositLimitKes);
    if (body.monthlyDepositLimitKes !== undefined) rawUpdate.monthlyDepositLimitMinor = parseKesToMinor(body.monthlyDepositLimitKes);
    if (body.singleApprovalLimitKes !== undefined) rawUpdate.singleApprovalLimitMinor = parseKesToMinor(body.singleApprovalLimitKes);

    const normalized = normalizeOrgWalletSettings(
      businessId,
      rawUpdate,
      { status: bundle.businessStatus, walletEnabled: bundle.walletEntitled, walletEntitlement: bundle.walletEntitlement },
      bundle.platformConfig
    );

    const settingsRef = walletSettingsDocRef(businessId);
    await adminDb.runTransaction(async (t) => {
      t.set(
        settingsRef,
        {
          ...normalized,
          updatedBy: email || uid,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      const auditRef = adminDb!.collection('auditLogs').doc();
      t.set(auditRef, {
        id: auditRef.id,
        businessId,
        action: 'WALLET_SETTINGS_UPDATED',
        performedByUid: uid,
        performedByEmail: email,
        entityId: businessId,
        details: { before: bundle.orgSettings, after: normalized },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({ success: true, settings: normalized });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Invalid wallet settings';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  const rl = rateLimit(req, { limit: 10, windowMs: 60_000, keyPrefix: 'org-wallet-request' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'MANAGE_WALLET_SETTINGS',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { businessId, uid, email } = authContext!;
  const body = await req.json().catch(() => ({}));
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';

  const bundle = await getOrgWalletConfigBundle(businessId);
  if (bundle.walletEntitlement.status === 'APPROVED') {
    return NextResponse.json({ error: 'Digital Wallet is already approved for this organization.' }, { status: 409 });
  }
  if (bundle.walletEntitlement.status === 'SUSPENDED') {
    return NextResponse.json({ error: 'Digital Wallet is currently suspended. Contact Platform Admin.' }, { status: 403 });
  }

  const nextEntitlement = {
    ...bundle.walletEntitlement,
    status: 'PENDING_APPROVAL',
    requestedAt: new Date().toISOString(),
    requestedByUid: uid,
    requestedByEmail: email,
    requestedNote: note || null,
    lastUpdatedAt: new Date().toISOString(),
    lastUpdatedByUid: uid,
    lastUpdatedByEmail: email,
  };

  await adminDb.collection('businesses').doc(businessId).update({
    walletEntitlement: nextEntitlement,
    updatedAt: FieldValue.serverTimestamp(),
  });

  await adminDb.collection('auditLogs').add({
    businessId,
    action: 'WALLET_ACCESS_REQUESTED',
    performedByUid: uid,
    performedByEmail: email,
    entityId: businessId,
    details: { note },
    timestamp: FieldValue.serverTimestamp(),
    createdAt: FieldValue.serverTimestamp(),
  });

  return NextResponse.json({ success: true, walletEntitlement: nextEntitlement });
}
