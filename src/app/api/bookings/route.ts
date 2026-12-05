import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { toCanonicalPhone } from '@/lib/phoneUtils';
import { prepareCustomerResolutionInTx, commitCustomerResolutionInTx } from '@/lib/customerResolver';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { checkBikeAvailabilityConflict } from '@/lib/conflictEngine';
import { DEFAULT_ORG_TIMEZONE, resolveTimeZone } from '@/lib/orgTime';
import { recordBikeStatusEvent, updateBikeDailyMetric } from '@/lib/analytics/bikeMetrics';
import { getOrgDateString } from '@/lib/orgTime';
import { evaluateCustomerBikeAllocation, recordBikeAllocationDecision } from '@/lib/intelligence/allocationEngine';
import { hasAuthPermission } from '@/lib/groupCheckoutAuth';
import { recomputeCustomerBikePreferences } from '@/lib/intelligence/preferences';

const businessMetaCache = new Map<
  string,
  { codePrefix: string; hourlyRate: number; timezone: string; expiresAt: number }
>();

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'CREATE_BOOKING',
    });
    if (errorResponse) return errorResponse;

    const { businessId, uid, email } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const body = await req.json();
    const { 
      customerName, 
      customerPhone, 
      customerEmail,
      registrationNumber,
      customerRegNumber,
      bikeId, 
      scheduledStartAt, 
      expectedReturnAt,
      actualCheckoutAt,
      timeAdjustmentReason,
      rentalType,
      notes 
    } = body;

    if (!customerName || !customerPhone || !bikeId || !scheduledStartAt) {
      return NextResponse.json({ error: 'Bad Request: Missing required booking fields.' }, { status: 400 });
    }

    const regNum = (registrationNumber || customerRegNumber || '').trim() || null;

    const newStart = new Date(scheduledStartAt);
    if (isNaN(newStart.getTime())) {
      return NextResponse.json({ error: 'Bad Request: Invalid start date' }, { status: 400 });
    }

    if (newStart.getTime() > Date.now() + 5 * 60 * 1000) {
      return NextResponse.json({ error: 'Bad Request: Booking start time cannot be in the future.' }, { status: 400 });
    }

    let expectedEnd: Date | null = null;
    if (expectedReturnAt) {
      expectedEnd = new Date(expectedReturnAt);
      if (isNaN(expectedEnd.getTime())) {
        return NextResponse.json({ error: 'Bad Request: Invalid expected return time.' }, { status: 400 });
      }
      if (expectedEnd.getTime() <= newStart.getTime()) {
        return NextResponse.json({ error: 'Bad Request: Expected return time must be after start time.' }, { status: 400 });
      }
    }

    let actualStart = newStart;
    if (actualCheckoutAt) {
      const parsedActual = new Date(actualCheckoutAt);
      if (!isNaN(parsedActual.getTime())) {
        actualStart = parsedActual;
      }
    }

    // Cache business prefix/pricing/timezone for 5 minutes to avoid an extra pre-transaction Firestore read
    const nowMs = Date.now();
    let bizData = businessMetaCache.get(businessId);
    if (!bizData || bizData.expiresAt <= nowMs) {
      const bizSnap = await adminDb.collection('businesses').doc(businessId).get();
      const rawBiz = bizSnap.exists ? bizSnap.data() : null;
      bizData = {
        codePrefix: rawBiz?.codePrefix || (businessId === 'swift-pedals' ? 'SP' : 'BK'),
        hourlyRate: rawBiz?.settings?.pricing?.hourlyRate || 50,
        timezone: resolveTimeZone(rawBiz?.timezone || DEFAULT_ORG_TIMEZONE),
        expiresAt: nowMs + 5 * 60 * 1000,
      };
      businessMetaCache.set(businessId, bizData);
    }
    const codePrefix = bizData.codePrefix;

    const conflictCheck = await checkBikeAvailabilityConflict(
      businessId,
      bikeId,
      newStart.getTime(),
      (expectedEnd || new Date(newStart.getTime() + 60 * 60 * 1000)).getTime()
    );
    if (conflictCheck.hasConflict) {
      await adminDb.collection('bikeDemandEvents').add({
        businessId,
        bikeId,
        eventType: 'CONFLICT_REJECTED',
        source: 'staff',
        dateStr: getOrgDateString(newStart, bizData.timezone),
        createdAt: FieldValue.serverTimestamp(),
      }).catch(() => {});
      return NextResponse.json(
        { error: conflictCheck.reason || 'Double-booking conflict: Bike has an overlapping booking or hold.' },
        { status: 409 }
      );
    }

    const allocationEval = await evaluateCustomerBikeAllocation({
      businessId,
      customerPhone,
      bikeIds: [bikeId],
    });
    const bikeEval = allocationEval.evaluations[0];
    const allocationOverrideReason = String(body?.allocationOverrideReason || '').trim();
    let allocationOverridden = false;

    if (bikeEval && !bikeEval.allowedWithoutOverride) {
      if (!hasAuthPermission(authContext!, 'OVERRIDE_ALLOCATION_RESTRICTION')) {
        return NextResponse.json(
          { error: `Restricted Bike Allocation: ${bikeEval.reason} An authorized Owner/Manager must override.` },
          { status: 403 }
        );
      }
      if (allocationOverrideReason.length < 5) {
        return NextResponse.json(
          { error: `Override Reason Required: ${bikeEval.reason}` },
          { status: 400 }
        );
      }
      allocationOverridden = true;
    }

    const isTimeManuallyAdjusted = Math.abs(newStart.getTime() - nowMs) > 3 * 60 * 1000;

    const tenantCounterRef = adminDb.collection('businesses').doc(businessId).collection('settings').doc('counters');
    const bookingsCollection = adminDb.collection('bookings');
    const bikesCollection = adminDb.collection('bikes');

    let bookingCode = '';
    let bookingId = '';
    const canonicalPhone = toCanonicalPhone(customerPhone);

    let createdCustomerId = '';
    let createdBikeCode = '';
    await adminDb.runTransaction(async (transaction) => {
      // 1. ALL READS BEFORE WRITES
      const bikeRef = bikesCollection.doc(bikeId);
      const existingBookingsQuery = bookingsCollection
        .where('businessId', '==', businessId)
        .where('bikeId', '==', bikeId)
        .where('bookingStatus', 'in', ['ACTIVE'])
        .limit(1);

      const [bikeSnap, querySnap, customerCandidate, counterDoc] = await Promise.all([
        transaction.get(bikeRef),
        transaction.get(existingBookingsQuery),
        prepareCustomerResolutionInTx(transaction, businessId, customerPhone),
        transaction.get(tenantCounterRef),
      ]);

      if (!bikeSnap.exists) {
        throw new Error('Selected bike does not exist in registry.');
      }

      const bike = bikeSnap.data()!;
      // Verify bike belongs to this organization
      if (bike.businessId && bike.businessId !== businessId) {
        throw new Error('Security Error: Bike does not belong to your organization.');
      }

      if (['MAINTENANCE', 'DAMAGED', 'LOST', 'RETIRED'].includes(bike.status)) {
        throw new Error(`This bike is currently ${bike.status} and cannot be rented.`);
      }

      if (['RENTED', 'RESERVED', 'GROUP_RIDE_RESERVED'].includes(bike.status) || !querySnap.empty) {
        throw new Error(`Double-booking Conflict: Bike is currently ${bike.status || 'actively booked'}.`);
      }

      // 2. ALL WRITES
      const resolvedCustomer = commitCustomerResolutionInTx(transaction, customerCandidate, {
        businessId,
        phone: customerPhone,
        name: customerName,
        email: customerEmail || null,
        registrationNumber: regNum,
      });
      const customerId = resolvedCustomer.customerId;
      createdCustomerId = customerId;
      createdBikeCode = bike.bikeCode || bikeId;

      let nextBookingCount = 1001;
      if (counterDoc.exists) {
        const data = counterDoc.data();
        nextBookingCount = (data?.bookings || 1000) + 1;
      }

      bookingCode = `BK-${codePrefix}-${String(nextBookingCount).padStart(4, '0')}`;
      const newBookingRef = bookingsCollection.doc();
      bookingId = newBookingRef.id;

      transaction.set(newBookingRef, {
        id: bookingId,
        businessId,
        bookingCode,
        customerId,
        customerName,
        customerPhone: resolvedCustomer.localPhone || customerPhone,
        canonicalCustomerPhone: canonicalPhone || null,
        customerEmail: customerEmail || null,
        registrationNumber: regNum,
        customerRegNumber: regNum,
        bikeId,
        bikeCode: bike.bikeCode,
        bikeName: bike.name,
        scheduledStartAt: Timestamp.fromDate(newStart),
        actualStartAt: Timestamp.fromDate(actualStart),
        originalScheduledEndAt: expectedEnd ? Timestamp.fromDate(expectedEnd) : null,
        scheduledEndAt: expectedEnd ? Timestamp.fromDate(expectedEnd) : null,
        actualReturnAt: null,
        timeAdjustedBy: isTimeManuallyAdjusted ? uid : null,
        timeAdjustedAt: isTimeManuallyAdjusted ? FieldValue.serverTimestamp() : null,
        timeAdjustmentReason: isTimeManuallyAdjusted
          ? String(timeAdjustmentReason || 'Manual start time adjustment').slice(0, 200)
          : null,
        bookingStatus: 'ACTIVE',
        paymentStatus: 'PENDING',
        hourlyRate: bike.hourlyRate || bizData.hourlyRate || 50,
        dailyRate: 300,
        rentalType: rentalType === 'daily' ? 'daily' : 'hourly',
        durationMinutes: null,
        totalFare: null,
        paidCashAmount: 0,
        loyaltyDiscountAmount: 0,
        rentalStatsCounted: false,
        notes: notes || '',
        confirmedBy: uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Update bike status to RENTED
      transaction.update(bikeRef, {
        status: 'RENTED',
        updatedAt: FieldValue.serverTimestamp(),
      });

      transaction.set(tenantCounterRef, { bookings: nextBookingCount, updatedAt: FieldValue.serverTimestamp() }, { merge: true });

      if (isTimeManuallyAdjusted) {
        const auditRef = adminDb!.collection('auditLogs').doc();
        transaction.set(auditRef, {
          id: auditRef.id,
          businessId,
          action: 'TIME_ADJUSTMENT',
          performedByUid: uid,
          performedByEmail: email || 'operator@cycleflow.com',
          entityId: bookingId,
          details: {
            bookingCode,
            scheduledStartAt: newStart.toISOString(),
            serverTimeAtCreation: new Date(nowMs).toISOString(),
            reason: timeAdjustmentReason || 'Manual start time adjustment',
          },
          timestamp: FieldValue.serverTimestamp(),
        });
      }
    });

    const eventDateStr = getOrgDateString(newStart, bizData.timezone);
    await Promise.all([
      recordBikeStatusEvent({
        businessId,
        bikeId,
        previousStatus: 'AVAILABLE',
        newStatus: 'RENTED',
        changedBy: uid,
        reason: 'Booking dispatched',
        bookingId,
      }).catch(() => {}),
      updateBikeDailyMetric({
        businessId,
        bikeId,
        dateStr: eventDateStr,
        rentalsDelta: 1,
        customerKey: canonicalPhone || customerPhone,
      }).catch(() => {}),
      ...(bikeEval && createdCustomerId
        ? [
            recordBikeAllocationDecision({
              businessId,
              bookingId,
              customerId: createdCustomerId,
              customerName,
              bikeId,
              bikeCode: createdBikeCode || bikeEval.bikeCode,
              evaluation: bikeEval,
              reliabilityTier: allocationEval.reliability.tier,
              reliabilityScore: allocationEval.reliability.score,
              wasOverridden: allocationOverridden,
              overrideReason: allocationOverridden ? allocationOverrideReason : null,
              performedByUid: uid,
            }).catch(() => {}),
            recomputeCustomerBikePreferences(businessId, createdCustomerId).catch(() => {}),
          ]
        : []),
    ]);

    if (allocationOverridden) {
      await adminDb.collection('auditLogs').add({
        businessId,
        action: 'ALLOCATION_OVERRIDE',
        performedByUid: uid,
        performedByEmail: email || 'owner@cycleflow.com',
        entityId: bookingId,
        details: {
          bookingCode,
          customerId: createdCustomerId,
          bikeId,
          bikeCode: createdBikeCode,
          reason: allocationOverrideReason,
        },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, bookingId, bookingCode, businessId });
  } catch (error: any) {
    console.error('Create booking route error:', error);
    return NextResponse.json({ error: error.message || 'An error occurred during booking creation' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 60, windowMs: 60000, keyPrefix: 'bookings-get' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_BOOKINGS',
    });
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const queryBusinessId = searchParams.get('businessId');

    // Strict tenant isolation: regular users cannot query another organization's bookings
    let businessIdParam = authContext!.businessId;
    if (authContext!.isPlatformAdmin && queryBusinessId) {
      businessIdParam = queryBusinessId;
    }

    const limitParam = Math.min(Math.max(1, parseInt(searchParams.get('limit') || '50', 10)), 100);

    if (!adminDb) return NextResponse.json({ error: 'DB not configured' }, { status: 500 });

    let query = adminDb.collection('bookings')
      .where('businessId', '==', businessIdParam);
    
    if (status) {
      query = query.where('bookingStatus', '==', status);
    }
    
    query = query.orderBy('createdAt', 'desc').limit(limitParam);
    const snap = await query.get();
    
    const bookings = snap.docs.map(doc => {
      const data = doc.data();
      return {
        id: doc.id,
        ...data,
        scheduledStartAt: data.scheduledStartAt?.toDate()?.toISOString(),
        actualStartAt: data.actualStartAt?.toDate()?.toISOString(),
        actualReturnAt: data.actualReturnAt?.toDate()?.toISOString(),
        createdAt: data.createdAt?.toDate()?.toISOString(),
        updatedAt: data.updatedAt?.toDate()?.toISOString(),
      };
    });

    return NextResponse.json({ success: true, bookings });
  } catch (error: any) {
    console.error('GET bookings error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
