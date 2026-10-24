import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const body = await req.json();
    const { bookingId, rating, comment } = body;

    if (!bookingId || !rating) {
      return NextResponse.json(
        { error: 'Missing bookingId or star rating' },
        { status: 400 }
      );
    }

    const cleanRating = Math.max(1, Math.min(5, Math.round(Number(rating))));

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

    const businessId = bizDoc.id;
    const bookingRef = adminDb.collection('bookings').doc(bookingId);

    await adminDb.runTransaction(async (transaction) => {
      const bSnap = await transaction.get(bookingRef);
      if (!bSnap.exists) {
        throw new Error('Booking not found');
      }

      const booking = bSnap.data()!;
      if (booking.businessId !== businessId) {
        throw new Error('Unauthorized booking review');
      }

      if (booking.bookingStatus !== 'COMPLETED') {
        throw new Error('Reviews can only be submitted for completed rides.');
      }

      if (booking.isReviewed) {
        throw new Error('A review has already been submitted for this ride.');
      }

      const bikeRef = adminDb!.collection('bikes').doc(booking.bikeId);
      const bikeSnap = await transaction.get(bikeRef);

      const reviewRef = adminDb!.collection('reviews').doc();

      // Write review document
      transaction.set(reviewRef, {
        id: reviewRef.id,
        businessId,
        bikeId: booking.bikeId,
        bikeCode: booking.bikeCode,
        bikeName: booking.bikeName,
        rideId: bookingId,
        bookingCode: booking.bookingCode,
        customerId: booking.customerId,
        customerName: booking.customerName || 'Verified Rider',
        rating: cleanRating,
        comment: comment ? String(comment).trim().slice(0, 500) : '',
        rentalType: booking.rentalType || 'hourly',
        createdAt: FieldValue.serverTimestamp(),
      });

      // Mark booking as reviewed (prevents duplicate reviews)
      transaction.update(bookingRef, {
        isReviewed: true,
        updatedAt: FieldValue.serverTimestamp(),
      });

      // Update bike aggregate rating
      if (bikeSnap.exists) {
        const bData = bikeSnap.data()!;
        const currentCount = bData.reviewCount || 0;
        const currentAvg = bData.ratingAverage || 5.0;
        const newCount = currentCount + 1;
        const newAvg = Number(((currentAvg * currentCount + cleanRating) / newCount).toFixed(1));

        transaction.update(bikeRef, {
          reviewCount: newCount,
          ratingAverage: newAvg,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    return NextResponse.json({
      success: true,
      message: 'Thank you! Your bike review has been submitted.',
    });
  } catch (error: any) {
    console.error('Submit review error:', error);
    return NextResponse.json({ error: error.message || 'Failed to submit review' }, { status: 400 });
  }
}
