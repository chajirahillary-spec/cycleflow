import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { toCanonicalPhone } from '@/lib/phoneUtils';
import { prepareCustomerResolutionInTx, commitCustomerResolutionInTx } from '@/lib/customerResolver';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import {
  GROUP_RISK_VERSION,
  isGroupCheckoutEnabled,
  resolveGroupCheckoutConfig,
} from '@/lib/groupCheckout';
import { assertGroupPermissionOrLog } from '@/lib/groupCheckoutAuth';

class ValidationError extends Error {}

/**
 * POST /api/group-checkouts
 *
 * Dispatches several bikes at once under ONE registered group leader, who is liable for all of them.
 * Creates one ACTIVE booking per bike (so fares, bike status and receipts keep working), all linked to a
 * parent `groupCheckouts` document that records the collateral held and the risk acknowledgement.
 * Everything happens in a single transaction: either the whole group is dispatched or nothing is.
 */
export async function POST(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 20, windowMs: 60000, keyPrefix: 'group-checkout-create' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    const dispatchDenied = await assertGroupPermissionOrLog(
      authContext!,
      'GROUP_CHECKOUT_DISPATCH',
      { action: 'dispatch-group' }
    );
    if (dispatchDenied) return dispatchDenied;

    const createBookingDenied = await assertGroupPermissionOrLog(
      authContext!,
      'CREATE_BOOKING',
      { action: 'dispatch-group' }
    );
    if (createBookingDenied) return createBookingDenied;

    const { businessId, uid, email } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const body = await req.json();
    const leaderName = String(body?.leader?.name || '').trim();
    const leaderPhone = String(body?.leader?.phone || '').trim();
    const leaderEmail = body?.leader?.email ? String(body.leader.email).trim() : null;
    const leaderRegNo = String(body?.leader?.registrationNumber || '').trim() || null;
    const rentalType = body?.rentalType === 'daily' ? 'daily' : 'hourly';
    const notes = String(body?.notes || '').trim();
    const declaredHeadcount = Math.floor(Number(body?.declaredHeadcount));
    const idType = String(body?.collateral?.idType || '').trim();
    const idNumber = String(body?.collateral?.idNumber || '').trim();
    const rawItems: any[] = Array.isArray(body?.collateral?.items) ? body.collateral.items : [];
    const items = rawItems
      .map((i) => ({
        description: String(i?.description || '').trim().slice(0, 200),
        tag: i?.tag ? String(i.tag).trim().slice(0, 40) : null,
      }))
      .filter((i) => i.description);
    const bikeIds: string[] = Array.from(
      new Set<string>((Array.isArray(body?.bikeIds) ? body.bikeIds : []).map((b: any) => String(b)).filter(Boolean))
    );

    const newStart = new Date(body?.scheduledStartAt);
    if (isNaN(newStart.getTime())) {
      return NextResponse.json({ error: 'Bad Request: Invalid start time.' }, { status: 400 });
    }
    if (newStart.getTime() > Date.now() + 5 * 60 * 1000) {
      return NextResponse.json({ error: 'Bad Request: Start time cannot be in the future.' }, { status: 400 });
    }

    // Fresh read (never cached): the Super-Admin flag and owner limits must apply immediately.
    const bizSnap = await adminDb.collection('businesses').doc(businessId).get();
    const biz = bizSnap.exists ? bizSnap.data()! : null;
    if (!biz || !isGroupCheckoutEnabled(biz)) {
      return NextResponse.json(
        { error: 'Group Check-Out is not enabled for your organization. Ask the platform Super-Admin to enable it.' },
        { status: 403 }
      );
    }
    const config = resolveGroupCheckoutConfig(biz);
    const codePrefix: string = biz.codePrefix || (businessId === 'swift-pedals' ? 'SP' : 'BK');
    const bizHourly = biz.settings?.pricing?.hourlyRate || 50;

    // ── Validation ──────────────────────────────────────────────────────────
    if (!leaderName || !leaderPhone) {
      return NextResponse.json({ error: 'Bad Request: The group leader name and phone are required.' }, { status: 400 });
    }
    if (bikeIds.length < 2) {
      return NextResponse.json({ error: 'Bad Request: Select at least 2 bikes for a group.' }, { status: 400 });
    }
    if (bikeIds.length > config.maxBikes) {
      return NextResponse.json(
        { error: `Bad Request: A group can have at most ${config.maxBikes} bikes.` },
        { status: 400 }
      );
    }
    if (!Number.isFinite(declaredHeadcount) || declaredHeadcount < 1 || declaredHeadcount > 200) {
      return NextResponse.json({ error: 'Bad Request: Enter how many people are in the group.' }, { status: 400 });
    }
    if (!idType || !idNumber) {
      return NextResponse.json(
        { error: "Bad Request: The leader's ID document type and number must be recorded as collateral." },
        { status: 400 }
      );
    }
    if (items.length < config.minCollateralItems) {
      return NextResponse.json(
        {
          error: `Bad Request: At least ${config.minCollateralItems} additional collateral item${
            config.minCollateralItems > 1 ? 's are' : ' is'
          } required (e.g. a phone or laptop) besides the ID.`,
        },
        { status: 400 }
      );
    }
    if (body?.riskAcknowledged !== true) {
      return NextResponse.json(
        { error: 'Bad Request: The group risk acknowledgement must be confirmed before dispatch.' },
        { status: 400 }
      );
    }

    const tenantCounterRef = adminDb.collection('businesses').doc(businessId).collection('settings').doc('counters');
    const bookingsCollection = adminDb.collection('bookings');
    const bikesCollection = adminDb.collection('bikes');
    const groupsCollection = adminDb.collection('groupCheckouts');

    let groupId = '';
    let groupCode = '';
    const bookingIds: string[] = [];
    const bookingCodes: string[] = [];
    const canonicalLeaderPhone = toCanonicalPhone(leaderPhone);

    await adminDb.runTransaction(async (transaction) => {
      bookingIds.length = 0;
      bookingCodes.length = 0;

      // 1. ALL READS FIRST
      const bikeRefs = bikeIds.map((id) => bikesCollection.doc(id));

      const [bikeSnaps, customerCandidate, counterDoc] = await Promise.all([
        transaction.getAll(...bikeRefs),
        prepareCustomerResolutionInTx(transaction, businessId, leaderPhone),
        transaction.get(tenantCounterRef),
      ]);

      const bikeDataList = bikeSnaps.map((snap, idx) => {
        if (!snap.exists) {
          throw new ValidationError('One of the selected bikes does not exist in the registry.');
        }
        const bike = snap.data()!;
        if (bike.businessId && bike.businessId !== businessId) {
          throw new ValidationError('Security Error: A selected bike does not belong to your organization.');
        }
        if (String(bike.status || '').toUpperCase() !== 'AVAILABLE') {
          throw new ValidationError(
            `Bike ${bike.bikeCode || bikeIds[idx]} is not available (status: ${bike.status}). Refresh and choose again.`
          );
        }
        return { ref: bikeRefs[idx], id: bikeIds[idx], data: bike };
      });

      // 2. ALL WRITES
      const resolvedCustomer = commitCustomerResolutionInTx(transaction, customerCandidate, {
        businessId,
        phone: leaderPhone,
        name: leaderName,
        email: leaderEmail,
        registrationNumber: leaderRegNo,
      });
      const customerId = resolvedCustomer.customerId;

      const counterData = counterDoc.exists ? counterDoc.data() : null;
      let nextBookingCount = Number(counterData?.bookings) || 1000;
      const nextGroupCount = (Number(counterData?.groupCheckouts) || 0) + 1;

      const groupRef = groupsCollection.doc();
      groupId = groupRef.id;
      groupCode = `GC-${codePrefix}-${String(nextGroupCount).padStart(4, '0')}`;

      for (const { ref, id, data: bike } of bikeDataList) {
        nextBookingCount += 1;
        const bookingCode = `BK-${codePrefix}-${String(nextBookingCount).padStart(4, '0')}`;
        const newBookingRef = bookingsCollection.doc();
        bookingIds.push(newBookingRef.id);
        bookingCodes.push(bookingCode);

        transaction.set(newBookingRef, {
          id: newBookingRef.id,
          businessId,
          bookingCode,
          customerId,
          customerName: leaderName,
          customerPhone: resolvedCustomer.localPhone || leaderPhone,
          canonicalCustomerPhone: canonicalLeaderPhone || null,
          customerEmail: leaderEmail,
          registrationNumber: leaderRegNo,
          customerRegNumber: leaderRegNo,
          bikeId: id,
          bikeCode: bike.bikeCode,
          bikeName: bike.name,
          scheduledStartAt: Timestamp.fromDate(newStart),
          actualStartAt: Timestamp.fromDate(newStart),
          actualReturnAt: null,
          bookingStatus: 'ACTIVE',
          paymentStatus: 'PENDING',
          hourlyRate: bike.hourlyRate || bizHourly,
          dailyRate: 300,
          rentalType,
          durationMinutes: null,
          totalFare: null,
          notes: notes ? `[Group ${groupCode}] ${notes}` : `[Group ${groupCode}]`,
          isGroupBooking: true,
          groupCheckoutId: groupId,
          groupCheckoutCode: groupCode,
          groupLeaderName: leaderName,
          confirmedBy: uid,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        transaction.update(ref, { status: 'RENTED', updatedAt: FieldValue.serverTimestamp() });
      }

      transaction.set(groupRef, {
        id: groupId,
        businessId,
        groupCode,
        status: 'ACTIVE',
        leader: {
          customerId,
          name: leaderName,
          phone: leaderPhone,
          registrationNumber: leaderRegNo,
        },
        bikeIds,
        bookingIds: [...bookingIds],
        bikeCount: bikeIds.length,
        declaredHeadcount,
        startedAt: Timestamp.fromDate(newStart),
        riskAcknowledged: {
          by: uid,
          byEmail: email || null,
          at: FieldValue.serverTimestamp(),
          version: GROUP_RISK_VERSION,
        },
        collateral: {
          idType,
          idNumber,
          items,
          heldBy: uid,
          heldByEmail: email || null,
          heldAt: FieldValue.serverTimestamp(),
          releasedAt: null,
          releasedBy: null,
        },
        returns: [],
        returnedCount: 0,
        lostCount: 0,
        leaderPresentConfirmedBy: null,
        leaderPresentConfirmedAt: null,
        leaderPresentHeadcount: null,
        notes,
        createdBy: uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      transaction.set(
        tenantCounterRef,
        { bookings: nextBookingCount, groupCheckouts: nextGroupCount, updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );

      const auditRef = adminDb!.collection('auditLogs').doc();
      transaction.set(auditRef, {
        id: auditRef.id,
        businessId,
        action: 'GROUP_CHECKOUT_DISPATCH',
        performedByUid: uid,
        performedByEmail: email || 'operator@cycleflow.com',
        entityId: groupId,
        details: {
          groupCode,
          leaderName,
          leaderPhone,
          bikeCodes: bikeDataList.map((b) => b.data.bikeCode),
          declaredHeadcount,
          idType,
          collateralItems: items.map((i) => i.description),
        },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({ success: true, groupCheckoutId: groupId, groupCode, bookingIds, bookingCodes, businessId });
  } catch (error: any) {
    if (error instanceof ValidationError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error('Create group checkout route error:', error);
    return NextResponse.json({ error: error.message || 'An error occurred during group check-out' }, { status: 500 });
  }
}
