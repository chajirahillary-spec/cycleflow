import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp, DocumentData } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { Permission } from '@/lib/permissions';
import { LEADER_PRESENT_WINDOW_MINUTES } from '@/lib/groupCheckout';
import { PATCH as bookingPatch } from '@/app/api/bookings/[id]/route';
import {
  assertGroupPermissionOrLog,
  hasAuthPermission,
  logGroupCheckoutDenied,
} from '@/lib/groupCheckoutAuth';

class HttpError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const ACTION_PERMISSION: Record<string, Permission> = {
  'confirm-leader-present': 'GROUP_CHECKOUT_RETURN',
  return: 'GROUP_CHECKOUT_RETURN',
  'extend-return': 'UPDATE_BOOKING',
  'release-collateral': 'RELEASE_COLLATERAL',
  'report-lost': 'GROUP_CHECKOUT_REPORT_LOST',
};

function isLeaderPresenceValid(group: DocumentData): boolean {
  const at: number = group.leaderPresentConfirmedAt?.toMillis?.() ?? 0;
  return Boolean(at) && Date.now() - at <= LEADER_PRESENT_WINDOW_MINUTES * 60 * 1000;
}

/**
 * PATCH /api/group-checkouts/[id]
 *
 * Actions:
 *  - confirm-leader-present : station manager confirms the leader is physically here (captures leaderArrivedAt).
 *  - extend-return          : extends group & active child bookings expected return time with audit trail.
 *  - return                 : returns the ticked bikes individually (supports partial returns, damaged/inspection/maintenance routing).
 *  - report-lost            : marks a bike as lost / unreturned and keeps the collateral held.
 *  - release-collateral     : hands the ID + items back once every bike is accounted for and payment obligations are settled.
 */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id: groupId } = await ctx.params;

    const rateCheck = rateLimit(req, { limit: 60, windowMs: 60000, keyPrefix: 'group-checkout-patch' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const clonedBody = await req.clone().json().catch(() => ({}));
    const preAction = typeof clonedBody?.action === 'string' ? clonedBody.action : '';
    const isSettlementAction = ['confirm-leader-present', 'return', 'release-collateral', 'report-lost'].includes(preAction);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      orgAccessMode: isSettlementAction ? 'SETTLE_EXISTING_RENTAL' : 'OPERATION',
    });
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const { action, ...args } = body || {};
    const requiredPermission = ACTION_PERMISSION[action as string];
    if (!requiredPermission) {
      return NextResponse.json({ error: 'Bad Request: Unknown or missing action' }, { status: 400 });
    }

    const viewDenied = await assertGroupPermissionOrLog(authContext!, 'GROUP_CHECKOUT_VIEW', {
      action,
      groupCheckoutId: groupId,
    });
    if (viewDenied) return viewDenied;

    const actionDenied = await assertGroupPermissionOrLog(authContext!, requiredPermission, {
      action,
      groupCheckoutId: groupId,
    });
    if (actionDenied) return actionDenied;

    const { businessId: callerBusinessId, uid, email, isPlatformAdmin } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const groupRef = adminDb.collection('groupCheckouts').doc(groupId);
    const bookingsCollection = adminDb.collection('bookings');

    const loadGroup = async () => {
      const snap = await groupRef.get();
      if (!snap.exists) throw new HttpError('Group check-out not found.', 404);
      const data = snap.data()!;
      if (!isPlatformAdmin && data.businessId !== callerBusinessId) {
        throw new HttpError('Forbidden: This group belongs to another organization.', 403);
      }
      return data;
    };

    // ── confirm-leader-present ────────────────────────────────────────────────
    if (action === 'confirm-leader-present') {
      const group = await loadGroup();
      if (group.status !== 'ACTIVE') throw new HttpError('This group check-out is already closed.', 409);
      if (args.leaderVerified !== true) {
        throw new HttpError('Confirm that the person present is the group leader and matches the ID held.', 400);
      }
      const headcount = Math.floor(Number(args.headcount));
      if (!Number.isFinite(headcount) || headcount < 0 || headcount > 200) {
        throw new HttpError('Enter how many group members came back with the leader.', 400);
      }

      let arrivedAtValue: FieldValue | Timestamp = FieldValue.serverTimestamp();
      if (args.leaderArrivedAt) {
        const parsedArrival = new Date(args.leaderArrivedAt);
        if (isNaN(parsedArrival.getTime())) {
          throw new HttpError('Invalid leader arrival timestamp.', 400);
        }
        if (parsedArrival.getTime() > Date.now() + 5 * 60 * 1000) {
          throw new HttpError('Leader arrival time cannot be in the future.', 400);
        }
        arrivedAtValue = Timestamp.fromDate(parsedArrival);
      }

      await groupRef.update({
        leaderPresentConfirmedBy: uid,
        leaderPresentConfirmedAt: FieldValue.serverTimestamp(),
        leaderArrivedAt: group.leaderArrivedAt || arrivedAtValue,
        leaderPresentHeadcount: headcount,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ success: true, validForMinutes: LEADER_PRESENT_WINDOW_MINUTES });
    }

    // ── extend-return ─────────────────────────────────────────────────────────
    if (action === 'extend-return') {
      const group = await loadGroup();
      if (group.status !== 'ACTIVE') {
        throw new HttpError('Cannot extend expected return time for a closed group check-out.', 409);
      }
      if (!args.newExpectedReturnAt) {
        throw new HttpError('Provide the new expected return date and time.', 400);
      }
      const nextExpected = new Date(args.newExpectedReturnAt);
      if (isNaN(nextExpected.getTime())) {
        throw new HttpError('Invalid expected return date and time.', 400);
      }
      const startedMs = group.startedAt?.toMillis?.() ?? 0;
      if (startedMs && nextExpected.getTime() <= startedMs) {
        throw new HttpError('New expected return time must be after group dispatch time.', 400);
      }

      const reason = String(args.reason || 'Authorized group return extension').trim().slice(0, 200);
      const bookingIds: string[] = Array.isArray(group.bookingIds) ? group.bookingIds : [];

      let extensionEntry: Record<string, any> | null = null;
      await adminDb.runTransaction(async (transaction) => {
        const freshGroupSnap = await transaction.get(groupRef);
        const freshGroup = freshGroupSnap.data()!;
        const bookingSnaps = await Promise.all(bookingIds.map((id) => transaction.get(bookingsCollection.doc(id))));

        const prevTs = freshGroup.scheduledEndAt || freshGroup.originalScheduledEndAt || null;
        const origTs =
          freshGroup.originalScheduledEndAt ||
          freshGroup.scheduledEndAt ||
          Timestamp.fromDate(nextExpected);

        extensionEntry = {
          previousExpectedReturnAt: prevTs?.toDate ? prevTs.toDate().toISOString() : prevTs || null,
          newExpectedReturnAt: nextExpected.toISOString(),
          extendedBy: uid,
          extendedByName: email || null,
          extendedAt: new Date().toISOString(),
          reason,
        };

        const groupHistory = Array.isArray(freshGroup.extensionHistory)
          ? freshGroup.extensionHistory
          : [];

        transaction.update(groupRef, {
          originalScheduledEndAt: origTs,
          scheduledEndAt: Timestamp.fromDate(nextExpected),
          extensionHistory: [...groupHistory, extensionEntry],
          updatedAt: FieldValue.serverTimestamp(),
        });

        for (const bSnap of bookingSnaps) {
          if (!bSnap.exists) continue;
          const bData = bSnap.data()!;
          if (bData.bookingStatus !== 'ACTIVE') continue;
          const bHistory = Array.isArray(bData.extensionHistory) ? bData.extensionHistory : [];
          transaction.update(bSnap.ref, {
            originalScheduledEndAt: bData.originalScheduledEndAt || origTs,
            scheduledEndAt: Timestamp.fromDate(nextExpected),
            extensionHistory: [...bHistory, extensionEntry],
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        const auditRef = adminDb!.collection('auditLogs').doc();
        transaction.set(auditRef, {
          id: auditRef.id,
          businessId: freshGroup.businessId,
          action: 'RETURN_EXTENSION',
          performedByUid: uid,
          performedByEmail: email || 'operator@cycleflow.com',
          entityId: groupId,
          details: {
            groupCode: freshGroup.groupCode,
            previousExpectedReturnAt: extensionEntry.previousExpectedReturnAt,
            newExpectedReturnAt: extensionEntry.newExpectedReturnAt,
            reason,
          },
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
      });

      return NextResponse.json({ success: true, extension: extensionEntry });
    }

    // ── return ────────────────────────────────────────────────────────────────
    if (action === 'return') {
      const group = await loadGroup();
      if (group.status !== 'ACTIVE') throw new HttpError('This group check-out is already closed.', 409);
      if (!isLeaderPresenceValid(group)) {
        throw new HttpError(
          'Leader presence has not been confirmed (or the confirmation expired). Confirm the leader is at the station first.',
          409
        );
      }

      const items: any[] = Array.isArray(args.items) ? args.items : [];
      if (items.length === 0) throw new HttpError('Select at least one bike to check in.', 400);
      const groupBookingIds: string[] = group.bookingIds || [];
      const seen = new Set<string>();
      for (const it of items) {
        if (!it?.bookingId || !groupBookingIds.includes(it.bookingId)) {
          throw new HttpError('One of the bikes does not belong to this group.', 400);
        }
        if (seen.has(it.bookingId)) throw new HttpError('A bike was listed twice.', 400);
        seen.add(it.bookingId);
      }

      const paid = args.paid === true;
      const paymentMethod = args.paymentMethod === 'mpesa' ? 'mpesa' : 'cash';
      const paymentReference = typeof args.paymentReference === 'string' ? args.paymentReference.trim() : '';
      if (paid && paymentMethod === 'mpesa' && !paymentReference) {
        throw new HttpError('Enter the M-Pesa transaction code for the group payment.', 400);
      }
      const fallbackReturnAt = args.actualReturnAt || new Date().toISOString();

      const authHeader = req.headers.get('authorization') || '';
      const businessHeader = req.headers.get('x-business-id') || callerBusinessId;
      const results: Array<{ bookingId: string; ok: boolean; error?: string; totalFare?: number }> = [];

      for (const it of items) {
        const bookingSnap = await bookingsCollection.doc(it.bookingId).get();
        const booking = bookingSnap.exists ? bookingSnap.data()! : null;
        if (!booking || booking.bookingStatus !== 'ACTIVE') {
          results.push({ bookingId: it.bookingId, ok: false, error: 'Bike is not currently out.' });
          continue;
        }

        const itemOutcome: 'RETURNED' | 'DAMAGED' | 'INSPECTION' =
          it.outcome === 'DAMAGED'
            ? 'DAMAGED'
            : it.outcome === 'INSPECTION'
            ? 'INSPECTION'
            : 'RETURNED';
        const itemReturnAt = it.actualReturnAt || fallbackReturnAt;

        const internalReq = new NextRequest(new URL(`/api/bookings/${it.bookingId}`, req.url), {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: authHeader,
            'x-business-id': businessHeader,
            'x-forwarded-for': `group-return-${groupId}`,
          },
          body: JSON.stringify({
            action: 'return-bike',
            returnCondition:
              it.returnCondition ||
              (itemOutcome === 'DAMAGED'
                ? 'Damaged - Needs Repair'
                : itemOutcome === 'INSPECTION'
                ? 'Under Inspection'
                : 'Good condition'),
            returnStatus: itemOutcome,
            requiresMaintenance:
              it.requiresMaintenance === true ||
              itemOutcome === 'DAMAGED' ||
              itemOutcome === 'INSPECTION',
            missingAccessories: Array.isArray(it.missingAccessories) ? it.missingAccessories : [],
            returnNotes: it.returnNotes || '',
            damageCategory: it.damageCategory || undefined,
            damageSeverity: it.damageSeverity || undefined,
            preExistingSuspected: Boolean(it.preExistingSuspected),
            customerRelatedSuspected: Boolean(it.customerRelatedSuspected),
            reportDamageIncident: itemOutcome !== 'RETURNED' || it.reportDamageIncident === true,
            actualReturnAt: itemReturnAt,
            paid,
            damageFee: Number(it.damageFee) || 0,
            ...(paid ? { paymentMethod, paymentReference } : {}),
            leaderPresentConfirmed: true,
          }),
        });

        const res = await bookingPatch(internalReq, { params: Promise.resolve({ id: it.bookingId }) } as any);
        const payload = await res.json().catch(() => ({}));
        if (res.ok) {
          results.push({
            bookingId: it.bookingId,
            ok: true,
            totalFare: payload?.calculation?.totalFare ?? null,
          });
        } else {
          results.push({ bookingId: it.bookingId, ok: false, error: payload?.error || 'Return failed.' });
        }
      }

      const succeeded = results.filter((r) => r.ok);
      if (succeeded.length > 0) {
        const freshGroupSnap = await groupRef.get();
        const freshGroup = freshGroupSnap.data();
        if (freshGroup) {
          const auditRef = adminDb.collection('auditLogs').doc();
          await auditRef.set({
            id: auditRef.id,
            businessId: freshGroup.businessId,
            action: 'GROUP_CHECKOUT_RETURN',
            performedByUid: uid,
            performedByEmail: email || 'operator@cycleflow.com',
            entityId: groupId,
            details: {
              groupCode: freshGroup.groupCode,
              returnedBookingIds: succeeded.map((s) => s.bookingId),
              headcountConfirmed: freshGroup.leaderPresentHeadcount ?? null,
              paid,
              paymentMethod: paid ? paymentMethod : null,
            },
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      }

      const failed = results.filter((r) => !r.ok);
      return NextResponse.json(
        { success: failed.length === 0, results },
        { status: failed.length === results.length ? 409 : 200 }
      );
    }

    // ── report-lost ───────────────────────────────────────────────────────────
    if (action === 'report-lost') {
      const group = await loadGroup();
      const notes = String(args.notes || '').trim();
      if (!notes) throw new HttpError('Describe what happened to the missing bike.', 400);
      if (!args.bookingId || !(group.bookingIds || []).includes(args.bookingId)) {
        throw new HttpError('That bike does not belong to this group.', 400);
      }

      await adminDb.runTransaction(async (transaction) => {
        const bookingRef = bookingsCollection.doc(args.bookingId);
        const [groupSnap, bookingSnap] = await Promise.all([transaction.get(groupRef), transaction.get(bookingRef)]);
        const booking = bookingSnap.data();
        if (!booking || booking.bookingStatus !== 'ACTIVE') throw new HttpError('That bike is not currently out.', 409);
        const bikeRef = adminDb!.collection('bikes').doc(booking.bikeId);
        const data = groupSnap.data()!;

        const existingReturns = (data.returns || []).filter((r: any) => r.bookingId !== args.bookingId);
        const returns = [
          ...existingReturns,
          {
            bookingId: args.bookingId,
            bikeId: booking.bikeId,
            bikeCode: booking.bikeCode,
            participantId: booking.participantId || null,
            participantName: booking.participantName || booking.customerName || null,
            outcome: 'LOST',
            condition: notes,
            notes,
            at: Timestamp.now(),
            verifiedBy: uid,
          },
        ];
        const allAccountedFor =
          Array.isArray(data.bookingIds) &&
          data.bookingIds.length > 0 &&
          returns.length >= data.bookingIds.length;

        transaction.update(groupRef, {
          returns,
          returnedCount: returns.filter((r: any) => r.outcome !== 'LOST').length,
          lostCount: returns.filter((r: any) => r.outcome === 'LOST').length,
          ...(allAccountedFor && !data.completedAt ? { completedAt: FieldValue.serverTimestamp() } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });
        transaction.update(bookingRef, {
          bookingStatus: 'CANCELLED',
          cancellationType: 'admin_cancel',
          returnConditionStatus: 'MISSING',
          returnNotes: `Reported lost under group ${data.groupCode}: ${notes}`,
          updatedAt: FieldValue.serverTimestamp(),
        });
        transaction.update(bikeRef, { status: 'LOST', currentBookingId: null, updatedAt: FieldValue.serverTimestamp() });

        const auditRef = adminDb!.collection('auditLogs').doc();
        transaction.set(auditRef, {
          id: auditRef.id,
          businessId: data.businessId,
          action: 'GROUP_CHECKOUT_BIKE_LOST',
          performedByUid: uid,
          performedByEmail: email || 'operator@cycleflow.com',
          entityId: groupId,
          details: { groupCode: data.groupCode, bikeCode: booking.bikeCode, leaderName: data.leader?.name, notes },
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
      });
      return NextResponse.json({ success: true });
    }

    // ── release-collateral ────────────────────────────────────────────────────
    if (action === 'release-collateral') {
      const group = await loadGroup();
      if (group.status !== 'ACTIVE') throw new HttpError('Collateral was already released.', 409);
      if (args.handedToLeader !== true) {
        throw new HttpError('Confirm the ID and items are being handed to the group leader in person.', 400);
      }

      const [bookingSnaps, obligationsSnap] = await Promise.all([
        Promise.all((group.bookingIds || []).map((id: string) => bookingsCollection.doc(id).get())),
        adminDb.collection('paymentObligations').where('groupCheckoutId', '==', groupId).get(),
      ]);

      const bookings = bookingSnaps.map((s) => s.data()).filter(Boolean) as DocumentData[];
      const lostEntries = (group.returns || []).filter((r: any) => r.outcome === 'LOST');
      const lostBookingIds = new Set(lostEntries.map((r: any) => r.bookingId));

      const stillOut = bookings.filter((b) => b.bookingStatus === 'ACTIVE');
      if (stillOut.length > 0) {
        throw new HttpError(
          `${stillOut.length} bike${stillOut.length > 1 ? 's are' : ' is'} still out (${stillOut
            .map((b) => b.bikeCode)
            .join(', ')}). Check in or report missing bikes first.`,
          409
        );
      }

      const releaseNotes = String(args.notes || '').trim();
      const obligations = obligationsSnap.docs.map((d) => d.data());
      const unpaidObligations = obligations.filter(
        (ob) => ob.status !== 'PAID' && ob.status !== 'WAIVED'
      );
      const unpaidBookings = bookings.filter((b) => !lostBookingIds.has(b.id) && b.paymentStatus !== 'PAID');

      const hasUnpaid = obligations.length > 0 ? unpaidObligations.length > 0 : unpaidBookings.length > 0;
      if (hasUnpaid && !args.ownerOverrideUnpaid) {
        const msg =
          obligations.length > 0
            ? `${unpaidObligations.length} payment obligation(s) still have unpaid balances. Settle all group obligations before releasing collateral.`
            : `Payment is not settled for ${unpaidBookings.length} bike${unpaidBookings.length > 1 ? 's' : ''} (${unpaidBookings
                .map((b) => b.bikeCode)
                .join(', ')}). Collateral cannot be released yet.`;
        throw new HttpError(msg, 409);
      }

      if ((lostEntries.length > 0 || (hasUnpaid && args.ownerOverrideUnpaid)) && !hasAuthPermission(authContext!, 'MANAGE_BOOKINGS')) {
        await logGroupCheckoutDenied(group.businessId || callerBusinessId, authContext!, {
          permission: 'MANAGE_BOOKINGS',
          action: 'release-collateral-exception',
          groupCheckoutId: groupId,
        });
        throw new HttpError(
          'Only an owner/manager can authorize collateral release with missing bikes or unpaid balances.',
          403
        );
      }

      if ((lostEntries.length > 0 || (hasUnpaid && args.ownerOverrideUnpaid)) && !releaseNotes) {
        throw new HttpError('Add an exception note explaining why collateral is being released early.', 400);
      }

      await adminDb.runTransaction(async (transaction) => {
        transaction.update(groupRef, {
          status: 'CLOSED',
          completedAt: group.completedAt || FieldValue.serverTimestamp(),
          'collateral.releasedAt': FieldValue.serverTimestamp(),
          'collateral.releasedBy': uid,
          'collateral.releasedByEmail': email || null,
          'collateral.releaseNotes': releaseNotes || null,
          updatedAt: FieldValue.serverTimestamp(),
        });

        for (const snap of bookingSnaps) {
          if (snap.exists) {
            transaction.update(snap.ref, {
              groupStatus: 'CLOSED',
              collateralReleased: true,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }

        const auditRef = adminDb!.collection('auditLogs').doc();
        transaction.set(auditRef, {
          id: auditRef.id,
          businessId: group.businessId,
          action: 'GROUP_CHECKOUT_COLLATERAL_RELEASED',
          performedByUid: uid,
          performedByEmail: email || 'operator@cycleflow.com',
          entityId: groupId,
          details: {
            groupCode: group.groupCode,
            leaderName: group.leader?.name,
            idType: group.collateral?.idType,
            items: (group.collateral?.items || []).map((i: any) => i.description),
            lostBikes: lostEntries.map((r: any) => r.bikeCode),
            notes: releaseNotes,
          },
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
      });
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Bad Request: Unknown action' }, { status: 400 });
  } catch (error: any) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Group checkout PATCH error:', error);
    return NextResponse.json({ error: error.message || 'Group checkout action failed' }, { status: 500 });
  }
}

/**
 * DELETE /api/group-checkouts/[id]
 *
 * Deletes an unsettled group check-out record and its linked child bookings.
 * Requires DELETE_BOOKING permission and forbids removing financially settled/closed groups.
 */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id: groupId } = await ctx.params;

    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'group-checkout-delete' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const clonedBody = await req.clone().json().catch(() => ({}));
    const preAction = typeof clonedBody?.action === 'string' ? clonedBody.action : '';
    const isSettlementAction = ['confirm-leader-present', 'return', 'release-collateral', 'report-lost'].includes(preAction);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      orgAccessMode: isSettlementAction ? 'SETTLE_EXISTING_RENTAL' : 'OPERATION',
    });
    if (errorResponse) return errorResponse;

    const viewDenied = await assertGroupPermissionOrLog(authContext!, 'GROUP_CHECKOUT_VIEW', {
      action: 'delete-group-checkout',
      groupCheckoutId: groupId,
    });
    if (viewDenied) return viewDenied;

    const deleteDenied = await assertGroupPermissionOrLog(authContext!, 'DELETE_BOOKING', {
      action: 'delete-group-checkout',
      groupCheckoutId: groupId,
    });
    if (deleteDenied) return deleteDenied;

    const { businessId: callerBusinessId, uid, email, isPlatformAdmin } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const groupRef = adminDb.collection('groupCheckouts').doc(groupId);
    const groupSnap = await groupRef.get();
    if (!groupSnap.exists) {
      return NextResponse.json({ error: 'Group check-out not found.' }, { status: 404 });
    }

    const group = groupSnap.data()!;
    if (!isPlatformAdmin && group.businessId !== callerBusinessId) {
      return NextResponse.json({ error: 'Forbidden: You cannot delete group check-outs for another organization.' }, { status: 403 });
    }

    const bookingsCollection = adminDb.collection('bookings');
    const [bookingSnaps, obligationsSnap] = await Promise.all([
      Promise.all((group.bookingIds || []).map((id: string) => bookingsCollection.doc(id).get())),
      adminDb.collection('paymentObligations').where('groupCheckoutId', '==', groupId).get(),
    ]);
    const bookings = bookingSnaps.map((s) => s.data()).filter(Boolean) as DocumentData[];

    const activeBikes = bookings.filter((b) => b.bookingStatus === 'ACTIVE');
    if (activeBikes.length > 0) {
      return NextResponse.json(
        { error: `Cannot delete group check-out while ${activeBikes.length} bike(s) are still active out.` },
        { status: 409 }
      );
    }

    const hasFinancialActivity =
      bookings.some(
        (b) =>
          b.paymentStatus === 'PAID' ||
          b.bookingStatus === 'COMPLETED' ||
          Number(b.paidCashAmount ?? b.cashAmountPaid ?? 0) > 0 ||
          (Array.isArray(b.receiptIds) && b.receiptIds.length > 0)
      ) ||
      obligationsSnap.docs.some((d) => Number(d.data()?.paidAmount || 0) > 0);

    if (hasFinancialActivity) {
      return NextResponse.json(
        { error: 'Cannot delete a group check-out that has completed rides, payments, or receipts. Historical financial records are preserved.' },
        { status: 409 }
      );
    }

    const batch = adminDb.batch();
    batch.delete(groupRef);
    for (const snap of bookingSnaps) {
      if (snap.exists) {
        batch.delete(snap.ref);
      }
    }
    for (const obDoc of obligationsSnap.docs) {
      batch.delete(obDoc.ref);
    }

    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      businessId: group.businessId,
      action: 'GROUP_CHECKOUT_DELETED',
      performedByUid: uid,
      performedByEmail: email || 'operator@cycleflow.com',
      entityId: groupId,
      details: {
        groupCode: group.groupCode,
        leaderName: group.leader?.name,
        bikeCount: group.bikeCount,
        bookingIds: group.bookingIds,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Group checkout DELETE error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete group check-out' }, { status: 500 });
  }
}
