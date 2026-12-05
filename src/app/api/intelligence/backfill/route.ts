import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { recalculateCustomerReliability } from '@/lib/intelligence/reliabilityEngine';
import { recomputeCustomerBikePreferences } from '@/lib/intelligence/preferences';

export const dynamic = 'force-dynamic';

/**
 * POST /api/intelligence/backfill
 * Idempotent reconciliation of historical rentals, damage flags, reviews,
 * customer reliability profiles, and bike preferences WITHOUT fabricating missing attribution.
 *
 * Rules:
 * - Legacy bookings flagged with damage/inspection that do NOT yet have a `damageIncidents` record
 *   are imported strictly as `REPORTED` (pending review, attribution `'PENDING'`), NEVER marked
 *   CONFIRMED automatically, so no customer is penalized without verified investigation.
 * - Bikes with `reviewCount === 0` have synthetic `5.0` rating cleared cleanly to `null`.
 */
export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(req, { limit: 5, windowMs: 60_000, keyPrefix: 'intel-backfill' });
    if (!rl.success) return createRateLimitResponse(rl.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_CUSTOMERS',
    });
    if (errorResponse) return errorResponse;
    if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

    const { businessId, uid, email } = authContext!;

    const [customersSnap, bookingsSnap, existingIncidentsSnap, bikesSnap] = await Promise.all([
      adminDb.collection('customers').where('businessId', '==', businessId).get(),
      adminDb.collection('bookings').where('businessId', '==', businessId).get(),
      adminDb.collection('damageIncidents').where('businessId', '==', businessId).get(),
      adminDb.collection('bikes').where('businessId', '==', businessId).get(),
    ]);

    const existingIncidentByBooking = new Set(
      existingIncidentsSnap.docs.map((d) => String(d.data()?.bookingId || '')).filter(Boolean)
    );

    // 1. Import unlinked historical damage reports safely as unverified REPORTED (0 penalty)
    let importedUnverifiedCount = 0;
    const importBatch = adminDb.batch();
    for (const bDoc of bookingsSnap.docs) {
      const b = bDoc.data();
      if (existingIncidentByBooking.has(bDoc.id)) continue;
      const cond = String(b.returnCondition || '').toLowerCase();
      const rcs = String(b.returnConditionStatus || '').toUpperCase();
      const looksDamaged =
        rcs === 'DAMAGED' ||
        cond.includes('damage') ||
        cond.includes('broken');
      if (!looksDamaged) continue;

      const incId = `hist_${bDoc.id}`;
      const incRef = adminDb.collection('damageIncidents').doc(incId);
      importBatch.set(
        incRef,
        {
          id: incId,
          businessId,
          bikeId: b.bikeId,
          bikeCode: b.bikeCode || '',
          bikeName: b.bikeName || null,
          bookingId: bDoc.id,
          bookingCode: b.bookingCode || null,
          customerId: b.customerId || null,
          customerName: b.customerName || null,
          customerPhone: b.customerPhone || null,
          category: 'Historical Return Flag',
          severity: 'MINOR_ACCIDENTAL',
          attribution: 'PENDING',
          status: 'REPORTED',
          preCheckoutCondition: null,
          conditionAtReturn: b.returnCondition || 'Damaged',
          description: b.returnNotes || 'Historical damage flag imported as unverified for optional review.',
          evidencePhotoUrls: b.returnPhotoUrl ? [b.returnPhotoUrl] : [],
          preExistingSuspected: false,
          customerRelatedSuspected: false,
          assessedRepairCost: Number(b.additionalFee) || 0,
          settledAmount: 0,
          reportedByUid: 'historical_backfill',
          reviewedByUid: null,
          occurredAt: b.actualReturnAt || b.updatedAt || b.createdAt || FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      importBatch.update(bDoc.ref, { damageIncidentId: incId });
      importedUnverifiedCount += 1;
    }

    // 2. Clean synthetic 5.0 ratings on bikes with 0 reviews
    let cleanedRatingsCount = 0;
    for (const bikeDoc of bikesSnap.docs) {
      const bk = bikeDoc.data();
      if ((Number(bk.reviewCount) || 0) === 0 && bk.ratingAverage !== null && bk.ratingAverage !== undefined) {
        importBatch.update(bikeDoc.ref, { ratingAverage: null });
        cleanedRatingsCount += 1;
      }
    }

    if (importedUnverifiedCount > 0 || cleanedRatingsCount > 0) {
      await importBatch.commit();
    }

    // 3. Recompute reliability & preferences for active customers (batched concurrently in small chunks)
    const activeCustomers = customersSnap.docs.filter((d) => d.data()?.status !== 'ARCHIVED');
    let profilesUpdated = 0;
    let prefsUpdated = 0;

    for (let i = 0; i < activeCustomers.length; i += 10) {
      const slice = activeCustomers.slice(i, i + 10);
      await Promise.all(
        slice.map(async (cDoc) => {
          const [prof, pref] = await Promise.all([
            recalculateCustomerReliability(businessId, cDoc.id).catch(() => null),
            recomputeCustomerBikePreferences(businessId, cDoc.id).catch(() => null),
          ]);
          if (prof) profilesUpdated += 1;
          if (pref) prefsUpdated += 1;
        })
      );
    }

    const auditRef = adminDb.collection('auditLogs').doc();
    await auditRef.set({
      id: auditRef.id,
      businessId,
      action: 'INTELLIGENCE_BACKFILL',
      performedByUid: uid,
      performedByEmail: email || 'admin@cycleflow.com',
      entityId: businessId,
      details: {
        importedUnverifiedIncidents: importedUnverifiedCount,
        cleanedSyntheticRatings: cleanedRatingsCount,
        profilesUpdated,
        prefsUpdated,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      importedUnverifiedIncidents: importedUnverifiedCount,
      cleanedSyntheticRatings: cleanedRatingsCount,
      profilesUpdated,
      prefsUpdated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Intelligence backfill failed' },
      { status: 500 }
    );
  }
}
