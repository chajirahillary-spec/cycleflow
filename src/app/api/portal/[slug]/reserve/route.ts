import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { checkBikeAvailabilityConflict } from '@/lib/conflictEngine';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const body = await req.json();
    const { bikeId, customerName, customerPhone, registrationNumber, rentalType, scheduledDate, isAdvanceBooking } = body;

    if (!bikeId || !customerName?.trim() || !customerPhone?.trim()) {
      return NextResponse.json(
        { error: 'Missing required details: bikeId, name, and phone number are required.' },
        { status: 400 }
      );
    }

    const cleanPhone = customerPhone.trim().replace(/\s+/g, '');
    const cleanName = customerName.trim();
    const regNum = registrationNumber?.trim() || null;
    const isDailyRental = rentalType === 'daily';

    // Resolve business
    let bizDoc = await adminDb.collection('businesses').doc(slug).get();
    if (!bizDoc.exists) {
      const snap = await adminDb.collection('businesses').where('slug', '==', slug).limit(1).get();
      if (!snap.empty) {
        bizDoc = snap.docs[0];
      }
    }

    if (!bizDoc.exists) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const bizData = bizDoc.data()!;
    const businessId = bizDoc.id;

    // Resolve unmasked phone from existing customer if a masked phone was submitted
    let resolvedPhone = cleanPhone;
    if ((cleanPhone.includes('•') || cleanPhone.includes('*')) && regNum) {
      const regSnap = await adminDb
        .collection('customers')
        .where('businessId', '==', businessId)
        .where('registrationNumber', '==', regNum.toUpperCase())
        .limit(1)
        .get();
      if (!regSnap.empty) {
        const found = regSnap.docs[0].data();
        if (found.phone && !found.phone.includes('•') && !found.phone.includes('*')) {
          resolvedPhone = found.phone;
        }
      }
    }
    const finalPhone = resolvedPhone;

    // Check portal enablement
    const isPortalAllowed = Boolean(bizData.portalEnabled || bizData.settings?.portal?.enabled);
    if (!isPortalAllowed || bizData.status === 'suspended') {
      return NextResponse.json({ error: 'Public booking not enabled for this organization' }, { status: 403 });
    }

    const holdWindowMinutes = bizData.settings?.portal?.holdWindowMinutes || 25;
    const codePrefix = bizData.codePrefix || (businessId === 'swift-pedals' ? 'SP' : 'CF');

    // Anti-hoarding check: Ensure this phone number doesn't already have an active hold
    const existingHolds = await adminDb
      .collection('bookings')
      .where('businessId', '==', businessId)
      .where('customerPhone', '==', finalPhone)
      .where('bookingStatus', '==', 'PENDING')
      .get();

    const now = Date.now();
    const activeHoldDoc = existingHolds.docs.find((d) => {
      const bData = d.data();
      if (bData.rentalType === 'daily') return true; // full-day hold active for the day
      return bData.reservationExpiresAt && bData.reservationExpiresAt.toMillis() > now;
    });

    if (activeHoldDoc) {
      const activeData = activeHoldDoc.data();
      return NextResponse.json(
        {
          error: `You already have an active bike hold (#${activeData.bookingCode} for ${activeData.bikeName}). Please complete or cancel it before reserving another bike.`,
          existingBookingId: activeHoldDoc.id,
        },
        { status: 409 }
      );
    }
    // Check bike availability and group ride conflict matrix (Section 40, 41, 77)
    const proposedStartMs = (isAdvanceBooking && scheduledDate) 
      ? new Date(scheduledDate + 'T00:00:00+03:00').getTime() 
      : now;
    const proposedEndMs = isDailyRental 
      ? (isAdvanceBooking && scheduledDate ? new Date(scheduledDate + 'T23:59:59+03:00').getTime() : now + 24 * 3600 * 1000) 
      : now + holdWindowMinutes * 60 * 1000;

    const targetDate = scheduledDate || (isDailyRental ? new Date(now + 3 * 3600 * 1000).toISOString().slice(0, 10) : undefined);

    const conflictCheck = await checkBikeAvailabilityConflict(
      businessId, 
      bikeId, 
      proposedStartMs, 
      proposedEndMs,
      undefined,
      {
        rentalType: isDailyRental ? 'daily' : 'hourly',
        scheduledDate: targetDate,
        customerPhone: finalPhone,
      }
    );
    if (conflictCheck.hasConflict) {
      return NextResponse.json({ error: conflictCheck.reason }, { status: 409 });
    }

    const bookingsCollection = adminDb.collection('bookings');
    const bikesCollection = adminDb.collection('bikes');
    const customersCollection = adminDb.collection('customers');
    const tenantCounterRef = adminDb.collection('businesses').doc(businessId).collection('settings').doc('counters');

    // Query active pins for this business to guarantee zero PIN collision across active reservations
    const activeBookingsWithPin = await bookingsCollection
      .where('businessId', '==', businessId)
      .where('bookingStatus', 'in', ['PENDING', 'SCHEDULED', 'CONFIRMED'])
      .limit(200)
      .get();
    const existingActivePins = new Set(
      activeBookingsWithPin.docs.map((d) => d.data().reservationPin).filter(Boolean)
    );

    // Generate cryptographically unpredictable strictly 4-digit PIN (1000 - 9999)
    let pin = crypto.randomInt(1000, 10000).toString();
    let pinAttempts = 0;
    while (existingActivePins.has(pin) && pinAttempts < 20) {
      pin = crypto.randomInt(1000, 10000).toString();
      pinAttempts++;
    }

    // Section 12 & 22: Hourly bookings receive a 25-min hold countdown.
    // Full-day bookings are held for the day and expire at the end of that day (23:59:59 EAT).
    let expiresAtMillis: number;
    if (isDailyRental) {
      const targetDate = scheduledDate || new Date(now + 3 * 3600 * 1000).toISOString().slice(0, 10);
      expiresAtMillis = new Date(targetDate + 'T23:59:59+03:00').getTime();
    } else if (isAdvanceBooking && scheduledDate) {
      expiresAtMillis = new Date(scheduledDate + 'T23:59:59+03:00').getTime();
    } else {
      expiresAtMillis = now + holdWindowMinutes * 60 * 1000;
    }
    const expiresAt = Timestamp.fromMillis(expiresAtMillis);

    let bookingId = '';
    let bookingCode = '';
    let bikeName = '';
    let bikeCode = '';

    await adminDb.runTransaction(async (transaction) => {
      // 1. ALL READS IN PARALLEL
      const bikeRef = bikesCollection.doc(bikeId);
      const phoneKeys = generatePhoneLookupKeys(finalPhone).slice(0, 30);
      const custQuery = customersCollection
        .where('businessId', '==', businessId)
        .where('phone', 'in', phoneKeys.length > 0 ? phoneKeys : [finalPhone])
        .limit(10);

      const [bikeSnap, custSnap, counterDoc] = await Promise.all([
        transaction.get(bikeRef),
        transaction.get(custQuery),
        transaction.get(tenantCounterRef),
      ]);

      if (!bikeSnap.exists) {
        throw new Error('Selected bike does not exist.');
      }

      const bike = bikeSnap.data()!;
      if (bike.businessId !== businessId) {
        throw new Error('Security violation: Bike does not belong to this organization.');
      }

      if (bike.status !== 'AVAILABLE') {
        throw new Error(`This bike is currently ${bike.status} and cannot be reserved.`);
      }

      // 2. ALL WRITES
      let customerId = '';
      if (!custSnap.empty) {
        const sortedDocs = [...custSnap.docs].sort((a, b) => {
          const ptsDiff = (Number(b.data()?.loyaltyPoints) || 0) - (Number(a.data()?.loyaltyPoints) || 0);
          if (ptsDiff !== 0) return ptsDiff;
          return (Number(b.data()?.totalRentals) || 0) - (Number(a.data()?.totalRentals) || 0);
        });
        const bestDoc = sortedDocs[0];
        customerId = bestDoc.id;
        transaction.update(bestDoc.ref, {
          name: cleanName,
          ...(regNum ? { registrationNumber: regNum } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        const newCustomerRef = customersCollection.doc();
        customerId = newCustomerRef.id;
        transaction.set(newCustomerRef, {
          id: customerId,
          businessId,
          name: cleanName,
          phone: finalPhone,
          email: null,
          registrationNumber: regNum,
          totalRentals: 0,
          totalSpent: 0,
          loyaltyPoints: 0,
          lifetimePoints: 0,
          membershipTier: 'Bronze',
          walletBalance: 0,
          lastRentalAt: null,
          notes: 'Customer registered via online bike reservation',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      let nextBookingCount = 1001;
      if (counterDoc.exists) {
        const cData = counterDoc.data();
        nextBookingCount = (cData?.bookings || 1000) + 1;
      }

      bookingCode = `BK-${codePrefix}-${String(nextBookingCount).padStart(4, '0')}`;
      const newBookingRef = bookingsCollection.doc();
      bookingId = newBookingRef.id;
      bikeName = bike.name;
      bikeCode = bike.bikeCode;

      transaction.set(newBookingRef, {
        id: bookingId,
        businessId,
        bookingCode,
        customerId,
        customerName: cleanName,
        customerPhone: finalPhone,
        customerEmail: null,
        registrationNumber: regNum,
        customerRegNumber: regNum,
        bikeId,
        bikeCode: bike.bikeCode,
        bikeName: bike.name,
        scheduledStartAt: (isAdvanceBooking && scheduledDate) ? new Date(scheduledDate + 'T07:00:00+03:00') : FieldValue.serverTimestamp(),
        scheduledEndAt: (isAdvanceBooking && scheduledDate) ? new Date(scheduledDate + 'T20:00:00+03:00') : null,
        actualStartAt: null,
        actualReturnAt: null,
        bookingStatus: (isAdvanceBooking && scheduledDate) ? 'SCHEDULED' : 'PENDING',
        paymentStatus: 'PENDING',
        hourlyRate: bike.hourlyRate || bizData.settings?.pricing?.hourlyRate || 50,
        dailyRate: bike.dailyRate || bizData.settings?.pricing?.dailyRate || 300,
        rentalType: isDailyRental ? 'daily' : 'hourly',
        durationMinutes: null,
        totalFare: null,
        notes: isDailyRental ? 'Full-day pass reservation via customer portal' : 'Hourly hold reservation via customer portal',
        isSelfService: true,
        reservationPin: pin,
        reservationExpiresAt: expiresAt,
        scheduledDate: (isAdvanceBooking && scheduledDate) ? scheduledDate : null,
        isAdvanceBooking: Boolean(isAdvanceBooking),
        claimedAt: null,
        inspectionCompleted: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Mark bike as RESERVED and record currentBookingId so no one else can book it concurrently
      if (isAdvanceBooking && scheduledDate) {
        transaction.set(bikeRef, { 
          scheduledDates: FieldValue.arrayUnion(scheduledDate),
          currentBookingId: bookingId,
        }, { merge: true });
      } else {
        transaction.update(bikeRef, {
          status: 'RESERVED',
          currentBookingId: bookingId,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      transaction.set(
        tenantCounterRef,
        { bookings: nextBookingCount, updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );
    });

    return NextResponse.json({
      success: true,
      bookingId,
      bookingCode,
      bikeId,
      bikeCode,
      bikeName,
      customerName: cleanName,
      customerPhone: cleanPhone,
      pin,
      rentalType: isDailyRental ? 'daily' : 'hourly',
      createdAt: new Date().toISOString(),
      expiresAt: expiresAt ? expiresAt.toDate().toISOString() : null,
      expiresAtMillis,
      holdWindowMinutes: isDailyRental ? null : holdWindowMinutes,
      status: (isAdvanceBooking && scheduledDate) ? 'SCHEDULED' : 'PENDING',
      scheduledDate: (isAdvanceBooking && scheduledDate) ? scheduledDate : undefined,
      isAdvanceBooking: Boolean(isAdvanceBooking),
      message: (isAdvanceBooking && scheduledDate)
        ? `Advance booking confirmed! The bike is scheduled for ${scheduledDate}.`
        : isDailyRental
        ? 'Full-day bike pass confirmed! The bike is reserved for you today.'
        : `Bike successfully reserved! You have ${holdWindowMinutes} minutes to reach the station.`,
    });
  } catch (error: any) {
    console.error('Express reservation error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to complete reservation' },
      { status: 500 }
    );
  }
}
