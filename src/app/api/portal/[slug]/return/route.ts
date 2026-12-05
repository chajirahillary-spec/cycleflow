import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { calculateFare } from '@/lib/pricing';
import { requireApprovedPortalBusiness } from '@/lib/mpesa/business';
import { getLoyaltyConfig, calculateRideLoyaltyPoints, calculateTier } from '@/lib/loyaltyEngine';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const portalCheck = await requireApprovedPortalBusiness(slug, 'PORTAL_PUBLIC');
    if (portalCheck.errorResponse || !portalCheck.business) {
      return portalCheck.errorResponse || NextResponse.json({ error: 'Organization not found or portal disabled' }, { status: 404 });
    }
    const portalBusinessId = portalCheck.business.id;

    const body = await req.json();
    const { bookingId, returnCondition, returnNotes } = body;

    if (!bookingId) {
      return NextResponse.json({ error: 'Missing bookingId' }, { status: 400 });
    }

    const bookingRef = adminDb.collection('bookings').doc(bookingId);
    let fareResult: any = null;
    let loyaltyEarned = 0;

    // Pre-fetch loyalty config outside transaction (it performs its own Firestore reads)
    // We need the booking's businessId first, so read it pre-transaction
    const bookingPreRead = await bookingRef.get();
    if (!bookingPreRead.exists || bookingPreRead.data()?.businessId !== portalBusinessId) {
      return NextResponse.json({ error: 'Booking not found for this organization.' }, { status: 404 });
    }
    const preBusinessId = bookingPreRead.data()?.businessId || portalBusinessId;
    let hourlyPts = 10;
    let dailyPts = 30;
    if (preBusinessId) {
      try {
        const config = await getLoyaltyConfig(preBusinessId);
        const hr = config.rules.find((r) => r.type === 'HOURLY_RIDE');
        const dy = config.rules.find((r) => r.type === 'FULL_DAY_RIDE');
        if (hr) hourlyPts = hr.points;
        if (dy) dailyPts = dy.points;
      } catch { /* use defaults if config fetch fails */ }
    }

    await adminDb.runTransaction(async (transaction) => {
      const bSnap = await transaction.get(bookingRef);
      if (!bSnap.exists) {
        throw new Error('Booking not found');
      }

      const booking = bSnap.data()!;

      // Idempotency: If ride is already completed or payment pending, return existing receipt details gracefully
      if (booking.bookingStatus === 'COMPLETED' || booking.bookingStatus === 'PAYMENT_PENDING') {
        fareResult = {
          totalFare: booking.totalFare || booking.amountExpected || 0,
          baseRentalFare: booking.baseRentalFare || booking.totalFare || 0,
          durationMinutes: booking.durationMinutes || 0,
          billableHours: booking.billableHours || 1,
          bookingCode: booking.bookingCode,
          bikeCode: booking.bikeCode,
          bikeName: booking.bikeName,
          customerName: booking.customerName,
          loyaltyEarned: booking.loyaltyPointsEarned || 0,
          pricingTier: booking.rentalType === 'daily' ? 'Full Day Flat Rate' : 'Standard Rate',
        };
        return;
      }

      if (booking.bookingStatus === 'ACTIVE') {
        throw new Error('Rides must be concluded and inspected by station staff at the rental desk.');
      }

      if (booking.bookingStatus !== 'COMPLETED' && booking.bookingStatus !== 'PAYMENT_PENDING') {
        throw new Error(`Cannot retrieve receipt for booking with status '${booking.bookingStatus}'.`);
      }

      const bikeRef = adminDb!.collection('bikes').doc(booking.bikeId);
      let customerRef = booking.customerId ? adminDb!.collection('customers').doc(booking.customerId) : null;

      let [bikeSnap, custSnap] = await Promise.all([
        transaction.get(bikeRef),
        customerRef ? transaction.get(customerRef) : Promise.resolve(null as any),
      ]);

      const bookingBusinessId = booking.businessId || preBusinessId;

      if ((!custSnap || !custSnap.exists) && booking.customerPhone) {
        const phoneKeys = generatePhoneLookupKeys(booking.customerPhone).slice(0, 30);
        let custByPhoneQ = adminDb!.collection('customers').where('phone', 'in', phoneKeys);
        if (bookingBusinessId) custByPhoneQ = custByPhoneQ.where('businessId', '==', bookingBusinessId);
        const custByPhone = await transaction.get(custByPhoneQ.limit(1));
        if (!custByPhone.empty) {
          customerRef = custByPhone.docs[0].ref;
          custSnap = custByPhone.docs[0];
        }
      }

      const start = booking.actualStartAt?.toDate ? booking.actualStartAt.toDate() : new Date();
      const returnDate = new Date();
      const isDaily = booking.rentalType === 'daily';

      // Authoritative centralized fare calculation (Section 21 & 22)
      const result = calculateFare(start, returnDate, isDaily);

      // Preview-only loyalty points (awarded strictly once payment is verified as PAID)
      const roundedMinutes = Math.round(result.durationMinutes);
      const previewPoints = calculateRideLoyaltyPoints({
        durationMinutes: roundedMinutes,
        rentalType: booking.rentalType || (isDaily ? 'daily' : 'hourly'),
        isDaily,
        hourlyRatePoints: hourlyPts,
        dailyRatePoints: dailyPts,
        amountPaid: result.totalFare,
        totalFare: result.totalFare,
        hourlyRate: booking.hourlyRate || 50,
      });
      loyaltyEarned = 0;

      fareResult = {
        ...result,
        start,
        returnDate,
        bookingCode: booking.bookingCode,
        bikeCode: booking.bikeCode,
        bikeName: booking.bikeName,
        customerName: booking.customerName,
        loyaltyEarned: 0,
        estimatedLoyaltyPoints: previewPoints,
      };

      const condition = returnCondition || 'Good condition';
      const isDamaged = condition.toLowerCase().includes('damage') || condition.toLowerCase().includes('puncture');
      const finalBikeStatus = isDamaged ? 'MAINTENANCE' : 'AVAILABLE';

      // Update Booking: Status is PAYMENT_PENDING, Payment remains PENDING (do NOT credit spend/rentals/points yet!)
      transaction.update(bookingRef, {
        actualReturnAt: Timestamp.fromDate(returnDate),
        bookingStatus: 'PAYMENT_PENDING',
        paymentStatus: 'PENDING',
        amountExpected: result.totalFare,
        totalFare: result.totalFare,
        grossFare: result.totalFare,
        netCollectibleAmount: Math.max(0, result.totalFare - (Number(booking.loyaltyDiscountAmount) || 0)),
        paidCashAmount: 0,
        amountPaid: Number(booking.loyaltyDiscountAmount) || 0,
        outstandingBalance: Math.max(0, result.totalFare - (Number(booking.loyaltyDiscountAmount) || 0)),
        baseRentalFare: result.totalFare,
        durationMinutes: result.durationMinutes,
        billableHours: result.billableHours,
        returnCondition: condition,
        returnNotes: returnNotes || '',
        loyaltyPointsEarned: 0,
        rentalStatsCounted: false,
        totalRentalsIncremented: false,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Update Bike Status (note: revenue/rental stats reflect completed physical ride return; customer spend/points wait for payment)
      if (bikeSnap.exists) {
        const bData = bikeSnap.data()!;
        transaction.update(bikeRef, {
          status: finalBikeStatus,
          condition: isDamaged ? `Inspection defect: ${condition}` : bData.condition,
          totalRentals: (bData.totalRentals || 0) + 1,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      // Only update customer contact linkage metadata here; never bump totalRentals, totalSpent, or loyaltyPoints before PAID!
      if (custSnap && custSnap.exists && customerRef) {
        transaction.update(customerRef, {
          lastRentalAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: 'Rental returned! Points and receipt are issued once payment is confirmed.',
      result: fareResult,
      loyaltyEarned,
    });
  } catch (error: any) {
    console.error('Portal return error:', error);
    return NextResponse.json({ error: error.message || 'Failed to complete return' }, { status: 400 });
  }
}
