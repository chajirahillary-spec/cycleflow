import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { calculateFare } from '@/lib/pricing';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { getLoyaltyConfig, calculateTier, calculateRideLoyaltyPoints } from '@/lib/loyaltyEngine';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';
import {
  ConflictSettlementError,
  commitBookingSettlementInTx,
  prepareBookingSettlementInTx,
} from '@/lib/payments/settleBooking';
import { prepareReceiptCounterInTx } from '@/lib/receipts/issueReceipt';
import type { Permission } from '@/lib/permissions';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import {
  isRealMpesaReceipt,
  MPESA_RECEIPT_REGEX,
  normalizeMpesaReceipt,
  sanitizeMpesaReceipt,
} from '@/lib/mpesa/receipt';
import {
  assertGroupPermissionOrLog,
  hasAuthPermission,
  HttpError,
} from '@/lib/groupCheckoutAuth';

type RouteContext<T> = { params: Promise<{ id: string }> };

const SINGLE_ACTION_PERMISSION: Record<string, Permission> = {
  'confirm-payment': 'RECORD_PAYMENT',
  'attach-mpesa-receipt': 'RECORD_PAYMENT',
  'return-bike': 'RETURN_BOOKING',
  'extend-return': 'UPDATE_BOOKING',
  'add-drinks': 'UPDATE_BOOKING',
  'cancel-swap': 'UPDATE_BOOKING',
  'cancel-booking': 'CANCEL_BOOKING',
  'start-ride': 'CREATE_BOOKING',
  'check-in': 'CREATE_BOOKING',
};

const GROUP_LINKED_ACTION_PERMISSIONS: Record<string, Permission[]> = {
  'confirm-payment': ['GROUP_CHECKOUT_VIEW', 'RECORD_PAYMENT'],
  'attach-mpesa-receipt': ['GROUP_CHECKOUT_VIEW', 'RECORD_PAYMENT'],
  'return-bike': ['GROUP_CHECKOUT_VIEW', 'GROUP_CHECKOUT_RETURN'],
  'extend-return': ['GROUP_CHECKOUT_VIEW', 'UPDATE_BOOKING'],
  'add-drinks': ['GROUP_CHECKOUT_VIEW', 'UPDATE_BOOKING'],
  'cancel-swap': ['GROUP_CHECKOUT_VIEW', 'UPDATE_BOOKING'],
  'cancel-booking': ['GROUP_CHECKOUT_VIEW', 'CANCEL_BOOKING'],
  'start-ride': ['GROUP_CHECKOUT_VIEW', 'GROUP_CHECKOUT_DISPATCH'],
  'check-in': ['GROUP_CHECKOUT_VIEW', 'GROUP_CHECKOUT_DISPATCH'],
};

export async function PATCH(
  req: NextRequest,
  ctx: RouteContext<'/api/bookings/[id]'>
) {
  try {
    const { id: bookingId } = await ctx.params;

    const rateCheck = rateLimit(req, { limit: 60, windowMs: 60000, keyPrefix: 'booking-patch' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const clonedBody = await req.clone().json().catch(() => ({}));
    const preAction = typeof clonedBody?.action === 'string' ? clonedBody.action : '';
    const isSettlementAction = ['confirm-payment', 'attach-mpesa-receipt', 'return-bike'].includes(preAction);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      orgAccessMode: isSettlementAction ? 'SETTLE_EXISTING_RENTAL' : 'OPERATION',
    });
    if (errorResponse) return errorResponse;

    const { businessId: callerBusinessId, uid, email: callerEmail, isPlatformAdmin } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const body = await req.json();
    const { action, ...args } = body;

    if (!action || typeof action !== 'string') {
      return NextResponse.json({ error: 'Bad Request: Missing action' }, { status: 400 });
    }

    const singlePermission = SINGLE_ACTION_PERMISSION[action];
    const groupPermissions = GROUP_LINKED_ACTION_PERMISSIONS[action];
    if (!singlePermission || !groupPermissions) {
      return NextResponse.json({ error: 'Bad Request: Unknown action' }, { status: 400 });
    }

    const bookingsCollection = adminDb.collection('bookings');
    const bookingRef = bookingsCollection.doc(bookingId);

    // Pre-check tenant isolation & single vs group-checkout RBAC before any transaction writes
    const preBookingSnap = await bookingRef.get();
    if (!preBookingSnap.exists) {
      return NextResponse.json({ error: 'Booking not found.' }, { status: 404 });
    }
    const preBooking = preBookingSnap.data()!;
    const preBookingBusinessId = preBooking.businessId || callerBusinessId;
    if (!isPlatformAdmin && preBookingBusinessId !== callerBusinessId) {
      return NextResponse.json(
        { error: 'Forbidden: You cannot modify bookings for another organization.' },
        { status: 403 }
      );
    }

    if (
      authContext!.businessLifecycleStatus === 'SUSPENDED' &&
      !isPlatformAdmin &&
      !['ACTIVE', 'PAYMENT_PENDING'].includes(String(preBooking.bookingStatus || '').toUpperCase())
    ) {
      return NextResponse.json(
        {
          error: 'Organization is suspended. Only settlement or return of pre-existing active rentals is permitted.',
          code: 'ORG_SUSPENDED',
        },
        { status: 403 }
      );
    }

    if (preBooking.groupCheckoutId) {
      for (const reqPerm of groupPermissions) {
        const denied = await assertGroupPermissionOrLog(authContext!, reqPerm, {
          action,
          bookingId,
          groupCheckoutId: preBooking.groupCheckoutId,
          businessId: preBookingBusinessId,
        });
        if (denied) return denied;
      }
    } else if (!hasAuthPermission(authContext!, singlePermission)) {
      return NextResponse.json(
        { error: `Forbidden: Missing required permission '${singlePermission}' for action '${action}'.` },
        { status: 403 }
      );
    }

    const bikesCollection = adminDb.collection('bikes');
    const customersCollection = adminDb.collection('customers');
    const notificationsCollection = adminDb.collection('notifications');
    const paymentsCollection = adminDb.collection('payments');

    // ── confirm-payment ─────────────────────────────────────────────────────────
    if (action === 'confirm-payment') {
      let loyaltyRewards: any[] = [];
      let loyaltyRules: any[] = [];
      try {
        const config = await getLoyaltyConfig(preBookingBusinessId);
        loyaltyRewards = config.rewards || [];
        loyaltyRules = config.rules || [];
      } catch {
        /* non-blocking */
      }

      const settlementResult = await adminDb.runTransaction(async (transaction) => {
        const [bookingSnap, customerState] = await Promise.all([
          transaction.get(bookingRef),
          prepareBookingSettlementInTx(
            transaction,
            preBookingBusinessId,
            bookingId,
            preBooking.customerId,
            preBooking.customerPhone
          ),
        ]);

        if (!bookingSnap.exists) throw new Error('Booking not found.');

        const booking = bookingSnap.data()!;
        const bookingBusinessId = booking.businessId || callerBusinessId;
        if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify bookings for another organization.');
        }

        if (
          booking.bookingStatus !== 'COMPLETED' &&
          booking.bookingStatus !== 'PAYMENT_PENDING' &&
          booking.bookingStatus !== 'PENDING'
        ) {
          throw new Error('Payment confirmation is only for completed or pending rentals.');
        }

        return commitBookingSettlementInTx(transaction, {
          businessId: bookingBusinessId,
          bookingId,
          bookingRef,
          booking,
          customerState,
          amountReceived: args.amountReceived,
          paymentMethod: args.paymentMethod || 'cash',
          mpesaReceiptNumber:
            (args.paymentMethod || 'cash') === 'mpesa' ? args.paymentReference || null : null,
          redeemLoyalty: Boolean(args.redeemLoyalty),
          pointsToRedeem: Number(args.pointsToRedeem) || 0,
          loyaltyDiscountAmount: Number(args.loyaltyDiscountAmount) || 0,
          loyaltyRewards,
          loyaltyRules,
          recordedBy: uid,
          notes: args.notes || 'Desk payment confirmed',
          idempotencyKey: typeof args.idempotencyKey === 'string' ? args.idempotencyKey : undefined,
        });
      });

      return NextResponse.json({
        success: true,
        receiptNumber: settlementResult.receiptNumber,
        receiptId: settlementResult.receiptId,
        paymentId: settlementResult.paymentId,
        result: settlementResult,
      });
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
        const config = await getLoyaltyConfig(preBookingBusinessId);
        loyaltyRules = config.rules;
        loyaltyRewards = config.rewards || [];
      } catch { /* loyalty config fetch failure should not block return */ }

      await adminDb.runTransaction(async (transaction) => {
        // 1. ALL READS FIRST
        const [bookingSnap, customerState] = await Promise.all([
          transaction.get(bookingRef),
          prepareBookingSettlementInTx(
            transaction,
            preBookingBusinessId,
            bookingId,
            preBooking.customerId,
            preBooking.customerPhone
          ),
        ]);
        if (!bookingSnap.exists) throw new Error('Booking not found.');

        const booking = bookingSnap.data()!;
        const bookingBusinessId = booking.businessId || callerBusinessId;

        if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify bookings for another organization.');
        }

        if (booking.bookingStatus !== 'ACTIVE') {
          throw new Error('Can only return ACTIVE rentals.');
        }

        let groupCheckoutDocRef: FirebaseFirestore.DocumentReference | null = null;
        let existingGroupCheckoutData: FirebaseFirestore.DocumentData | null = null;
        if (booking.groupCheckoutId) {
          groupCheckoutDocRef = adminDb!.collection('groupCheckouts').doc(booking.groupCheckoutId);
          const groupSnap = await transaction.get(groupCheckoutDocRef);
          const confirmedAtMs = groupSnap.exists
            ? (groupSnap.data()?.leaderPresentConfirmedAt?.toMillis?.() ?? 0)
            : 0;
          const isPresenceFresh = Boolean(confirmedAtMs) && Date.now() - confirmedAtMs <= 30 * 60 * 1000;
          if (!isPresenceFresh && args.leaderPresentConfirmed !== true) {
            throw new Error('Group booking: the group leader must be confirmed physically present at the station before this bike can be returned.');
          }
          if (groupSnap.exists) {
            existingGroupCheckoutData = groupSnap.data() || null;
          }
        }

        const bikeRef = bikesCollection.doc(booking.bikeId);
        const bikeSnap = await transaction.get(bikeRef);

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
        const isManualFareOverride =
          manualCandidate !== undefined &&
          manualCandidate !== null &&
          manualCandidate !== '' &&
          !isNaN(Number(manualCandidate)) &&
          Number(manualCandidate) !== autoCalculatedFare;

        if (isManualFareOverride && !hasAuthPermission(authContext!, 'OVERRIDE_FARE')) {
          throw new Error("Forbidden: Missing required permission 'OVERRIDE_FARE' to override calculated fare.");
        }

        const finalTotalFare = (manualCandidate !== undefined && manualCandidate !== null && manualCandidate !== '' && !isNaN(Number(manualCandidate)))
          ? Number(Number(manualCandidate).toFixed(2))
          : autoCalculatedFare;

        const isPaid = paid !== false; // defaults to true unless explicitly false

        const rawReturnStatus = String(args.returnStatus || '').toUpperCase();
        const condLower = String(returnCondition || '').toLowerCase();
        const flaggedMaintenance =
          args.requiresMaintenance === true ||
          rawReturnStatus === 'DAMAGED' ||
          rawReturnStatus === 'INSPECTION' ||
          condLower.includes('damage') ||
          condLower.includes('maintenance') ||
          condLower.includes('flat') ||
          condLower.includes('issue') ||
          condLower.includes('broken') ||
          condLower.includes('inspection');
        const resolvedReturnConditionStatus: 'RETURNED' | 'DAMAGED' | 'INSPECTION' =
          rawReturnStatus === 'DAMAGED' || condLower.includes('damage') || condLower.includes('broken')
            ? 'DAMAGED'
            : rawReturnStatus === 'INSPECTION' || flaggedMaintenance
            ? 'INSPECTION'
            : 'RETURNED';
        const missingAccessories: string[] = Array.isArray(args.missingAccessories)
          ? args.missingAccessories.map((x: any) => String(x).trim()).filter(Boolean)
          : [];

        calculatedResult = {
          ...result,
          baseRentalFare,
          drinksTotal,
          extraFee,
          autoCalculatedFare,
          totalFare: finalTotalFare,
          manuallyOverridden: isManualFareOverride,
          returnStatus: resolvedReturnConditionStatus,
        };

        // 3. ALL WRITES AFTER READS
        const returnBookingCommon = {
          actualReturnAt: Timestamp.fromDate(returnDate),
          durationMinutes: result.durationMinutes,
          billableHours: result.billableHours,
          baseRentalFare,
          drinksTotal,
          ...(drinksList.length > 0 ? { attachedDrinks: drinksList } : {}),
          additionalFee: extraFee,
          totalFare: finalTotalFare,
          grossFare: finalTotalFare,
          returnCondition: returnCondition || 'Good condition',
          returnConditionStatus: resolvedReturnConditionStatus,
          missingAccessories,
          requiresMaintenance: flaggedMaintenance,
          returnNotes: returnNotes || '',
        };

        if (isPaid) {
          const settlementResult = commitBookingSettlementInTx(transaction, {
            businessId: bookingBusinessId,
            bookingId,
            bookingRef,
            booking,
            customerState,
            grossFareOverride: finalTotalFare,
            durationMinutesOverride: Math.round(result.durationMinutes),
            amountReceived: args.amountReceived,
            paymentMethod: args.paymentMethod || 'cash',
            mpesaReceiptNumber:
              (args.paymentMethod || 'cash') === 'mpesa' ? args.paymentReference || null : null,
            redeemLoyalty: Boolean(args.redeemLoyalty),
            pointsToRedeem: Number(args.pointsToRedeem) || 0,
            loyaltyDiscountAmount: Number(args.loyaltyDiscountAmount) || 0,
            loyaltyRewards,
            loyaltyRules,
            recordedBy: uid,
            notes:
              drinksTotal > 0
                ? `Rental return + ${drinksList.map((d) => `${d.quantity}x ${d.name}`).join(', ')}`
                : 'Completed on rental return',
            idempotencyKey: typeof args.idempotencyKey === 'string' ? args.idempotencyKey : undefined,
            bookingExtraUpdates: {
              ...returnBookingCommon,
              bookingStatus: 'COMPLETED',
            },
          });
          calculatedResult.receiptNumber = settlementResult.receiptNumber;
          calculatedResult.receiptId = settlementResult.receiptId;
          calculatedResult.paymentId = settlementResult.paymentId;
          calculatedResult.loyaltyEarned = settlementResult.pointsEarned;
        } else {
          // Unpaid return: record PAYMENT_PENDING / PARTIAL while preserving any already-recorded cash or wallet payments!
          const existingDiscount = Number(booking.loyaltyDiscountAmount) || 0;
          const existingCashPaid =
            booking.paidCashAmount !== undefined && booking.paidCashAmount !== null
              ? Number(booking.paidCashAmount) || 0
              : Math.max(0, (Number(booking.amountPaid) || 0) - existingDiscount);
          const netCollectible = Math.max(0, Number((finalTotalFare - existingDiscount).toFixed(2)));
          const remainingDue = Math.max(0, Number((netCollectible - existingCashPaid).toFixed(2)));
          transaction.update(bookingRef, {
            ...returnBookingCommon,
            bookingStatus: remainingDue <= 0.5 ? 'COMPLETED' : 'PAYMENT_PENDING',
            paymentStatus: remainingDue <= 0.5 ? 'PAID' : existingCashPaid > 0 ? 'PARTIAL' : 'PENDING',
            netCollectibleAmount: netCollectible,
            paidCashAmount: existingCashPaid,
            cashAmountPaid: existingCashPaid,
            outstandingBalance: remainingDue,
            amountPaid: Number((existingCashPaid + existingDiscount).toFixed(2)),
            loyaltyPointsEarned: 0,
            rentalStatsCounted: false,
            totalRentalsIncremented: false,
            ...(customerState.customerRef ? { customerId: customerState.customerRef.id } : {}),
            updatedAt: FieldValue.serverTimestamp(),
          });

          if (customerState.custSnap?.exists && customerState.customerRef) {
            transaction.update(customerState.customerRef, {
              lastRentalAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
          calculatedResult.loyaltyEarned = 0;
        }

        // Decrement stock for attached drinks/snacks from inventory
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

        // Update Bike
        if (bikeSnap.exists) {
          const bikeData = bikeSnap.data()!;
          const newStatus = flaggedMaintenance ? 'MAINTENANCE' : 'AVAILABLE';

          transaction.update(bikeRef, {
            status: newStatus,
            condition: returnCondition || bikeData.condition,
            totalRentals: (bikeData.totalRentals || 0) + 1,
            ...(isPaid ? { totalRevenue: (bikeData.totalRevenue || 0) + finalTotalFare } : {}),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // Update Parent Group Checkout tallies, returns entry, & leader presence
        if (groupCheckoutDocRef && existingGroupCheckoutData) {
          const existingReturns: any[] = Array.isArray(existingGroupCheckoutData.returns)
            ? existingGroupCheckoutData.returns
            : [];
          const filteredReturns = existingReturns.filter((r: any) => r.bookingId !== bookingId);
          const nextReturns = [
            ...filteredReturns,
            {
              bookingId,
              bikeId: booking.bikeId,
              bikeCode: booking.bikeCode,
              participantId: booking.participantId || null,
              participantName: booking.participantName || booking.customerName || null,
              outcome: resolvedReturnConditionStatus,
              condition: returnCondition || 'Good condition',
              missingAccessories,
              requiresMaintenance: flaggedMaintenance,
              notes: returnNotes || null,
              fare: finalTotalFare,
              at: Timestamp.fromDate(returnDate),
              verifiedBy: uid,
            },
          ];
          const nonLostCount = nextReturns.filter((r: any) => r.outcome !== 'LOST').length;
          const allAccountedFor =
            Array.isArray(existingGroupCheckoutData.bookingIds) &&
            existingGroupCheckoutData.bookingIds.length > 0 &&
            nextReturns.length >= existingGroupCheckoutData.bookingIds.length;

          transaction.update(groupCheckoutDocRef, {
            returns: nextReturns,
            returnedCount: nonLostCount,
            lostCount: nextReturns.filter((r: any) => r.outcome === 'LOST').length,
            ...(allAccountedFor && !existingGroupCheckoutData.completedAt
              ? { completedAt: FieldValue.serverTimestamp() }
              : {}),
            ...(existingGroupCheckoutData.leaderArrivedAt ? {} : { leaderArrivedAt: FieldValue.serverTimestamp() }),
            leaderPresentConfirmedAt: FieldValue.serverTimestamp(),
            leaderPresentConfirmedBy: uid,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        // 3.5 Generate Maintenance Ticket & Notification if damaged / inspection / maintenance needed
        if (flaggedMaintenance) {
          const maintRef = adminDb!.collection('maintenance').doc();
          transaction.set(maintRef, {
            id: maintRef.id,
            businessId: bookingBusinessId,
            bikeId: booking.bikeId,
            bikeCode: booking.bikeCode || null,
            bikeName: booking.bikeName || null,
            issueType: resolvedReturnConditionStatus === 'DAMAGED' ? 'Damage Report' : 'Post-Ride Inspection',
            description: `${returnCondition || 'Inspection required'}${returnNotes ? ` — ${returnNotes}` : ''}${missingAccessories.length ? ` (Missing: ${missingAccessories.join(', ')})` : ''}`,
            cost: extraFee || 0,
            status: 'IN_PROGRESS',
            priority: resolvedReturnConditionStatus === 'DAMAGED' ? 'HIGH' : 'MEDIUM',
            reportedBy: uid,
            bookingId,
            reportedAt: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          const notifRef = notificationsCollection.doc();
          transaction.set(notifRef, {
            id: notifRef.id,
            businessId: bookingBusinessId,
            type: 'BIKE_DAMAGED',
            priority: 'HIGH',
            title: `Bike Placed in Maintenance: ${booking.bikeCode}`,
            message: `Bike ${booking.bikeCode} returned (${returnCondition || resolvedReturnConditionStatus}) by ${booking.customerName}. Routed to maintenance.`,
            metadata: { bikeId: booking.bikeId, bookingId, maintenanceId: maintRef.id, customerId: booking.customerId },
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

      if (preBooking.groupCheckoutId) {
        const { syncGroupObligationsAndSummary } = await import('@/lib/payments/groupObligations');
        await syncGroupObligationsAndSummary(preBooking.groupCheckoutId).catch(() => {});
      }

      if (preBooking.bikeId) {
        const { recordBikeStatusEvent, updateBikeDailyMetric } = await import('@/lib/analytics/bikeMetrics');
        const { getOrgDateString } = await import('@/lib/orgTime');
        const wasMaintenance =
          calculatedResult?.returnStatus === 'DAMAGED' ||
          calculatedResult?.returnStatus === 'INSPECTION';
        await Promise.all([
          recordBikeStatusEvent({
            businessId: preBookingBusinessId,
            bikeId: preBooking.bikeId,
            bikeCode: preBooking.bikeCode || null,
            previousStatus: 'RENTED',
            newStatus: wasMaintenance ? 'MAINTENANCE' : 'AVAILABLE',
            changedBy: uid,
            reason: `Returned (${calculatedResult?.returnStatus || 'RETURNED'})`,
            bookingId,
          }).catch(() => {}),
          updateBikeDailyMetric({
            businessId: preBookingBusinessId,
            bikeId: preBooking.bikeId,
            dateStr: getOrgDateString(new Date()),
            completedDelta: 1,
            rentalMinutesDelta: Math.round(calculatedResult?.durationMinutes || 0),
            collectedDelta: args.paid !== false ? Number(calculatedResult?.totalFare || 0) : 0,
            mpesaDelta: args.paid !== false && args.paymentMethod === 'mpesa' ? Number(calculatedResult?.totalFare || 0) : 0,
            cashDelta: args.paid !== false && args.paymentMethod !== 'mpesa' ? Number(calculatedResult?.totalFare || 0) : 0,
            damageDelta: calculatedResult?.returnStatus === 'DAMAGED' ? 1 : 0,
          }).catch(() => {}),
        ]);
      }

      if (
        calculatedResult?.returnStatus === 'DAMAGED' ||
        calculatedResult?.returnStatus === 'INSPECTION' ||
        args.reportDamageIncident === true
      ) {
        const { createDamageIncidentRecord } = await import('@/lib/intelligence/damageIncidents');
        await createDamageIncidentRecord({
          businessId: preBookingBusinessId,
          bikeId: preBooking.bikeId,
          bikeCode: preBooking.bikeCode || '',
          bikeName: preBooking.bikeName || null,
          bookingId,
          bookingCode: preBooking.bookingCode || null,
          customerId: preBooking.customerId || null,
          customerName: preBooking.customerName || null,
          customerPhone: preBooking.customerPhone || null,
          category: String(args.damageCategory || (calculatedResult?.returnStatus === 'DAMAGED' ? 'Wheel / Rim Damage' : 'Brake / Gear / Chain Issue')),
          severity: args.damageSeverity || (calculatedResult?.returnStatus === 'DAMAGED' ? 'MINOR_ACCIDENTAL' : 'NON_CUSTOMER'),
          preCheckoutCondition: preBooking.preCheckoutCondition || null,
          conditionAtReturn: String(args.returnCondition || calculatedResult?.returnStatus || 'Damaged'),
          description: String(args.damageDescription || args.returnNotes || args.returnCondition || 'Reported at bike check-in'),
          evidencePhotoUrls: Array.isArray(args.evidencePhotoUrls) ? args.evidencePhotoUrls : [],
          preExistingSuspected: Boolean(args.preExistingSuspected),
          customerRelatedSuspected: Boolean(args.customerRelatedSuspected),
          assessedRepairCost: Number(args.damageFee) || 0,
          reportedByUid: uid,
          reportedByName: callerEmail || null,
        }).catch(() => {});
      }

      if (preBooking.customerId) {
        const { recalculateCustomerReliability } = await import('@/lib/intelligence/reliabilityEngine');
        await recalculateCustomerReliability(preBookingBusinessId, preBooking.customerId).catch(() => {});
      }

      return NextResponse.json({ success: true, result: calculatedResult });
    }

    // ── extend-return ───────────────────────────────────────────────────────────
    if (action === 'extend-return') {
      const { newExpectedReturnAt, reason } = args;
      if (!newExpectedReturnAt) {
        return NextResponse.json({ error: 'Bad Request: newExpectedReturnAt is required.' }, { status: 400 });
      }
      const nextExpectedDate = new Date(newExpectedReturnAt);
      if (isNaN(nextExpectedDate.getTime())) {
        return NextResponse.json({ error: 'Bad Request: Invalid expected return timestamp.' }, { status: 400 });
      }

      let extensionPayload: any = null;
      await adminDb.runTransaction(async (transaction) => {
        const bSnap = await transaction.get(bookingRef);
        if (!bSnap.exists) throw new Error('Booking not found.');
        const b = bSnap.data()!;
        const bBizId = b.businessId || callerBusinessId;
        if (!isPlatformAdmin && bBizId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify bookings for another organization.');
        }
        if (b.bookingStatus !== 'ACTIVE' && b.bookingStatus !== 'CONFIRMED' && b.bookingStatus !== 'RESERVED') {
          throw new Error('Can only extend expected return time for active or upcoming rentals.');
        }

        const startDate = b.actualStartAt?.toDate ? b.actualStartAt.toDate() : b.scheduledStartAt?.toDate?.();
        if (startDate && nextExpectedDate.getTime() <= startDate.getTime()) {
          throw new Error('Expected return time must be after the rental start time.');
        }

        const prevExpectedTs = b.scheduledEndAt || b.originalScheduledEndAt || null;
        const origScheduledEndAt = b.originalScheduledEndAt || b.scheduledEndAt || Timestamp.fromDate(nextExpectedDate);
        const existingHistory: any[] = Array.isArray(b.extensionHistory) ? b.extensionHistory : [];
        const historyEntry = {
          previousExpectedReturnAt: prevExpectedTs ? (prevExpectedTs.toDate ? prevExpectedTs.toDate().toISOString() : prevExpectedTs) : null,
          newExpectedReturnAt: nextExpectedDate.toISOString(),
          extendedBy: uid,
          extendedByName: callerEmail || null,
          extendedAt: new Date().toISOString(),
          reason: String(reason || 'Staff return extension').slice(0, 200),
        };

        transaction.update(bookingRef, {
          originalScheduledEndAt: origScheduledEndAt,
          scheduledEndAt: Timestamp.fromDate(nextExpectedDate),
          extensionHistory: [...existingHistory, historyEntry],
          updatedAt: FieldValue.serverTimestamp(),
        });

        const auditRef = adminDb!.collection('auditLogs').doc();
        transaction.set(auditRef, {
          id: auditRef.id,
          businessId: bBizId,
          action: 'RETURN_EXTENSION',
          performedByUid: uid,
          performedByEmail: callerEmail || 'operator@cycleflow.com',
          entityId: bookingId,
          details: {
            bookingCode: b.bookingCode,
            previousExpectedReturnAt: historyEntry.previousExpectedReturnAt,
            newExpectedReturnAt: historyEntry.newExpectedReturnAt,
            reason: historyEntry.reason,
          },
          timestamp: FieldValue.serverTimestamp(),
        });
        extensionPayload = historyEntry;
      });

      return NextResponse.json({ success: true, action: 'extend-return', extension: extensionPayload });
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
      const isPaid = paid === true;

      await adminDb.runTransaction(async (transaction) => {
        // 1. ALL READS FIRST
        const [bookingSnap, customerState] = await Promise.all([
          transaction.get(bookingRef),
          isPaid
            ? prepareBookingSettlementInTx(
                transaction,
                preBookingBusinessId,
                bookingId,
                preBooking.customerId,
                preBooking.customerPhone
              )
            : Promise.resolve(null),
        ]);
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

        // 3. ALL WRITES AFTER READS (via unified settlement engine if paid immediately)
        if (isPaid && customerState) {
          const settlementResult = commitBookingSettlementInTx(transaction, {
            businessId: bookingBusinessId,
            bookingId,
            bookingRef,
            booking,
            customerState,
            grossFareOverride: updatedTotalFare,
            amountReceived: addedDrinksTotal,
            paymentMethod: paymentMethod || 'cash',
            mpesaReceiptNumber: (paymentMethod || 'cash') === 'mpesa' ? args.paymentReference || null : null,
            recordedBy: uid,
            notes: `Refreshments added to booking ${booking.bookingCode}: ${drinksList.map((d) => `${d.name} x${d.quantity}`).join(', ')}`,
            idempotencyKey: typeof args.idempotencyKey === 'string' ? args.idempotencyKey : undefined,
            isIncrementalCharge: true,
            skipRentalCountIncrement: true,
            bookingExtraUpdates: {
              attachedDrinks: existingDrinks,
              drinksTotal: updatedDrinksTotal,
            },
          });

          updatedBookingResult = {
            totalFare: updatedTotalFare,
            drinksTotal: updatedDrinksTotal,
            attachedDrinks: existingDrinks,
            paymentStatus: settlementResult.fullyPaid ? 'PAID' : 'PENDING',
            amountPaid: Number((settlementResult.newCashPaid + (Number(booking.loyaltyDiscountAmount) || 0)).toFixed(2)),
            receiptNumber: settlementResult.receiptNumber,
            receiptId: settlementResult.receiptId,
          };
        } else {
          const existingDiscount = Number(booking.loyaltyDiscountAmount) || 0;
          const existingCashPaid =
            booking.paidCashAmount !== undefined && booking.paidCashAmount !== null
              ? Number(booking.paidCashAmount) || 0
              : Math.max(0, (Number(booking.amountPaid) || 0) - existingDiscount);
          const netCollectible = Math.max(0, Number((updatedTotalFare - existingDiscount).toFixed(2)));
          const outstanding = Math.max(0, Number((netCollectible - existingCashPaid).toFixed(2)));

          transaction.update(bookingRef, {
            attachedDrinks: existingDrinks,
            drinksTotal: updatedDrinksTotal,
            totalFare: updatedTotalFare,
            grossFare: updatedTotalFare,
            netCollectibleAmount: netCollectible,
            paidCashAmount: existingCashPaid,
            cashAmountPaid: existingCashPaid,
            outstandingBalance: outstanding,
            amountPaid: Number((existingCashPaid + existingDiscount).toFixed(2)),
            paymentStatus: outstanding <= 0.5 ? 'PAID' : 'PENDING',
            updatedAt: FieldValue.serverTimestamp(),
          });

          updatedBookingResult = {
            totalFare: updatedTotalFare,
            drinksTotal: updatedDrinksTotal,
            attachedDrinks: existingDrinks,
            paymentStatus: outstanding <= 0.5 ? 'PAID' : 'PENDING',
            amountPaid: existingCashPaid + existingDiscount,
          };
        }

        // Decrement inventory stock once
        for (const { ref, drink } of invRefsWithDrinks) {
          transaction.update(ref, {
            remainingStock: FieldValue.increment(-Number(drink.quantity)),
            stockOutTotal: FieldValue.increment(Number(drink.quantity)),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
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
        const customerRef = booking.customerId ? customersCollection.doc(booking.customerId) : null;
        const bizRef = adminDb!.collection('businesses').doc(bookingBusinessId);
        const tenantCounterRef = adminDb!.collection('businesses').doc(bookingBusinessId).collection('settings').doc('counters');
        const replBikeRef = replacementBikeId ? bikesCollection.doc(replacementBikeId) : null;

        const [bikeSnap, custSnap, bizSnap, counterSnap, receiptCounter, replBikeSnap] = await Promise.all([
          transaction.get(bikeRef),
          customerRef ? transaction.get(customerRef) : Promise.resolve(null),
          transaction.get(bizRef),
          transaction.get(tenantCounterRef),
          prepareReceiptCounterInTx(transaction, bookingBusinessId),
          replBikeRef ? transaction.get(replBikeRef) : Promise.resolve(null),
        ]);

        if (replacementBikeId) {
          if (!replBikeSnap || !replBikeSnap.exists) {
            throw new Error('Selected replacement bike does not exist.');
          }
          const replBikeData = replBikeSnap.data()!;
          if (replBikeData.businessId && replBikeData.businessId !== bookingBusinessId) {
            throw new Error('Forbidden: Selected replacement bike belongs to a different organization.');
          }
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
        const cancellationNoteText = isFree
          ? `Free swap / cancel within 10-minute grace window (${originalMinutes} min elapsed). No charge.`
          : `Bike swap / partial cancel: Ridden for ${originalMinutes} mins, time cut halfway to ${cutMinutes} mins. Charged 50% fare: KES ${finalFare}.`;

        const fullNotes = swapNotes 
          ? `${cancellationNoteText} Note: ${swapNotes}` 
          : cancellationNoteText;

        const paidSwap = !isFree && isPaid && finalFare > 0;
        let swapReceiptId: string | null = null;
        let swapReceiptNumber: string | null = null;

        if (paidSwap) {
          const paymentDocRef = paymentsCollection.doc();
          const { commitReceiptIssueInTx } = await import('@/lib/receipts/issueReceipt');
          const issued = commitReceiptIssueInTx(
            transaction,
            receiptCounter,
            {
              businessId: bookingBusinessId,
              paymentId: paymentDocRef.id,
              bookingId,
              bookingCode: booking.bookingCode || null,
              customerId: booking.customerId || null,
              customerName: booking.customerName || 'Customer',
              customerPhone: booking.customerPhone || null,
              method: paymentMethod || 'cash',
              amount: finalFare,
              currency: 'KES',
              recordedBy: uid,
              notes: `50% Fare for bike swap: ${booking.bikeCode}`,
            },
            1
          );
          swapReceiptId = issued.receiptId;
          swapReceiptNumber = issued.receiptNumber;

          transaction.set(paymentDocRef, {
            id: paymentDocRef.id,
            businessId: bookingBusinessId,
            bookingId,
            bookingCode: booking.bookingCode || null,
            customerId: booking.customerId || null,
            customerName: booking.customerName || 'Customer',
            customerPhone: booking.customerPhone || null,
            amount: finalFare,
            cashAmount: finalFare,
            currency: 'KES',
            method: paymentMethod || 'cash',
            receiptId: swapReceiptId,
            receiptNumber: swapReceiptNumber,
            reference: swapReceiptNumber,
            transactionCode: swapReceiptNumber,
            notes: `50% Fare for bike swap: ${booking.bikeCode} (${originalMinutes} min ride cut to ${cutMinutes} min)`,
            recordedBy: uid,
            status: 'COMPLETED',
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        transaction.update(bookingRef, {
          actualReturnAt: Timestamp.fromDate(returnDate),
          bookingStatus: 'CANCELLED',
          cancellationType,
          totalFare: finalFare,
          grossFare: finalFare,
          netCollectibleAmount: finalFare,
          paidCashAmount: paidSwap ? finalFare : 0,
          cashAmountPaid: paidSwap ? finalFare : 0,
          outstandingBalance: paidSwap || isFree ? 0 : finalFare,
          amountPaid: paidSwap ? finalFare : 0,
          paymentStatus: isFree || paidSwap ? 'PAID' : 'PENDING',
          ...(swapReceiptId ? {
            receiptIds: FieldValue.arrayUnion(swapReceiptId),
            latestReceiptId: swapReceiptId,
            latestReceiptNumber: swapReceiptNumber,
            paymentReference: swapReceiptNumber,
            transactionCode: swapReceiptNumber,
            paymentConfirmedAt: FieldValue.serverTimestamp(),
            paymentConfirmedBy: uid,
          } : {}),
          rentalStatsCounted: paidSwap,
          totalRentalsIncremented: paidSwap,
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

        if (bikeSnap && bikeSnap.exists) {
          const bikeData = bikeSnap.data()!;
          const bikeUpdates: Record<string, any> = {
            status: bikeNewStatus,
            condition: bikeConditionNote,
            updatedAt: FieldValue.serverTimestamp(),
          };

          if (paidSwap) {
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

        // 3.4 Update Customer ONLY when charged AND verified PAID
        if (paidSwap && custSnap && custSnap.exists && customerRef) {
          const custData = custSnap.data()!;
          const newTotalRentals = (custData.totalRentals || 0) + 1;
          const newTotalSpent = Number(((custData.totalSpent || 0) + finalFare).toFixed(2));
          transaction.update(customerRef, {
            totalRentals: newTotalRentals,
            totalSpent: newTotalSpent,
            'stats.totalRentals': newTotalRentals,
            'stats.totalPaidAmount': newTotalSpent,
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

    // ── attach-mpesa-receipt ────────────────────────────────────────────────────
    if (action === 'attach-mpesa-receipt') {
      const rawCode =
        typeof args.receipt === 'string'
          ? args.receipt
          : typeof args.mpesaReceiptNumber === 'string'
            ? args.mpesaReceiptNumber
            : '';
      const receipt = normalizeMpesaReceipt(rawCode);
      if (!receipt || !MPESA_RECEIPT_REGEX.test(receipt) || !isRealMpesaReceipt(receipt, preBooking.bookingCode)) {
        return NextResponse.json(
          { error: 'Enter the exact 10-character M-Pesa code from the SMS (letters and digits only).' },
          { status: 400 }
        );
      }

      const [dupeTxSnap, dupeBookingSnap, walletDepositDupeSnap, linkedTxSnap, linkedPaySnap] = await Promise.all([
        adminDb.collection('mpesaTransactions').where('mpesaReceiptNumber', '==', receipt).limit(5).get(),
        bookingsCollection.where('mpesaReceiptNumber', '==', receipt).limit(5).get(),
        adminDb
          .collection('businesses')
          .doc(preBookingBusinessId)
          .collection('walletDeposits')
          .where('mpesaReceiptNumber', '==', receipt)
          .limit(1)
          .get(),
        adminDb.collection('mpesaTransactions').where('bookingId', '==', bookingId).limit(20).get(),
        paymentsCollection.where('bookingId', '==', bookingId).limit(20).get(),
      ]);

      if (!walletDepositDupeSnap.empty) {
        return NextResponse.json(
          { error: 'That M-Pesa receipt belongs to a Digital Wallet deposit and cannot be used for a booking.' },
          { status: 409 }
        );
      }
      if (dupeTxSnap.docs.some((d) => d.data()?.bookingId !== bookingId)) {
        return NextResponse.json(
          { error: 'That M-Pesa code is already recorded against another payment.' },
          { status: 409 }
        );
      }
      if (dupeBookingSnap.docs.some((d) => d.id !== bookingId)) {
        return NextResponse.json(
          { error: 'That M-Pesa code is already linked to another booking.' },
          { status: 409 }
        );
      }

      let targetTxId: string | null = null;
      await adminDb.runTransaction(async (transaction) => {
        const claimRef = adminDb!.collection('mpesaReceiptClaims').doc(receipt);
        const [bookingSnap, claimSnap] = await Promise.all([
          transaction.get(bookingRef),
          transaction.get(claimRef),
        ]);
        if (!bookingSnap.exists) throw new Error('Booking not found.');
        const booking = bookingSnap.data()!;
        const bookingBusinessId = booking.businessId || callerBusinessId;
        if (!isPlatformAdmin && bookingBusinessId !== callerBusinessId) {
          throw new Error('Forbidden: You cannot modify bookings for another organization.');
        }

        if (claimSnap.exists) {
          const claimData = claimSnap.data()!;
          if (claimData.bookingId && claimData.bookingId !== bookingId) {
            throw new Error('RECEIPT_ALREADY_CLAIMED');
          }
        }

        const existingGenuine = sanitizeMpesaReceipt(booking.mpesaReceiptNumber, booking.bookingCode);
        if (existingGenuine && existingGenuine !== receipt) {
          throw new Error('ALREADY_HAS_RECEIPT');
        }

        const txSnaps = await Promise.all(linkedTxSnap.docs.map((d) => transaction.get(d.ref)));
        const paySnaps = await Promise.all(linkedPaySnap.docs.map((d) => transaction.get(d.ref)));

        const requestedCheckoutId =
          typeof args.checkoutRequestId === 'string' && args.checkoutRequestId.trim()
            ? args.checkoutRequestId.trim()
            : typeof booking.mpesaCheckoutRequestId === 'string' && booking.mpesaCheckoutRequestId.trim()
              ? booking.mpesaCheckoutRequestId.trim()
              : '';

        const missingSuccessTxs = txSnaps.filter((s) => {
          if (!s.exists) return false;
          const d = s.data()!;
          return d.status === 'SUCCESS' && !isRealMpesaReceipt(d.mpesaReceiptNumber, booking.bookingCode);
        });
        const matchedTx =
          (requestedCheckoutId
            ? missingSuccessTxs.find((s) => s.id === requestedCheckoutId)
            : null) ||
          missingSuccessTxs[missingSuccessTxs.length - 1] ||
          null;
        targetTxId = matchedTx?.id || requestedCheckoutId || null;

        const patchedContributions = Array.isArray(booking.paymentContributions)
          ? booking.paymentContributions.map((entry: unknown) => {
              if (!entry || typeof entry !== 'object') return entry;
              const record = entry as Record<string, unknown>;
              const entryMethod = String(record.method || '').toLowerCase();
              const isEntryMatch = targetTxId
                ? record.id === targetTxId
                : entryMethod === 'mpesa' && !isRealMpesaReceipt(record.reference, booking.bookingCode);
              return isEntryMatch ? { ...record, reference: receipt } : entry;
            })
          : null;

        transaction.update(bookingRef, {
          mpesaReceiptNumber: receipt,
          mpesaReceiptPending: false,
          paymentReference: receipt,
          transactionCode: receipt,
          ...(patchedContributions ? { paymentContributions: patchedContributions } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });

        if (matchedTx) {
          transaction.update(matchedTx.ref, {
            mpesaReceiptNumber: receipt,
            transactionCode: receipt,
            receiptPending: false,
            receiptSource: 'manual',
            receiptEnteredBy: uid,
            receiptEnteredAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        for (const pSnap of paySnaps) {
          if (!pSnap.exists) continue;
          const pData = pSnap.data()!;
          const pCheckout = typeof pData.mpesaCheckoutRequestId === 'string' ? pData.mpesaCheckoutRequestId : '';
          const matchesCheckout = Boolean(targetTxId && pCheckout === targetTxId);
          const isMpesaRowMissingRef =
            (pData.method === 'mpesa' || pData.receiptPending === true || pData.reference === 'Receipt pending') &&
            !isRealMpesaReceipt(pData.mpesaReceiptNumber || pData.reference, booking.bookingCode);
          if (matchesCheckout || isMpesaRowMissingRef) {
            transaction.update(pSnap.ref, {
              mpesaReceiptNumber: receipt,
              reference: receipt,
              transactionCode: receipt,
              receiptPending: false,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }

        const auditRef = adminDb!.collection('auditLogs').doc();
        transaction.set(auditRef, {
          id: auditRef.id,
          businessId: bookingBusinessId,
          action: 'MPESA_RECEIPT_ENTERED',
          performedByUid: uid,
          performedByEmail: callerEmail || null,
          entityId: targetTxId || bookingId,
          details: {
            receipt,
            bookingId,
            bookingCode: booking.bookingCode || null,
            checkoutRequestId: targetTxId || null,
          },
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
        if (!claimSnap.exists) {
          transaction.set(claimRef, {
            receipt,
            businessId: bookingBusinessId,
            bookingId,
            checkoutRequestId: targetTxId || null,
            purpose: 'BOOKING_PAYMENT',
            claimedAt: FieldValue.serverTimestamp(),
          });
        }
      });

      return NextResponse.json({
        success: true,
        receipt,
        receiptNumber: receipt,
        mpesaReceiptNumber: receipt,
      });
    }

    return NextResponse.json({ error: 'Bad Request: Unknown action' }, { status: 400 });
  } catch (error: any) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof ConflictSettlementError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    const msg = String(error?.message || '');
    if (msg === 'ALREADY_HAS_RECEIPT') {
      return NextResponse.json(
        { error: 'This booking already has a verified M-Pesa receipt code.' },
        { status: 409 }
      );
    }
    if (msg === 'RECEIPT_ALREADY_CLAIMED') {
      return NextResponse.json(
        { error: 'That M-Pesa receipt code is already claimed by another payment.' },
        { status: 409 }
      );
    }
    if (msg.startsWith('Forbidden:') || msg.startsWith('Security violation:')) {
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    if (msg.toLowerCase().includes('not found')) {
      return NextResponse.json({ error: msg }, { status: 404 });
    }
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

    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    if (!hasAuthPermission(authContext!, 'DELETE_BOOKING')) {
      return NextResponse.json(
        { error: "Forbidden: Missing required permission 'DELETE_BOOKING'" },
        { status: 403 }
      );
    }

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

    // Data Integrity Guard: Never hard-delete settled/paid/completed financial records (must refund or cancel instead)
    const paidCash = Number(booking.paidCashAmount ?? booking.cashAmountPaid ?? 0) || 0;
    if (
      booking.paymentStatus === 'PAID' ||
      paidCash > 0 ||
      booking.bookingStatus === 'COMPLETED' ||
      (Array.isArray(booking.receiptIds) && booking.receiptIds.length > 0)
    ) {
      return NextResponse.json(
        {
          error:
            'Forbidden: Completed or settled bookings cannot be deleted. Process a refund via /api/payments/[id]/refund or cancel unpaid holds instead.',
        },
        { status: 409 }
      );
    }

    if (booking.groupCheckoutId) {
      const denied = await assertGroupPermissionOrLog(authContext!, 'GROUP_CHECKOUT_VIEW', {
        action: 'delete-booking',
        bookingId,
        groupCheckoutId: booking.groupCheckoutId,
        businessId: bookingBusinessId,
      });
      if (denied) return denied;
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
