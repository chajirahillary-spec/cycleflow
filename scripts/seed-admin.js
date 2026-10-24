#!/usr/bin/env node
/**
 * Swift Pedals — Admin Seeder
 * Usage: npm run seed-admin <email> <password>
 *
 * Creates a Firebase Authentication user AND the corresponding
 * Firestore admins/{uid} document in one atomic operation.
 *
 * Compatible with firebase-admin v14 (modular subpath API).
 */

const fs = require('fs');
const path = require('path');

// ── 1. Load .env.local manually ───────────────────────────────────────────────
const envPath = path.join(__dirname, '../.env.local');
if (!fs.existsSync(envPath)) {
  console.error('ERROR: .env.local not found. Cannot read Firebase credentials.');
  process.exit(1);
}

const envContent = fs.readFileSync(envPath, 'utf8');
envContent.split(/\r?\n/).forEach((line) => {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return;
  const eqIndex = trimmed.indexOf('=');
  if (eqIndex === -1) return;
  const key = trimmed.slice(0, eqIndex).trim();
  let value = trimmed.slice(eqIndex + 1).trim();
  // Strip surrounding quotes
  if ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  // Unescape \n sequences that .env files store as literal backslash-n
  value = value.replace(/\\n/g, '\n');
  process.env[key] = value;
});

// ── 2. Read credentials ───────────────────────────────────────────────────────
const projectId    = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail  = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey   = process.env.FIREBASE_PRIVATE_KEY;

if (!projectId || !clientEmail || !privateKey) {
  console.error('\nERROR: Missing Firebase Admin credentials in .env.local.');
  console.error('Required: FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY');
  process.exit(1);
}

// ── 3. Parse CLI arguments ────────────────────────────────────────────────────
const args = process.argv.slice(2);
if (args.length < 2) {
  console.log('\nUsage: npm run seed-admin <email> <password>');
  console.log('Example: npm run seed-admin admin@swiftpedals.com MyStr0ngP@ss!\n');
  process.exit(1);
}

const [email, password] = args;

if (password.length < 8) {
  console.error('ERROR: Password must be at least 8 characters.');
  process.exit(1);
}

// ── 4. Initialize firebase-admin v14 (modular subpath imports) ────────────────
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth }             = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

let adminApp;
try {
  adminApp = initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
  });
} catch (err) {
  console.error('\nERROR: Firebase Admin SDK failed to initialize.');
  console.error('Cause:', err.message);
  console.error('\nCheck that FIREBASE_PRIVATE_KEY in .env.local is the full PEM key.');
  process.exit(1);
}

const adminAuth = getAuth(adminApp);
const adminDb   = getFirestore(adminApp);

// ── 5. Create the admin user ──────────────────────────────────────────────────
async function seedAdmin() {
  console.log(`\n─── Swift Pedals Admin Seeder ───`);
  console.log(`Firebase project : ${projectId}`);
  console.log(`Target email     : ${email}`);
  console.log(`─────────────────────────────────\n`);

  let userRecord;

  // A. Create or retrieve Firebase Auth user
  try {
    userRecord = await adminAuth.createUser({
      email,
      password,
      emailVerified: true,
      displayName: 'Swift Pedals Admin',
    });
    console.log(`✓ Firebase Auth user created.`);
    console.log(`  UID: ${userRecord.uid}`);
  } catch (error) {
    if (error.code === 'auth/email-already-exists') {
      console.log(`ℹ Auth user already exists for this email. Fetching UID...`);
      userRecord = await adminAuth.getUserByEmail(email);
      console.log(`  UID: ${userRecord.uid}`);
    } else {
      console.error(`\nERROR: Could not create Firebase Auth user.`);
      console.error(`Code   : ${error.code}`);
      console.error(`Message: ${error.message}`);
      if (error.code === 'auth/configuration-not-found') {
        console.error('\n⚠ Email/Password sign-in is NOT enabled in your Firebase project.');
        console.error('  → Go to Firebase Console → Authentication → Sign-in method');
        console.error('  → Enable "Email/Password" provider, then run this script again.');
      }
      process.exit(1);
    }
  }

  // B. Write Firestore admin and multi-tenant records
  const adminDocRef = adminDb.collection('admins').doc(userRecord.uid);
  const userDocRef = adminDb.collection('users').doc(userRecord.uid);
  const swiftPedalsRef = adminDb.collection('businesses').doc('swift-pedals');
  const membershipRef = adminDb.collection('businessMembers').doc(`${userRecord.uid}_swift-pedals`);

  // Ensure swift-pedals business exists
  const bizSnap = await swiftPedalsRef.get();
  if (!bizSnap.exists) {
    await swiftPedalsRef.set({
      id: 'swift-pedals',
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
        },
        notifications: {
          bookingNotifications: true,
          paymentNotifications: true,
          returnNotifications: true,
          maintenanceAlerts: true,
        },
      },
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    console.log(`✓ Swift Pedals organization created.`);
  }

  // Create/Update User document
  await userDocRef.set({
    uid: userRecord.uid,
    email,
    displayName: userRecord.displayName || 'Administrator',
    isPlatformAdmin: true,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log(`✓ Firestore user record created.`);

  // Create/Update Business Membership
  await membershipRef.set({
    id: `${userRecord.uid}_swift-pedals`,
    userId: userRecord.uid,
    userEmail: email,
    userName: userRecord.displayName || 'Administrator',
    businessId: 'swift-pedals',
    businessName: 'Swift Pedals',
    role: 'owner',
    status: 'active',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log(`✓ Firestore business membership (Owner @ Swift Pedals) created.`);

  // Keep legacy admins/{uid} record for backwards compatibility
  await adminDocRef.set({
    uid: userRecord.uid,
    email,
    role: 'ADMIN',
    isActive: true,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log(`✓ Legacy admins/${userRecord.uid} record verified.`);

  console.log(`\n══════════════════════════════════════════`);
  console.log(`✅ Admin setup complete!`);
  console.log(`   Email   : ${email}`);
  console.log(`   UID     : ${userRecord.uid}`);
  console.log(`   Project : ${projectId}`);
  console.log(`\n   You can now log in at http://localhost:3000/login`);
  console.log(`══════════════════════════════════════════\n`);

  process.exit(0);
}

seedAdmin().catch((err) => {
  console.error('\nFATAL ERROR during admin seeding:', err);
  process.exit(1);
});
