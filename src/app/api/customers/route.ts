import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, AggregateField } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { resolveOrCreateCustomer } from '@/lib/customerResolver';
import { getBookingPaidCashAmount, getBookingOutstandingBalance } from '@/lib/metrics/definitions';

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_CUSTOMERS',
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const isStats = req.nextUrl.searchParams.get('stats') === 'true';
    if (isStats) {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      const [customersSnap, bookingsSnap] = await Promise.all([
        adminDb
          .collection('customers')
          .where('businessId', '==', businessId)
          .select('status', 'totalRentals', 'totalSpent', 'lastRentalAt', 'walletBalance', 'notes', 'loyaltyPoints')
          .get(),
        adminDb
          .collection('bookings')
          .where('businessId', '==', businessId)
          .select(
            'customerId',
            'bookingStatus',
            'paymentStatus',
            'cancellationType',
            'totalFare',
            'grossFare',
            'amountExpected',
            'amountPaid',
            'paidCashAmount',
            'cashAmountPaid',
            'loyaltyDiscountAmount'
          )
          .get(),
      ]);

      const activeCustomers = customersSnap.docs.filter((d) => d.data().status !== 'ARCHIVED');
      const totalCustomers = activeCustomers.length;
      let customersTotalSpent = 0;
      let repeatRentersCount = 0;
      let frequentCount = 0;
      let inactiveCount = 0;

      for (const doc of activeCustomers) {
        const d = doc.data();
        const rentals = Number(d.totalRentals) || 0;
        const spent = Number(d.totalSpent) || 0;
        customersTotalSpent += spent;

        if (rentals >= 5) repeatRentersCount++;
        if (rentals >= 10) frequentCount++;

        let lastDate: Date | null = null;
        if (typeof d.lastRentalAt?.toDate === 'function') {
          lastDate = d.lastRentalAt.toDate();
        } else if (typeof d.lastRentalAt?.seconds === 'number') {
          lastDate = new Date(d.lastRentalAt.seconds * 1000);
        } else if (typeof d.lastRentalAt?._seconds === 'number') {
          lastDate = new Date(d.lastRentalAt._seconds * 1000);
        } else if (typeof d.lastRentalAt === 'string') {
          lastDate = new Date(d.lastRentalAt);
        }

        if (!lastDate || isNaN(lastDate.getTime()) || lastDate <= thirtyDaysAgo) {
          inactiveCount++;
        }
      }

      // Compute verified revenue, paid trips, and customer debt directly from bookings ledger
      let verifiedPaidRevenue = 0;
      let unpaidReceivables = 0;
      let completedTripsCount = 0;
      const debtorsSet = new Set<string>();

      for (const bDoc of bookingsSnap.docs) {
        const b = bDoc.data();
        const bStatus = String(b.bookingStatus || '').toUpperCase();
        if (bStatus === 'COMPLETED') completedTripsCount++;
        if (b.paymentStatus === 'PAID') {
          verifiedPaidRevenue += getBookingPaidCashAmount(b);
        } else {
          const owed = getBookingOutstandingBalance(b);
          if (owed > 0 && (bStatus === 'COMPLETED' || bStatus === 'PAYMENT_PENDING')) {
            unpaidReceivables += owed;
            if (b.customerId) debtorsSet.add(b.customerId);
          }
        }
      }

      for (const doc of activeCustomers) {
        if ((Number(doc.data().walletBalance) || 0) < 0) {
          debtorsSet.add(doc.id);
        }
      }

      const totalTripsAll =
        completedTripsCount > 0
          ? completedTripsCount
          : activeCustomers.reduce((sum, d) => sum + (Number(d.data().totalRentals) || 0), 0);

      return NextResponse.json({
        success: true,
        stats: {
          totalCustomers,
          totalTripsAll,
          totalRevenueAll: Number(verifiedPaidRevenue.toFixed(2)),
          customersAggregateSpend: Number(customersTotalSpent.toFixed(2)),
          unpaidReceivables: Number(unpaidReceivables.toFixed(2)),
          repeatRentersCount,
          segmentCounts: {
            ALL: totalCustomers,
            FREQUENT: frequentCount,
            DEBT: debtorsSet.size,
            INACTIVE: inactiveCount,
          },
        },
      });
    }

    const limitNum = Math.min(500, Math.max(1, Number(req.nextUrl.searchParams.get('limit')) || 50));
    const listSnap = await adminDb
      .collection('customers')
      .where('businessId', '==', businessId)
      .orderBy('name', 'asc')
      .limit(limitNum)
      .get();

    const customers = listSnap.docs
      .filter((d) => d.data().status !== 'ARCHIVED')
      .map((d) => ({ id: d.id, ...d.data() }));
    return NextResponse.json({ success: true, customers });
  } catch (error: any) {
    console.error('Get customers error:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch customer data' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'REGISTER_CUSTOMER',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const body = await req.json();
    const { name, phone, email, nationalId, address, notes, registrationNumber } = body;

    if (!name || !phone) {
      return NextResponse.json({ error: 'Missing required customer name or phone' }, { status: 400 });
    }

    const regNum = (registrationNumber || body.customerRegNumber || body.studentId || '').trim();

    const resolved = await resolveOrCreateCustomer({
      businessId,
      name: name.trim(),
      phone: phone.trim(),
      email: email ? email.trim() : '',
      registrationNumber: regNum || null,
      nationalId: nationalId ? nationalId.trim() : '',
      address: address ? address.trim() : '',
      notes: notes ? notes.trim() : '',
      overwriteName: true,
      updateRegNo: Boolean(regNum),
    });

    return NextResponse.json({
      success: true,
      customerId: resolved.customerId,
      canonicalPhone: resolved.canonicalPhone,
      deduplicated: !resolved.isNew,
    });
  } catch (error: any) {
    console.error('Create customer error:', error);
    return NextResponse.json({ error: error.message || 'Failed to create customer' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'DELETE_CUSTOMER',
    });
    if (errorResponse) return errorResponse;

    const { businessId: callerBusinessId, isPlatformAdmin } = authContext!;
    const url = new URL(req.url);
    const customerId = url.searchParams.get('id') || url.searchParams.get('customerId');

    if (!customerId) {
      return NextResponse.json({ error: 'Bad Request: Missing customer ID' }, { status: 400 });
    }

    const customerRef = adminDb!.collection('customers').doc(customerId);
    const customerSnap = await customerRef.get();
    if (!customerSnap.exists) {
      return NextResponse.json({ error: 'Customer not found.' }, { status: 404 });
    }

    const customer = customerSnap.data()!;
    const customerBusinessId = customer.businessId || callerBusinessId;

    if (!isPlatformAdmin && customerBusinessId !== callerBusinessId) {
      return NextResponse.json({ error: 'Forbidden: You cannot delete customers from another organization.' }, { status: 403 });
    }

    // Check if customer has active rentals
    const [activeRentalsSnap, anyBookingSnap] = await Promise.all([
      adminDb!
        .collection('bookings')
        .where('customerId', '==', customerId)
        .where('bookingStatus', '==', 'ACTIVE')
        .limit(1)
        .get(),
      adminDb!
        .collection('bookings')
        .where('customerId', '==', customerId)
        .limit(1)
        .get(),
    ]);

    if (!activeRentalsSnap.empty) {
      return NextResponse.json({ error: 'Cannot delete customer with active ongoing rentals.' }, { status: 400 });
    }

    const batch = adminDb!.batch();
    const auditRef = adminDb!.collection('auditLogs').doc();
    if (!anyBookingSnap.empty || Number(customer.totalSpent || 0) > 0 || Number(customer.loyaltyPoints || 0) > 0) {
      batch.update(customerRef, {
        status: 'ARCHIVED',
        archivedAt: FieldValue.serverTimestamp(),
        archivedBy: authContext!.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });
      batch.set(auditRef, {
        id: auditRef.id,
        businessId: customerBusinessId,
        action: 'CUSTOMER_ARCHIVE',
        performedByUid: authContext!.uid,
        performedByEmail: authContext!.email || 'staff',
        entityId: customerId,
        details: { name: customer.name, phone: customer.phone },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
      await batch.commit();
      return NextResponse.json({ success: true, archived: true, message: 'Customer archived cleanly (historical records preserved).' });
    }

    batch.delete(customerRef);
    batch.set(auditRef, {
      id: auditRef.id,
      businessId: customerBusinessId,
      action: 'CUSTOMER_DELETE',
      performedByUid: authContext!.uid,
      performedByEmail: authContext!.email || 'staff',
      entityId: customerId,
      details: { name: customer.name, phone: customer.phone },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
    return NextResponse.json({ success: true, archived: false, message: 'Customer deleted successfully.' });
  } catch (error: any) {
    console.error('Delete customer error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete customer' }, { status: 500 });
  }
}
