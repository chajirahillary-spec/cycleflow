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
 *  - confirm-leader-present : station manager confirms the leader is physically here (and the ID matches).
 *  - return                 : returns the ticked bikes (only valid while the leader presence confirmation is fresh).
 *  - report-lost            : marks a bike as lost / unreturned and keeps the collateral held.
 *  - release-collateral     : hands the ID + items back once every bike is back and paid.
 */
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id: groupId } = await ctx.params;

    const rateCheck = rateLimit(req, { limit: 60, windowMs: 60000, keyPrefix: 'group-checkout-patch' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req);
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

      await groupRef.update({
        leaderPresentConfirmedBy: uid,
        leaderPresentConfirmedAt: FieldValue.serverTimestamp(),
        leaderPresentHeadcount: headcount,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return NextResponse.json({ success: true, validForMinutes: LEADER_PRESENT_WINDOW_MINUTES });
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
      if (items.length === 0) throw new HttpError('Tick at least one returned bike.', 400);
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
      const actualReturnAt = args.actualReturnAt || new Date().toISOString();

      // Reuse the battle-tested single-booking return logic (fare, payment ledger, bike status, customer stats).
      const authHeader = req.headers.get('authorization') || '';
      const businessHeader = req.headers.get('x-business-id') || callerBusinessId;
      const results: Array<{ bookingId: string; ok: boolean; error?: string }> = [];
      const entries: any[] = [];

      for (const it of items) {
        const bookingSnap = await bookingsCollection.doc(it.bookingId).get();
        const booking = bookingSnap.exists ? bookingSnap.data()! : null;
        if (!booking || booking.bookingStatus !== 'ACTIVE') {
          results.push({ bookingId: it.bookingId, ok: false, error: 'Bike is not currently out.' });
          continue;
        }

        const internalReq = new NextRequest(new URL(`/api/bookings/${it.bookingId}`, req.url), {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: authHeader,
            'x-business-id': businessHeader,
            // Separate rate-limit bucket per group so a large group can't exhaust the shared one.
            'x-forwarded-for': `group-return-${groupId}`,
          },
          body: JSON.stringify({
            action: 'return-bike',
            returnCondition: it.returnCondition || 'Good condition',
            returnNotes: it.returnNotes || '',
            actualReturnAt,
            paid,
            damageFee: Number(it.damageFee) || 0,
            ...(paid ? { paymentMethod, paymentReference } : {}),
          }),
        });

        const res = await bookingPatch(internalReq, { params: Promise.resolve({ id: it.bookingId }) } as any);
        const payload = await res.json().catch(() => ({}));
        if (res.ok) {
          results.push({ bookingId: it.bookingId, ok: true });
          entries.push({
            bookingId: it.bookingId,
            bikeId: booking.bikeId,
            bikeCode: booking.bikeCode,
            outcome: 'RETURNED',
            condition: it.returnCondition || 'Good condition',
            at: Timestamp.now(),
            verifiedBy: uid,
          });
        } else {
          results.push({ bookingId: it.bookingId, ok: false, error: payload?.error || 'Return failed.' });
        }
      }

      if (entries.length > 0) {
        await adminDb.runTransaction(async (transaction) => {
          const fresh = await transaction.get(groupRef);
          const data = fresh.data()!;
          const returns = [...(data.returns || []), ...entries];
          transaction.update(groupRef, {
            returns,
            returnedCount: returns.filter((r: any) => r.outcome === 'RETURNED').length,
            lostCount: returns.filter((r: any) => r.outcome === 'LOST').length,
            updatedAt: FieldValue.serverTimestamp(),
          });
          const auditRef = adminDb!.collection('auditLogs').doc();
          transaction.set(auditRef, {
            id: auditRef.id,
            businessId: data.businessId,
            action: 'GROUP_CHECKOUT_RETURN',
            performedByUid: uid,
            performedByEmail: email || 'operator@cycleflow.com',
            entityId: groupId,
            details: {
              groupCode: data.groupCode,
              returnedBikeCodes: entries.map((e) => e.bikeCode),
              headcountConfirmed: data.leaderPresentHeadcount ?? null,
              paid,
              paymentMethod: paid ? paymentMethod : null,
            },
            timestamp: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
          });
        });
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

        const returns = [
          ...(data.returns || []),
          {
            bookingId: args.bookingId,
            bikeId: booking.bikeId,
            bikeCode: booking.bikeCode,
            outcome: 'LOST',
            condition: notes,
            at: Timestamp.now(),
            verifiedBy: uid,
          },
        ];
        transaction.update(groupRef, {
          returns,
          returnedCount: returns.filter((r: any) => r.outcome === 'RETURNED').length,
          lostCount: returns.filter((r: any) => r.outcome === 'LOST').length,
          updatedAt: FieldValue.serverTimestamp(),
        });
        transaction.update(bookingRef, {
          bookingStatus: 'CANCELLED',
          cancellationType: 'admin_cancel',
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

      const bookingSnaps = await Promise.all((group.bookingIds || []).map((id: string) => bookingsCollection.doc(id).get()));
      const bookings = bookingSnaps.map((s) => s.data()).filter(Boolean) as DocumentData[];
      const lostEntries = (group.returns || []).filter((r: any) => r.outcome === 'LOST');
      const lostBookingIds = new Set(lostEntries.map((r: any) => r.bookingId));

      const stillOut = bookings.filter((b) => b.bookingStatus === 'ACTIVE');
      if (stillOut.length > 0) {
        throw new HttpError(
          `${stillOut.length} bike${stillOut.length > 1 ? 's are' : ' is'} still out (${stillOut
            .map((b) => b.bikeCode)
            .join(', ')}). Collateral cannot be released.`,
          409
        );
      }
      const unpaid = bookings.filter((b) => !lostBookingIds.has(b.id) && b.paymentStatus !== 'PAID');
      if (unpaid.length > 0) {
        throw new HttpError(
          `Payment is not settled for ${unpaid.length} bike${unpaid.length > 1 ? 's' : ''} (${unpaid
            .map((b) => b.bikeCode)
            .join(', ')}). Collateral cannot be released yet.`,
          409
        );
      }

      const releaseNotes = String(args.notes || '').trim();
      if (lostEntries.length > 0) {
        // Releasing collateral while a bike is unaccounted for is an owner-level decision.
        if (!hasAuthPermission(authContext!, 'MANAGE_BOOKINGS')) {
          await logGroupCheckoutDenied(group.businessId || callerBusinessId, authContext!, {
            permission: 'MANAGE_BOOKINGS',
            action: 'release-collateral-with-lost-bikes',
            groupCheckoutId: groupId,
          });
          throw new HttpError(
            'A bike in this group was reported lost. Only an owner/manager can release the collateral.',
            403
          );
        }
        if (!releaseNotes) throw new HttpError('Add a note explaining why the collateral is being released.', 400);
      }

      await adminDb.runTransaction(async (transaction) => {
        transaction.update(groupRef, {
          status: 'CLOSED',
          'collateral.releasedAt': FieldValue.serverTimestamp(),
          'collateral.releasedBy': uid,
          'collateral.releasedByEmail': email || null,
          'collateral.releaseNotes': releaseNotes || null,
          updatedAt: FieldValue.serverTimestamp(),
        });

        // Also update all linked bookings with groupStatus: 'CLOSED' and collateralReleased: true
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
    return NextResponse.json({ error: error.message || 'Group check-out action failed' }, { status: 500 });
  }
}

/**
 * DELETE /api/group-checkouts/[id]
 *
 * Deletes a completed/closed group check-out record and its linked child bookings.
 * Requires MANAGE_BOOKINGS permission.
 * Cannot delete while any bike is still ACTIVE.
 */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id: groupId } = await ctx.params;

    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'group-checkout-delete' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    const viewDenied = await assertGroupPermissionOrLog(authContext!, 'GROUP_CHECKOUT_VIEW', {
      action: 'delete-group-checkout',
      groupCheckoutId: groupId,
    });
    if (viewDenied) return viewDenied;

    const deleteDenied = await assertGroupPermissionOrLog(authContext!, 'MANAGE_BOOKINGS', {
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
    const bookingSnaps = await Promise.all((group.bookingIds || []).map((id: string) => bookingsCollection.doc(id).get()));
    const bookings = bookingSnaps.map((s) => s.data()).filter(Boolean) as DocumentData[];

    const activeBikes = bookings.filter((b) => b.bookingStatus === 'ACTIVE');
    if (activeBikes.length > 0) {
      return NextResponse.json(
        { error: `Cannot delete group check-out while ${activeBikes.length} bike(s) are still active out.` },
        { status: 409 }
      );
    }

    // Delete group document and all linked child bookings in a batch
    const batch = adminDb.batch();
    batch.delete(groupRef);
    for (const snap of bookingSnaps) {
      if (snap.exists) {
        batch.delete(snap.ref);
      }
    }

    // Audit log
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
