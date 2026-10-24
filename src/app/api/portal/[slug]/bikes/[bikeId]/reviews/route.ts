import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';

type RouteContext = { params: Promise<{ slug: string; bikeId: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    const { slug, bikeId } = await ctx.params;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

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

    // Fetch reviews for this bike
    const reviewsSnap = await adminDb
      .collection('reviews')
      .where('businessId', '==', businessId)
      .where('bikeId', '==', bikeId)
      .orderBy('createdAt', 'desc')
      .limit(30)
      .get();

    const distribution = {
      5: 0,
      4: 0,
      3: 0,
      2: 0,
      1: 0,
    };

    let totalRatingSum = 0;

    const reviews = reviewsSnap.docs.map((doc) => {
      const d = doc.data();
      const rating = Math.max(1, Math.min(5, Math.round(d.rating || 5)));
      distribution[rating as 1 | 2 | 3 | 4 | 5] = (distribution[rating as 1 | 2 | 3 | 4 | 5] || 0) + 1;
      totalRatingSum += rating;

      // Privacy-safe customer display name: "First L."
      const rawName = d.customerName || 'Verified Rider';
      const parts = rawName.trim().split(' ');
      const safeName =
        parts.length > 1
          ? `${parts[0]} ${parts[parts.length - 1].charAt(0)}.`
          : parts[0];

      return {
        id: doc.id,
        rating,
        comment: d.comment || '',
        customerName: safeName,
        rentalType: d.rentalType || 'hourly',
        createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : new Date().toISOString(),
      };
    });

    const totalReviews = reviews.length;
    const averageRating = totalReviews > 0 ? Number((totalRatingSum / totalReviews).toFixed(1)) : 5.0;

    return NextResponse.json({
      success: true,
      averageRating,
      totalReviews,
      distribution,
      reviews,
    });
  } catch (error: any) {
    console.error('Fetch bike reviews error:', error);
    return NextResponse.json({ error: error.message || 'Internal error' }, { status: 500 });
  }
}
