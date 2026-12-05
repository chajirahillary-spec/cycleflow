import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { expireOverdueReservations } from '@/lib/reservationExpiration';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { reconcilePendingMpesaReceipts } from '@/lib/mpesa/reconcile';
import { reconcilePendingWalletDepositsBatch } from '@/lib/wallet/reconciliation';

function constantTimeMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function isCronAuthorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;

  const authHeader = req.headers.get('Authorization');
  const customHeader = req.headers.get('x-cron-secret');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

  return constantTimeMatch(customHeader, cronSecret) || constantTimeMatch(bearerToken, cronSecret);
}

export async function GET(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 15, windowMs: 60000, keyPrefix: 'cron-job' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    if (!isCronAuthorized(req)) {
      const adminAuth = await verifyApiAuth(req, { allowPlatformAdminOnly: true }).catch(() => null);
      if (!adminAuth || adminAuth.errorResponse) {
        return NextResponse.json({ error: 'Unauthorized: Valid CRON_SECRET or platform admin token required' }, { status: 401 });
      }
    }

    if (!adminDb) {
      return NextResponse.json({ error: 'Firestore Admin SDK not initialized' }, { status: 500 });
    }

    const bookingsCollection = adminDb.collection('bookings');
    const notificationsCollection = adminDb.collection('notifications');

    const now = new Date();
    const nowTime = now.getTime();

    // Query active, confirmed, pending bookings (bounded)
    const [activeSnap, confirmedSnap, pendingSnap] = await Promise.all([
      bookingsCollection.where('bookingStatus', '==', 'ACTIVE').limit(200).get(),
      bookingsCollection.where('bookingStatus', '==', 'CONFIRMED').limit(200).get(),
      bookingsCollection.where('bookingStatus', '==', 'PENDING').limit(200).get(),
    ]);

    interface CandidateAlert {
      businessId: string;
      type: string;
      priority: string;
      message: string;
      bookingId: string;
      bikeId: string;
    }

    const candidateAlerts: CandidateAlert[] = [];

    // 1. ACTIVE bookings → long-running rental warning (>= 4 hours, respecting extended scheduledEndAt)
    for (const doc of activeSnap.docs) {
      const b = doc.data();
      const businessId = b.businessId || 'swift-pedals';
      const startTime = b.actualStartAt?.toDate ? b.actualStartAt.toDate() : (b.scheduledStartAt?.toDate ? b.scheduledStartAt.toDate() : null);
      if (!startTime) continue;

      if (b.scheduledEndAt?.toDate) {
        const scheduledEndMs = b.scheduledEndAt.toDate().getTime();
        if (nowTime <= scheduledEndMs) continue;
      }

      const activeMinutes = (nowTime - startTime.getTime()) / 60000;

      if (activeMinutes >= 240) {
        const hoursActive = Math.floor(activeMinutes / 60);
        const minsActive = Math.round(activeMinutes % 60);
        candidateAlerts.push({
          businessId,
          type: 'OVERDUE_RENTAL',
          priority: 'CRITICAL',
          message: `Long Active Rental: Bike ${b.bikeCode} has been rented for ${hoursActive}h ${minsActive}m without return (Customer: ${b.customerName}, Booking: ${b.bookingCode}).`,
          bookingId: doc.id,
          bikeId: b.bikeId,
        });
      }
    }

    // 2. CONFIRMED bookings → upcoming-rental alerts (starts within 30 min)
    for (const doc of confirmedSnap.docs) {
      const b = doc.data();
      const businessId = b.businessId || 'swift-pedals';
      if (!b.scheduledStartAt) continue;
      const scheduledStart = b.scheduledStartAt.toDate();
      const startTime = scheduledStart.getTime();
      const diffMinutes = (startTime - nowTime) / 60000;

      if (diffMinutes > 0 && diffMinutes <= 30) {
        candidateAlerts.push({
          businessId,
          type: 'UPCOMING_RENTAL',
          priority: 'INFO',
          message: `Upcoming Ride: Bike ${b.bikeCode} rental starts in ${Math.round(diffMinutes)} minutes (Customer: ${b.customerName}, Booking: ${b.bookingCode}).`,
          bookingId: doc.id,
          bikeId: b.bikeId,
        });
      }
    }

    // 3. PENDING bookings → payment warnings (pending > 1 hour)
    for (const doc of pendingSnap.docs) {
      const b = doc.data();
      const businessId = b.businessId || 'swift-pedals';
      if (!b.createdAt) continue;
      const createdAt = b.createdAt.toDate();
      const diffHours = (nowTime - createdAt.getTime()) / (60000 * 60);

      if (diffHours >= 1.0) {
        candidateAlerts.push({
          businessId,
          type: 'PAYMENT_PENDING',
          priority: 'WARNING',
          message: `Payment Alert: Booking ${b.bookingCode} for ${b.customerName} has been pending payment for over 1 hour.`,
          bookingId: doc.id,
          bikeId: b.bikeId,
        });
      }
    }

    let createdAlertsCount = 0;
    if (candidateAlerts.length > 0) {
      const dupSnaps = await Promise.all(
        candidateAlerts.map((alert) =>
          notificationsCollection
            .where('businessId', '==', alert.businessId)
            .where('relatedBookingId', '==', alert.bookingId)
            .where('type', '==', alert.type)
            .limit(1)
            .get()
        )
      );

      const batch = adminDb.batch();
      for (let i = 0; i < candidateAlerts.length; i++) {
        if (dupSnaps[i].empty) {
          const alert = candidateAlerts[i];
          const notifRef = notificationsCollection.doc();
          batch.set(notifRef, {
            id: notifRef.id,
            businessId: alert.businessId,
            type: alert.type,
            priority: alert.priority,
            message: alert.message,
            timestamp: FieldValue.serverTimestamp(),
            read: false,
            relatedBookingId: alert.bookingId,
            relatedBikeId: alert.bikeId,
            createdAt: FieldValue.serverTimestamp(),
          });
          createdAlertsCount++;
        }
      }
      if (createdAlertsCount > 0) {
        await batch.commit();
      }
    }

    // 4. Auto-expire reservations whose reservationExpiresAt has passed using atomic concurrency engine
    const expiryRun = await expireOverdueReservations();
    const expiredReservationsCount = expiryRun.expiredCount;

    // 5. Reconcile any settled M-Pesa transactions still missing a Safaricom receipt number
    const mpesaReconciliation = await reconcilePendingMpesaReceipts().catch((err) => ({
      error: err?.message || 'reconcile failed',
    }));

    // 6. Reconcile pending/unposted digital wallet deposits
    const walletReconciliation = await reconcilePendingWalletDepositsBatch(15).catch((err) => ({
      error: err?.message || 'wallet reconcile failed',
    }));

    return NextResponse.json({
      success: true,
      createdAlertsCount,
      expiredReservationsCount,
      expiredDetails: expiryRun.results.filter(r => r.status === 'EXPIRED'),
      mpesaReconciliation,
      walletReconciliation,
    });
  } catch (error: any) {
    console.error('Alarms route error:', error);
    return NextResponse.json({ error: error.message || 'An error occurred' }, { status: 500 });
  }
}
