import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import {
  getBookingGrossFare,
  getBookingLoyaltyDiscount,
  getBookingOutstandingBalance,
  getBookingPaidCashAmount,
  getPaymentNetCashCollected,
  isPosSaleDoubleCountedWithBookingDrinks,
} from '@/lib/metrics/definitions';

/**
 * GET /api/reports/summary
 * Canonical financial & operational report derived directly from verified Firestore records:
 * - Gross Booking Value vs Loyalty Discounts vs Net Collectible
 * - Verified Cash / M-Pesa / Card Collections (from `payments` ledger)
 * - Unpaid Receivables (from `PAYMENT_PENDING` / partial bookings)
 * - Refunds & Receipt coverage
 * - POS Retail Revenue (excluding internal maintenance and booking-linked double counts)
 */
export async function GET(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'reports-summary' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_REPORTS',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { businessId, isPlatformAdmin } = authContext!;
    const queryBizId = req.nextUrl.searchParams.get('businessId');
    const targetBusinessId = isPlatformAdmin && queryBizId ? queryBizId : businessId;

    const [bookingsSnap, paymentsSnap, posSnap, receiptsSnap, customersSnap] = await Promise.all([
      adminDb.collection('bookings').where('businessId', '==', targetBusinessId).get(),
      adminDb.collection('payments').where('businessId', '==', targetBusinessId).get(),
      adminDb.collection('businesses').doc(targetBusinessId).collection('pos_sales').get(),
      adminDb.collection('receipts').where('businessId', '==', targetBusinessId).get(),
      adminDb
        .collection('customers')
        .where('businessId', '==', targetBusinessId)
        .select('loyaltyPoints', 'lifetimePoints', 'status', 'totalSpent', 'totalRentals')
        .get(),
    ]);

    let grossBookingValue = 0;
    let totalLoyaltyDiscounts = 0;
    let paidBookingCash = 0;
    let unpaidReceivables = 0;
    let completedBookingsCount = 0;
    let paidBookingsCount = 0;
    let unpaidCompletedCount = 0;
    let cancelledBookingsCount = 0;
    let activeBookingsCount = 0;

    for (const doc of bookingsSnap.docs) {
      const b = doc.data();
      const status = String(b.bookingStatus || '').toUpperCase();
      if (status === 'ACTIVE') activeBookingsCount++;
      if (status === 'CANCELLED') cancelledBookingsCount++;
      if (status === 'COMPLETED' || status === 'PAYMENT_PENDING') completedBookingsCount++;

      if (status !== 'EXPIRED' && !(status === 'CANCELLED' && b.cancellationType !== 'partial_swap')) {
        grossBookingValue += getBookingGrossFare(b);
        totalLoyaltyDiscounts += getBookingLoyaltyDiscount(b);
        paidBookingCash += getBookingPaidCashAmount(b);
        const owed = getBookingOutstandingBalance(b);
        unpaidReceivables += owed;
        if (b.paymentStatus === 'PAID') paidBookingsCount++;
        else if (owed > 0 && (status === 'COMPLETED' || status === 'PAYMENT_PENDING')) unpaidCompletedCount++;
      }
    }

    let verifiedCashCollected = 0;
    let verifiedMpesaCollected = 0;
    let verifiedCardOtherCollected = 0;
    let totalRefunded = 0;
    let paymentsCount = 0;

    for (const doc of paymentsSnap.docs) {
      const p = doc.data();
      const net = getPaymentNetCashCollected(p);
      totalRefunded += Number(p.refundedAmount) || 0;
      if (net <= 0) continue;
      paymentsCount++;
      const method = String(p.method || 'cash').toLowerCase();
      if (method === 'mpesa') verifiedMpesaCollected += net;
      else if (method === 'cash') verifiedCashCollected += net;
      else verifiedCardOtherCollected += net;
    }

    let posRetailRevenue = 0;
    let internalMaintenanceCost = 0;
    for (const doc of posSnap.docs) {
      const s = doc.data();
      if (s.isInternal) {
        internalMaintenanceCost += Number(s.totalAmount) || 0;
        continue;
      }
      if (s.paymentStatus === 'PAID' && !isPosSaleDoubleCountedWithBookingDrinks(s)) {
        posRetailRevenue += Number(s.totalAmount) || 0;
      }
    }

    let activeLoyaltyPointsLiability = 0;
    let activeCustomersCount = 0;
    for (const doc of customersSnap.docs) {
      const c = doc.data();
      if (c.status === 'ARCHIVED') continue;
      activeCustomersCount++;
      activeLoyaltyPointsLiability += Math.max(0, Number(c.loyaltyPoints) || 0);
    }

    const totalVerifiedRevenue = Number(
      (verifiedCashCollected + verifiedMpesaCollected + verifiedCardOtherCollected).toFixed(2)
    );

    return NextResponse.json({
      success: true,
      businessId: targetBusinessId,
      summary: {
        grossBookingValue: Number(grossBookingValue.toFixed(2)),
        totalLoyaltyDiscounts: Number(totalLoyaltyDiscounts.toFixed(2)),
        paidBookingCash: Number(paidBookingCash.toFixed(2)),
        unpaidReceivables: Number(unpaidReceivables.toFixed(2)),
        totalVerifiedRevenue,
        verifiedByMethod: {
          cash: Number(verifiedCashCollected.toFixed(2)),
          mpesa: Number(verifiedMpesaCollected.toFixed(2)),
          other: Number(verifiedCardOtherCollected.toFixed(2)),
        },
        totalRefunded: Number(totalRefunded.toFixed(2)),
        posRetailRevenue: Number(posRetailRevenue.toFixed(2)),
        internalMaintenanceCost: Number(internalMaintenanceCost.toFixed(2)),
        loyaltyLiabilityPoints: activeLoyaltyPointsLiability,
        loyaltyLiabilityKES: Number((activeLoyaltyPointsLiability * 0.5).toFixed(2)),
        counts: {
          activeCustomers: activeCustomersCount,
          completedBookings: completedBookingsCount,
          paidBookings: paidBookingsCount,
          unpaidCompletedBookings: unpaidCompletedCount,
          cancelledBookings: cancelledBookingsCount,
          activeBookings: activeBookingsCount,
          payments: paymentsCount,
          receipts: receiptsSnap.size,
        },
      },
    });
  } catch (err: any) {
    console.error('GET /api/reports/summary error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to compute report summary' }, { status: 500 });
  }
}
