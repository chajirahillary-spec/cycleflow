import { NextRequest, NextResponse } from 'next/server';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { ledgerCollectionRef } from '@/lib/wallet/ledger';
import { depositsCollectionRef, exceptionsCollectionRef } from '@/lib/wallet/deposits';
import { walletPaymentsCollectionRef } from '@/lib/wallet/payments';
import { adjustmentsCollectionRef } from '@/lib/wallet/adjustments';
import { minorToKes } from '@/lib/wallet/money';
import type {
  WalletAdjustment,
  WalletDeposit,
  WalletException,
  WalletLedgerEntry,
  WalletPayment,
} from '@/lib/wallet/types';
import { getDirectoryCustomer, hasEffectivePermission, listDirectoryCustomers } from '@/lib/customers/directory';
import { isSafeDocId } from '@/lib/customers/searchPure';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function iso(v: unknown): string | null {
  const t = v as { toDate?: () => Date } | null | undefined;
  try {
    return t?.toDate?.()?.toISOString?.() || null;
  } catch {
    return null;
  }
}

async function safeQuery<T>(primary: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  try {
    return await primary();
  } catch {
    return fallback();
  }
}

/**
 * GET /api/wallet/customers
 *  - List mode: canonical organization customer directory (same source as the Customers page),
 *    enriched with wallet state. Server-side cursor pagination + indexed multi-identifier search.
 *    Customers without a wallet document yet are included (wallets are created lazily).
 *  - Detail mode (?walletId=): drawer payload with identity, wallet summary and recent activity.
 *    Responses use explicit field allow-lists (no raw document spreading).
 */
export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'org-wallet-customers' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'VIEW_WALLET_OVERVIEW',
    orgAccessMode: 'READ',
  });
  if (errorResponse) return errorResponse;
  const ctx = authContext!;
  const businessId = ctx.businessId;
  const sp = req.nextUrl.searchParams;
  const walletId = sp.get('walletId')?.trim();
  const canViewTransactions = hasEffectivePermission(ctx, 'VIEW_WALLET_TRANSACTIONS');

  try {
    if (walletId) {
      if (!isSafeDocId(walletId)) {
        return NextResponse.json({ error: 'Invalid wallet reference.' }, { status: 400 });
      }
      const customer = await getDirectoryCustomer(businessId, walletId, ctx, true);
      if (!customer) {
        return NextResponse.json({ error: 'Customer not found in this organization.' }, { status: 404 });
      }

      if (!canViewTransactions) {
        return NextResponse.json({
          success: true,
          customer,
          wallet: customer.wallet,
          ledger: [],
          deposits: [],
          payments: [],
          adjustments: [],
          exceptions: [],
          permissions: { canViewTransactions: false },
        });
      }

      const [ledgerSnap, depSnap, paySnap, adjSnap, excSnap] = await Promise.all([
        safeQuery(
          () => ledgerCollectionRef(businessId).where('walletId', '==', walletId).orderBy('postedAt', 'desc').limit(25).get(),
          () => ledgerCollectionRef(businessId).where('walletId', '==', walletId).limit(25).get()
        ),
        safeQuery(
          () => depositsCollectionRef(businessId).where('walletId', '==', walletId).orderBy('createdAt', 'desc').limit(15).get(),
          () => depositsCollectionRef(businessId).where('walletId', '==', walletId).limit(15).get()
        ),
        safeQuery(
          () => walletPaymentsCollectionRef(businessId).where('walletId', '==', walletId).orderBy('createdAt', 'desc').limit(15).get(),
          () => walletPaymentsCollectionRef(businessId).where('walletId', '==', walletId).limit(15).get()
        ),
        safeQuery(
          () => adjustmentsCollectionRef(businessId).where('walletId', '==', walletId).orderBy('createdAt', 'desc').limit(10).get(),
          () => adjustmentsCollectionRef(businessId).where('walletId', '==', walletId).limit(10).get()
        ),
        exceptionsCollectionRef(businessId).where('relatedWalletId', '==', walletId).limit(10).get(),
      ]);

      const ledger = ledgerSnap.docs.map((d) => {
        const e = d.data() as WalletLedgerEntry;
        return {
          entryId: e.entryId || d.id,
          type: e.type,
          direction: e.direction,
          amountKes: minorToKes(e.amountMinor),
          balanceAfterKes: minorToKes(e.balanceAfterMinor),
          description: e.description || '',
          relatedBookingCode: e.relatedBookingCode || null,
          mpesaReceiptNumber: e.mpesaReceiptNumber || null,
          postedAt: iso(e.postedAt),
        };
      });
      const deposits = depSnap.docs.map((d) => {
        const dep = d.data() as WalletDeposit;
        return {
          depositId: dep.depositId || d.id,
          amountKes: minorToKes(dep.amountMinor),
          paymentStatus: dep.paymentStatus,
          postingStatus: dep.postingStatus,
          verificationStatus: dep.verificationStatus,
          mpesaReceiptNumber: dep.mpesaReceiptNumber || null,
          customerMessage: dep.customerMessage || null,
          createdAt: iso(dep.createdAt),
          postedAt: iso(dep.postedAt),
        };
      });
      const payments = paySnap.docs.map((d) => {
        const p = d.data() as WalletPayment;
        return {
          paymentId: p.paymentId || d.id,
          bookingCode: p.bookingCode || null,
          amountKes: minorToKes(p.amountMinor),
          status: p.status,
          receiptNumber: p.receiptNumber || null,
          initiatedBy: p.initiatedBy || null,
          postedAt: iso(p.postedAt || p.createdAt),
        };
      });
      const adjustments = adjSnap.docs.map((d) => {
        const a = d.data() as WalletAdjustment;
        return {
          adjustmentId: a.adjustmentId || d.id,
          direction: a.direction,
          amountKes: minorToKes(a.amountMinor),
          reason: a.reason,
          status: a.status,
          requestedByEmail: a.requestedByEmail || null,
          createdAt: iso(a.createdAt),
        };
      });
      const exceptions = excSnap.docs
        .map((d) => {
          const x = d.data() as WalletException;
          return {
            exceptionId: x.exceptionId || d.id,
            category: x.category,
            severity: x.severity,
            status: x.status,
            summary: x.summary,
            detectedAt: iso(x.detectedAt || x.createdAt),
          };
        })
        .filter((x) => x.status !== 'RESOLVED');

      return NextResponse.json({
        success: true,
        customer,
        wallet: customer.wallet,
        ledger,
        deposits,
        payments,
        adjustments,
        exceptions,
        latest: {
          transactionAt: ledger[0]?.postedAt || null,
          depositStatus: deposits[0] ? `${deposits[0].paymentStatus}/${deposits[0].postingStatus}` : null,
        },
        permissions: { canViewTransactions: true },
      });
    }

    const page = await listDirectoryCustomers({
      businessId,
      ctx,
      query: sp.get('q'),
      cursor: sp.get('cursor'),
      pageSize: Number(sp.get('pageSize') || 25),
      includeWallet: true,
    });

    // Backward-compatible flat rows for existing consumers.
    const wallets = page.customers.map((c) => ({
      walletId: c.customerId,
      customerId: c.customerId,
      customerName: c.name,
      customerPhone: c.phone,
      registrationNumber: c.registrationNumber,
      customerStatus: c.status,
      status: c.wallet?.status || 'ACTIVE',
      hasWalletActivity: Boolean(c.wallet?.exists),
      availableBalanceMinor: c.wallet?.availableBalanceMinor || 0,
      availableBalanceKes: c.wallet?.availableBalanceKes || 0,
      totalDepositedKes: c.wallet?.totalDepositedKes || 0,
      totalSpentKes: c.wallet?.totalSpentKes || 0,
      updatedAt: c.wallet?.updatedAt || null,
    }));

    return NextResponse.json({
      success: true,
      wallets,
      nextCursor: page.nextCursor,
      pageSize: page.pageSize,
      isSearch: page.isSearch,
      truncated: page.truncated,
      queryKind: page.queryKind,
    });
  } catch (err) {
    console.error('[wallet/customers] failed', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'Wallet customers could not be loaded. No wallet data was changed. Please try again.' },
      { status: 500 }
    );
  }
}
