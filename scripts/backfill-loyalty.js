/**
 * CycleFlow / Swift Pedals — Loyalty Points Backfill Script
 * 
 * Safely backfills loyalty points for completed rides in the last N days
 * that earned 0 points due to the return route bug or truncation.
 * 
 * Usage:
 *   node scripts/backfill-loyalty.js [--dry-run] [--days=3]
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env.local') });

// Ensure clock skew compensation
const cp = require('child_process');
try {
  const out = cp.execSync('curl.exe -sI https://www.google.com', { timeout: 3000 }).toString();
  const match = out.match(/date:\s*([^\r\n]+)/i);
  if (match) {
    const serverTime = new Date(match[1]).getTime();
    const diffMs = serverTime - Date.now();
    if (Math.abs(diffMs) > 30000) {
      console.log(`[Clock Sync] Adjusting by ${Math.round(diffMs / 1000)}s`);
      const orig = Date.now;
      Date.now = () => orig() + diffMs;
      const OrigDate = Date;
      global.Date = class extends OrigDate {
        constructor(...args) {
          if (args.length === 0) super(orig() + diffMs);
          else super(...args);
        }
        static now() { return orig() + diffMs; }
      };
    }
  }
} catch { /* proceed */ }

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');

const privateKey = process.env.FIREBASE_PRIVATE_KEY
  ? process.env.FIREBASE_PRIVATE_KEY.replace(/^"|"$/g, '').replace(/\\n/g, '\n')
  : undefined;

const app = getApps().length > 0 ? getApps()[0] : initializeApp({
  credential: cert({
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: privateKey,
  })
});

const db = getFirestore(app);

function calculateTier(lifetimePoints) {
  if (lifetimePoints >= 500) return 'Platinum';
  if (lifetimePoints >= 250) return 'Gold';
  if (lifetimePoints >= 100) return 'Silver';
  return 'Bronze';
}

async function run() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const daysArg = args.find(a => a.startsWith('--days='));
  const days = daysArg ? parseInt(daysArg.split('=')[1], 10) : 3;

  console.log(`=== CycleFlow Loyalty Points Backfill ===`);
  console.log(`Mode: ${dryRun ? 'DRY RUN (no changes)' : 'LIVE EXECUTION'}`);
  console.log(`Window: Last ${days} days`);

  const sinceDate = new Date();
  sinceDate.setDate(sinceDate.getDate() - days);
  const sinceTimestamp = Timestamp.fromDate(sinceDate);

  const bookingsSnap = await db.collection('bookings')
    .where('bookingStatus', '==', 'COMPLETED')
    .get();

  const allBookings = bookingsSnap.docs
    .map(d => ({ doc: d, data: d.data() }))
    .filter(({ data }) => {
      const created = data.createdAt?.toDate ? data.createdAt.toDate() : (data.createdAt ? new Date(data.createdAt) : null);
      return created && created >= sinceDate;
    });

  console.log(`Found ${bookingsSnap.size} completed bookings total, ${allBookings.length} within the last ${days} days.`);

  let eligibleCount = 0;
  let awardedCount = 0;

  for (const { doc, data: b } of allBookings) {
    const bookingId = doc.id;
    const bBusinessId = b.businessId || 'swift-pedals';

    // Duration in minutes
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
    const fullHours = Math.floor(roundedMins / 60);

    // Points to award
    const pointsDue = isDaily ? 30 : Math.max(0, fullHours * 10);
    if (pointsDue <= 0) continue;

    // Check if already awarded
    if (b.loyaltyPointsEarned && b.loyaltyPointsEarned > 0) {
      console.log(`[SKIP] Booking #${b.bookingCode}: already has ${b.loyaltyPointsEarned} pts.`);
      continue;
    }

    // Check existing ledger entry
    const ledgerCheck = await db.collection('loyaltyTransactions')
      .where('rideId', '==', bookingId)
      .where('type', '==', 'EARN')
      .limit(1)
      .get();

    if (!ledgerCheck.empty) {
      console.log(`[SKIP] Booking #${b.bookingCode}: already in loyalty ledger.`);
      if (!dryRun) {
        await doc.ref.update({ loyaltyPointsEarned: pointsDue, updatedAt: FieldValue.serverTimestamp() });
      }
      continue;
    }

    eligibleCount++;
    console.log(`[ELIGIBLE] #${b.bookingCode} | Rider: ${b.customerName} (${b.customerPhone}) | ${roundedMins}m | Due: ${pointsDue} pts`);

    if (dryRun) continue;

    // Award
    try {
      await db.runTransaction(async (t) => {
        let custDocRef = null;
        let custSnap = null;

        if (b.customerId) {
          custDocRef = db.collection('customers').doc(b.customerId);
          custSnap = await t.get(custDocRef);
        }

        if (!custSnap?.exists && b.customerPhone) {
          const q = await db.collection('customers')
            .where('businessId', '==', bBusinessId)
            .where('phone', '==', b.customerPhone)
            .limit(1)
            .get();
          if (!q.empty) {
            custDocRef = q.docs[0].ref;
            custSnap = q.docs[0];
          }
        }

        if (custDocRef && custSnap?.exists) {
          const custData = custSnap.data();
          const currentPoints = Number(custData.loyaltyPoints) || 0;
          const currentLifetime = Number(custData.lifetimePoints) || currentPoints;
          const newPoints = currentPoints + pointsDue;
          const newLifetime = currentLifetime + pointsDue;
          const newTier = calculateTier(newLifetime);

          t.update(custDocRef, {
            loyaltyPoints: newPoints,
            lifetimePoints: newLifetime,
            membershipTier: newTier,
            updatedAt: FieldValue.serverTimestamp(),
          });

          const ledgerRef = db.collection('loyaltyTransactions').doc();
          t.set(ledgerRef, {
            id: ledgerRef.id,
            businessId: bBusinessId,
            customerId: custSnap.id,
            customerName: b.customerName || 'Customer',
            customerPhone: b.customerPhone || '',
            type: 'EARN',
            points: pointsDue,
            source: isDaily ? 'completed_fullday_ride' : 'completed_hourly_ride',
            rideId: bookingId,
            bookingCode: b.bookingCode,
            idempotencyKey: `${bookingId}_backfill`,
            description: `Backfill: Earned ${pointsDue} pts for ride #${b.bookingCode} (${roundedMins} mins)`,
            balanceBefore: currentPoints,
            balanceAfter: newPoints,
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        t.update(doc.ref, {
          loyaltyPointsEarned: pointsDue,
          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      awardedCount++;
      console.log(`  -> SUCCESS: Awarded ${pointsDue} pts to ${b.customerName}`);
    } catch (err) {
      console.error(`  -> ERROR awarding points for #${b.bookingCode}:`, err.message);
    }
  }

  console.log(`\nSummary: ${eligibleCount} eligible bookings, ${awardedCount} backfilled.`);
}

run().catch(console.error);
