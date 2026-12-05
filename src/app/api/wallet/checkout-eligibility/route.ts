import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { lookupCustomerByPhone } from '@/lib/customerResolver';
import { evaluateWalletGate, getOrgWalletConfigBundle } from '@/lib/wallet/config';
import { walletDocRef } from '@/lib/wallet/accounts';
import { minorToKes, parseKesToMinor } from '@/lib/wallet/money';
import { computeCanonicalBookingBalances } from '@/lib/payments/settleBooking';
import { getLoyaltyConfig } from '@/lib/loyaltyEngine';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { isSafeDocId } from '@/lib/customers/searchPure';
import type { WalletAccount } from '@/lib/wallet/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/wallet/checkout-eligibility?bookingId=...&previewFareKes=...
 * Read-only preflight check for staff checkout UI (single-method Wallet & Split Checkout).
 * Returns wallet availability/balance AND customer loyalty points + org conversion rate.
 */
export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 60, windowMs: 60_000, keyPrefix: 'staff-wallet-elig' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredAnyPermissions: ['PROCESS_WALLET_PAYMENT', 'RECORD_PAYMENT', 'RETURN_BOOKING'],
    orgAccessMode: 'READ',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const canSpendWallet = authContext!.isPlatformAdmin || hasAuthPermission(authContext!, 'PROCESS_WALLET_PAYMENT');
  const businessId = authContext!.businessId;
  const bookingId = (req.nextUrl.searchParams.get('bookingId') || '').trim();
  if (!isSafeDocId(bookingId)) {
    return NextResponse.json({ error: 'Valid bookingId parameter is required.' }, { status: 400 });
  }

  try {
    const [bundle, loyaltyCfg, bSnap] = await Promise.all([
      getOrgWalletConfigBundle(businessId),
      getLoyaltyConfig(businessId).catch(() => ({
        rules: [],
        rewards: [],
        conversion: { kesPerPoint: 0.5, minPointsToRedeem: 2 },
      })),
      adminDb.collection('bookings').doc(bookingId).get(),
    ]);

    if (!bSnap.exists) {
      return NextResponse.json({ error: 'Booking not found.' }, { status: 404 });
    }
    const booking = bSnap.data()!;
    if (booking.businessId !== businessId) {
      return NextResponse.json({ error: 'Booking does not belong to this organization.' }, { status: 403 });
    }

    if (booking.isGroupBooking || booking.groupCheckoutId) {
      return NextResponse.json({
        success: true,
        eligible: false,
        reason: 'GROUP_CHECKOUT_NOT_SUPPORTED',
        message: 'Digital Wallet is not supported for group checkouts.',
        featureActive: false,
      });
    }

    // Resolve canonical customer strictly within organization
    let customerId = typeof booking.customerId === 'string' && isSafeDocId(booking.customerId) ? booking.customerId : '';
    let customerName = String(booking.customerName || 'Customer');
    let customerLoyaltyPoints = 0;
    if (customerId) {
      const cSnap = await adminDb.collection('customers').doc(customerId).get();
      if (!cSnap.exists || cSnap.data()?.businessId !== businessId || cSnap.data()?.status === 'ARCHIVED') {
        customerId = '';
      } else {
        customerName = String(cSnap.data()!.name || customerName);
        customerLoyaltyPoints = Math.max(0, Number(cSnap.data()!.loyaltyPoints) || 0);
      }
    }
    if (!customerId && booking.customerPhone) {
      const lookup = await lookupCustomerByPhone(businessId, String(booking.customerPhone));
      if (lookup.primaryDoc?.exists) {
        customerId = lookup.primaryDoc.id;
        customerName = String(lookup.primaryDoc.data()?.name || customerName);
        customerLoyaltyPoints = Math.max(0, Number(lookup.primaryDoc.data()?.loyaltyPoints) || 0);
      }
    }

    if (!customerId) {
      return NextResponse.json({
        success: true,
        eligible: false,
        reason: 'CUSTOMER_NOT_FOUND',
        message: 'This booking is not linked to an active customer record with a wallet.',
        featureActive: bundle.walletEntitled && bundle.orgSettings.enabled,
      });
    }

    const wSnap = await walletDocRef(businessId, customerId).get();
    const wData = wSnap.exists ? (wSnap.data() as WalletAccount) : null;
    const walletStatus = wData?.status || 'ACTIVE';
    const availableBalanceMinor = Number(wData?.availableBalanceMinor) || 0;

    const gate = evaluateWalletGate({
      operation: 'SPEND',
      platformConfig: bundle.platformConfig,
      businessStatus: bundle.businessStatus,
      walletEntitled: bundle.walletEntitled,
      walletEntitlementStatus: bundle.walletEntitlement.status,
      orgSettings: bundle.orgSettings,
      walletStatus,
    });

    const bal = computeCanonicalBookingBalances(booking);
    const previewOverride = Number(req.nextUrl.searchParams.get('previewFareKes'));
    const fareDueKes =
      booking.bookingStatus === 'ACTIVE' && Number.isFinite(previewOverride) && previewOverride > 0
        ? previewOverride
        : bal.outstandingBalance;
    const fareDueMinor = fareDueKes > 0 ? parseKesToMinor(Number(fareDueKes.toFixed(2))) : 0;

    const existingContribs = Array.isArray(booking.paymentContributions) ? booking.paymentContributions : [];
    const hasConflictingPayment =
      booking.paymentStatus === 'PAID' ||
      bal.existingCashPaid > 0 ||
      bal.existingLoyaltyDiscount > 0 ||
      existingContribs.length > 0;

    const sufficientBalance = availableBalanceMinor >= fareDueMinor;
    const shortfallMinor = sufficientBalance ? 0 : fareDueMinor - availableBalanceMinor;

    const eligibleForPartialWallet =
      canSpendWallet &&
      gate.allowed &&
      wSnap.exists &&
      booking.paymentStatus !== 'PAID' &&
      availableBalanceMinor >= 100 &&
      fareDueMinor > 0;

    return NextResponse.json({
      success: true,
      featureActive: gate.allowed,
      canSpendWallet,
      gateReason: gate.reason || null,
      gateMessage: gate.message || null,
      eligible: canSpendWallet && gate.allowed && wSnap.exists && !hasConflictingPayment && fareDueMinor > 0 && sufficientBalance,
      eligibleForPartialWallet,
      supportsSplitCheckout: true,
      hasWallet: wSnap.exists,
      walletId: customerId,
      customerId,
      customerName,
      customerLoyaltyPoints,
      loyaltyConversionRateKesPerPoint: loyaltyCfg?.conversion?.kesPerPoint ?? 0.5,
      loyaltyMinPointsToRedeem: loyaltyCfg?.conversion?.minPointsToRedeem ?? 2,
      walletStatus,
      availableBalanceMinor,
      availableBalanceKes: minorToKes(availableBalanceMinor),
      fareDueMinor,
      fareDueKes: minorToKes(fareDueMinor),
      sufficientBalance,
      shortfallMinor,
      shortfallKes: minorToKes(shortfallMinor),
      hasConflictingPayment,
      requireCustomerPin: Boolean(bundle.orgSettings.requireCustomerPinForStaffCheckout),
      message: !canSpendWallet
        ? 'Your role cannot deduct Digital Wallet funds directly.'
        : !gate.allowed
        ? gate.message || 'Wallet spending is currently unavailable for this organization or customer.'
        : !wSnap.exists
        ? 'Customer has not activated/funded a Digital Wallet in this organization yet.'
        : booking.paymentStatus === 'PAID'
        ? 'This rental is already marked paid.'
        : hasConflictingPayment
        ? 'Partial payment recorded — split checkout can collect the remaining balance.'
        : !sufficientBalance
        ? `Wallet has KES ${minorToKes(availableBalanceMinor).toLocaleString()} (shortfall KES ${minorToKes(shortfallMinor).toLocaleString()}) — use Split Checkout to combine with Cash, M-Pesa, or Loyalty.`
        : 'Eligible for full Digital Wallet settlement.',
    });
  } catch (err) {
    console.error('[wallet/checkout-eligibility] failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Unable to verify wallet checkout eligibility.' }, { status: 500 });
  }
}
