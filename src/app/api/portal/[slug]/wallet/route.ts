import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { resolvePortalBusiness } from '@/lib/mpesa/business';
import { resolveMpesaConfig } from '@/lib/mpesa/config';
import { evaluateWalletGate, getOrgWalletConfigBundle } from '@/lib/wallet/config';
import { resolveOrgWalletTermsDocument } from '@/lib/wallet/termsServer';
import { resolveAuthenticatedCustomerWallet, walletDocRef } from '@/lib/wallet/accounts';
import { ledgerCollectionRef } from '@/lib/wallet/ledger';
import { depositsCollectionRef, getWalletDepositUsageMinor } from '@/lib/wallet/deposits';
import { minorToKes } from '@/lib/wallet/money';
import type { WalletAccount, WalletDeposit, WalletLedgerEntry } from '@/lib/wallet/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ slug: string }> };

function tsToIso(ts: unknown): string {
  if (!ts) return new Date().toISOString();
  const maybe = ts as { toDate?: () => Date; seconds?: number };
  if (typeof maybe.toDate === 'function') return maybe.toDate().toISOString();
  if (typeof maybe.seconds === 'number') return new Date(maybe.seconds * 1000).toISOString();
  if (typeof ts === 'string') return ts;
  return new Date().toISOString();
}

/**
 * GET /api/portal/[slug]/wallet
 * Authenticated customer endpoint (strict Firebase Auth + verified org-scoped wallet ownership).
 * Returns wallet balance, status, limits, pending/failed deposits, and cursor-paginated ledger history.
 */
export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const rl = rateLimit(req, { limit: 45, windowMs: 60_000, keyPrefix: 'portal-wallet-get' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    const { slug } = await ctx.params;

    const business = await resolvePortalBusiness(slug);
    if (!business) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const callerAuth = await verifyApiAuth(req, { skipBusinessCheck: true });
    if (callerAuth.errorResponse) return callerAuth.errorResponse;
    const { uid, email } = callerAuth.authContext!;

    const bundle = await getOrgWalletConfigBundle(business.id);
    const ownerRes = await resolveAuthenticatedCustomerWallet({
      uid,
      email,
      businessId: business.id,
      createCustomerIfMissing: false,
    });

    const mpesaCfg = await resolveMpesaConfig(business.id, business.slug).catch(() => null);
    const activeTermsVersion =
      bundle.orgSettings.termsVersion || bundle.platformConfig.currentTermsVersion;
    const termsDocument = await resolveOrgWalletTermsDocument(business.id, activeTermsVersion);

    if (!ownerRes.ok) {
      return NextResponse.json({
        needsProfilePhone: ownerRes.code === 'PROFILE_PHONE_REQUIRED',
        profileError: ownerRes.error,
        organization: {
          id: business.id,
          name: bundle.businessName,
          slug: bundle.businessSlug,
          currency: 'KES',
        },
        termsDocument,
        availability: {
          platformEnabled: bundle.platformConfig.platformEnabled,
          orgWalletEnabled: bundle.walletEntitled && bundle.orgSettings.enabled,
          depositsEnabled: bundle.orgSettings.depositsEnabled,
          spendingEnabled: bundle.orgSettings.spendingEnabled,
          mpesaConfigured: Boolean(mpesaCfg),
          canDeposit: false,
          canSpend: false,
          depositGateMessage: ownerRes.error,
          spendGateMessage: ownerRes.error,
        },
        limits: {
          minimumDepositKes: minorToKes(bundle.orgSettings.minimumDepositMinor),
          maximumDepositKes: minorToKes(bundle.orgSettings.maximumDepositMinor),
          dailyDepositLimitKes: minorToKes(bundle.orgSettings.dailyDepositLimitMinor),
          monthlyDepositLimitKes: minorToKes(bundle.orgSettings.monthlyDepositLimitMinor),
          dailyUsedKes: 0,
          monthlyUsedKes: 0,
          termsVersion: bundle.orgSettings.termsVersion,
        },
        wallet: null,
        transactions: [],
        pendingDeposits: [],
        nextCursor: null,
        hasMore: false,
      });
    }

    const { owner } = ownerRes;
    const limitParam = Math.min(Math.max(1, parseInt(req.nextUrl.searchParams.get('limit') || '20', 10) || 20), 50);
    const cursorMsParam = req.nextUrl.searchParams.get('cursor');
    const filterType = req.nextUrl.searchParams.get('type') || 'ALL';

    const safeVer = (bundle.orgSettings.termsVersion || bundle.platformConfig.currentTermsVersion).replace(
      /[^A-Za-z0-9._-]/g,
      '_'
    );
    const [walletSnap, usage, ledgerSnap, depositsSnap, termsAccSnap] = await Promise.all([
      walletDocRef(business.id, owner.walletId).get(),
      getWalletDepositUsageMinor(business.id, owner.walletId),
      ledgerCollectionRef(business.id)
        .where('walletId', '==', owner.walletId)
        .orderBy('postedAt', 'desc')
        .limit(100)
        .get()
        .catch(async () => {
          return await ledgerCollectionRef(business.id).where('walletId', '==', owner.walletId).limit(100).get();
        }),
      depositsCollectionRef(business.id)
        .where('walletId', '==', owner.walletId)
        .orderBy('createdAt', 'desc')
        .limit(30)
        .get()
        .catch(async () => {
          return await depositsCollectionRef(business.id).where('walletId', '==', owner.walletId).limit(30).get();
        }),
      adminDb
        .collection('businesses')
        .doc(business.id)
        .collection('walletTermsAcceptances')
        .doc(`${owner.customerId}_${safeVer}`)
        .get(),
    ]);

    const walletData = walletSnap.exists ? (walletSnap.data() as WalletAccount) : null;
    const walletStatus = walletData?.status || 'ACTIVE';
    const availableBalanceMinor = Number(walletData?.availableBalanceMinor) || 0;
    const totalDepositedMinor = Number(walletData?.totalDepositedMinor) || 0;
    const totalSpentMinor = Number(walletData?.totalSpentMinor) || 0;

    const depositGate = evaluateWalletGate({
      operation: 'DEPOSIT',
      platformConfig: bundle.platformConfig,
      businessStatus: bundle.businessStatus,
      walletEntitled: bundle.walletEntitled,
      walletEntitlementStatus: bundle.walletEntitlement.status,
      orgSettings: bundle.orgSettings,
      walletStatus,
    });
    const spendGate = evaluateWalletGate({
      operation: 'SPEND',
      platformConfig: bundle.platformConfig,
      businessStatus: bundle.businessStatus,
      walletEntitled: bundle.walletEntitled,
      walletEntitlementStatus: bundle.walletEntitlement.status,
      orgSettings: bundle.orgSettings,
      walletStatus,
    });

    // Combine posted ledger entries + non-posted deposits (pending/failed/exception) for transparent history
    const postedItems = ledgerSnap.docs.map((doc) => {
      const e = doc.data() as WalletLedgerEntry;
      const ms = (e.postedAt as Timestamp | undefined)?.toMillis?.() ?? (e.createdAt as Timestamp | undefined)?.toMillis?.() ?? 0;
      return {
        id: doc.id,
        kind: 'LEDGER' as const,
        type: e.type,
        direction: e.direction,
        status: 'POSTED',
        amountKes: minorToKes(e.amountMinor),
        amountMinor: e.amountMinor,
        balanceBeforeKes: minorToKes(e.balanceBeforeMinor),
        balanceAfterKes: minorToKes(e.balanceAfterMinor),
        description: e.description,
        mpesaReceiptNumber: e.mpesaReceiptNumber || null,
        relatedBookingId: e.relatedBookingId || null,
        relatedBookingCode: e.relatedBookingCode || null,
        reference: e.postingReference,
        createdAt: tsToIso(e.postedAt || e.createdAt),
        sortMs: ms,
      };
    });

    const depositItems = depositsSnap.docs
      .map((doc) => {
        const d = doc.data() as WalletDeposit;
        if (d.postingStatus === 'POSTED') return null; // already represented in postedItems
        const ms = (d.createdAt as Timestamp | undefined)?.toMillis?.() ?? 0;
        const displayStatus =
          d.postingStatus === 'EXCEPTION' || d.postingStatus === 'POSTING_FAILED'
            ? d.postingStatus
            : d.paymentStatus;
        return {
          id: `dep_${doc.id}`,
          depositId: d.depositId,
          kind: 'DEPOSIT_ATTEMPT' as const,
          type: 'DEPOSIT_ATTEMPT',
          direction: 'CREDIT' as const,
          status: displayStatus,
          paymentStatus: d.paymentStatus,
          verificationStatus: d.verificationStatus,
          postingStatus: d.postingStatus,
          amountKes: minorToKes(d.amountMinor),
          amountMinor: d.amountMinor,
          balanceBeforeKes: null,
          balanceAfterKes: null,
          description:
            d.paymentStatus === 'PENDING' || d.paymentStatus === 'INITIATING'
              ? `Pending M-Pesa deposit (${d.phoneNumber})`
              : d.paymentStatus === 'SUCCEEDED'
              ? `M-Pesa payment received (${d.mpesaReceiptNumber || 'verifying'}) — posting credit`
              : d.customerMessage || `M-Pesa deposit ${d.paymentStatus.toLowerCase()}`,
          mpesaReceiptNumber: d.mpesaReceiptNumber || null,
          relatedBookingId: null,
          relatedBookingCode: null,
          reference: d.checkoutRequestId || d.depositId,
          createdAt: tsToIso(d.createdAt),
          sortMs: ms,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    let merged = [...postedItems, ...depositItems].sort((a, b) => b.sortMs - a.sortMs);
    if (filterType !== 'ALL') {
      merged = merged.filter((item) => item.type === filterType);
    }
    if (cursorMsParam) {
      const cursorMs = Number(cursorMsParam);
      if (Number.isFinite(cursorMs) && cursorMs > 0) {
        merged = merged.filter((item) => item.sortMs < cursorMs);
      }
    }

    const hasMore = merged.length > limitParam;
    const pageItems = merged.slice(0, limitParam);
    const nextCursor = hasMore && pageItems.length > 0 ? String(pageItems[pageItems.length - 1].sortMs) : null;

    const pendingDeposits = depositItems.filter(
      (d) =>
        d.paymentStatus === 'PENDING' ||
        d.paymentStatus === 'INITIATING' ||
        d.paymentStatus === 'SUCCEEDED'
    );

    const termsAccData = termsAccSnap.exists ? termsAccSnap.data() : null;

    return NextResponse.json({
      organization: {
        id: business.id,
        name: bundle.businessName,
        slug: bundle.businessSlug,
        currency: 'KES',
        supportPhone: (business.raw?.contactPhone as string) || (business.raw?.phone as string) || null,
        supportEmail: (business.raw?.contactEmail as string) || (business.raw?.email as string) || null,
      },
      termsAcceptance: {
        currentVersion: activeTermsVersion,
        accepted: Boolean(termsAccSnap.exists),
        acceptedVersion: termsAccData ? String(termsAccData.termsVersion || activeTermsVersion) : null,
        acceptedAt: termsAccData?.acceptedAt ? tsToIso(termsAccData.acceptedAt) : null,
      },
      termsDocument,
      availability: {
        platformEnabled: bundle.platformConfig.platformEnabled,
        orgWalletEnabled: bundle.walletEntitled && bundle.orgSettings.enabled,
        depositsEnabled: bundle.orgSettings.depositsEnabled,
        spendingEnabled: bundle.orgSettings.spendingEnabled,
        mpesaConfigured: Boolean(mpesaCfg),
        canDeposit: depositGate.allowed && Boolean(mpesaCfg),
        canSpend: spendGate.allowed,
        depositGateMessage: !mpesaCfg
          ? 'M-Pesa STK Push is not configured for this organization yet.'
          : depositGate.message || null,
        spendGateMessage: spendGate.message || null,
      },
      limits: {
        minimumDepositKes: minorToKes(bundle.orgSettings.minimumDepositMinor),
        maximumDepositKes: minorToKes(bundle.orgSettings.maximumDepositMinor),
        dailyDepositLimitKes: minorToKes(bundle.orgSettings.dailyDepositLimitMinor),
        monthlyDepositLimitKes: minorToKes(bundle.orgSettings.monthlyDepositLimitMinor),
        dailyUsedKes: minorToKes(usage.dailyUsedMinor),
        monthlyUsedKes: minorToKes(usage.monthlyUsedMinor),
        termsVersion: bundle.orgSettings.termsVersion,
      },
      wallet: {
        walletId: owner.walletId,
        customerId: owner.customerId,
        customerName: owner.displayName,
        customerPhone: owner.userPhone,
        currency: 'KES',
        status: walletStatus,
        suspensionReason: walletData?.suspensionReason || null,
        availableBalanceMinor,
        availableBalanceKes: minorToKes(availableBalanceMinor),
        totalDepositedMinor,
        totalDepositedKes: minorToKes(totalDepositedMinor),
        totalSpentMinor,
        totalSpentKes: minorToKes(totalSpentMinor),
        loyaltyPoints: Number(owner.customerData?.loyaltyPoints) || 0,
      },
      pendingDeposits,
      transactions: pageItems,
      nextCursor,
      hasMore,
    });
  } catch (err: unknown) {
    console.error('GET /api/portal/[slug]/wallet error:', err);
    return NextResponse.json({ error: 'Failed to retrieve wallet data' }, { status: 500 });
  }
}

export async function POST() {
  return NextResponse.json(
    {
      error:
        'Direct wallet balance crediting has been disabled. Use POST /api/portal/[slug]/wallet/deposits (M-Pesa STK Push) or the auditable adjustment workflow.',
    },
    { status: 410 }
  );
}
