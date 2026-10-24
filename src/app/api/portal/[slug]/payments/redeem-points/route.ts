import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 10, windowMs: 60_000, keyPrefix: 'portal-redeem-points' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  try {
    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const body = await req.json();
    const { bookingId, phone, points, voucherCode } = body;

    if (!bookingId) {
      return NextResponse.json({ error: 'Missing bookingId' }, { status: 400 });
    }

    // 1. Resolve Organization / Business
    let bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (!snap.empty) {
        bizDoc = snap.docs[0];
      }
    }

    if (!bizDoc.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const businessId = bizDoc.id;
    const bookingRef = adminDb.collection('bookings').doc(bookingId);

    // 2. Resolve Customer by phone (if provided)
    let customerDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    if (phone) {
      const phoneKeys = generatePhoneLookupKeys(phone).slice(0, 30);
      const custSnap = await adminDb
        .collection('customers')
        .where('businessId', '==', businessId)
        .where('phone', 'in', phoneKeys)
        .limit(1)
        .get();

      if (!custSnap.empty) {
        customerDoc = custSnap.docs[0];
      }
    }

    let resultPayload: any = null;

    await adminDb.runTransaction(async (transaction) => {
      const bSnap = await transaction.get(bookingRef);
      if (!bSnap.exists) {
        throw new Error('Booking not found');
      }

      const booking = bSnap.data()!;
      if (booking.businessId !== businessId) {
        throw new Error('Unauthorized booking access');
      }

      if (booking.paymentStatus === 'PAID') {
        throw new Error('This booking is already marked as fully paid.');
      }

      const totalFare = Number(booking.totalFare ?? booking.amountExpected ?? 0);
      const currentPaid = Number(booking.amountPaid || 0);
      const currentDiscount = Number(booking.loyaltyDiscountAmount || 0);
      const remainingDue = Math.max(0, totalFare - currentPaid);

      if (remainingDue <= 0) {
        throw new Error('Nothing due on this rental pass.');
      }

      // Case A: Voucher Code Redemption
      if (voucherCode && typeof voucherCode === 'string') {
        const cleanVoucher = voucherCode.trim().toUpperCase();
        const voucherQuery = adminDb!
          .collection('loyaltyVouchers')
          .where('businessId', '==', businessId)
          .where('code', '==', cleanVoucher)
          .where('status', '==', 'ACTIVE')
          .limit(1);

        const vSnap = await voucherQuery.get();
        if (vSnap.empty) {
          throw new Error('Invalid, expired, or already redeemed voucher code.');
        }

        const vDoc = vSnap.docs[0];
        const vData = vDoc.data();

        // Calculate voucher discount (e.g. FREE_HOUR = 50 KES, FULL_DAY_PASS = 300 KES, REFRESHMENT = 100 KES)
        let voucherValue = 50;
        if (vData.rewardType === 'FULL_DAY_PASS') voucherValue = 300;
        else if (vData.rewardType === 'REFRESHMENT') voucherValue = 100;
        else if (vData.rewardType === 'FREE_HOUR') voucherValue = 50;

        const appliedDiscount = Math.min(voucherValue, remainingDue);
        const newRemaining = Math.max(0, remainingDue - appliedDiscount);
        const isFullyPaid = newRemaining === 0;

        // Mark voucher as redeemed
        transaction.update(vDoc.ref, {
          status: 'USED',
          usedAt: FieldValue.serverTimestamp(),
          usedBookingId: bookingId,
          usedBookingCode: booking.bookingCode,
          updatedAt: FieldValue.serverTimestamp(),
        });

        // Update booking
        transaction.update(bookingRef, {
          loyaltyDiscountAmount: currentDiscount + appliedDiscount,
          amountPaid: currentPaid + appliedDiscount,
          loyaltyVoucherCode: cleanVoucher,
          ...(isFullyPaid ? {
            paymentStatus: 'PAID',
            bookingStatus: 'COMPLETED',
            paymentMethod: currentPaid > 0 ? 'mixed' : 'loyalty_points',
            paymentConfirmedAt: FieldValue.serverTimestamp(),
            paymentConfirmedBy: 'customer_voucher_self_service',
          } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });

        // If fully paid, create payments ledger entry
        if (isFullyPaid) {
          const paymentDocRef = adminDb!.collection('payments').doc();
          transaction.set(paymentDocRef, {
            id: paymentDocRef.id,
            businessId,
            bookingId,
            bookingCode: booking.bookingCode,
            customerId: booking.customerId || (customerDoc ? customerDoc.id : null),
            customerName: booking.customerName || 'Customer',
            amount: 0,
            currency: 'KES',
            method: currentPaid > 0 ? 'mixed' : 'loyalty_points',
            reference: cleanVoucher,
            notes: `Settled via voucher ${cleanVoucher} (KES ${appliedDiscount} discount)`,
            recordedBy: 'Customer Portal Self-Service',
            status: 'COMPLETED',
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        resultPayload = {
          success: true,
          voucherApplied: cleanVoucher,
          discountApplied: appliedDiscount,
          remainingDue: newRemaining,
          isFullyPaid,
          message: isFullyPaid
            ? `Voucher ${cleanVoucher} applied! Rental pass is 100% settled.`
            : `Voucher ${cleanVoucher} applied! Saved KES ${appliedDiscount}. Remaining due: KES ${newRemaining}.`,
        };
        return;
      }

      // Case B: Direct Loyalty Points Redemption (100 pts = KES 50 discount)
      if (!customerDoc) {
        throw new Error('Customer profile not found for this phone number.');
      }

      const custSnap = await transaction.get(customerDoc.ref);
      if (!custSnap.exists) {
        throw new Error('Customer account not found');
      }

      const custData = custSnap.data()!;
      const currentPoints = Number(custData.loyaltyPoints) || 0;

      if (currentPoints < 100) {
        throw new Error(`Minimum 100 PedalPoints required to redeem (current balance: ${currentPoints} pts).`);
      }

      // Max points that can be effectively utilized for the remaining fare
      const maxPointsForFare = Math.ceil(remainingDue / 50) * 100;
      let requestedPoints = points ? Number(points) : currentPoints;
      let pointsToRedeem = Math.min(requestedPoints, currentPoints, maxPointsForFare);
      pointsToRedeem = Math.floor(pointsToRedeem / 100) * 100;

      if (pointsToRedeem < 100) {
        throw new Error('Points must be redeemed in minimum blocks of 100 (100 pts = KES 50).');
      }

      const calculatedDiscount = (pointsToRedeem / 100) * 50;
      const appliedDiscount = Math.min(calculatedDiscount, remainingDue);
      const newRemaining = Math.max(0, remainingDue - appliedDiscount);
      const isFullyPaid = newRemaining === 0;

      const newBalance = currentPoints - pointsToRedeem;
      const redemptionCostKES = Number((pointsToRedeem * 0.5).toFixed(2));
      const currentRedemptionCost = Number(custData.loyaltyRedemptionCostKES) || 0;
      const currentTotalSpent = Number(custData.totalSpent) || 0;
      const newRedemptionCost = Number((currentRedemptionCost + redemptionCostKES).toFixed(2));
      const newNetProfitKES = Number((currentTotalSpent - newRedemptionCost).toFixed(2));

      // 1. Deduct customer points
      transaction.update(customerDoc.ref, {
        loyaltyPoints: newBalance,
        loyaltyRedemptionCostKES: newRedemptionCost,
        loyaltyNetProfitKES: newNetProfitKES,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // 2. Immutable loyalty transaction ledger entry
      const ledgerRef = adminDb!.collection('loyaltyTransactions').doc();
      transaction.set(ledgerRef, {
        id: ledgerRef.id,
        businessId,
        customerId: customerDoc.id,
        customerName: booking.customerName || custData.name || 'Customer',
        customerPhone: booking.customerPhone || custData.phone || phone,
        type: 'REDEEM',
        points: -pointsToRedeem,
        source: 'customer_portal_checkout',
        rideId: bookingId,
        bookingCode: booking.bookingCode,
        idempotencyKey: `${bookingId}_customer_redeem_${pointsToRedeem}`,
        description: `Customer self-redeemed ${pointsToRedeem} pts (KES ${appliedDiscount} discount) on pass #${booking.bookingCode}`,
        balanceBefore: currentPoints,
        balanceAfter: newBalance,
        createdAt: FieldValue.serverTimestamp(),
      });

      // 3. Update booking
      transaction.update(bookingRef, {
        loyaltyPointsRedeemed: (booking.loyaltyPointsRedeemed || 0) + pointsToRedeem,
        loyaltyDiscountAmount: currentDiscount + appliedDiscount,
        amountPaid: currentPaid + appliedDiscount,
        ...(isFullyPaid ? {
          paymentStatus: 'PAID',
          bookingStatus: 'COMPLETED',
          paymentMethod: currentPaid > 0 ? 'mixed' : 'loyalty_points',
          paymentConfirmedAt: FieldValue.serverTimestamp(),
          paymentConfirmedBy: 'customer_points_self_service',
        } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // 4. If fully paid, create payments ledger entry
      if (isFullyPaid) {
        const paymentDocRef = adminDb!.collection('payments').doc();
        transaction.set(paymentDocRef, {
          id: paymentDocRef.id,
          businessId,
          bookingId,
          bookingCode: booking.bookingCode,
          customerId: customerDoc.id,
          customerName: booking.customerName || 'Customer',
          amount: 0,
          currency: 'KES',
          method: currentPaid > 0 ? 'mixed' : 'loyalty_points',
          reference: `PTS-${pointsToRedeem}`,
          notes: `Settled with ${pointsToRedeem} PedalPoints (KES ${appliedDiscount} discount)`,
          recordedBy: 'Customer Portal Self-Service',
          status: 'COMPLETED',
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      resultPayload = {
        success: true,
        pointsRedeemed: pointsToRedeem,
        discountApplied: appliedDiscount,
        remainingDue: newRemaining,
        isFullyPaid,
        newPointsBalance: newBalance,
        message: isFullyPaid
          ? `Ride settled! ${pointsToRedeem} PedalPoints covered your entire trip.`
          : `Applied ${pointsToRedeem} PedalPoints (KES ${appliedDiscount} discount). Remaining balance to pay: KES ${newRemaining}.`,
      };
    });

    return NextResponse.json(resultPayload);
  } catch (error: any) {
    console.error('Customer loyalty redemption error:', error);
    return NextResponse.json({ error: error.message || 'Failed to redeem points' }, { status: 400 });
  }
}
