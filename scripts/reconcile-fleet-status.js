/**
 * CycleFlow — Fleet and Reservation Integrity Reconciliation Script
 * 
 * Safely repairs:
 * 1. Businesses codePrefix (e.g. normalizing ŠP -> SP for swift-pedals).
 * 2. Stuck RESERVED bikes that have no active unexpired bookings (e.g. EC-020).
 * 3. Inconsistencies between bike hardware status and active bookings.
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env.local') });

// Clock sync check
const cp = require('child_process');
try {
  const out = cp.execSync('curl.exe -sI https://www.google.com', { timeout: 3000 }).toString();
  const match = out.match(/date:\s*([^\r\n]+)/i);
  if (match) {
    const serverTime = new Date(match[1]).getTime();
    const diffMs = serverTime - Date.now();
    if (Math.abs(diffMs) > 30000) {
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
} catch {}

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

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

async function reconcile() {
  console.log('=== Step 1: Reconciling Business codePrefix ===');
  const spDocRef = db.collection('businesses').doc('swift-pedals');
  const spSnap = await spDocRef.get();
  if (spSnap.exists && spSnap.data().codePrefix !== 'SP') {
    console.log(`Updating swift-pedals codePrefix from "${spSnap.data().codePrefix}" to "SP"`);
    await spDocRef.update({
      codePrefix: 'SP',
      updatedAt: FieldValue.serverTimestamp(),
    });
    console.log('swift-pedals codePrefix updated to SP.');
  } else {
    console.log('swift-pedals codePrefix is already SP.');
  }

  console.log('\n=== Step 2: Reconciling Stuck Reserved Bikes ===');
  const bikesSnap = await db.collection('bikes').get();
  console.log(`Checking ${bikesSnap.size} fleet bikes...`);

  let repairedCount = 0;

  for (const bDoc of bikesSnap.docs) {
    const bike = bDoc.data();
    const bikeId = bDoc.id;

    if (bike.status === 'RESERVED' || bike.status === 'GROUP_RIDE_RESERVED') {
      // Find all active reservation bookings for this bike
      const bookingsSnap = await db.collection('bookings')
        .where('bikeId', '==', bikeId)
        .where('bookingStatus', 'in', ['PENDING', 'CONFIRMED', 'SCHEDULED'])
        .get();

      // Check if any of these bookings are valid and not expired
      const now = Date.now();
      const validActiveReservation = bookingsSnap.docs.find(doc => {
        const bk = doc.data();
        if (bk.rentalType === 'daily') return true;
        if (bk.reservationExpiresAt && bk.reservationExpiresAt.toMillis() > now) return true;
        if (bk.isAdvanceBooking && bk.scheduledDate) return true;
        return false;
      });

      if (!validActiveReservation) {
        console.log(`[STUCK BIKE DETECTED] Bike ${bike.bikeCode} (${bikeId}) is marked ${bike.status} but has NO active reservations!`);
        await bDoc.ref.update({
          status: 'AVAILABLE',
          reservedForGroupRideId: FieldValue.delete(),
          reservedForGroupRideTitle: FieldValue.delete(),
          reservedRiderName: FieldValue.delete(),
          reservedRideStartAt: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        console.log(`  -> Restored Bike ${bike.bikeCode} (${bikeId}) status to AVAILABLE.`);
        repairedCount++;
      } else {
        console.log(`[VALID RESERVATION] Bike ${bike.bikeCode} has active booking #${validActiveReservation.data().bookingCode}`);
      }
    }
  }

  console.log(`\nReconciliation finished: ${repairedCount} stuck bikes repaired.`);
}

reconcile()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('Reconciliation failed:', err);
    process.exit(1);
  });
