import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { generatePhoneLookupKeys, normalizeKenyanPhone } from '@/lib/phoneUtils';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

const businessMetaCache = new Map<
  string,
  { codePrefix: string; hourlyRate: number; expiresAt: number }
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

    // Cache business prefix/pricing for 5 minutes to avoid an extra pre-transaction Firestore read
    const nowMs = Date.now();
    let bizData = businessMetaCache.get(businessId);
    if (!bizData || bizData.expiresAt <= nowMs) {
      const bizSnap = await adminDb.collection('businesses').doc(businessId).get();
      const rawBiz = bizSnap.exists ? bizSnap.data() : null;
      bizData = {
        codePrefix: rawBiz?.codePrefix || (businessId === 'swift-pedals' ? 'SP' : 'BK'),
        hourlyRate: rawBiz?.settings?.pricing?.hourlyRate || 50,
        expiresAt: nowMs + 5 * 60 * 1000,
      };
      businessMetaCache.set(businessId, bizData);
    }
    const codePrefix = bizData.codePrefix;

    const tenantCounterRef = adminDb.collection('businesses').doc(businessId).collection('settings').doc('counters');
    const bookingsCollection = adminDb.collection('bookings');
    const bikesCollection = adminDb.collection('bikes');
    const customersCollection = adminDb.collection('customers');

    let bookingCode = '';
    let bookingId = '';

    await adminDb.runTransaction(async (transaction) => {
      // 1. ALL READS IN PARALLEL (single round-trip instead of 4 sequential round-trips)
      const bikeRef = bikesCollection.doc(bikeId);
      const existingBookingsQuery = bookingsCollection
        .where('businessId', '==', businessId)
        .where('bikeId', '==', bikeId)
        .where('bookingStatus', 'in', ['ACTIVE'])
        .limit(1);
      const phoneKeys = generatePhoneLookupKeys(customerPhone).slice(0, 30);
      const customerQuery = customersCollection
        .where('businessId', '==', businessId)
        .where('phone', 'in', phoneKeys)
        .limit(10);

      const [bikeSnap, querySnap, customerQuerySnap, counterDoc] = await Promise.all([
        transaction.get(bikeRef),
        transaction.get(existingBookingsQuery),
        transaction.get(customerQuery),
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

      if (bike.status === 'RENTED' || !querySnap.empty) {
        throw new Error('Double-booking Conflict: Bike is already actively rented out.');
      }

      // 2. ALL WRITES
      let customerId = '';
      if (!customerQuerySnap.empty) {
        const sortedDocs = [...customerQuerySnap.docs].sort((a, b) => {
          const ptsDiff = (Number(b.data()?.loyaltyPoints) || 0) - (Number(a.data()?.loyaltyPoints) || 0);
          if (ptsDiff !== 0) return ptsDiff;
          return (Number(b.data()?.totalRentals) || 0) - (Number(a.data()?.totalRentals) || 0);
        });
        const bestDoc = sortedDocs[0];
        customerId = bestDoc.id;
        const custData = bestDoc.data();
        const updatePayload: Record<string, any> = {
          updatedAt: FieldValue.serverTimestamp(),
        };
        if (customerName && !custData.name) updatePayload.name = customerName;
        if (regNum && (!custData.registrationNumber || custData.registrationNumber !== regNum)) {
          updatePayload.registrationNumber = regNum;
        }
        transaction.update(bestDoc.ref, updatePayload);
      } else {
        const newCustomerRef = customersCollection.doc();
        customerId = newCustomerRef.id;
        transaction.set(newCustomerRef, {
          id: customerId,
          businessId,
          name: customerName,
          phone: customerPhone,
          email: customerEmail || null,
          registrationNumber: regNum,
          totalRentals: 0,
          totalSpent: 0,
          loyaltyPoints: 0,
          lifetimePoints: 0,
          membershipTier: 'Bronze',
          walletBalance: 0,
          lastRentalAt: null,
          notes: '',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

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
        customerPhone,
        customerEmail: customerEmail || null,
        registrationNumber: regNum,
        customerRegNumber: regNum,
        bikeId,
        bikeCode: bike.bikeCode,
        bikeName: bike.name,
        scheduledStartAt: Timestamp.fromDate(newStart),
        actualStartAt: Timestamp.fromDate(newStart),
        actualReturnAt: null,
        bookingStatus: 'ACTIVE',
        paymentStatus: 'PENDING',
        hourlyRate: bike.hourlyRate || bizData.hourlyRate || 50,
        dailyRate: 300,
        rentalType: rentalType === 'daily' ? 'daily' : 'hourly',
        durationMinutes: null,
        totalFare: null,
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
    });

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
