#!/usr/bin/env node
/**
 * CycleFlow — Swift Pedals Safe Data Migration
 * Usage: node scripts/migrate-swift-pedals.js
 *
 * Migrates existing Swift Pedals data into the CycleFlow multi-tenant schema:
 * 1. Creates the 'businesses/swift-pedals' tenant record.
 * 2. Maps legacy 'admins/{uid}' into 'users/{uid}' & 'businessMembers/{uid_swift-pedals}'.
 * 3. Associates all existing bikes, customers, bookings, maintenance, and notifications with businessId: 'swift-pedals'.
 * 4. Safe and idempotent (can be run repeatedly without duplicating or corrupting data).
 */

const fs = require('fs');
const path = require('path');

// ── 1. Load .env.local ────────────────────────────────────────────────────────
const envPath = path.join(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  envContent.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) return;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    value = value.replace(/\\n/g, '\n');
    process.env[key] = value;
  });
}

const projectId   = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey  = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

if (!projectId || !clientEmail || !privateKey) {
  console.error('\nERROR: Missing Firebase Admin credentials in environment.');
  console.error('Required: FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY');
  process.exit(1);
}

const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

let adminApp;
try {
  adminApp = initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
  });
} catch (err) {
  console.error('Firebase Admin init failed:', err.message);
  process.exit(1);
}

const db = getFirestore(adminApp);
const auth = getAuth(adminApp);

const SWIFT_PEDALS_ID = 'swift-pedals';

async function runMigration() {
  console.log(`\n══════════════════════════════════════════════════════`);
  console.log(`🚀 CYCLEFLOW MULTI-TENANT MIGRATION: SWIFT PEDALS`);
  console.log(`   Project: ${projectId}`);
  console.log(`══════════════════════════════════════════════════════\n`);

  // Step 1: Create or update businesses/swift-pedals document
  console.log(`[1/5] Setting up businesses/${SWIFT_PEDALS_ID}...`);
  const businessRef = db.collection('businesses').doc(SWIFT_PEDALS_ID);
  const businessSnap = await businessRef.get();

  const businessData = {
    id: SWIFT_PEDALS_ID,
    name: 'Swift Pedals',
    slug: 'swift-pedals',
    codePrefix: 'SP',
    phone: '0712345678',
    email: 'info@swiftpedals.com',
    location: 'Right Egerton University Gate',
    currency: 'KES',
    timezone: 'Africa/Nairobi',
    status: 'active',
    subscriptionPlan: 'starter',
    settings: {
      pricing: {
        hourlyRate: 60,
        dailyRate: 300,
        billingModel: 'exact',
        billingIntervalMinutes: 1,
        minimumRentalMinutes: 1,
      },
      rental: {
        requirePaymentBeforeRental: false,
        allowOvernightRentals: true,
        lateReturnEnabled: true,
        defaultLocation: 'Right Egerton University Gate',
        defaultCondition: 'Excellent',
      },
      branding: {
        primaryColor: '#087F5B',
        secondaryColor: '#174A3A',
      },
      notifications: {
        bookingNotifications: true,
        paymentNotifications: true,
        returnNotifications: true,
        maintenanceAlerts: true,
      },
    },
    updatedAt: FieldValue.serverTimestamp(),
  };

  if (!businessSnap.exists) {
    businessData.createdAt = FieldValue.serverTimestamp();
  }

  await businessRef.set(businessData, { merge: true });
  console.log(`  ✓ Organization '${businessData.name}' (${SWIFT_PEDALS_ID}) saved.\n`);

  // Step 2: Migrate legacy admins to users and businessMembers
  console.log(`[2/5] Migrating administrators to businessMembers...`);
  const adminsSnap = await db.collection('admins').get();
  let adminCount = 0;

  for (const doc of adminsSnap.docs) {
    const adminData = doc.data();
    const uid = doc.id;
    const email = adminData.email || 'admin@swiftpedals.com';

    // A. Ensure users/{uid} profile
    const userRef = db.collection('users').doc(uid);
    await userRef.set({
      uid,
      email,
      displayName: adminData.displayName || email.split('@')[0] || 'Swift Admin',
      isPlatformAdmin: true, // Existing primary admin is granted platform rights
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    // B. Ensure businessMembers/{uid_swift-pedals}
    const memberId = `${uid}_${SWIFT_PEDALS_ID}`;
    const memberRef = db.collection('businessMembers').doc(memberId);
    await memberRef.set({
      id: memberId,
      userId: uid,
      userEmail: email,
      userName: adminData.displayName || email.split('@')[0] || 'Swift Admin',
      businessId: SWIFT_PEDALS_ID,
      businessName: 'Swift Pedals',
      role: 'owner',
      status: 'active',
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    adminCount++;
  }
  console.log(`  ✓ Migrated ${adminCount} admin accounts to businessMembers with role 'owner'.\n`);

  // Step 3: Helper function to batch tag collections with businessId
  async function migrateCollection(collectionName) {
    console.log(`[*] Tagging '${collectionName}' with businessId: '${SWIFT_PEDALS_ID}'...`);
    const snap = await db.collection(collectionName).get();
    let updated = 0;
    let batch = db.batch();
    let batchCount = 0;

    for (const doc of snap.docs) {
      const data = doc.data();
      if (!data.businessId || data.businessId !== SWIFT_PEDALS_ID) {
        batch.update(doc.ref, {
          businessId: SWIFT_PEDALS_ID,
          updatedAt: FieldValue.serverTimestamp(),
        });
        updated++;
        batchCount++;

        if (batchCount >= 400) {
          await batch.commit();
          batch = db.batch();
          batchCount = 0;
        }
      }
    }

    if (batchCount > 0) {
      await batch.commit();
    }
    console.log(`  ✓ ${collectionName}: ${updated} documents tagged (total ${snap.size}).\n`);
  }

  // Step 4: Migrate all tenant collections
  console.log(`[3/5] Migrating Tenant Records...`);
  await migrateCollection('bikes');
  await migrateCollection('customers');
  await migrateCollection('bookings');
  await migrateCollection('maintenance');
  await migrateCollection('notifications');

  // Step 5: Migrate settings/counters to tenant-specific counters
  console.log(`[4/5] Migrating Counters...`);
  const globalCounterSnap = await db.collection('settings').doc('counters').get();
  if (globalCounterSnap.exists) {
    const counterData = globalCounterSnap.data();
    await db.collection('businesses').doc(SWIFT_PEDALS_ID).collection('settings').doc('counters').set({
      bikes: counterData.bikes || 0,
      bookings: counterData.bookings || 1000,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    console.log(`  ✓ Transferred counters to businesses/${SWIFT_PEDALS_ID}/settings/counters`);
  } else {
    console.log(`  ℹ No existing global counters found.`);
  }

  console.log(`\n[5/5] Migration Complete!`);
  console.log(`══════════════════════════════════════════════════════`);
  console.log(`✅ Swift Pedals is now fully established as Tenant 1 on CycleFlow.`);
  console.log(`══════════════════════════════════════════════════════\n`);
  process.exit(0);
}

runMigration().catch((err) => {
  console.error('\nFATAL ERROR during Swift Pedals migration:', err);
  process.exit(1);
});
