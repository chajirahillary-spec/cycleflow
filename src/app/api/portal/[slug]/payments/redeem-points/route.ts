import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { isSameCanonicalPhone } from '@/lib/phoneUtils';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { lookupCustomerByPhone } from '@/lib/customerResolver';
import { getLoyaltyConfig } from '@/lib/loyaltyEngine';
import { calculateLoyaltyRedemption } from '@/lib/loyaltyMeter';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  const rl = rateLimit(req, { limit: 10, windowMs: 60_000, keyPrefix: 'portal-redeem-points' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  try {
    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_OPERATION');
    if (portalCheck.errorResponse || !portalCheck.business) {
      return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found or portal disabled' }, { status: 404 });
    }
    const businessId = portalCheck.business.id;

    const body = await req.json();
    const { bookingId, phone, points, voucherCode } = body;

    if (!bookingId) {
      return NextResponse.json({ error: 'Missing bookingId' }, { status: 400 });
    }

    const bookingRef = adminDb.collection('bookings').doc(bookingId);
    const bookingPreSnap = await bookingRef.get();
    if (!bookingPreSnap.exists) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }
    const bookingPreData = bookingPreSnap.data()!;
    if (bookingPreData.businessId !== businessId) {
      return NextResponse.json({ error: 'Unauthorized booking access' }, { status: 403 });
    }

    const targetPhone = phone || bookingPreData.customerPhone || '';

    // 2. Security Gate: Must be authenticated business staff OR the verified customer owning this phone
    const callerAuth = await verifyApiAuth(req, { skipBusinessCheck: true }).catch(() => null);
    const isStaff = Boolean(
      callerAuth &&
        !callerAuth.errorResponse &&
        callerAuth.authContext &&
        (callerAuth.authContext.isPlatformAdmin ||
          (callerAuth.authContext.businessId === businessId &&
            (hasAuthPermission(callerAuth.authContext, 'RECORD_PAYMENT') ||
              hasAuthPermission(callerAuth.authContext, 'MANAGE_LOYALTY_POINTS'))))
    );
    let actorLabel = isStaff ? (callerAuth?.authContext?.email || callerAuth?.authContext?.uid || 'staff') : 'customer_self_service';

    if (!isStaff) {
      if (!callerAuth || callerAuth.errorResponse || !callerAuth.authContext) {
        return NextResponse.json(
          { error: 'Authentication required: Please sign in with your verified rider account to redeem loyalty points or vouchers.' },
          { status: 401 }
        );
      }

      const userDoc = await adminDb.collection('users').doc(callerAuth.authContext.uid).get();
      const verifiedPhone = userDoc.data()?.phone;
      const matchesRequested = targetPhone ? isSameCanonicalPhone(verifiedPhone, targetPhone) : false;
      const matchesBooking = bookingPreData.customerPhone
        ? isSameCanonicalPhone(verifiedPhone, bookingPreData.customerPhone)
        : false;
      const matchesUserId = bookingPreData.userId && bookingPreData.userId === callerAuth.authContext.uid;

      if (!matchesRequested && !matchesBooking && !matchesUserId) {
        return NextResponse.json(
          { error: 'Forbidden: Your verified account does not own this booking or loyalty balance.' },
          { status: 403 }
        );
      }
      actorLabel = `customer:${callerAuth.authContext.uid}`;
    }

    // 3. Load Firestore-driven rewards & conversion configuration & customer records before transaction
    const [loyaltyConfig, phoneLookup] = await Promise.all([
      getLoyaltyConfig(businessId),
      targetPhone
        ? lookupCustomerByPhone(businessId, targetPhone)
        : Promise.resolve({ primaryDoc: null, allDocs: [], canonicalPhone: '' }),
    ]);
    const { rewards, conversion } = loyaltyConfig;

    const cleanVoucher = typeof voucherCode === 'string' ? voucherCode.trim().toUpperCase() : '';
    let resultPayload: any = null;

    await adminDb.runTransaction(async (transaction) => {
      // ALL READS FIRST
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
      const currentCashPaid =
        booking.paidCashAmount !== undefined && booking.paidCashAmount !== null
          ? Number(booking.paidCashAmount) || 0
          : Math.max(0, (Number(booking.amountPaid) || 0) - (Number(booking.loyaltyDiscountAmount) || 0));
      const currentDiscount = Number(booking.loyaltyDiscountAmount || 0);
      const remainingDue = Math.max(0, totalFare - currentDiscount - currentCashPaid);

      if (remainingDue <= 0) {
        throw new Error('Nothing due on this rental pass.');
      }

      const customerRef = booking.customerId
        ? adminDb!.collection('customers').doc(booking.customerId)
        : phoneLookup.primaryDoc
        ? phoneLookup.primaryDoc.ref
        : null;

      const duplicateRefs = phoneLookup.allDocs
        .map((d) => d.ref)
        .filter((r) => customerRef && r.id !== customerRef.id);

      const voucherQuery = cleanVoucher
        ? adminDb!
            .collection('loyaltyVouchers')
            .where('businessId', '==', businessId)
            .where('code', '==', cleanVoucher)
            .where('status', '==', 'ACTIVE')
            .limit(1)
        : null;

      const [custSnap, voucherSnap, ...dupSnaps] = await Promise.all([
        customerRef ? transaction.get(customerRef) : Promise.resolve(null),
        voucherQuery ? transaction.get(voucherQuery) : Promise.resolve(null),
        ...duplicateRefs.map((ref) => transaction.get(ref)),
      ]);

      // Case A: Voucher Code Redemption (transactional read ensures no race condition)
      if (cleanVoucher) {
        if (!voucherSnap || voucherSnap.empty) {
          throw new Error('Invalid, expired, or already redeemed voucher code.');
        }

        const vDoc = voucherSnap.docs[0];
        const vData = vDoc.data();

        // Check voucher ownership unless staff is applying it
        if (!isStaff && targetPhone) {
          const matchesOwner = vData.customerPhone ? isSameCanonicalPhone(vData.customerPhone, targetPhone) : true;
          const matchesBeneficiary = vData.beneficiaryPhone
            ? isSameCanonicalPhone(vData.beneficiaryPhone, targetPhone)
            : false;
          if (!matchesOwner && !matchesBeneficiary) {
            throw new Error('This voucher belongs to a different customer account.');
          }
        }

        let voucherValue = Number(vData.value) || 50;
        if (vData.rewardType === 'FULL_DAY_PASS') voucherValue = Math.max(voucherValue, 300);
        else if (vData.rewardType === 'REFRESHMENT') voucherValue = Math.max(voucherValue, 100);
        else if (vData.rewardType === 'FREE_HOUR') voucherValue = Math.max(voucherValue, 50);

        const appliedDiscount = Math.min(voucherValue, remainingDue);
        const newDiscount = currentDiscount + appliedDiscount;
        const netCollectible = Math.max(0, totalFare - newDiscount);
        const newRemaining = Math.max(0, netCollectible - currentCashPaid);
        const isFullyPaid = newRemaining === 0;

        transaction.update(vDoc.ref, {
          status: 'USED',
          usedAt: FieldValue.serverTimestamp(),
          usedBookingId: bookingId,
          usedBookingCode: booking.bookingCode,
          usedBy: actorLabel,
          updatedAt: FieldValue.serverTimestamp(),
        });

        transaction.update(bookingRef, {
          loyaltyDiscountAmount: newDiscount,
          netCollectibleAmount: netCollectible,
          outstandingBalance: newRemaining,
          paidCashAmount: currentCashPaid,
          amountPaid: currentCashPaid + newDiscount,
          loyaltyVoucherCode: cleanVoucher,
          ...(isFullyPaid
            ? {
                paymentStatus: 'PAID',
                bookingStatus: 'COMPLETED',
                paymentMethod: currentCashPaid > 0 ? 'mixed' : 'loyalty_points',
                paymentConfirmedAt: FieldValue.serverTimestamp(),
                paymentConfirmedBy: actorLabel,
              }
            : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });

        if (isFullyPaid) {
          const paymentDocRef = adminDb!.collection('payments').doc(`pay_${bookingId}_voucher_${cleanVoucher}`);
          transaction.set(paymentDocRef, {
            id: paymentDocRef.id,
            businessId,
            bookingId,
            bookingCode: booking.bookingCode,
            customerId: booking.customerId || (custSnap?.exists ? custSnap.id : null),
            customerName: booking.customerName || 'Customer',
            customerPhone: booking.customerPhone || targetPhone || null,
            amount: 0,
            cashAmount: 0,
            discountSettled: appliedDiscount,
            currency: 'KES',
            method: currentCashPaid > 0 ? 'mixed' : 'loyalty_points',
            reference: cleanVoucher,
            notes: `Settled via voucher ${cleanVoucher} (KES ${appliedDiscount} discount)`,
            recordedBy: actorLabel,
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

      // Case B: Direct Loyalty Points Redemption via admin-configured reward rules
      if (!custSnap || !custSnap.exists) {
        throw new Error('Customer profile not found for this booking/phone.');
      }

      const custData = custSnap.data()!;
      const currentPoints = Number(custData.loyaltyPoints) || 0;
      const requestedPts =
        points !== undefined && points !== null && Number(points) > 0
          ? Math.min(currentPoints, Math.floor(Number(points)))
          : undefined;

      const redemption = calculateLoyaltyRedemption({
        availablePoints: currentPoints,
        totalFare: remainingDue,
        baseRentalFare: Math.min(remainingDue, Number(booking.baseRentalFare ?? remainingDue)),
        durationMinutes: booking.durationMinutes ?? null,
        rentalType: booking.rentalType || 'hourly',
        hourlyRate: booking.hourlyRate || 50,
        rewards,
        kesPerPoint: conversion.kesPerPoint,
        minPointsToRedeem: conversion.minPointsToRedeem,
        requestedPoints: requestedPts,
        redeemActive: true,
      });

      if (!redemption.canRedeem || redemption.pointsToRedeem <= 0 || redemption.discountToApply <= 0) {
        throw new Error(
          `Minimum ${redemption.minPointsRequired} PedalPoints required to redeem (current balance: ${currentPoints} pts).`
        );
      }

      const pointsToRedeem = redemption.pointsToRedeem;
      const appliedDiscount = Math.min(redemption.discountToApply, remainingDue);
      const newDiscount = currentDiscount + appliedDiscount;
      const netCollectible = Math.max(0, totalFare - newDiscount);
      const newRemaining = Math.max(0, netCollectible - currentCashPaid);
      const isFullyPaid = newRemaining === 0;

      const newBalance = Math.max(0, currentPoints - pointsToRedeem);
      const redemptionCostKES = Number(appliedDiscount.toFixed(2));
      const currentRedemptionCost = Number(custData.loyaltyRedemptionCostKES) || 0;
      const currentTotalSpent = Number(custData.totalSpent) || 0;
      const newRedemptionCost = Number((currentRedemptionCost + redemptionCostKES).toFixed(2));
      const newNetProfitKES = Number((currentTotalSpent - newRedemptionCost).toFixed(2));

      // 1. Deduct customer points on primary (and sync duplicate customer profiles if any exist)
      const custUpdate = {
        loyaltyPoints: newBalance,
        loyaltyRedemptionCostKES: newRedemptionCost,
        loyaltyNetProfitKES: newNetProfitKES,
        updatedAt: FieldValue.serverTimestamp(),
      };
      transaction.update(custSnap.ref, custUpdate);
      for (const dupSnap of dupSnaps) {
        if (dupSnap.exists) {
          transaction.update(dupSnap.ref, {
            loyaltyPoints: newBalance,
            loyaltyRedemptionCostKES: newRedemptionCost,
            loyaltyNetProfitKES: newNetProfitKES,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      // 2. Deterministic idempotent loyalty ledger entry
      const ledgerDocId = `redeem_${bookingId}_${pointsToRedeem}_${currentPoints}`;
      const ledgerRef = adminDb!.collection('loyaltyTransactions').doc(ledgerDocId);
      transaction.set(ledgerRef, {
        id: ledgerDocId,
        businessId,
        customerId: custSnap.id,
        customerName: booking.customerName || custData.name || 'Customer',
        customerPhone: booking.customerPhone || custData.phone || targetPhone,
        type: 'REDEEM',
        points: -pointsToRedeem,
        monetaryEquivalentKes: appliedDiscount,
        conversionRateKesPerPoint: conversion.kesPerPoint,
        source: isStaff ? 'staff_assisted_redemption' : 'customer_portal_checkout',
        rideId: bookingId,
        bookingId,
        bookingCode: booking.bookingCode,
        idempotencyKey: ledgerDocId,
        transactionRef: ledgerDocId,
        description: `Redeemed ${pointsToRedeem} pts (${redemption.appliedRewardLabel}, KES ${appliedDiscount} at KES ${conversion.kesPerPoint}/pt) on pass #${booking.bookingCode}`,
        balanceBefore: currentPoints,
        balanceAfter: newBalance,
        actorUid: callerAuth?.authContext?.uid ?? null,
        actorEmail: callerAuth?.authContext?.email ?? null,
        createdBy: actorLabel,
        createdAt: FieldValue.serverTimestamp(),
      });

      // 3. Update booking (strictly preserve paidCashAmount vs loyaltyDiscountAmount)
      transaction.update(bookingRef, {
        loyaltyPointsRedeemed: (booking.loyaltyPointsRedeemed || 0) + pointsToRedeem,
        loyaltyDiscountAmount: newDiscount,
        netCollectibleAmount: netCollectible,
        outstandingBalance: newRemaining,
        paidCashAmount: currentCashPaid,
        amountPaid: currentCashPaid + newDiscount,
        ...(isFullyPaid
          ? {
              paymentStatus: 'PAID',
              bookingStatus: 'COMPLETED',
              paymentMethod: currentCashPaid > 0 ? 'mixed' : 'loyalty_points',
              paymentConfirmedAt: FieldValue.serverTimestamp(),
              paymentConfirmedBy: actorLabel,
            }
          : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // 4. If 100% covered by points, record zero-cash payment settlement audit row
      if (isFullyPaid) {
        const paymentDocRef = adminDb!.collection('payments').doc(`pay_${bookingId}_pts_${pointsToRedeem}`);
        transaction.set(paymentDocRef, {
          id: paymentDocRef.id,
          businessId,
          bookingId,
          bookingCode: booking.bookingCode,
          customerId: custSnap.id,
          customerName: booking.customerName || custData.name || 'Customer',
          customerPhone: booking.customerPhone || custData.phone || targetPhone || null,
          amount: 0,
          cashAmount: 0,
          discountSettled: appliedDiscount,
          currency: 'KES',
          method: currentCashPaid > 0 ? 'mixed' : 'loyalty_points',
          reference: `PTS-${pointsToRedeem}`,
          notes: `Settled with ${pointsToRedeem} PedalPoints (KES ${appliedDiscount} discount)`,
          recordedBy: actorLabel,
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
