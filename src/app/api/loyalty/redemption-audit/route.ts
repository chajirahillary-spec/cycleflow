import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { getLoyaltyConfig, calculateTier } from '@/lib/loyaltyEngine';
import { calculateLoyaltyRedemption } from '@/lib/loyaltyMeter';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export interface RedemptionDiscrepancy {
  transactionId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  bookingId: string | null;
  bookingCode: string | null;
  rideFareKes: number;
  discountAppliedKes: number;
  pointsDeducted: number;
  expectedPointsDeduction: number;
  excessPointsDeducted: number;
  monetaryImpactKes: number;
  conversionRateKesPerPoint: number;
  compensated: boolean;
  createdAt: string | null;
  recommendation: string;
}

/**
 * GET /api/loyalty/redemption-audit
 * Non-mutating reconciliation report identifying historical over-deductions where
 * integer-block redemption (e.g. 100 pts) exceeded the ride's actual monetary value.
 */
export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 20, windowMs: 60_000, keyPrefix: 'loyalty-redemption-audit-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'VIEW_LOYALTY',
    orgAccessMode: 'READ',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { businessId } = authContext!;

  try {
    const [cfg, txSnap, adjSnap] = await Promise.all([
      getLoyaltyConfig(businessId),
      adminDb
        .collection('loyaltyTransactions')
        .where('businessId', '==', businessId)
        .where('type', '==', 'REDEEM')
        .limit(1000)
        .get(),
      adminDb
        .collection('loyaltyTransactions')
        .where('businessId', '==', businessId)
        .where('type', '==', 'ADJUSTMENT')
        .limit(500)
        .get(),
    ]);

    const compensatedTxIds = new Set<string>();
    for (const d of adjSnap.docs) {
      const refId = d.data()?.compensatedRedeemTxId;
      if (typeof refId === 'string' && refId) compensatedTxIds.add(refId);
    }

    const bookingIds = Array.from(
      new Set(
        txSnap.docs
          .map((d) => String(d.data()?.bookingId || d.data()?.rideId || '').trim())
          .filter(Boolean)
      )
    );

    const bookingsById = new Map<string, FirebaseFirestore.DocumentData>();
    for (let i = 0; i < bookingIds.length; i += 200) {
      const chunk = bookingIds.slice(i, i + 200);
      const refs = chunk.map((id) => adminDb!.collection('bookings').doc(id));
      const snaps = await adminDb.getAll(...refs);
      for (const s of snaps) {
        if (s.exists && s.data()?.businessId === businessId) {
          bookingsById.set(s.id, s.data()!);
        }
      }
    }

    const discrepancies: RedemptionDiscrepancy[] = [];
    for (const txDoc of txSnap.docs) {
      const tx = txDoc.data();
      const pointsDeducted = Math.abs(Math.round(Number(tx.points) || 0));
      if (pointsDeducted <= 0) continue;

      const bId = String(tx.bookingId || tx.rideId || '').trim() || null;
      const booking = bId ? bookingsById.get(bId) : undefined;
      const rate = Number(tx.conversionRateKesPerPoint) || cfg.conversion.kesPerPoint;

      const discountAppliedKes =
        tx.monetaryEquivalentKes !== undefined && tx.monetaryEquivalentKes !== null
          ? Number(tx.monetaryEquivalentKes)
          : booking?.loyaltyDiscountAmount !== undefined && booking?.loyaltyDiscountAmount !== null
            ? Number(booking.loyaltyDiscountAmount)
            : null;

      if (discountAppliedKes === null || !Number.isFinite(discountAppliedKes)) continue;

      const calc = calculateLoyaltyRedemption({
        availablePoints: pointsDeducted,
        totalFare: discountAppliedKes,
        kesPerPoint: rate,
        redeemActive: true,
      });
      const expectedPts = calc.pointsToRedeem;
      const excessPts = Math.max(0, pointsDeducted - expectedPts);
      if (excessPts <= 0) continue;

      const ts = tx.createdAt;
      const iso =
        ts && typeof ts.toDate === 'function'
          ? ts.toDate().toISOString()
          : typeof ts === 'string'
            ? ts
            : null;

      discrepancies.push({
        transactionId: txDoc.id,
        customerId: String(tx.customerId || booking?.customerId || ''),
        customerName: String(tx.customerName || booking?.customerName || 'Unknown Rider'),
        customerPhone: String(tx.customerPhone || booking?.customerPhone || ''),
        bookingId: bId,
        bookingCode: (tx.bookingCode || booking?.bookingCode || null) as string | null,
        rideFareKes: Number(booking?.totalFare ?? booking?.amountExpected ?? discountAppliedKes),
        discountAppliedKes,
        pointsDeducted,
        expectedPointsDeduction: expectedPts,
        excessPointsDeducted: excessPts,
        monetaryImpactKes: Number((excessPts * rate).toFixed(2)),
        conversionRateKesPerPoint: rate,
        compensated: compensatedTxIds.has(txDoc.id),
        createdAt: iso,
        recommendation: compensatedTxIds.has(txDoc.id)
          ? 'Already compensated via audit adjustment'
          : `Credit +${excessPts} pts via audited ADJUSTMENT entry`,
      });
    }

    discrepancies.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    const uncompensated = discrepancies.filter((d) => !d.compensated);
    return NextResponse.json({
      success: true,
      configuredRateKesPerPoint: cfg.conversion.kesPerPoint,
      totalRedemptionsScanned: txSnap.size,
      affectedCount: discrepancies.length,
      uncompensatedCount: uncompensated.length,
      totalExcessPoints: uncompensated.reduce((s, d) => s + d.excessPointsDeducted, 0),
      totalMonetaryImpactKes: Number(
        uncompensated.reduce((s, d) => s + d.monetaryImpactKes, 0).toFixed(2)
      ),
      discrepancies,
    });
  } catch (err: unknown) {
    console.error('Redemption audit error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to audit loyalty redemptions' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/loyalty/redemption-audit
 * Authorized, idempotent compensation restoring excess deducted points for one specific
 * flagged REDEEM transaction without mutating or deleting the original ledger row.
 */
export async function POST(req: NextRequest) {
  const rl = rateLimit(req, { limit: 15, windowMs: 60_000, keyPrefix: 'loyalty-redemption-audit-post' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, {
    requiredPermission: 'MANAGE_LOYALTY_POINTS',
  });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { businessId, uid, email } = authContext!;
  const body = await req.json().catch(() => null);
  const transactionId = typeof body?.transactionId === 'string' ? body.transactionId.trim() : '';
  if (!transactionId || body?.confirmCompensation !== true) {
    return NextResponse.json(
      { error: 'transactionId and confirmCompensation: true are required.' },
      { status: 400 }
    );
  }

  try {
    const db = adminDb;
    const cfg = await getLoyaltyConfig(businessId);
    const txRef = db.collection('loyaltyTransactions').doc(transactionId);
    const compRef = db.collection('loyaltyTransactions').doc(`comp_${transactionId}`);

    const outcome = await db.runTransaction(async (t) => {
      const [txSnap, existingCompSnap] = await Promise.all([t.get(txRef), t.get(compRef)]);
      if (!txSnap.exists) throw new Error('NOT_FOUND');
      const tx = txSnap.data()!;
      if (tx.businessId !== businessId || tx.type !== 'REDEEM') {
        throw new Error('INVALID_TARGET');
      }
      if (existingCompSnap.exists) {
        return { duplicate: true, creditedPoints: Number(existingCompSnap.data()?.points) || 0 };
      }

      const bId = String(tx.bookingId || tx.rideId || '').trim();
      const bSnap = bId ? await t.get(db.collection('bookings').doc(bId)) : null;
      const rate = Number(tx.conversionRateKesPerPoint) || cfg.conversion.kesPerPoint;
      const discountKes =
        tx.monetaryEquivalentKes !== undefined && tx.monetaryEquivalentKes !== null
          ? Number(tx.monetaryEquivalentKes)
          : Number(bSnap?.data()?.loyaltyDiscountAmount ?? 0);

      const deducted = Math.abs(Math.round(Number(tx.points) || 0));
      const calc = calculateLoyaltyRedemption({
        availablePoints: deducted,
        totalFare: discountKes,
        kesPerPoint: rate,
        redeemActive: true,
      });
      const creditPts = Math.max(0, deducted - calc.pointsToRedeem);
      if (creditPts <= 0) throw new Error('NO_EXCESS');

      const custRef = db.collection('customers').doc(String(tx.customerId));
      const custSnap = await t.get(custRef);
      if (!custSnap.exists || custSnap.data()?.businessId !== businessId) {
        throw new Error('CUSTOMER_NOT_FOUND');
      }

      const cust = custSnap.data()!;
      const before = Number(cust.loyaltyPoints) || 0;
      const after = before + creditPts;
      const creditValueKes = Number((creditPts * rate).toFixed(2));
      const newRedemptionCost = Math.max(
        0,
        Number(((Number(cust.loyaltyRedemptionCostKES) || 0) - creditValueKes).toFixed(2))
      );

      t.update(custRef, {
        loyaltyPoints: after,
        loyaltyRedemptionCostKES: newRedemptionCost,
        membershipTier: calculateTier(Math.max(after, Number(cust.lifetimePoints) || after)),
        'stats.availablePoints': after,
        updatedAt: FieldValue.serverTimestamp(),
      });

      t.set(compRef, {
        id: compRef.id,
        businessId,
        customerId: String(tx.customerId),
        customerPhone: String(tx.customerPhone || ''),
        customerName: String(tx.customerName || cust.name || ''),
        type: 'ADJUSTMENT',
        points: creditPts,
        monetaryEquivalentKes: creditValueKes,
        conversionRateKesPerPoint: rate,
        source: 'redemption_overcharge_compensation',
        compensatedRedeemTxId: transactionId,
        bookingId: bId || null,
        bookingCode: tx.bookingCode || null,
        idempotencyKey: compRef.id,
        transactionRef: compRef.id,
        actorUid: uid,
        actorEmail: email || null,
        description: `Compensated +${creditPts} pts over-deducted on ${tx.bookingCode || transactionId} (expected ${calc.pointsToRedeem} pts for KES ${discountKes}, deducted ${deducted} pts)`,
        balanceBefore: before,
        balanceAfter: after,
        createdAt: FieldValue.serverTimestamp(),
      });

      return { duplicate: false, creditedPoints: creditPts };
    });

    return NextResponse.json({ success: true, ...outcome });
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'NOT_FOUND' || code === 'CUSTOMER_NOT_FOUND') {
      return NextResponse.json({ error: 'Target record not found.' }, { status: 404 });
    }
    if (code === 'NO_EXCESS') {
      return NextResponse.json({ error: 'No over-deducted points remain on this transaction.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Compensation failed.' }, { status: 500 });
  }
}
