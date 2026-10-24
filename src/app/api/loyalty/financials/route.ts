import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { Timestamp } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';

const POINTS_TO_KES = 0.5; // 1 pt = KES 0.50 cost to platform when redeemed
const FREE_HOUR_KES = 50;  // 1 free hour = KES 50 cost (1hr at KES 50/hr)

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req);
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    if (!businessId) {
      return NextResponse.json({ error: 'Business ID is required' }, { status: 400 });
    }

    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const url = new URL(req.url);
    const daysBack = Math.min(90, Math.max(7, parseInt(url.searchParams.get('days') || '30', 10)));

    const sinceDate = new Date();
    sinceDate.setDate(sinceDate.getDate() - daysBack);
    sinceDate.setHours(0, 0, 0, 0);

    // ── 1 & 2. Load loyalty transactions and customers in parallel ──────────
    const fetchTransactions = async (): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> => {
      try {
        const txSnap = await adminDb!
          .collection('loyaltyTransactions')
          .where('businessId', '==', businessId)
          .where('createdAt', '>=', Timestamp.fromDate(sinceDate))
          .orderBy('createdAt', 'desc')
          .limit(2000)
          .get();
        return txSnap.docs;
      } catch {
        try {
          const txSnap = await adminDb!
            .collection('loyaltyTransactions')
            .where('businessId', '==', businessId)
            .limit(2000)
            .get();
          return txSnap.docs;
        } catch (err: any) {
          console.warn('[Financials API] Could not fetch loyaltyTransactions:', err?.message || err);
          return [];
        }
      }
    };

    const fetchCustomers = async (): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> => {
      try {
        const custSnap = await adminDb!
          .collection('customers')
          .where('businessId', '==', businessId)
          .limit(1000)
          .get();
        return custSnap.docs;
      } catch (err: any) {
        console.warn('[Financials API] Could not fetch customers:', err?.message || err);
        return [];
      }
    };

    const [txDocs, custDocs] = await Promise.all([
      fetchTransactions(),
      fetchCustomers(),
    ]);

    // ── 3. Initialize daily series pre-populated with 0s ─────────────────────
    const dailyMap: Record<string, {
      date: string;
      pointsIssued: number;
      pointsRedeemed: number;
      issuanceCostKES: number;   // KES 0.50 per point issued (future liability)
      redemptionCostKES: number; // KES 0.50 per point redeemed (actual cost)
      earnTransactions: number;
      redeemTransactions: number;
    }> = {};

    for (let i = daysBack; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const k = d.toISOString().slice(0, 10);
      dailyMap[k] = {
        date: k,
        pointsIssued: 0,
        pointsRedeemed: 0,
        issuanceCostKES: 0,
        redemptionCostKES: 0,
        earnTransactions: 0,
        redeemTransactions: 0,
      };
    }

    // ── 4. Aggregate transactions by date ────────────────────────────────────
    for (const doc of txDocs) {
      const tx = doc.data();

      // Robust date extraction (handles Firestore Timestamp, Date, ISO string, epoch number)
      let createdAt: Date;
      if (tx.createdAt?.toDate && typeof tx.createdAt.toDate === 'function') {
        createdAt = tx.createdAt.toDate();
      } else if (tx.createdAt instanceof Date) {
        createdAt = tx.createdAt;
      } else if (typeof tx.createdAt === 'string' || typeof tx.createdAt === 'number') {
        createdAt = new Date(tx.createdAt);
      } else {
        createdAt = new Date();
      }

      if (isNaN(createdAt.getTime())) {
        createdAt = new Date();
      }

      // Filter in-memory by sinceDate
      if (createdAt < sinceDate) {
        continue;
      }

      const dateKey = createdAt.toISOString().slice(0, 10); // YYYY-MM-DD

      if (!dailyMap[dateKey]) {
        dailyMap[dateKey] = {
          date: dateKey,
          pointsIssued: 0,
          pointsRedeemed: 0,
          issuanceCostKES: 0,
          redemptionCostKES: 0,
          earnTransactions: 0,
          redeemTransactions: 0,
        };
      }

      const pts = Number(tx.points) || 0;
      const txType = String(tx.type || '').toUpperCase();

      if (pts > 0) {
        // EARN or BONUS
        dailyMap[dateKey].pointsIssued += pts;
        dailyMap[dateKey].issuanceCostKES = Number(
          (dailyMap[dateKey].issuanceCostKES + pts * POINTS_TO_KES).toFixed(2)
        );
        dailyMap[dateKey].earnTransactions += 1;
      } else if (pts < 0 && (txType === 'REDEEM' || txType === 'REWARD')) {
        // REDEEM
        const redeemed = Math.abs(pts);
        dailyMap[dateKey].pointsRedeemed += redeemed;
        dailyMap[dateKey].redemptionCostKES = Number(
          (dailyMap[dateKey].redemptionCostKES + redeemed * POINTS_TO_KES).toFixed(2)
        );
        dailyMap[dateKey].redeemTransactions += 1;
      }
    }

    const dailySeries = Object.values(dailyMap).sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    // ── 5. Lifetime summary metrics ──────────────────────────────────────────
    let totalPointsIssued = 0;
    let totalCirculatingPoints = 0;
    let totalTotalSpentKES = 0;
    let totalStoredRedemptionCostKES = 0;

    for (const doc of custDocs) {
      const c = doc.data();
      totalCirculatingPoints += Number(c.loyaltyPoints) || 0;
      totalTotalSpentKES += Number(c.totalSpent) || 0;
      totalStoredRedemptionCostKES += Number(c.loyaltyRedemptionCostKES) || 0;
      totalPointsIssued += Number(c.lifetimePoints) || (Number(c.loyaltyPoints) || 0);
    }

    // Points redeemed = lifetime issued - currently circulating
    const totalPointsRedeemed = Math.max(0, totalPointsIssued - totalCirculatingPoints);
    const totalRedemptionCostKES = Number((totalPointsRedeemed * POINTS_TO_KES).toFixed(2));
    const outstandingLiabilityKES = Number((totalCirculatingPoints * POINTS_TO_KES).toFixed(2));
    const lifetimePlatformNetKES = Number((totalTotalSpentKES - totalRedemptionCostKES).toFixed(2));

    // ── 6. Per-user P&L summary ──────────────────────────────────────────────
    const perUserPnL = custDocs.map((doc) => {
      const c = doc.data();
      const revenueKES = Number(c.totalSpent) || 0;
      // Stored redemption cost, or estimated based on lifetime - circulating points
      const custCirculating = Number(c.loyaltyPoints) || 0;
      const custLifetime = Number(c.lifetimePoints) || custCirculating;
      const custRedeemed = Math.max(0, custLifetime - custCirculating);
      const estimatedCost = Number((custRedeemed * POINTS_TO_KES).toFixed(2));
      const costKES = Number(c.loyaltyRedemptionCostKES) || estimatedCost;
      const netKES = Number((revenueKES - costKES).toFixed(2));

      return {
        customerId: doc.id,
        customerName: c.name || 'Unknown',
        customerPhone: c.phone || '',
        totalRides: Number(c.totalRentals) || 0,
        revenueKES,
        costKES,
        netKES,
        isProfit: netKES >= 0,
        loyaltyPoints: custCirculating,
        lifetimePoints: custLifetime,
      };
    }).sort((a, b) => b.revenueKES - a.revenueKES);

    return NextResponse.json({
      period: { days: daysBack, from: sinceDate.toISOString().slice(0, 10) },
      summary: {
        totalCirculatingPoints,
        outstandingLiabilityKES,
        totalPointsIssued,
        totalPointsRedeemed,
        totalRedemptionCostKES,
        totalTotalSpentKES: Number(totalTotalSpentKES.toFixed(2)),
        lifetimePlatformNetKES,
        pointsToKES: POINTS_TO_KES,
        freeHourKES: FREE_HOUR_KES,
      },
      dailySeries,
      perUserPnL,
    });
  } catch (err: any) {
    console.error('[Financials API] Fatal error:', err);
    return NextResponse.json({ error: err?.message || 'Failed to load financials' }, { status: 500 });
  }
}
