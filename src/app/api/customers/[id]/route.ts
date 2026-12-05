import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { buildCustomerSearchFields } from '@/lib/customers/searchPure';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * PATCH /api/customers/[id]
 * Updates non-financial customer profile metadata strictly via server API.
 * Financial totals (totalSpent, totalRentals, loyaltyPoints, lifetimePoints, walletBalance)
 * are NEVER accepted from client payloads.
 */
export async function PATCH(req: NextRequest, ctx: RouteContext) {
  try {
    const rl = rateLimit(req, { limit: 30, windowMs: 60_000, keyPrefix: 'customer-patch' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { id: customerId } = await ctx.params;
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_CUSTOMERS',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const { businessId: callerBusinessId, uid, email, isPlatformAdmin } = authContext!;
    const body = await req.json();

    const custRef = adminDb.collection('customers').doc(customerId);
    const custSnap = await custRef.get();
    if (!custSnap.exists) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    const cust = custSnap.data()!;
    const businessId = cust.businessId || callerBusinessId;
    if (!isPlatformAdmin && businessId !== callerBusinessId) {
      return NextResponse.json({ error: 'Forbidden: Cross-organization update denied' }, { status: 403 });
    }

    const updatePayload: Record<string, any> = {
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (typeof body.name === 'string' && body.name.trim()) {
      updatePayload.name = body.name.trim();
    }
    if (body.email !== undefined) {
      updatePayload.email = typeof body.email === 'string' && body.email.trim() ? body.email.trim() : null;
    }
    if (body.registrationNumber !== undefined) {
      updatePayload.registrationNumber =
        typeof body.registrationNumber === 'string' && body.registrationNumber.trim()
          ? body.registrationNumber.trim()
          : null;
    }
    if (body.nationalId !== undefined) {
      updatePayload.nationalId = typeof body.nationalId === 'string' ? body.nationalId.trim() : '';
    }
    if (body.address !== undefined) {
      updatePayload.address = typeof body.address === 'string' ? body.address.trim() : '';
    }
    if (body.notes !== undefined) {
      updatePayload.notes = typeof body.notes === 'string' ? body.notes.trim() : '';
    }

    // Recompute canonical search index fields from merged profile
    const mergedProfile = { ...cust, ...updatePayload };
    const searchFields = buildCustomerSearchFields(mergedProfile);
    updatePayload.nameLower = searchFields.nameLower;
    updatePayload.searchTokens = searchFields.searchTokens;
    updatePayload.searchSchemaVersion = searchFields.searchSchemaVersion;

    const batch = adminDb.batch();
    batch.update(custRef, updatePayload);

    const auditRef = adminDb.collection('auditLogs').doc();
    batch.set(auditRef, {
      id: auditRef.id,
      businessId,
      action: 'STATUS_OVERRIDE',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: customerId,
      details: {
        type: 'CUSTOMER_PROFILE_UPDATE',
        updatedFields: Object.keys(updatePayload).filter((k) => k !== 'updatedAt'),
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();
    return NextResponse.json({ success: true, customerId });
  } catch (error: any) {
    console.error('PATCH customer error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to update customer' }, { status: 500 });
  }
}

/**
 * DELETE /api/customers/[id]
 * Safe soft-archive when historical bookings/payments exist; hard delete only if completely unused.
 */
export async function DELETE(req: NextRequest, ctx: RouteContext) {
  try {
    const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'customer-delete' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { id: customerId } = await ctx.params;
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'DELETE_CUSTOMER',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const { businessId: callerBusinessId, uid, email, isPlatformAdmin } = authContext!;
    const custRef = adminDb.collection('customers').doc(customerId);
    const custSnap = await custRef.get();
    if (!custSnap.exists) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    const cust = custSnap.data()!;
    const businessId = cust.businessId || callerBusinessId;
    if (!isPlatformAdmin && businessId !== callerBusinessId) {
      return NextResponse.json({ error: 'Forbidden: Cross-organization archive denied' }, { status: 403 });
    }

    const [activeSnap, anyBookingSnap] = await Promise.all([
      adminDb
        .collection('bookings')
        .where('customerId', '==', customerId)
        .where('bookingStatus', '==', 'ACTIVE')
        .limit(1)
        .get(),
      adminDb
        .collection('bookings')
        .where('customerId', '==', customerId)
        .limit(1)
        .get(),
    ]);

    if (!activeSnap.empty) {
      return NextResponse.json(
        { error: 'Cannot remove or archive a customer with active ongoing rentals.' },
        { status: 409 }
      );
    }

    const batch = adminDb.batch();
    const auditRef = adminDb.collection('auditLogs').doc();

    if (!anyBookingSnap.empty || Number(cust.totalSpent || 0) > 0 || Number(cust.loyaltyPoints || 0) > 0) {
      batch.update(custRef, {
        status: 'ARCHIVED',
        archivedAt: FieldValue.serverTimestamp(),
        archivedBy: uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      batch.set(auditRef, {
        id: auditRef.id,
        businessId,
        action: 'CUSTOMER_ARCHIVE',
        performedByUid: uid,
        performedByEmail: email || 'staff',
        entityId: customerId,
        details: { name: cust.name, phone: cust.phone },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
      await batch.commit();
      return NextResponse.json({
        success: true,
        archived: true,
        message: 'Customer has historical activity and was safely archived.',
      });
    }

    batch.delete(custRef);
    batch.set(auditRef, {
      id: auditRef.id,
      businessId,
      action: 'CUSTOMER_DELETE',
      performedByUid: uid,
      performedByEmail: email || 'staff',
      entityId: customerId,
      details: { name: cust.name, phone: cust.phone },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return NextResponse.json({ success: true, archived: false, message: 'Customer deleted successfully.' });
  } catch (error: any) {
    console.error('DELETE customer error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to delete customer' }, { status: 500 });
  }
}
