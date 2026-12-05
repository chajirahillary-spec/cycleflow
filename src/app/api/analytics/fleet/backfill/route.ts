import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { computeFleetAnalytics } from '@/lib/analytics/bikeMetrics';

export const dynamic = 'force-dynamic';

/**
 * POST /api/analytics/fleet/backfill
 * Recomputes authoritative `totalRentals` and `totalRevenue` (strictly PAID verified bookings)
 * on every bike document in the organization, fixing historical counter drift without fabricating data.
 */
export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 10, windowMs: 60_000, keyPrefix: 'analytics-fleet-backfill' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_BOOKINGS',
    });
    if (errorResponse) return errorResponse;

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const { businessId, uid, email } = authContext!;
    const allTime = await computeFleetAnalytics({
      businessId,
      period: 'all',
    });

    // Update each bike's canonical counters in chunks of 400
    let updatedCount = 0;
    const chunks: typeof allTime.bikes[] = [];
    for (let i = 0; i < allTime.bikes.length; i += 400) {
      chunks.push(allTime.bikes.slice(i, i + 400));
    }

    for (const chunk of chunks) {
      const batch = adminDb.batch();
      for (const b of chunk) {
        const ref = adminDb.collection('bikes').doc(b.bikeId);
        batch.update(ref, {
          totalRentals: b.rentalsCount,
          totalRevenue: b.verifiedRevenue,
          analyticsLastSyncedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        updatedCount += 1;
      }
      await batch.commit();
    }

    const auditRef = adminDb.collection('auditLogs').doc();
    await auditRef.set({
      id: auditRef.id,
      businessId,
      action: 'FLEET_ANALYTICS_BACKFILL',
      performedByUid: uid,
      performedByEmail: email || 'operator@cycleflow.com',
      entityId: businessId,
      details: {
        updatedBikes: updatedCount,
        totalVerifiedRevenue: allTime.overview.totalVerifiedRevenue,
        totalRentals: allTime.overview.totalRentals,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      updatedBikes: updatedCount,
      overview: allTime.overview,
    });
  } catch (error: any) {
    console.error('Fleet analytics backfill error:', error);
    return NextResponse.json(
      { error: error?.message || 'Backfill failed' },
      { status: 500 }
    );
  }
}
