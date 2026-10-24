import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { calculateFare } from '@/lib/pricing';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { getLoyaltyConfig, calculateTier, calculateRideLoyaltyPoints } from '@/lib/loyaltyEngine';
import { calculateLoyaltyRedemption } from '@/lib/loyaltyMeter';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';
import { hasPermission } from '@/lib/permissions';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

type RouteContext<T> = { params: Promise<{ id: string }> };

export async function PATCH(
  req: NextRequest,
  ctx: RouteContext<'/api/bookings/[id]'>
) {
  try {
    const { id: bookingId } = await ctx.params;

    const rateCheck = rateLimit(req, { limit: 60, windowMs: 60000, keyPrefix: 'booking-patch' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    const { businessId: callerBusinessId, uid, email: callerEmail, isPlatformAdmin, role: callerRole } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const body = await req.json();
    const { action, ...args } = body;

    if (!action) {
      return NextResponse.json({ error: 'Bad Request: Missing action' }, { status: 400 });
    }

    // Role-based action security gates
    if (action === 'cancel-booking') {
      if (!isPlatformAdmin && !hasPermission(callerRole, 'CANCEL_BOOKING')) {
        return NextResponse.json({ error: 'Forbidden: Cancelling rentals requires manager or owner role.' }, { status: 403 });
      }
    }

    const bookingsCollection = adminDb.collection('bookings');
    const bookingRef = bookingsCollection.doc(bookingId);
    const bikesCollection = adminDb.collection('bikes');
    const customersCollection = adminDb.collection('customers');
    const notificationsCollection = adminDb.collection('notifications');
    const paymentsCollection = adminDb.collection('payments');

    // ── confirm-payment ─────────────────────────────────────────────────────────
    if (action === 'confirm-payment') {
      let loyaltyRewards: any[] = [];
      let loyaltyRules: any[] = [];
      try {
        const config = await getLoyaltyConfig(callerBusinessId);
        loyaltyRewards = config.rewards || [];
        loyaltyRules = config.rules || [];
      } catch {
        /* non-blocking */
      }

      await adminDb.runTransaction(async (transaction) => {
        const bookingSnap = await transaction.get(bookingRef);
        if (!bookingSnap.exists) throw new Error('Booking not found.');

        const booking = bookingSnap.data()!;
        const bookingBusinessId = booking.businessId || callerBusinessId;

        // Verify tenant boundary
        if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify bookings for another organization.');
        }

        if (booking.bookingStatus !== 'COMPLETED' && booking.bookingStatus !== 'PAYMENT_PENDING' && booking.bookingStatus !== 'PENDING') {
          throw new Error('Payment confirmation is only for completed or pending rentals.');
        }

        const totalFareDue = booking.totalFare || booking.amountExpected || 0;
        const effectiveAmount = (args.amountReceived !== undefined && args.amountReceived !== null && !isNaN(Number(args.amountReceived)))
          ? Number(args.amountReceived)
          : totalFareDue;

        // Loyalty Handling: Customer lookup across BOTH customerId and phoneKeys so duplicate 0-point docs never hide points
        const directCustomerRef = booking.customerId ? customersCollection.doc(booking.customerId) : null;
        const phoneKeys = booking.customerPhone ? generatePhoneLookupKeys(booking.customerPhone).slice(0, 30) : [];
        const custByPhoneQ = phoneKeys.length > 0
          ? customersCollection.where('businessId', '==', bookingBusinessId).where('phone', 'in', phoneKeys).limit(10)
          : null;

        const [directCustSnap, custByPhoneSnap] = await Promise.all([
          directCustomerRef ? transaction.get(directCustomerRef) : Promise.resolve(null as any),
          custByPhoneQ ? transaction.get(custByPhoneQ) : Promise.resolve(null as any),
        ]);

        const candidateDocs: any[] = [];
        if (directCustSnap && directCustSnap.exists) {
          candidateDocs.push(directCustSnap);
        }
        if (custByPhoneSnap && !custByPhoneSnap.empty) {
          for (const d of custByPhoneSnap.docs) {
            if (!candidateDocs.some((c) => c.id === d.id)) {
              candidateDocs.push(d);
            }
          }
        }

        let custSnap: any = null;
        let customerRef: any = null;
        if (candidateDocs.length > 0) {
          // Pick the customer record with the highest loyaltyPoints (or totalRentals)
          candidateDocs.sort((a, b) => {
            const ptsDiff = (Number(b.data()?.loyaltyPoints) || 0) - (Number(a.data()?.loyaltyPoints) || 0);
            if (ptsDiff !== 0) return ptsDiff;
            return (Number(b.data()?.totalRentals) || 0) - (Number(a.data()?.totalRentals) || 0);
          });
          custSnap = candidateDocs[0];
          customerRef = custSnap.ref;
        }

        // Calculate loyalty points earned if not yet awarded
        let loyaltyPointsEarnedOnPayment = 0;
        let earnedDurationMins = 0;
        if (!booking.loyaltyPointsEarned || booking.loyaltyPointsEarned <= 0) {
          let durationMins = booking.durationMinutes;
          if (typeof durationMins !== 'number' || isNaN(durationMins)) {
            const start = booking.actualStartAt?.toDate ? booking.actualStartAt.toDate() : booking.scheduledStartAt?.toDate?.();
            const end = booking.actualReturnAt?.toDate ? booking.actualReturnAt.toDate() : new Date();
            if (start && end) {
              durationMins = Math.max(0, (end.getTime() - start.getTime()) / 60000);
            } else {
              durationMins = 0;
            }
          }
          earnedDurationMins = Math.round(durationMins);
          const isDaily = booking.rentalType === 'daily';
          const hourlyRule = loyaltyRules.find((r) => r.type === 'HOURLY_RIDE');
          const dailyRule = loyaltyRules.find((r) => r.type === 'FULL_DAY_RIDE');
          loyaltyPointsEarnedOnPayment = calculateRideLoyaltyPoints({
            durationMinutes: earnedDurationMins,
            rentalType: booking.rentalType,
            isDaily,
            hourlyRatePoints: hourlyRule?.points,
            dailyRatePoints: dailyRule?.points,
            amountPaid: effectiveAmount,
            totalFare: totalFareDue,
            hourlyRate: booking.hourlyRate || 50,
          });
        }

        let loyaltyPointsRedeemed = 0;
        let loyaltyDiscountAmount = 0;
        let cashAmountPaid = effectiveAmount;
        let paymentMethod = args.paymentMethod || 'cash';

        if (custSnap && custSnap.exists && customerRef) {
          const custData = custSnap.data()!;
          const currentPoints = candidateDocs.reduce(
            (max, d) => Math.max(max, Number(d.data()?.loyaltyPoints) || 0),
            Number(custData.loyaltyPoints) || 0
          );
          const currentLifetime = Math.max(
            currentPoints,
            candidateDocs.reduce((max, d) => Math.max(max, Number(d.data()?.lifetimePoints) || 0), Number(custData.lifetimePoints) || 0)
          );

          if (args.redeemLoyalty && Number(args.pointsToRedeem) > 0) {
            const ruleCalc = calculateLoyaltyRedemption({
              availablePoints: currentPoints,
              totalFare: totalFareDue,
              baseRentalFare: booking.baseRentalFare ?? totalFareDue,
              durationMinutes: booking.durationMinutes,
              rentalType: booking.rentalType,
              hourlyRate: booking.hourlyRate || 50,
              rewards: loyaltyRewards,
              redeemActive: true,
            });
            const requestedPoints = Math.min(Number(args.pointsToRedeem), currentPoints);
            const discount = Number(args.loyaltyDiscountAmount) || ruleCalc.discountToApply;

            if (requestedPoints > 0 && discount > 0) {
              loyaltyPointsRedeemed = requestedPoints;
              loyaltyDiscountAmount = Math.min(discount, totalFareDue);
              cashAmountPaid = Math.max(0, totalFareDue - loyaltyDiscountAmount);
              paymentMethod = cashAmountPaid > 0 ? 'mixed' : 'loyalty_points';
            }
          }

          const redemptionCostKES = Number((loyaltyPointsRedeemed * 0.5).toFixed(2));
          const currentRedemptionCost = Number(custData.loyaltyRedemptionCostKES) || 0;
          const currentTotalSpent = Number(custData.totalSpent) || 0;
          const newRedemptionCost = Number((currentRedemptionCost + redemptionCostKES).toFixed(2));
          const newNetProfitKES = Number((currentTotalSpent - newRedemptionCost).toFixed(2));

          const newBalance = Math.max(0, currentPoints - loyaltyPointsRedeemed + loyaltyPointsEarnedOnPayment);
          const newLifetime = currentLifetime + loyaltyPointsEarnedOnPayment;
          const newTier = calculateTier(newLifetime);

          transaction.update(customerRef, {
            loyaltyPoints: newBalance,
            lifetimePoints: newLifetime,
            membershipTier: newTier,
            ...(loyaltyPointsRedeemed > 0 ? {
              loyaltyRedemptionCostKES: newRedemptionCost,
              loyaltyNetProfitKES: newNetProfitKES,
            } : {}),
            updatedAt: FieldValue.serverTimestamp(),
          });

          // Sync any duplicate customer records for this rider so they never show 0 points
          for (let i = 1; i < candidateDocs.length; i++) {
            transaction.update(candidateDocs[i].ref, {
              loyaltyPoints: newBalance,
              lifetimePoints: newLifetime,
              membershipTier: newTier,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }

          // Write REDEEM ledger entry if redeemed
          if (loyaltyPointsRedeemed > 0) {
            const redeemLedgerRef = adminDb!.collection('loyaltyTransactions').doc();
            transaction.set(redeemLedgerRef, {
              id: redeemLedgerRef.id,
              businessId: bookingBusinessId,
              customerId: customerRef.id,
              customerName: booking.customerName || custData.name || 'Customer',
              customerPhone: booking.customerPhone || custData.phone || '',
              type: 'REDEEM',
              points: -loyaltyPointsRedeemed,
              source: 'payment_redemption',
              rideId: bookingId,
              bookingCode: booking.bookingCode,
              idempotencyKey: `${bookingId}_payment_redemption`,
              description: `Redeemed ${loyaltyPointsRedeemed} pts (KES ${loyaltyDiscountAmount} discount) on booking #${booking.bookingCode}`,
              balanceBefore: currentPoints,
              balanceAfter: currentPoints - loyaltyPointsRedeemed,
              createdAt: FieldValue.serverTimestamp(),
            });
          }

          // Write EARN ledger entry if points earned
          if (loyaltyPointsEarnedOnPayment > 0) {
            const earnLedgerRef = adminDb!.collection('loyaltyTransactions').doc();
            const isDaily = booking.rentalType === 'daily';
            transaction.set(earnLedgerRef, {
              id: earnLedgerRef.id,
              businessId: bookingBusinessId,
              customerId: customerRef.id,
              customerName: booking.customerName || custData.name || 'Customer',
              customerPhone: booking.customerPhone || custData.phone || '',
              type: 'EARN',
              points: loyaltyPointsEarnedOnPayment,
              source: isDaily ? 'completed_fullday_ride' : 'completed_hourly_ride',
              rideId: bookingId,
              bookingCode: booking.bookingCode,
              idempotencyKey: `${bookingId}_payment_earn`,
              description: isDaily
                ? `Earned ${loyaltyPointsEarnedOnPayment} pts for completed full-day ride (#${booking.bookingCode})`
                : `Earned ${loyaltyPointsEarnedOnPayment} pts for ${earnedDurationMins} min(s) ride (#${booking.bookingCode})`,
              balanceBefore: currentPoints - loyaltyPointsRedeemed,
              balanceAfter: newBalance,
              createdAt: FieldValue.serverTimestamp(),
            });
          }
        }

        const rawRefInput = typeof args.paymentReference === 'string' ? args.paymentReference.trim().toUpperCase() : '';
        const codeSuffix = `${String(booking.bookingCode || bookingId).replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase()}${Date.now().toString(36).slice(-3).toUpperCase()}`;
        const generatedTxCode =
          rawRefInput ||
          booking.mpesaReceiptNumber ||
          booking.transactionCode ||
          (paymentMethod === 'loyalty_points'
            ? `PTS-${codeSuffix}`
            : paymentMethod === 'mpesa' || paymentMethod === 'mixed'
            ? `MP-${codeSuffix}`
            : `CSH-${codeSuffix}`);

        transaction.update(bookingRef, {
          paymentStatus: 'PAID',
          bookingStatus: 'COMPLETED',
          amountPaid: effectiveAmount,
          paymentMethod,
          paymentReference: generatedTxCode,
          transactionCode: generatedTxCode,
          ...((paymentMethod === 'mpesa' || paymentMethod === 'mixed') && rawRefInput
            ? { mpesaReceiptNumber: rawRefInput }
            : {}),
          ...(customerRef ? { customerId: customerRef.id } : {}),
          loyaltyPointsEarned: (booking.loyaltyPointsEarned || 0) + loyaltyPointsEarnedOnPayment,
          ...(loyaltyPointsRedeemed > 0 ? {
            loyaltyPointsRedeemed,
            loyaltyDiscountAmount,
            cashAmountPaid,
          } : {}),
          paymentConfirmedAt: FieldValue.serverTimestamp(),
          paymentConfirmedBy: uid,
          updatedAt: FieldValue.serverTimestamp(),
        });

        // Add payment record scoped to businessId
        const paymentDocRef = paymentsCollection.doc();
        transaction.set(paymentDocRef, {
          id: paymentDocRef.id,
          businessId: bookingBusinessId,
          bookingId,
          customerId: customerRef?.id || booking.customerId || null,
          customerName: booking.customerName || 'Customer',
          amount: effectiveAmount,
          method: paymentMethod,
          reference: generatedTxCode,
          transactionCode: generatedTxCode,
          notes: loyaltyPointsRedeemed > 0
            ? `Payment: KES ${cashAmountPaid} ${paymentMethod === 'loyalty_points' ? '' : '(cash/mpesa)'} + ${loyaltyPointsRedeemed} loyalty pts (KES ${loyaltyDiscountAmount} discount)`
            : (args.notes || 'Desk payment confirmed'),
          recordedBy: uid,
          status: 'COMPLETED',
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return NextResponse.json({ success: true });
    }

    // ── return-bike ─────────────────────────────────────────────────────────────
    if (action === 'return-bike') {
        const { 
        returnCondition, 
        returnNotes, 
        actualReturnAt,
        returnAt, 
        paid, 
        damageFee,
        customFare,
        finalFare,
        totalFare: rawTotalFare,
        selectedDrinks
      } = args;

      const rawReturnAt = actualReturnAt || returnAt;

      let calculatedResult: any = null;

      // Pre-fetch loyalty configuration outside the transaction (it performs its own reads)
      let loyaltyRules: { type: string; points: number }[] = [];
      let loyaltyRewards: any[] = [];
      try {
        const config = await getLoyaltyConfig(callerBusinessId);
        loyaltyRules = config.rules;
        loyaltyRewards = config.rewards || [];
      } catch { /* loyalty config fetch failure should not block return */ }

      await adminDb.runTransaction(async (transaction) => {
        // 1. ALL READS FIRST
        const bookingSnap = await transaction.get(bookingRef);
        if (!bookingSnap.exists) throw new Error('Booking not found.');

        const booking = bookingSnap.data()!;
        const bookingBusinessId = booking.businessId || callerBusinessId;

        if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify bookings for another organization.');
        }

        if (booking.bookingStatus !== 'ACTIVE') {
          throw new Error('Can only return ACTIVE rentals.');
        }

        const bikeRef = bikesCollection.doc(booking.bikeId);
        const directCustomerRef = booking.customerId ? customersCollection.doc(booking.customerId) : null;
        const phoneKeys = booking.customerPhone ? generatePhoneLookupKeys(booking.customerPhone).slice(0, 30) : [];
        const custByPhoneQ = phoneKeys.length > 0
          ? customersCollection.where('businessId', '==', bookingBusinessId).where('phone', 'in', phoneKeys).limit(10)
          : null;

        const [bikeSnap, directCustSnap, custByPhoneSnap] = await Promise.all([
          transaction.get(bikeRef),
          directCustomerRef ? transaction.get(directCustomerRef) : Promise.resolve(null as any),
          custByPhoneQ ? transaction.get(custByPhoneQ) : Promise.resolve(null as any),
        ]);

        const candidateDocs: any[] = [];
        if (directCustSnap && directCustSnap.exists) {
          candidateDocs.push(directCustSnap);
        }
        if (custByPhoneSnap && !custByPhoneSnap.empty) {
          for (const d of custByPhoneSnap.docs) {
            if (!candidateDocs.some((c) => c.id === d.id)) {
              candidateDocs.push(d);
            }
          }
        }

        let custSnap: any = null;
        let customerRef: any = null;
        if (candidateDocs.length > 0) {
          candidateDocs.sort((a, b) => {
            const ptsDiff = (Number(b.data()?.loyaltyPoints) || 0) - (Number(a.data()?.loyaltyPoints) || 0);
            if (ptsDiff !== 0) return ptsDiff;
            return (Number(b.data()?.totalRentals) || 0) - (Number(a.data()?.totalRentals) || 0);
          });
          custSnap = candidateDocs[0];
          customerRef = custSnap.ref;
        }

        // 2. ALL COMPUTATIONS
        let returnDate = new Date();
        if (rawReturnAt) {
          const parsed = new Date(rawReturnAt);
          if (!isNaN(parsed.getTime())) {
            returnDate = parsed;
          }
        }

        const start = booking.actualStartAt?.toDate ? booking.actualStartAt.toDate() : booking.scheduledStartAt.toDate();

        const isDaily = booking.rentalType === 'daily' || args.rentalType === 'daily' || args.isDaily === true;
        const result = calculateFare(start, returnDate, isDaily);
        
        // Compute post-ride drinks/snacks total
        const drinksList: Array<{ itemId?: string; name: string; quantity: number; unitPrice: number; total: number }> = 
          Array.isArray(selectedDrinks) ? selectedDrinks.filter((d: any) => d && d.name && Number(d.quantity) > 0) : [];
        const drinksTotal = Number(drinksList.reduce((sum, d) => sum + (Number(d.total) || (Number(d.quantity) * Number(d.unitPrice))), 0).toFixed(2));

        const baseRentalFare = result.totalFare;
        const extraFee = Number(damageFee) || 0;
        const autoCalculatedFare = Number((baseRentalFare + extraFee + drinksTotal).toFixed(2));

        // Prioritize manual / edited final fare from admin if provided
        const manualCandidate = customFare ?? finalFare ?? rawTotalFare;
        const finalTotalFare = (manualCandidate !== undefined && manualCandidate !== null && manualCandidate !== '' && !isNaN(Number(manualCandidate)))
          ? Number(Number(manualCandidate).toFixed(2))
          : autoCalculatedFare;

        const isPaid = paid !== false; // defaults to true unless explicitly false

        calculatedResult = {
          ...result,
          baseRentalFare,
          drinksTotal,
          extraFee,
          autoCalculatedFare,
          totalFare: finalTotalFare,
          manuallyOverridden: manualCandidate !== undefined && manualCandidate !== null && Number(manualCandidate) !== autoCalculatedFare,
        };

        // Loyalty Points Calculation (Per-minute formula, 60-point daily constant, capped at 60)
        const roundedMins = Math.round(result.durationMinutes);
        const hourlyRule = loyaltyRules.find((r) => r.type === 'HOURLY_RIDE');
        const dailyRule = loyaltyRules.find((r) => r.type === 'FULL_DAY_RIDE');
        const loyaltyPointsEarned = calculateRideLoyaltyPoints({
          durationMinutes: roundedMins,
          rentalType: booking.rentalType || (isDaily ? 'daily' : 'hourly'),
          isDaily,
          hourlyRatePoints: hourlyRule?.points,
          dailyRatePoints: dailyRule?.points,
          amountPaid: isPaid ? finalTotalFare : 0,
          totalFare: finalTotalFare,
          hourlyRate: booking.hourlyRate || 50,
        });


        // Compute loyalty points redemption if requested on return
        let pointsDeducted = 0;
        let loyaltyDiscount = 0;
        let cashToPay = finalTotalFare;
        let paymentMethodToRecord = args.paymentMethod || 'cash';

        const custPoints = candidateDocs.reduce(
          (max, d) => Math.max(max, Number(d.data()?.loyaltyPoints) || 0),
          custSnap && custSnap.exists ? (Number(custSnap.data()?.loyaltyPoints) || 0) : 0
        );

        if (isPaid && custSnap && custSnap.exists && args.redeemLoyalty && Number(args.pointsToRedeem) > 0) {
          const ruleCalc = calculateLoyaltyRedemption({
            availablePoints: custPoints,
            totalFare: finalTotalFare,
            baseRentalFare,
            durationMinutes: result.durationMinutes,
            rentalType: booking.rentalType || (isDaily ? 'daily' : 'hourly'),
            hourlyRate: booking.hourlyRate || 50,
            rewards: loyaltyRewards,
            redeemActive: true,
          });
          pointsDeducted = Math.min(Number(args.pointsToRedeem), custPoints);
          loyaltyDiscount = Math.min(
            Number(args.loyaltyDiscountAmount) || ruleCalc.discountToApply || (pointsDeducted * 0.5),
            finalTotalFare
          );
          cashToPay = Math.max(0, finalTotalFare - loyaltyDiscount);
          paymentMethodToRecord = cashToPay === 0 ? 'loyalty_points' : (pointsDeducted > 0 ? 'mixed' : (args.paymentMethod || 'cash'));
        }

        // 3. ALL WRITES AFTER READS
        const rawReturnRefInput = typeof args.paymentReference === 'string' ? args.paymentReference.trim().toUpperCase() : '';
        const returnCodeSuffix = `${String(booking.bookingCode || bookingId).replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase()}${Date.now().toString(36).slice(-3).toUpperCase()}`;
        const returnTxCode = isPaid
          ? rawReturnRefInput ||
            booking.mpesaReceiptNumber ||
            booking.transactionCode ||
            (paymentMethodToRecord === 'loyalty_points'
              ? `PTS-${returnCodeSuffix}`
              : paymentMethodToRecord === 'mpesa' || paymentMethodToRecord === 'mixed'
              ? `MP-${returnCodeSuffix}`
              : `CSH-${returnCodeSuffix}`)
          : null;

        // 3.1 Update Booking
        transaction.update(bookingRef, {
          actualReturnAt: Timestamp.fromDate(returnDate),
          bookingStatus: isPaid ? 'COMPLETED' : 'PAYMENT_PENDING',
          paymentStatus: isPaid ? 'PAID' : 'PENDING',
          amountPaid: isPaid ? finalTotalFare : 0,
          ...(customerRef ? { customerId: customerRef.id } : {}),
          ...(isPaid ? {
            paymentMethod: paymentMethodToRecord,
            paymentReference: returnTxCode,
            transactionCode: returnTxCode,
            ...((paymentMethodToRecord === 'mpesa' || paymentMethodToRecord === 'mixed') && rawReturnRefInput
              ? { mpesaReceiptNumber: rawReturnRefInput }
              : {}),
          } : {}),
          ...(pointsDeducted > 0 ? {
            loyaltyPointsRedeemed: pointsDeducted,
            loyaltyDiscountAmount: loyaltyDiscount,
          } : {}),
          ...(isPaid ? {
            paymentConfirmedAt: FieldValue.serverTimestamp(),
            paymentConfirmedBy: uid,
          } : {}),
          durationMinutes: result.durationMinutes,
          billableHours: result.billableHours,
          baseRentalFare,
          drinksTotal,
          ...(drinksList.length > 0 ? { attachedDrinks: drinksList } : {}),
          totalFare: finalTotalFare,
          returnCondition: returnCondition || 'Good condition',
          returnNotes: returnNotes || '',
          loyaltyPointsEarned,
          updatedAt: FieldValue.serverTimestamp(),
        });

        // 3.2 Decrement stock for attached drinks/snacks from inventory
        for (const drink of drinksList) {
          if (drink.itemId) {
            const drinkDocRef = adminDb!.collection('businesses').doc(bookingBusinessId).collection('inventory').doc(drink.itemId);
            transaction.update(drinkDocRef, {
              remainingStock: FieldValue.increment(-Number(drink.quantity)),
              stockOutTotal: FieldValue.increment(Number(drink.quantity)),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }

        // 3.3 Update Bike
        if (bikeSnap.exists) {
          const bikeData = bikeSnap.data()!;
          const isDamaged = returnCondition && returnCondition.toLowerCase().includes('damage');
          const newStatus = isDamaged ? 'MAINTENANCE' : 'AVAILABLE';

          transaction.update(bikeRef, {
            status: newStatus,
            condition: returnCondition || bikeData.condition,
            totalRentals: (bikeData.totalRentals || 0) + 1,
            totalRevenue: (bikeData.totalRevenue || 0) + finalTotalFare,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // 3.4 Update Customer (including loyalty points)
        let targetCustomerId = customerRef ? customerRef.id : (booking.customerId || '');
        let currentPoints = 0;
        let newPoints = loyaltyPointsEarned;
        if (custSnap && custSnap.exists && customerRef) {
          const custData = custSnap.data()!;
          currentPoints = custPoints;
          const currentLifetime = Math.max(
            currentPoints,
            candidateDocs.reduce((max, d) => Math.max(max, Number(d.data()?.lifetimePoints) || 0), Number(custData.lifetimePoints) || 0)
          );
          newPoints = Math.max(0, currentPoints - pointsDeducted + loyaltyPointsEarned);
          const newLifetime = currentLifetime + loyaltyPointsEarned;
          const newTier = calculateTier(newLifetime);

          const redemptionCostKES = Number((pointsDeducted * 0.5).toFixed(2));
          const currentRedemptionCost = Number(custData.loyaltyRedemptionCostKES) || 0;
          const currentTotalSpent = Number(custData.totalSpent) || 0;
          const newRedemptionCost = Number((currentRedemptionCost + redemptionCostKES).toFixed(2));
          const newNetProfitKES = Number((currentTotalSpent + finalTotalFare - newRedemptionCost).toFixed(2));

          transaction.update(customerRef, {
            totalRentals: (custData.totalRentals || 0) + 1,
            totalSpent: currentTotalSpent + finalTotalFare,
            totalMinutesRidden: (custData.totalMinutesRidden || 0) + roundedMins,
            loyaltyPoints: newPoints,
            lifetimePoints: newLifetime,
            membershipTier: newTier,
            ...(pointsDeducted > 0 ? {
              loyaltyRedemptionCostKES: newRedemptionCost,
              loyaltyNetProfitKES: newNetProfitKES,
            } : {}),
            lastRentalAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          // Sync any duplicate customer records for this rider so they never show 0 points
          for (let i = 1; i < candidateDocs.length; i++) {
            transaction.update(candidateDocs[i].ref, {
              loyaltyPoints: newPoints,
              lifetimePoints: newLifetime,
              membershipTier: newTier,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }

          // Log REDEEM ledger entry if points were used
          if (pointsDeducted > 0) {
            const redeemLedgerRef = adminDb!.collection('loyaltyTransactions').doc();
            transaction.set(redeemLedgerRef, {
              id: redeemLedgerRef.id,
              businessId: bookingBusinessId,
              customerId: customerRef.id,
              customerName: booking.customerName || custData.name || 'Customer',
              customerPhone: booking.customerPhone || custData.phone || '',
              type: 'REDEEM',
              points: -pointsDeducted,
              source: 'return_checkout_redemption',
              rideId: bookingId,
              bookingCode: booking.bookingCode,
              idempotencyKey: `${bookingId}_return_redemption`,
              description: `Redeemed ${pointsDeducted} pts (KES ${loyaltyDiscount} discount) on return #${booking.bookingCode}`,
              balanceBefore: currentPoints,
              balanceAfter: currentPoints - pointsDeducted,
              createdAt: FieldValue.serverTimestamp(),
            });
          }
        } else if (booking.customerPhone) {
          const newCustRef = customersCollection.doc();
          targetCustomerId = newCustRef.id;
          const newLifetime = loyaltyPointsEarned;
          transaction.set(newCustRef, {
            id: newCustRef.id,
            businessId: bookingBusinessId,
            name: booking.customerName || 'Customer',
            phone: booking.customerPhone,
            registrationNumber: booking.registrationNumber || booking.customerRegNumber || null,
            totalRentals: 1,
            totalSpent: finalTotalFare,
            totalMinutesRidden: roundedMins,
            loyaltyPoints: loyaltyPointsEarned,
            lifetimePoints: newLifetime,
            membershipTier: calculateTier(newLifetime),
            walletBalance: 0,
            lastRentalAt: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // 3.4b Write immutable loyalty transaction ledger entry
        if (loyaltyPointsEarned > 0) {
          const loyaltyLedgerRef = adminDb!.collection('loyaltyTransactions').doc();
          const idempotencyKey = `${bookingId}_ride_completion`;
          transaction.set(loyaltyLedgerRef, {
            id: loyaltyLedgerRef.id,
            businessId: bookingBusinessId,
            customerId: targetCustomerId || booking.customerId || '',
            customerName: booking.customerName || 'Customer',
            customerPhone: booking.customerPhone || '',
            type: 'EARN',
            points: loyaltyPointsEarned,
            source: isDaily ? 'completed_fullday_ride' : 'completed_hourly_ride',
            rideId: bookingId,
            bookingCode: booking.bookingCode,
            idempotencyKey,
            description: isDaily
              ? `Earned ${loyaltyPointsEarned} pts for completed full-day ride (#${booking.bookingCode})`
              : `Earned ${loyaltyPointsEarned} pts for ${roundedMins} min(s) ride (#${booking.bookingCode})`,
            balanceBefore: currentPoints,
            balanceAfter: newPoints,
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        // 3.5 Create Ledger Payment Record (if paid)
        if (isPaid && finalTotalFare > 0) {
          const paymentDocRef = paymentsCollection.doc();
          transaction.set(paymentDocRef, {
            id: paymentDocRef.id,
            businessId: bookingBusinessId,
            bookingId,
            customerId: booking.customerId || null,
            customerName: booking.customerName || 'Customer',
            amount: cashToPay,
            method: paymentMethodToRecord,
            reference: returnTxCode || '',
            transactionCode: returnTxCode || '',
            notes: pointsDeducted > 0
              ? `Return settlement: KES ${cashToPay} (${paymentMethodToRecord}) + ${pointsDeducted} pts (KES ${loyaltyDiscount} discount)`
              : (drinksTotal > 0 
                ? `Rental return + ${drinksList.map(d => `${d.quantity}x ${d.name}`).join(', ')}` 
                : 'Completed on rental return'),
            recordedBy: uid,
            status: 'COMPLETED',
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // 3.5 Generate Notification if damaged
        if (returnCondition && returnCondition.toLowerCase().includes('damage')) {
          const notifRef = notificationsCollection.doc();
          transaction.set(notifRef, {
            id: notifRef.id,
            businessId: bookingBusinessId,
            type: 'BIKE_DAMAGED',
            priority: 'HIGH',
            title: `Bike Returned with Damage: ${booking.bikeCode}`,
            message: `Bike ${booking.bikeCode} returned with condition '${returnCondition}' by ${booking.customerName}. Placed in maintenance.`,
            metadata: { bikeId: booking.bikeId, bookingId, customerId: booking.customerId },
            read: false,
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // 3.6 Write Immutable Audit Log on Fare Override
        const isOverridden = manualCandidate !== undefined && manualCandidate !== null && Number(manualCandidate) !== autoCalculatedFare;
        if (isOverridden) {
          const auditRef = adminDb!.collection('auditLogs').doc();
          transaction.set(auditRef, {
            id: auditRef.id,
            businessId: bookingBusinessId,
            action: 'FARE_OVERRIDE',
            performedByUid: uid,
            performedByEmail: callerEmail || 'operator@cycleflow.com',
            entityId: bookingId,
            details: {
              bookingCode: booking.bookingCode,
              bikeCode: booking.bikeCode,
              customerName: booking.customerName,
              autoCalculatedFare,
              overriddenFare: finalTotalFare,
              difference: finalTotalFare - autoCalculatedFare,
              returnNotes: returnNotes || '',
            },
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      });

      return NextResponse.json({ success: true, result: calculatedResult });
    }

    // ── add-drinks ──────────────────────────────────────────────────────────────
    if (action === 'add-drinks') {
      const { selectedDrinks, paid, paymentMethod } = args;

      const drinksList: Array<{ itemId?: string; name: string; quantity: number; unitPrice: number; total: number }> = 
        Array.isArray(selectedDrinks) ? selectedDrinks.filter((d: any) => d && d.name && Number(d.quantity) > 0) : [];

      if (drinksList.length === 0) {
        return NextResponse.json({ error: 'At least one drink or snack must be selected.' }, { status: 400 });
      }

      const addedDrinksTotal = Number(
        drinksList.reduce((sum, d) => sum + (Number(d.total) || (Number(d.quantity) * Number(d.unitPrice))), 0).toFixed(2)
      );

      let updatedBookingResult: any = null;

      await adminDb.runTransaction(async (transaction) => {
        // 1. ALL READS FIRST
        const bookingSnap = await transaction.get(bookingRef);
        if (!bookingSnap.exists) throw new Error('Booking not found.');

        const booking = bookingSnap.data()!;
        const bookingBusinessId = booking.businessId || callerBusinessId;

        if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify bookings for another organization.');
        }

        // Read inventory docs for stock check
        const invRefsWithDrinks: Array<{ ref: FirebaseFirestore.DocumentReference; drink: typeof drinksList[0] }> = [];
        for (const drink of drinksList) {
          if (drink.itemId) {
            const drinkRef = adminDb!.collection('businesses').doc(bookingBusinessId).collection('inventory').doc(drink.itemId);
            invRefsWithDrinks.push({ ref: drinkRef, drink });
          }
        }

        const invSnaps = await Promise.all(
          invRefsWithDrinks.map((i) => transaction.get(i.ref) as Promise<FirebaseFirestore.DocumentSnapshot>)
        );

        // Verify stock availability
        for (let idx = 0; idx < invSnaps.length; idx++) {
          const snap = invSnaps[idx];
          const drink = invRefsWithDrinks[idx].drink;
          if (snap.exists) {
            const invData = snap.data()!;
            const available = invData.remainingStock ?? 0;
            if (available < drink.quantity) {
              throw new Error(`Insufficient stock for "${drink.name}". Available: ${available}, requested: ${drink.quantity}`);
            }
          }
        }

        // 2. MERGE ATTACHED DRINKS
        const existingDrinks: Array<{ itemId?: string; name: string; quantity: number; unitPrice: number; total: number }> = 
          Array.isArray(booking.attachedDrinks) ? [...booking.attachedDrinks] : [];

        for (const newDrink of drinksList) {
          const matchIdx = existingDrinks.findIndex(
            (e) => (newDrink.itemId && e.itemId === newDrink.itemId) || e.name.toLowerCase() === newDrink.name.toLowerCase()
          );
          if (matchIdx >= 0) {
            const existingItem = existingDrinks[matchIdx];
            const updatedQty = existingItem.quantity + newDrink.quantity;
            existingDrinks[matchIdx] = {
              ...existingItem,
              quantity: updatedQty,
              total: Number((updatedQty * existingItem.unitPrice).toFixed(2)),
            };
          } else {
            existingDrinks.push({
              itemId: newDrink.itemId,
              name: newDrink.name,
              quantity: newDrink.quantity,
              unitPrice: newDrink.unitPrice,
              total: Number((newDrink.quantity * newDrink.unitPrice).toFixed(2)),
            });
          }
        }

        const updatedDrinksTotal = Number(((booking.drinksTotal || 0) + addedDrinksTotal).toFixed(2));
        const currentFare = typeof booking.totalFare === 'number' ? booking.totalFare : (booking.amountExpected || 0);
        const updatedTotalFare = Number((currentFare + addedDrinksTotal).toFixed(2));

        const isPaid = paid === true;
        const currentAmountPaid = typeof booking.amountPaid === 'number' 
          ? booking.amountPaid 
          : (booking.paymentStatus === 'PAID' ? currentFare : 0);
        const newAmountPaid = isPaid ? Number((currentAmountPaid + addedDrinksTotal).toFixed(2)) : currentAmountPaid;
        const finalPaymentStatus = newAmountPaid >= updatedTotalFare 
          ? 'PAID' 
          : (booking.bookingStatus === 'COMPLETED' && !isPaid ? 'PENDING' : booking.paymentStatus);

        // 3. ALL WRITES AFTER READS
        const rawDrinkRef = typeof args.paymentReference === 'string' ? args.paymentReference.trim().toUpperCase() : '';
        transaction.update(bookingRef, {
          attachedDrinks: existingDrinks,
          drinksTotal: updatedDrinksTotal,
          totalFare: updatedTotalFare,
          amountPaid: newAmountPaid,
          paymentStatus: finalPaymentStatus,
          ...(isPaid && rawDrinkRef
            ? {
                paymentReference: booking.paymentReference || rawDrinkRef,
                transactionCode: booking.transactionCode || rawDrinkRef,
                mpesaReceiptNumber: booking.mpesaReceiptNumber || rawDrinkRef,
              }
            : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });

        // Decrement inventory stock
        for (const { ref, drink } of invRefsWithDrinks) {
          transaction.update(ref, {
            remainingStock: FieldValue.increment(-Number(drink.quantity)),
            stockOutTotal: FieldValue.increment(Number(drink.quantity)),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // Record payment in payments collection if marked paid
        if (isPaid) {
          const paymentDocRef = adminDb!.collection('payments').doc();
          transaction.set(paymentDocRef, {
            id: paymentDocRef.id,
            businessId: bookingBusinessId,
            bookingId,
            bookingCode: booking.bookingCode,
            customerId: booking.customerId,
            customerName: booking.customerName,
            customerPhone: booking.customerPhone,
            amount: addedDrinksTotal,
            method: paymentMethod || 'cash',
            reference: rawDrinkRef || '',
            transactionCode: rawDrinkRef || '',
            type: 'booking_drinks',
            category: 'drink',
            status: 'COMPLETED',
            notes: `Refreshments added to booking ${booking.bookingCode}: ${drinksList.map(d => `${d.name} x${d.quantity}`).join(', ')}`,
            createdAt: FieldValue.serverTimestamp(),
            timestamp: FieldValue.serverTimestamp(),
          });
        }

        updatedBookingResult = {
          totalFare: updatedTotalFare,
          drinksTotal: updatedDrinksTotal,
          attachedDrinks: existingDrinks,
          paymentStatus: finalPaymentStatus,
          amountPaid: newAmountPaid,
        };
      });

      return NextResponse.json({ success: true, result: updatedBookingResult });
    }

    // ── cancel-swap ─────────────────────────────────────────────────────────────
    if (action === 'cancel-swap') {
      const { 
        paid, 
        paymentMethod = 'cash', 
        swapNotes = '', 
        bikeIsOkay = false,
        defectReason = '',
        replacementBikeId = null,
      } = args;

      let swapResult: any = null;

      await adminDb.runTransaction(async (transaction) => {
        // 1. ALL READS FIRST
        const bookingSnap = await transaction.get(bookingRef);
        if (!bookingSnap.exists) throw new Error('Booking not found.');

        const booking = bookingSnap.data()!;
        const bookingBusinessId = booking.businessId || callerBusinessId;

        if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify bookings for another organization.');
        }

        if (booking.bookingStatus !== 'ACTIVE') {
          throw new Error('Can only swap or cancel ACTIVE rentals.');
        }

        // Policy Rule: A user cannot cancel a second time after this first swap
        if (booking.isSwappedBooking) {
          throw new Error('Policy Restriction: This ride is already a replacement ride from a previous swap. A second cancellation or swap is not permitted.');
        }

        const bikeRef = bikesCollection.doc(booking.bikeId);
        const customerRef = customersCollection.doc(booking.customerId);
        const bizRef = adminDb!.collection('businesses').doc(bookingBusinessId);
        const tenantCounterRef = adminDb!.collection('businesses').doc(bookingBusinessId).collection('settings').doc('counters');

        const reads: Promise<any>[] = [
          transaction.get(bikeRef),
          transaction.get(customerRef),
          transaction.get(bizRef),
          transaction.get(tenantCounterRef),
        ];

        let replBikeRef: FirebaseFirestore.DocumentReference | null = null;
        if (replacementBikeId) {
          replBikeRef = bikesCollection.doc(replacementBikeId);
          reads.push(transaction.get(replBikeRef));
        }

        const results = await Promise.all(reads);
        const bikeSnap = results[0];
        const custSnap = results[1];
        const bizSnap = results[2];
        const counterSnap = results[3];
        const replBikeSnap = replacementBikeId ? results[4] : null;

        if (replacementBikeId) {
          if (!replBikeSnap || !replBikeSnap.exists) {
            throw new Error('Selected replacement bike does not exist.');
          }
          const replBikeData = replBikeSnap.data()!;
          if (replBikeData.status !== 'AVAILABLE') {
            throw new Error(`Replacement bike ${replBikeData.bikeCode} is not available (current status: ${replBikeData.status}).`);
          }
        }

        // 2. ALL COMPUTATIONS
        const returnDate = new Date();
        const start = booking.actualStartAt?.toDate 
          ? booking.actualStartAt.toDate() 
          : (booking.scheduledStartAt?.toDate ? booking.scheduledStartAt.toDate() : new Date());

        const diffMs = Math.max(0, returnDate.getTime() - start.getTime());
        const elapsedMinutes = Math.max(0, diffMs / 60000);
        const originalMinutes = Math.round(elapsedMinutes);
        const isFree = originalMinutes <= 10;
        const isDaily = booking.rentalType === 'daily';

        let finalFare = 0;
        let cutMinutes = 0;
        let cancellationType: 'free_swap' | 'partial_swap' = 'free_swap';

        if (isFree) {
          // Under 10 min: Free cancellation, zero charge, counters not bumped
          finalFare = 0;
          cutMinutes = originalMinutes;
          cancellationType = 'free_swap';
        } else {
          // Over 10 min: Cut elapsed time in half, charge half fare
          cutMinutes = Math.max(1, Math.round(originalMinutes / 2));
          cancellationType = 'partial_swap';
          
          const fullFareCalc = calculateFare(start, returnDate, isDaily);
          finalFare = Math.max(1, Math.round(fullFareCalc.totalFare / 2));
        }

        const isPaid = isFree ? true : (paid !== false);
        const shouldSendToMaintenance = !bikeIsOkay;

        swapResult = {
          isFree,
          originalMinutes,
          cutMinutes,
          totalFare: finalFare,
          cancellationType,
          bookingId,
          customerId: booking.customerId,
          customerName: booking.customerName,
          customerPhone: booking.customerPhone,
          customerRegNumber: booking.registrationNumber || booking.customerRegNumber || null,
          sentToMaintenance: shouldSendToMaintenance,
        };

        // 3. ALL WRITES
        // 3.1 Update Booking
        const cancellationNoteText = isFree
          ? `Free swap / cancel within 10-minute grace window (${originalMinutes} min elapsed). No charge.`
          : `Bike swap / partial cancel: Ridden for ${originalMinutes} mins, time cut halfway to ${cutMinutes} mins. Charged 50% fare: KES ${finalFare}.`;

        const fullNotes = swapNotes 
          ? `${cancellationNoteText} Note: ${swapNotes}` 
          : cancellationNoteText;

        transaction.update(bookingRef, {
          actualReturnAt: Timestamp.fromDate(returnDate),
          bookingStatus: 'CANCELLED',
          cancellationType,
          totalFare: finalFare,
          amountPaid: isPaid ? finalFare : 0,
          paymentStatus: isPaid ? 'PAID' : 'PENDING',
          durationMinutes: cutMinutes,
          originalDurationMinutes: originalMinutes,
          returnNotes: fullNotes,
          notes: booking.notes ? `${booking.notes}\n[Swap]: ${fullNotes}` : fullNotes,
          updatedAt: FieldValue.serverTimestamp(),
        });

        // 3.2 Update Old Bike
        const bikeNewStatus = shouldSendToMaintenance ? 'MAINTENANCE' : 'AVAILABLE';
        const bikeConditionNote = shouldSendToMaintenance 
          ? `Defect reported on swap: ${defectReason || 'Customer reported bike defect'}`
          : 'Good condition';

        if (bikeSnap.exists) {
          const bikeData = bikeSnap.data()!;
          const bikeUpdates: Record<string, any> = {
            status: bikeNewStatus,
            condition: bikeConditionNote,
            updatedAt: FieldValue.serverTimestamp(),
          };

          // If charged (>10 mins), update rental count and revenue
          if (!isFree) {
            bikeUpdates.totalRentals = (bikeData.totalRentals || 0) + 1;
            bikeUpdates.totalRevenue = (bikeData.totalRevenue || 0) + finalFare;
          }

          transaction.update(bikeRef, bikeUpdates);
        }

        // 3.3 CREATE MAINTENANCE TICKET IF SENT TO MAINTENANCE (Fixes missing records!)
        if (shouldSendToMaintenance) {
          const maintDocRef = adminDb!.collection('maintenance').doc();
          transaction.set(maintDocRef, {
            id: maintDocRef.id,
            businessId: bookingBusinessId,
            bikeId: booking.bikeId,
            bikeCode: booking.bikeCode,
            bikeName: booking.bikeName,
            issue: defectReason ? `Swapped Bike Defect: ${defectReason}` : 'Swapped Bike Defect / Complaint',
            description: `Customer ${booking.customerName} swapped bike ${booking.bikeCode} on booking ${booking.bookingCode}. Reason: ${defectReason || 'Customer reported bike was not good'}.`,
            estimatedCompletionDate: null,
            dateReported: FieldValue.serverTimestamp(),
            dateStarted: null,
            dateCompleted: null,
            status: 'OPEN',
            partsUsed: [],
            laborCost: 0,
            partsCost: 0,
            totalCost: 0,
            notes: fullNotes,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          // Also create system notification
          const notifRef = notificationsCollection.doc();
          transaction.set(notifRef, {
            id: notifRef.id,
            businessId: bookingBusinessId,
            type: 'MAINTENANCE',
            priority: 'HIGH',
            title: `Bike Sent to Maintenance from Swap: ${booking.bikeCode}`,
            message: `Bike ${booking.bikeCode} was swapped by ${booking.customerName} and placed in maintenance: "${defectReason || 'Defect reported'}". Open ticket created.`,
            metadata: { bikeId: booking.bikeId, bookingId, customerId: booking.customerId, maintenanceId: maintDocRef.id },
            read: false,
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // 3.4 Update Customer if charged
        if (!isFree && custSnap.exists) {
          const custData = custSnap.data()!;
          transaction.update(customerRef, {
            totalRentals: (custData.totalRentals || 0) + 1,
            totalSpent: (custData.totalSpent || 0) + finalFare,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // 3.5 If charged and paid, record in payments ledger
        if (!isFree && isPaid && finalFare > 0) {
          const paymentDocRef = paymentsCollection.doc();
          transaction.set(paymentDocRef, {
            id: paymentDocRef.id,
            businessId: bookingBusinessId,
            bookingId,
            customerId: booking.customerId,
            customerName: booking.customerName,
            amount: finalFare,
            method: paymentMethod || 'cash',
            reference: '',
            notes: `50% Fare for bike swap: ${booking.bikeCode} (${originalMinutes} min ride cut to ${cutMinutes} min)`,
            recordedBy: uid,
            status: 'COMPLETED',
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // 3.6 Create Replacement Booking if replacementBikeId was chosen
        if (replacementBikeId && replBikeSnap && replBikeRef) {
          const replBike = replBikeSnap.data()!;
          const bizData = bizSnap.exists ? bizSnap.data() : null;
          const codePrefix = bizData?.codePrefix || (bookingBusinessId === 'swift-pedals' ? 'SP' : 'BK');

          let nextBookingCount = 1001;
          if (counterSnap && counterSnap.exists) {
            const data = counterSnap.data();
            nextBookingCount = (data?.bookings || 1000) + 1;
          }

          const newBookingCode = `BK-${codePrefix}-${String(nextBookingCount).padStart(4, '0')}`;
          const newBookingRef = bookingsCollection.doc();

          transaction.set(newBookingRef, {
            id: newBookingRef.id,
            businessId: bookingBusinessId,
            bookingCode: newBookingCode,
            customerId: booking.customerId,
            customerName: booking.customerName,
            customerPhone: booking.customerPhone,
            customerEmail: booking.customerEmail || null,
            registrationNumber: booking.registrationNumber || booking.customerRegNumber || null,
            customerRegNumber: booking.registrationNumber || booking.customerRegNumber || null,
            bikeId: replacementBikeId,
            bikeCode: replBike.bikeCode,
            bikeName: replBike.name,
            scheduledStartAt: Timestamp.fromDate(returnDate),
            actualStartAt: Timestamp.fromDate(returnDate),
            actualReturnAt: null,
            bookingStatus: 'ACTIVE',
            paymentStatus: 'PENDING',
            hourlyRate: replBike.hourlyRate || booking.hourlyRate || 50,
            dailyRate: 300,
            rentalType: booking.rentalType || 'hourly',
            durationMinutes: null,
            totalFare: null,
            notes: `Replacement ride swapped from previous booking #${booking.bookingCode} (${booking.bikeCode}).`,
            isSwappedBooking: true, // Prevents second swap
            swappedFromBookingCode: booking.bookingCode,
            confirmedBy: uid,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          // Mark replacement bike as RENTED
          transaction.update(replBikeRef, {
            status: 'RENTED',
            updatedAt: FieldValue.serverTimestamp(),
          });

          // Increment booking counter
          transaction.set(tenantCounterRef, { bookings: nextBookingCount, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

          swapResult.replacementBooking = {
            id: newBookingRef.id,
            bookingCode: newBookingCode,
            bikeCode: replBike.bikeCode,
            bikeName: replBike.name,
          };
        }

        // 3.7 Write Immutable Audit Log for the Swap
        const auditRef = adminDb!.collection('auditLogs').doc();
        transaction.set(auditRef, {
          id: auditRef.id,
          businessId: bookingBusinessId,
          action: 'BIKE_SWAP_CANCELLATION',
          performedByUid: uid,
          performedByEmail: callerEmail || 'operator@cycleflow.com',
          entityId: bookingId,
          details: {
            bookingCode: booking.bookingCode,
            bikeCode: booking.bikeCode,
            customerName: booking.customerName,
            isFree,
            originalMinutes,
            cutMinutes,
            totalFare: finalFare,
            sentToMaintenance: shouldSendToMaintenance,
            defectReason: defectReason || null,
            replacementBikeId: replacementBikeId || null,
            replacementBookingCode: swapResult.replacementBooking?.bookingCode || null,
            notes: fullNotes,
          },
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      return NextResponse.json({ success: true, result: swapResult });
    }

    // ── cancel-booking ──────────────────────────────────────────────────────────
    if (action === 'cancel-booking') {
      await adminDb.runTransaction(async (transaction) => {
        // 1. ALL READS FIRST
        const bookingSnap = await transaction.get(bookingRef);
        if (!bookingSnap.exists) throw new Error('Booking not found.');

        const booking = bookingSnap.data()!;
        const bookingBusinessId = booking.businessId || callerBusinessId;

        if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot cancel bookings for another organization.');
        }

        if (booking.bookingStatus === 'COMPLETED') {
          throw new Error('Cannot cancel completed rentals.');
        }

        // Restriction: User cannot cancel a second time after swap
        if (booking.isSwappedBooking) {
          throw new Error('Policy Restriction: This ride is already a replacement ride from a previous swap. A second cancellation or swap is not permitted.');
        }

        const isReservation = ['PENDING', 'SCHEDULED', 'CONFIRMED'].includes(booking.bookingStatus);
        const reason = body.cancellationReason || body.reason || (isReservation ? 'Reservation released by station staff/admin' : 'Cancelled by staff/admin');

        const bikeRef = bikesCollection.doc(booking.bikeId);
        const bikeSnap = await transaction.get(bikeRef);

        // 2. ALL WRITES SECOND
        transaction.update(bookingRef, {
          bookingStatus: 'CANCELLED',
          cancelledBy: uid,
          cancellationReason: reason,
          notes: (booking.notes || '') + ` [Cancelled: ${reason}]`,
          updatedAt: FieldValue.serverTimestamp(),
        });

        const bikeUpdates: Record<string, any> = { updatedAt: FieldValue.serverTimestamp() };
        if (bikeSnap.exists) {
          const bData = bikeSnap.data()!;
          if (['RENTED', 'RESERVED', 'GROUP_RIDE_RESERVED'].includes(bData.status)) {
            // Verify bike assignment belongs to this booking before releasing
            if (!bData.currentBookingId || bData.currentBookingId === bookingId) {
              bikeUpdates.status = 'AVAILABLE';
              bikeUpdates.currentBookingId = null;
            }
          }
        }
        if (booking.scheduledDate) {
          bikeUpdates.scheduledDates = FieldValue.arrayRemove(booking.scheduledDate);
        }
        if (bikeSnap.exists) {
          transaction.update(bikeRef, bikeUpdates);
        }
      });

      return NextResponse.json({ success: true });
    }

    // ── start-ride (Check-in from reservation) ──────────────────────────────
    if (action === 'start-ride' || action === 'check-in') {
      await adminDb.runTransaction(async (transaction) => {
        // 1. ALL READS FIRST
        const bookingSnap = await transaction.get(bookingRef);
        if (!bookingSnap.exists) throw new Error('Booking not found.');

        const booking = bookingSnap.data()!;
        const bookingBusinessId = booking.businessId || callerBusinessId;

        // Verify tenant boundary
        if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify bookings for another organization.');
        }

        if (booking.bookingStatus === 'EXPIRED') {
          throw new Error('This reservation has expired and can no longer be used to start a ride.');
        }
        if (booking.bookingStatus === 'ACTIVE') {
          throw new Error('This ride is already active.');
        }
        if (booking.bookingStatus === 'CANCELLED') {
          throw new Error('This reservation was cancelled and cannot be started.');
        }
        if (!['PENDING', 'SCHEDULED', 'CONFIRMED'].includes(booking.bookingStatus)) {
          throw new Error(`Cannot start ride with status '${booking.bookingStatus}'.`);
        }

        const bikeRef = bikesCollection.doc(booking.bikeId);
        const bikeSnap = await transaction.get(bikeRef);
        if (!bikeSnap.exists) throw new Error('Reserved bike not found in fleet registry.');
        const bikeData = bikeSnap.data()!;

        // 2. CHECK AUTHORITATIVE SERVER-TIME EXPIRATION
        const nowMs = Date.now();
        if (
          booking.rentalType !== 'daily' &&
          booking.reservationExpiresAt &&
          booking.reservationExpiresAt.toMillis() <= nowMs
        ) {
          // Atomically transition reservation to EXPIRED
          transaction.update(bookingRef, {
            bookingStatus: 'EXPIRED',
            expiredAt: FieldValue.serverTimestamp(),
            notes: (booking.notes || '') + ' [Auto-expired: Start ride rejected because reservation window elapsed]',
            updatedAt: FieldValue.serverTimestamp(),
          });

          // Safely release the bike ONLY if still reserved by this booking
          if (
            bikeData.status === 'RESERVED' &&
            (!bikeData.currentBookingId || bikeData.currentBookingId === bookingId)
          ) {
            transaction.update(bikeRef, {
              status: 'AVAILABLE',
              currentBookingId: null,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }

          throw new Error('This reservation has expired and can no longer be used to start a ride.');
        }

        // 3. STRICT SERVER-SIDE PIN VERIFICATION
        if (booking.reservationPin) {
          const enteredPin = body.pin ? String(body.pin).trim() : '';
          if (!enteredPin) {
            throw new Error('Station PIN required. Please ask the rider for the PIN displayed on their reservation pass.');
          }
          if (enteredPin !== String(booking.reservationPin).trim()) {
            throw new Error('Invalid Station PIN. Ask the rider for the PIN displayed on their reservation pass.');
          }
        }

        // 4. VERIFY BIKE AVAILABILITY & TENANT BOUNDARY
        if (bikeData.businessId !== bookingBusinessId) {
          throw new Error('Security violation: Bike does not belong to this organization.');
        }
        if (bikeData.status === 'RENTED') {
          throw new Error(`Bike ${bikeData.bikeCode} is already actively rented by another rider.`);
        }
        if (bikeData.status === 'MAINTENANCE') {
          throw new Error(`Bike ${bikeData.bikeCode} is currently under maintenance and cannot be checked out.`);
        }

        // 5. ATOMIC WRITES: Transition to ACTIVE rental
        transaction.update(bookingRef, {
          bookingStatus: 'ACTIVE',
          actualStartAt: FieldValue.serverTimestamp(),
          claimedAt: FieldValue.serverTimestamp(),
          pinUsedAt: FieldValue.serverTimestamp(),
          startedBy: uid,
          updatedAt: FieldValue.serverTimestamp(),
        });

        const bikeUpdates: Record<string, any> = {
          status: 'RENTED',
          currentBookingId: bookingId,
          updatedAt: FieldValue.serverTimestamp(),
        };
        if (booking.scheduledDate) {
          bikeUpdates.scheduledDates = FieldValue.arrayRemove(booking.scheduledDate);
        }

        transaction.update(bikeRef, bikeUpdates);
      });

      return NextResponse.json({ success: true, message: 'Ride successfully activated.' });
    }

    return NextResponse.json({ error: 'Bad Request: Unknown action' }, { status: 400 });
  } catch (error: any) {
    console.error('Update booking action error:', error);
    return NextResponse.json({ error: error.message || 'An error occurred during booking state modification' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  ctx: RouteContext<'/api/bookings/[id]'>
) {
  try {
    const { id: bookingId } = await ctx.params;

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_BOOKINGS',
    });
    if (errorResponse) return errorResponse;

    const { businessId: callerBusinessId, isPlatformAdmin } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const bookingRef = adminDb.collection('bookings').doc(bookingId);
    const bookingSnap = await bookingRef.get();
    if (!bookingSnap.exists) {
      return NextResponse.json({ error: 'Booking not found.' }, { status: 404 });
    }

    const booking = bookingSnap.data()!;
    const bookingBusinessId = booking.businessId || callerBusinessId;

    if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
      return NextResponse.json({ error: 'Forbidden: You cannot delete bookings for another organization.' }, { status: 403 });
    }

    const batch = adminDb.batch();

    // If the booking is holding or reserving a bike, return the bike to AVAILABLE
    if (booking.bikeId) {
      const bikeRef = adminDb.collection('bikes').doc(booking.bikeId);
      const bikeSnap = await bikeRef.get();
      if (bikeSnap.exists) {
        const bikeData = bikeSnap.data()!;
        const isAssigned = !bikeData.currentBookingId || bikeData.currentBookingId === bookingId;
        const bikeUpdates: Record<string, any> = { updatedAt: FieldValue.serverTimestamp() };

        if (['RENTED', 'RESERVED', 'GROUP_RIDE_RESERVED'].includes(bikeData.status) && isAssigned) {
          bikeUpdates.status = 'AVAILABLE';
          bikeUpdates.currentBookingId = null;
          bikeUpdates.reservedForGroupRideId = FieldValue.delete();
          bikeUpdates.reservedForGroupRideTitle = FieldValue.delete();
          bikeUpdates.reservedRiderName = FieldValue.delete();
          bikeUpdates.reservedRiderPhone = FieldValue.delete();
          bikeUpdates.reservedRideStartAt = FieldValue.delete();
        } else if (bikeData.currentBookingId === bookingId) {
          bikeUpdates.currentBookingId = null;
          if (['RESERVED', 'GROUP_RIDE_RESERVED'].includes(bikeData.status)) {
            bikeUpdates.status = 'AVAILABLE';
          }
        }

        if (booking.scheduledDate) {
          bikeUpdates.scheduledDates = FieldValue.arrayRemove(booking.scheduledDate);
        }

        if (Object.keys(bikeUpdates).length > 1) {
          batch.update(bikeRef, bikeUpdates);
        }
      }
    }

    batch.delete(bookingRef);
    await batch.commit();
    return NextResponse.json({ success: true, message: 'Booking deleted successfully.' });
  } catch (error: any) {
    console.error('Delete booking error:', error);
    return NextResponse.json({ error: error.message || 'An error occurred while deleting booking' }, { status: 500 });
  }
}
