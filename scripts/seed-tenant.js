#!/usr/bin/env node
/**
 * CycleFlow — Tenant 2 Seeder (Bike Haven)
 * Usage: node scripts/seed-tenant.js
 *
 * Populates a second independent organization on CycleFlow ("Bike Haven")
 * to rigorously verify multi-tenant isolation and security boundaries.
 */

const fs = require('fs');
const path = require('path');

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
  console.error('\nERROR: Missing Firebase Admin credentials.');
  process.exit(1);
}

const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');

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

const TENANT_ID = 'bike-haven';

async function seedTenant() {
  console.log(`\n══════════════════════════════════════════════════════`);
  console.log(`🚲 SEEDING TENANT 2: BIKE HAVEN (NAIVASHA)`);
  console.log(`══════════════════════════════════════════════════════\n`);

  // 1. Create Business
  const busRef = db.collection('businesses').doc(TENANT_ID);
  await busRef.set({
    id: TENANT_ID,
    name: 'Bike Haven',
    slug: 'bike-haven',
    codePrefix: 'BH',
    phone: '0799887766',
    email: 'rentals@bikehaven.co.ke',
    location: 'Lake Naivasha Crescent',
    currency: 'KES',
    timezone: 'Africa/Nairobi',
    status: 'active',
    subscriptionPlan: 'business',
    settings: {
      pricing: {
        hourlyRate: 100,
        dailyRate: 500,
        billingModel: 'exact',
        billingIntervalMinutes: 1,
        minimumRentalMinutes: 1,
      },
      rental: {
        requirePaymentBeforeRental: true,
        allowOvernightRentals: false,
        lateReturnEnabled: true,
        defaultLocation: 'Lake Naivasha Crescent',
        defaultCondition: 'Excellent',
      },
      branding: {
        primaryColor: '#2563EB',
        secondaryColor: '#1E40AF',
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
  }, { merge: true });

  console.log(`✓ Business 'Bike Haven' (${TENANT_ID}) created.`);

  // 2. Add Bikes for Bike Haven
  const bikes = [
    {
      id: 'BH-001',
      businessId: TENANT_ID,
      bikeCode: 'BH-001',
      name: 'Trek Marlin 7 Haven Edition',
      category: 'Mountain Bike',
      type: 'Hardtail Mountain',
      brand: 'Trek',
      color: 'Navy Blue',
      specifications: {
        gears: '12-speed',
        suspension: 'Front suspension',
        wheelSize: '29"',
        frameMaterial: 'Aluminium',
        brakeType: 'Hydraulic disc',
      },
      imageUrl: 'https://images.unsplash.com/photo-1576435728678-68d0fbf94e91?w=800',
      storagePath: `businesses/${TENANT_ID}/bikes/BH-001/primary.jpg`,
      hourlyRate: 100,
      dailyRate: 500,
      location: 'Lake Naivasha Crescent',
      condition: 'Excellent',
      status: 'AVAILABLE',
      totalRentals: 4,
      totalRevenue: 2400,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    {
      id: 'BH-002',
      businessId: TENANT_ID,
      bikeCode: 'BH-002',
      name: 'Specialized Rockhopper Comp',
      category: 'Mountain Bike',
      type: 'Hardtail',
      brand: 'Specialized',
      color: 'Crimson Red',
      specifications: {
        gears: '10-speed',
        suspension: 'Front suspension',
        wheelSize: '29"',
        frameMaterial: 'Aluminium',
        brakeType: 'Hydraulic disc',
      },
      imageUrl: 'https://images.unsplash.com/photo-1485965120184-e220f721d03e?w=800',
      storagePath: `businesses/${TENANT_ID}/bikes/BH-002/primary.jpg`,
      hourlyRate: 100,
      dailyRate: 500,
      location: 'Lake Naivasha Crescent',
      condition: 'Excellent',
      status: 'AVAILABLE',
      totalRentals: 2,
      totalRevenue: 1000,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
  ];

  for (const b of bikes) {
    await db.collection('bikes').doc(b.id).set(b, { merge: true });
    console.log(`  ✓ Bike ${b.bikeCode} (${b.name}) added.`);
  }

  // 3. Add Customers for Bike Haven
  const custRef = db.collection('customers').doc('cust_bh_001');
  await custRef.set({
    id: 'cust_bh_001',
    businessId: TENANT_ID,
    name: 'Wanjiku Mwangi',
    phone: '0722001122',
    email: 'wanjiku@example.com',
    totalRentals: 3,
    totalSpent: 1800,
    lastRentalAt: FieldValue.serverTimestamp(),
    notes: 'Lake Naivasha resort guest',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log(`✓ Customer 'Wanjiku Mwangi' added to Bike Haven.`);

  // 4. Add Bookings for Bike Haven
  const bkRef = db.collection('bookings').doc('bk_bh_1001');
  await bkRef.set({
    id: 'bk_bh_1001',
    businessId: TENANT_ID,
    bookingCode: 'BK-BH-1001',
    customerId: 'cust_bh_001',
    customerName: 'Wanjiku Mwangi',
    customerPhone: '0722001122',
    customerEmail: 'wanjiku@example.com',
    bikeId: 'BH-001',
    bikeCode: 'BH-001',
    bikeName: 'Trek Marlin 7 Haven Edition',
    scheduledStartAt: Timestamp.fromDate(new Date(Date.now() - 3600000)),
    actualStartAt: Timestamp.fromDate(new Date(Date.now() - 3600000)),
    actualReturnAt: null,
    bookingStatus: 'ACTIVE',
    paymentStatus: 'PAID',
    hourlyRate: 100,
    dailyRate: 500,
    durationMinutes: null,
    billableHours: null,
    totalFare: null,
    returnCondition: null,
    returnNotes: null,
    notes: 'Tour around Crescent Island',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log(`✓ Booking BK-BH-1001 added to Bike Haven.`);

  // 5. Create Tenant Owner Auth User for testing isolated login
  const { getAuth } = require('firebase-admin/auth');
  const auth = getAuth(adminApp);
  const testEmail = 'owner@bikehaven.co.ke';
  const testPass = 'BikeHaven2026!';
  let tenantUser;

  try {
    tenantUser = await auth.createUser({
      email: testEmail,
      password: testPass,
      displayName: 'Naivasha Station Manager',
    });
    console.log(`✓ Firebase Auth user created for Bike Haven: ${testEmail}`);
  } catch (authErr) {
    if (authErr.code === 'auth/email-already-exists') {
      tenantUser = await auth.getUserByEmail(testEmail);
      console.log(`ℹ Firebase Auth user already exists: ${testEmail}`);
    } else {
      console.error('Warning creating test user:', authErr.message);
    }
  }

  if (tenantUser) {
    // Create User record
    await db.collection('users').doc(tenantUser.uid).set({
      uid: tenantUser.uid,
      email: testEmail,
      displayName: 'Naivasha Station Manager',
      isPlatformAdmin: false, // Strict tenant user, NOT platform superadmin
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    // Create Business Membership strictly for Bike Haven
    await db.collection('businessMembers').doc(`${tenantUser.uid}_${TENANT_ID}`).set({
      id: `${tenantUser.uid}_${TENANT_ID}`,
      userId: tenantUser.uid,
      userEmail: testEmail,
      userName: 'Naivasha Station Manager',
      businessId: TENANT_ID,
      businessName: 'Bike Haven',
      role: 'owner',
      status: 'active',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    console.log(`✓ Business Membership assigned to ${testEmail} for ${TENANT_ID}`);
  }

  console.log(`\n══════════════════════════════════════════════════════`);
  console.log(`✅ Tenant 'Bike Haven' (${TENANT_ID}) successfully seeded!`);
  console.log(`🔑 Test Isolated Login:`);
  console.log(`   Email   : ${testEmail}`);
  console.log(`   Password: ${testPass}`);
  console.log(`   Portal  : http://localhost:3000/login?tenant=${TENANT_ID}`);
  console.log(`══════════════════════════════════════════════════════\n`);
  process.exit(0);
}

seedTenant().catch((err) => {
  console.error('\nFATAL ERROR seeding tenant:', err);
  process.exit(1);
});
