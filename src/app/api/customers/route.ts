import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, AggregateField } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'VIEW_CUSTOMERS',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Internal Server Error: Firebase Admin SDK not configured' }, { status: 500 });
    }

    const isStats = req.nextUrl.searchParams.get('stats') === 'true';
    if (isStats) {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      // Single-field queries on businessId avoid composite index errors entirely
      const [customersSnap, tripsCountSnap, bookingsPaidAggSnap] = await Promise.all([
        adminDb
          .collection('customers')
          .where('businessId', '==', businessId)
          .select('totalRentals', 'totalSpent', 'lastRentalAt', 'walletBalance', 'notes')
          .get(),
        adminDb
          .collection('bookings')
          .where('businessId', '==', businessId)
          .where('bookingStatus', '==', 'COMPLETED')
          .count()
          .get()
          .catch(() => null),
        adminDb
          .collection('bookings')
          .where('businessId', '==', businessId)
          .where('paymentStatus', '==', 'PAID')
          .aggregate({
            totalPaid: AggregateField.sum('amountPaid'),
            totalFare: AggregateField.sum('totalFare'),
          })
          .get()
          .catch(() => null),
      ]);

      const totalCustomers = customersSnap.size;
      let customersTotalSpent = 0;
      let repeatRentersCount = 0;
      let frequentCount = 0;
      let inactiveCount = 0;

      for (const doc of customersSnap.docs) {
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

      // Safe debt count: attempt fast query, fallback to negative wallet balances
      let debtCount = 0;
      try {
        const debtSnap = await adminDb
          .collection('bookings')
          .where('businessId', '==', businessId)
          .where('paymentStatus', '==', 'PENDING')
          .where('bookingStatus', '==', 'COMPLETED')
          .count()
          .get();
        debtCount = debtSnap.data().count;
      } catch {
        debtCount = customersSnap.docs.filter(
          (d) =>
            (Number(d.data().walletBalance) || 0) < 0 ||
            (typeof d.data().notes === 'string' &&
              (d.data().notes.toLowerCase().includes('unpaid') ||
                d.data().notes.toLowerCase().includes('debt')))
        ).length;
      }

      const bookingsPaidRevenue =
        Number(bookingsPaidAggSnap?.data()?.totalPaid || bookingsPaidAggSnap?.data()?.totalFare) || 0;
      const totalRevenueAll = Math.max(customersTotalSpent, bookingsPaidRevenue);

      const totalTripsAll =
        tripsCountSnap?.data()?.count ??
        customersSnap.docs.reduce((sum, d) => sum + (Number(d.data().totalRentals) || 0), 0);

      return NextResponse.json({
        success: true,
        stats: {
          totalCustomers,
          totalTripsAll,
          totalRevenueAll: Math.round(totalRevenueAll),
          repeatRentersCount,
          segmentCounts: {
            ALL: totalCustomers,
            FREQUENT: frequentCount,
            DEBT: debtCount,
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

    const customers = listSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return NextResponse.json({ success: true, customers });
  } catch (error: any) {
    console.error('Get customers error:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch customer data' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_CUSTOMERS',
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

    const custDocRef = adminDb.collection('customers').doc();
    await custDocRef.set({
      id: custDocRef.id,
      businessId,
      name: name.trim(),
      phone: phone.trim(),
      email: email ? email.trim() : '',
      registrationNumber: regNum || null,
      nationalId: nationalId ? nationalId.trim() : '',
      address: address ? address.trim() : '',
      notes: notes ? notes.trim() : '',
      totalRentals: 0,
      totalSpent: 0,
      loyaltyPoints: 0,
      lifetimePoints: 0,
      membershipTier: 'Bronze',
      walletBalance: 0,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, customerId: custDocRef.id });
  } catch (error: any) {
    console.error('Create customer error:', error);
    return NextResponse.json({ error: error.message || 'Failed to create customer' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_CUSTOMERS',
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
    const activeRentalsSnap = await adminDb!
      .collection('bookings')
      .where('customerId', '==', customerId)
      .where('bookingStatus', '==', 'ACTIVE')
      .get();

    if (!activeRentalsSnap.empty) {
      return NextResponse.json({ error: 'Cannot delete customer with active ongoing rentals.' }, { status: 400 });
    }

    await customerRef.delete();
    return NextResponse.json({ success: true, message: 'Customer deleted successfully.' });
  } catch (error: any) {
    console.error('Delete customer error:', error);
    return NextResponse.json({ error: error.message || 'Failed to delete customer' }, { status: 500 });
  }
}
