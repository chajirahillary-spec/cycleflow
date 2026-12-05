import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { calculateTier, getLoyaltyConfig, calculateRideLoyaltyPoints } from '@/lib/loyaltyEngine';
import { generatePhoneLookupKeys } from '@/lib/phoneUtils';

export async function POST(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_LOYALTY_POINTS',
    });
    if (errorResponse) return errorResponse;

    const { businessId, isPlatformAdmin } = authContext!;
    if (!adminDb) {
      return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });
    }

    const body = await req.json().catch(() => ({}));
    const allTime = body.allTime !== false && !body.days; // default to all-time unless specific days specified
    const days = body.days ? Number(body.days) : null;
    const targetCustomerId = body.customerId || null;
    const targetPhone = body.phone || null;
    const dryRun = Boolean(body.dryRun);

    let sinceDate: Date | null = null;
    if (!allTime && days) {
      sinceDate = new Date();
      sinceDate.setDate(sinceDate.getDate() - days);
    }

    // 1. Fetch completed bookings
    let query = adminDb.collection('bookings')
      .where('bookingStatus', '==', 'COMPLETED');

    if (businessId) {
      query = query.where('businessId', '==', businessId);
    }

    const bookingsSnap = await query.get();
    let filteredDocs = bookingsSnap.docs;

    // Filter by date if sinceDate specified
    if (sinceDate) {
      filteredDocs = filteredDocs.filter((doc) => {
        const data = doc.data();
        const created = data.createdAt?.toDate ? data.createdAt.toDate() : (data.createdAt ? new Date(data.createdAt) : null);
        return created && created >= sinceDate;
      });
    }

    // Filter by targeted customer if provided
    if (targetCustomerId || targetPhone) {
      filteredDocs = filteredDocs.filter((doc) => {
        const data = doc.data();
        if (targetCustomerId && data.customerId === targetCustomerId) return true;
        if (targetPhone && data.customerPhone === targetPhone) return true;
        return false;
      });
    }

    if (filteredDocs.length === 0) {
      return NextResponse.json({
        message: 'No eligible completed bookings found for backfill',
        scanned: bookingsSnap.docs.length,
        eligible: 0,
        awarded: 0,
        details: [],
      });
    }

    // Cache loyalty rules by business
    const configCache: Record<string, { hourlyPts: number; dailyPts: number }> = {};
    const getBizRules = async (bId: string) => {
      if (configCache[bId]) return configCache[bId];
      try {
        const config = await getLoyaltyConfig(bId);
        const hr = config.rules.find((r) => r.type === 'HOURLY_RIDE');
        const dy = config.rules.find((r) => r.type === 'FULL_DAY_RIDE');
        configCache[bId] = {
          hourlyPts: hr?.points ?? 10,
          dailyPts: dy?.points ?? 60,
        };
      } catch {
        configCache[bId] = { hourlyPts: 10, dailyPts: 60 };
      }
      return configCache[bId];
    };

    const results: Array<{
      bookingId: string;
      bookingCode: string;
      customerName: string;
      customerPhone: string;
      durationMinutes: number;
      pointsAwarded: number;
      status: 'AWARDED' | 'ALREADY_AWARDED' | 'NO_POINTS_DUE' | 'DRY_RUN' | 'ERROR';
      error?: string;
    }> = [];

    let totalAwarded = 0;

    for (const doc of filteredDocs) {
      const b = doc.data();
      const bookingId = doc.id;
      const bBusinessId = b.businessId || businessId;

      // Calculate duration
      let durationMinutes = b.durationMinutes;
      if (typeof durationMinutes !== 'number' || isNaN(durationMinutes)) {
        const start = b.actualStartAt?.toDate?.() || b.scheduledStartAt?.toDate?.();
        const end = b.actualReturnAt?.toDate?.();
        if (start && end) {
          durationMinutes = Math.max(0, (end.getTime() - start.getTime()) / 60000);
        } else {
          durationMinutes = 0;
        }
      }

      const roundedMins = Math.round(durationMinutes);
      const isDaily = b.rentalType === 'daily';

      const rules = await getBizRules(bBusinessId);
      const pointsDue = calculateRideLoyaltyPoints({
        durationMinutes: roundedMins,
        rentalType: b.rentalType,
        isDaily,
        hourlyRatePoints: rules.hourlyPts,
        dailyRatePoints: rules.dailyPts,
        amountPaid: b.amountPaid,
        totalFare: b.totalFare,
        hourlyRate: b.hourlyRate,
      });

      if (pointsDue <= 0) {
        results.push({
          bookingId,
          bookingCode: b.bookingCode || 'UNKNOWN',
          customerName: b.customerName || 'Customer',
          customerPhone: b.customerPhone || '',
          durationMinutes: roundedMins,
          pointsAwarded: 0,
          status: 'NO_POINTS_DUE',
        });
        continue;
      }

      // Check if already awarded (check booking field)
      if (b.loyaltyPointsEarned && b.loyaltyPointsEarned > 0) {
        results.push({
          bookingId,
          bookingCode: b.bookingCode || 'UNKNOWN',
          customerName: b.customerName || 'Customer',
          customerPhone: b.customerPhone || '',
          durationMinutes: roundedMins,
          pointsAwarded: b.loyaltyPointsEarned,
          status: 'ALREADY_AWARDED',
        });
        continue;
      }

      // Check ledger for idempotency
      const existingTxSnap = await adminDb.collection('loyaltyTransactions')
        .where('rideId', '==', bookingId)
        .where('type', '==', 'EARN')
        .limit(1)
        .get();

      if (!existingTxSnap.empty) {
        // Record already exists in ledger, ensure booking has field set
        if (!dryRun) {
          await doc.ref.update({
            loyaltyPointsEarned: pointsDue,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        results.push({
          bookingId,
          bookingCode: b.bookingCode || 'UNKNOWN',
          customerName: b.customerName || 'Customer',
          customerPhone: b.customerPhone || '',
          durationMinutes: roundedMins,
          pointsAwarded: pointsDue,
          status: 'ALREADY_AWARDED',
        });
        continue;
      }

      if (dryRun) {
        results.push({
          bookingId,
          bookingCode: b.bookingCode || 'UNKNOWN',
          customerName: b.customerName || 'Customer',
          customerPhone: b.customerPhone || '',
          durationMinutes: roundedMins,
          pointsAwarded: pointsDue,
          status: 'DRY_RUN',
        });
        totalAwarded++;
        continue;
      }

      // Resolve customer document outside transaction
      let custDocRef: FirebaseFirestore.DocumentReference | null = null;
      if (b.customerId) {
        const directRef = adminDb.collection('customers').doc(b.customerId);
        const directSnap = await directRef.get();
        if (directSnap.exists && directSnap.data()?.businessId === bBusinessId) {
          custDocRef = directRef;
        }
      }
      if (!custDocRef && b.customerPhone) {
        const phoneKeys = generatePhoneLookupKeys(b.customerPhone).slice(0, 30);
        const querySnap = await adminDb.collection('customers')
          .where('businessId', '==', bBusinessId)
          .where('phone', 'in', phoneKeys)
          .limit(1)
          .get();
        if (!querySnap.empty) {
          custDocRef = querySnap.docs[0].ref;
        }
      }

      // Award points in a transaction
      try {
        await adminDb.runTransaction(async (t) => {
          let currentPoints = 0;
          let currentLifetime = 0;
          let customerIdToUse = '';

          if (custDocRef) {
            const custSnap = await t.get(custDocRef);
            if (custSnap.exists) {
              const custData = custSnap.data()!;
              customerIdToUse = custDocRef.id;
              currentPoints = Number(custData.loyaltyPoints) || 0;
              currentLifetime = Number(custData.lifetimePoints) || currentPoints;
              const newPoints = currentPoints + pointsDue;
              const newLifetime = currentLifetime + pointsDue;
              const newTier = calculateTier(newLifetime);

              t.update(custDocRef, {
                loyaltyPoints: newPoints,
                lifetimePoints: newLifetime,
                membershipTier: newTier,
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          } else if (b.customerPhone) {
            const { buildCustomerSearchFields, toKenyanPhoneForms } = await import('@/lib/customers/searchPure');
            const phoneForms = toKenyanPhoneForms(b.customerPhone);
            const canonicalPhone = phoneForms.isValid ? phoneForms.canonical : null;
            const storedPhone = phoneForms.isValid ? phoneForms.local : String(b.customerPhone).trim();
            const custName = b.customerName || 'Customer';
            const regNo = b.registrationNumber || b.customerRegNumber || null;

            const newCustRef = adminDb!.collection('customers').doc();
            customerIdToUse = newCustRef.id;
            const newLifetime = pointsDue;
            const newTier = calculateTier(newLifetime);

            t.set(newCustRef, {
              id: newCustRef.id,
              businessId: bBusinessId,
              name: custName,
              phone: storedPhone,
              canonicalPhone,
              registrationNumber: regNo,
              status: 'ACTIVE',
              ...buildCustomerSearchFields({
                name: custName,
                phone: storedPhone,
                canonicalPhone,
                registrationNumber: regNo,
              }),
              totalRentals: 1,
              totalSpent: b.totalFare || 0,
              totalMinutesRidden: roundedMins,
              loyaltyPoints: pointsDue,
              lifetimePoints: newLifetime,
              membershipTier: newTier,
              walletBalance: 0,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });

            if (canonicalPhone) {
              const idxRef = adminDb!.collection('businesses').doc(bBusinessId).collection('phoneIndex').doc(canonicalPhone);
              t.set(
                idxRef,
                {
                  customerId: newCustRef.id,
                  businessId: bBusinessId,
                  canonicalPhone,
                  phone: storedPhone,
                  createdAt: FieldValue.serverTimestamp(),
                  updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true }
              );
            }
          }

          // Write immutable ledger entry
          const ledgerRef = adminDb!.collection('loyaltyTransactions').doc();
          const idempotencyKey = `${bookingId}_backfill`;
          t.set(ledgerRef, {
            id: ledgerRef.id,
            businessId: bBusinessId,
            customerId: customerIdToUse || b.customerId || '',
            customerName: b.customerName || 'Customer',
            customerPhone: b.customerPhone || '',
            type: 'EARN',
            points: pointsDue,
            source: isDaily ? 'completed_fullday_ride' : 'completed_hourly_ride',
            rideId: bookingId,
            bookingCode: b.bookingCode,
            idempotencyKey,
            description: `Backfill: Earned ${pointsDue} pts for ride #${b.bookingCode} (${roundedMins} mins)`,
            balanceBefore: currentPoints,
            balanceAfter: currentPoints + pointsDue,
            createdAt: b.actualReturnAt || b.actualStartAt || b.createdAt || FieldValue.serverTimestamp(),
          });

          // Update booking
          t.update(doc.ref, {
            loyaltyPointsEarned: pointsDue,
            ...(customerIdToUse ? { customerId: customerIdToUse } : {}),
            updatedAt: FieldValue.serverTimestamp(),
          });
        });

        results.push({
          bookingId,
          bookingCode: b.bookingCode || 'UNKNOWN',
          customerName: b.customerName || 'Customer',
          customerPhone: b.customerPhone || '',
          durationMinutes: roundedMins,
          pointsAwarded: pointsDue,
          status: 'AWARDED',
        });
        totalAwarded++;
      } catch (txErr: any) {
        results.push({
          bookingId,
          bookingCode: b.bookingCode || 'UNKNOWN',
          customerName: b.customerName || 'Customer',
          customerPhone: b.customerPhone || '',
          durationMinutes: roundedMins,
          pointsAwarded: 0,
          status: 'ERROR',
          error: txErr.message || 'Transaction error',
        });
      }
    }

    return NextResponse.json({
      success: true,
      scanned: bookingsSnap.docs.length,
      awardedCount: totalAwarded,
      dryRun,
      results,
    });
  } catch (err: any) {
    console.error('Loyalty backfill error:', err);
    return NextResponse.json({ error: err.message || 'Backfill failed' }, { status: 500 });
  }
}
