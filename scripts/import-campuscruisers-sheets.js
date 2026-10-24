#!/usr/bin/env node
/**
 * CampusCruisers Google Sheets Data Ingestion Engine
 * Usage: node scripts/import-campuscruisers-sheets.js
 *
 * Ingests all 8 sheets from CampusCruisers Google Sheets archive into
 * the Firestore database under tenant `campus-cruisers`:
 * - Business Tenant Creation (CampusCruisers, CC)
 * - Fleet Bikes & Customer Registrations
 * - 335+ Bike Rentals & Bookings Archive
 * - 281+ Repairs & Spare Parts Sales
 * - 80+ Days of PlayStation Zone Gaming Revenue
 * - 46+ Days of Drinks & Confectionery Sales
 * - 51+ Operational Expense Outflows
 * - 12+ Active Inventory Spare Parts & Items
 */

const fs = require('fs');
const path = require('path');

// 1. Load Environment Variables from .env.local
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
  console.error('\nERROR: Missing Firebase Admin credentials in .env.local');
  process.exit(1);
}

const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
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

const TENANT_ID = 'campus-cruisers';

// CSV Parser supporting quotes
function parseCSV(content) {
  const lines = content.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length === 0) return { header: [], rows: [] };
  const parseLine = (text) => {
    const res = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (inQuotes && text[i+1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (c === ',' && !inQuotes) {
        res.push(cur.trim());
        cur = '';
      } else {
        cur += c;
      }
    }
    res.push(cur.trim());
    return res;
  };
  const header = parseLine(lines[0]);
  const rows = lines.slice(1).map(parseLine);
  return { header, rows };
}

// Parse Kenyan Date DD/MM/YYYY or DD/MM/YYYY HH:mm:ss
function parseKenyanDate(dateStr) {
  if (!dateStr || !dateStr.trim()) return new Date();
  const parts = dateStr.trim().split(' ');
  const dateParts = parts[0].split('/');
  if (dateParts.length !== 3) return new Date();
  const day = parseInt(dateParts[0], 10);
  const month = parseInt(dateParts[1], 10) - 1;
  const year = parseInt(dateParts[2], 10);

  let hours = 12, mins = 0, secs = 0;
  if (parts[1]) {
    const timeParts = parts[1].split(':');
    hours = parseInt(timeParts[0], 10) || 12;
    mins = parseInt(timeParts[1], 10) || 0;
    secs = parseInt(timeParts[2], 10) || 0;
  }
  return new Date(year, month, day, hours, mins, secs);
}

// Convert Kenyan Date string to ISO string (YYYY-MM-DD)
function toDateStr(dateStr) {
  if (!dateStr || !dateStr.trim()) return new Date().toISOString().split('T')[0];
  const parts = dateStr.trim().split(' ')[0].split('/');
  if (parts.length !== 3) return new Date().toISOString().split('T')[0];
  const day = parts[0].padStart(2, '0');
  const month = parts[1].padStart(2, '0');
  const year = parts[2];
  return `${year}-${month}-${day}`;
}

async function runMigration() {
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log('🚀 CAMPUSCRUISERS DATA INGESTION & ONBOARDING ENGINE');
  console.log(`Tenant ID: ${TENANT_ID}`);
  console.log('═══════════════════════════════════════════════════════════════════\n');

  const dataDir = path.join(__dirname, '..');

  // 1. Provision Business Tenant
  console.log('1. Provisioning Organization: CampusCruisers...');
  const busRef = db.collection('businesses').doc(TENANT_ID);
  await busRef.set({
    id: TENANT_ID,
    name: 'CampusCruisers',
    slug: 'campus-cruisers',
    codePrefix: 'CC',
    phone: '0720349636',
    email: 'info@campuscruisers.co.ke',
    location: 'Campus Main Gate Hub',
    currency: 'KES',
    timezone: 'Africa/Nairobi',
    status: 'active',
    subscriptionPlan: 'business',
    settings: {
      pricing: {
        hourlyRate: 50,
        dailyRate: 250,
        billingModel: 'exact',
        billingIntervalMinutes: 30,
        minimumRentalMinutes: 30,
      },
      rental: {
        requirePaymentBeforeRental: false,
        allowOvernightRentals: true,
        lateReturnEnabled: true,
        defaultLocation: 'Campus Main Gate Hub',
        defaultCondition: 'Good',
      },
      branding: {
        primaryColor: '#123B30',
        secondaryColor: '#087F5B',
      },
      notifications: {
        bookingNotifications: true,
        paymentNotifications: true,
        returnNotifications: true,
        maintenanceAlerts: true,
      },
      modules: {
        bikeRentals: true,
        repairsAndParts: true,
        playstationZone: true,
        drinksAndRetail: true,
        inventoryManagement: true,
        expenseTracking: true,
      }
    },
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  console.log('✓ Business tenant document established.');

  // 2. Ingest Inventory
  console.log('\n2. Ingesting Inventory & Spare Parts...');
  const invPath = path.join(dataDir, 'Inventory.csv');
  if (fs.existsSync(invPath)) {
    const invCSV = parseCSV(fs.readFileSync(invPath, 'utf8'));
    let count = 0;
    for (const row of invCSV.rows) {
      if (!row[0]) continue;
      const itemName = row[0].trim();
      const category = row[1] ? row[1].trim().toLowerCase() : 'spare part';
      const openingStock = parseInt(row[2]) || 0;
      const stockIn = parseInt(row[3]) || 0;
      const stockOut = parseInt(row[4]) || 0;
      const remainingStock = parseInt(row[5]) || 0;
      const unitCost = parseFloat(row[6]) || 0;
      const reorderLevel = parseInt(row[8]) || 5;

      const docId = `inv_${itemName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
      const status = remainingStock <= 0 ? 'OUT_OF_STOCK' : (remainingStock <= reorderLevel ? 'LOW_STOCK' : 'OK');

      await db.collection('businesses').doc(TENANT_ID).collection('inventory').doc(docId).set({
        id: docId,
        businessId: TENANT_ID,
        name: itemName,
        category,
        openingStock,
        stockInTotal: stockIn,
        stockOutTotal: stockOut,
        remainingStock,
        unitCost,
        sellingPrice: Math.round(unitCost * 1.3),
        reorderLevel,
        status,
        location: 'Workshop Shelf',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      count++;
    }
    console.log(`✓ Ingested ${count} inventory spare part items.`);
  }

  // 3. Ingest Operational Expenses
  console.log('\n3. Ingesting Operational Expenses...');
  const expPath = path.join(dataDir, 'Expenses.csv');
  if (fs.existsSync(expPath)) {
    const expCSV = parseCSV(fs.readFileSync(expPath, 'utf8'));
    let count = 0;
    let totalExpenseVal = 0;

    const batchSize = 100;
    let batch = db.batch();
    let opCount = 0;

    for (let i = 0; i < expCSV.rows.length; i++) {
      const row = expCSV.rows[i];
      if (!row[0] || !row[1]) continue;
      const dateStr = row[0].trim();
      const dateObj = parseKenyanDate(dateStr);
      const isoDate = toDateStr(dateStr);
      const item = row[1].trim();
      const qty = parseInt(row[2]) || 1;
      const unitPrice = parseFloat(row[3]) || 0;
      const category = row[4] ? row[4].trim() : 'Others';
      const amount = parseFloat(row[5]) || (qty * unitPrice);
      const note = row[6] ? row[6].trim() : '';

      totalExpenseVal += amount;
      const expenseId = `exp_${isoDate.replace(/-/g, '')}_${i + 1}`;
      const ref = db.collection('businesses').doc(TENANT_ID).collection('expenses').doc(expenseId);

      batch.set(ref, {
        id: expenseId,
        businessId: TENANT_ID,
        expenseCode: `EXP-${1000 + i}`,
        date: Timestamp.fromDate(dateObj),
        dateStr: isoDate,
        item,
        category,
        quantity: qty,
        unitPrice,
        amount,
        note,
        recordedBy: 'Management',
        createdAt: Timestamp.fromDate(dateObj),
      });

      opCount++;
      count++;

      if (opCount >= batchSize) {
        await batch.commit();
        batch = db.batch();
        opCount = 0;
      }
    }
    if (opCount > 0) {
      await batch.commit();
    }
    console.log(`✓ Ingested ${count} operational expense records (Total: KES ${totalExpenseVal.toLocaleString()}).`);
  }

  // 4. Ingest Repairs & Spare Parts Sales
  console.log('\n4. Ingesting Repairs & Spare Parts Point-of-Sale Records...');
  const repPath = path.join(dataDir, 'Repairs_and_Spare_Parts_Sales.csv');
  if (fs.existsSync(repPath)) {
    const repCSV = parseCSV(fs.readFileSync(repPath, 'utf8'));
    let count = 0;
    let totalSalesVal = 0;

    const batchSize = 100;
    let batch = db.batch();
    let opCount = 0;

    for (let i = 0; i < repCSV.rows.length; i++) {
      const row = repCSV.rows[i];
      if (!row[0] || !row[1]) continue;
      const dateStr = row[0].trim();
      const dateObj = parseKenyanDate(dateStr);
      const isoDate = toDateStr(dateStr);
      const customer = row[1].trim();
      const phone = row[2] ? row[2].trim() : '';
      const typeRaw = row[3] ? row[3].trim().toLowerCase() : 'repair';
      const description = row[4] ? row[4].trim() : 'Repair Service';
      const qty = parseInt(row[5]) || 1;
      const unitPrice = parseFloat(row[6]) || 0;
      const total = parseFloat(row[7]) || (qty * unitPrice);

      let saleType = 'repair';
      if (typeRaw.includes('spare') && typeRaw.includes('repair')) saleType = 'spare_and_repair';
      else if (typeRaw.includes('spare')) saleType = 'spare_part';

      totalSalesVal += total;
      const saleId = `sale_rep_${isoDate.replace(/-/g, '')}_${i + 1}`;
      const ref = db.collection('businesses').doc(TENANT_ID).collection('pos_sales').doc(saleId);

      batch.set(ref, {
        id: saleId,
        businessId: TENANT_ID,
        saleCode: `POS-REP-${1000 + i}`,
        customerName: customer,
        customerPhone: phone || undefined,
        saleType,
        items: [{
          name: description,
          category: saleType === 'spare_part' ? 'spare_part' : 'repair',
          quantity: qty,
          unitPrice,
          total,
        }],
        subtotal: total,
        discount: 0,
        totalAmount: total,
        paymentMethod: 'mpesa',
        paymentStatus: 'PAID',
        notes: description,
        servedBy: 'Workshop Tech',
        dateStr: isoDate,
        createdAt: Timestamp.fromDate(dateObj),
        updatedAt: Timestamp.fromDate(dateObj),
      });

      opCount++;
      count++;

      if (opCount >= batchSize) {
        await batch.commit();
        batch = db.batch();
        opCount = 0;
      }
    }
    if (opCount > 0) {
      await batch.commit();
    }
    console.log(`✓ Ingested ${count} repair & spare parts sales (Total: KES ${totalSalesVal.toLocaleString()}).`);
  }

  // 5. Ingest PlayStation Zone Sales
  console.log('\n5. Ingesting PlayStation Gaming Zone Revenue...');
  const psPath = path.join(dataDir, 'PlayStation_Zone.csv');
  if (fs.existsSync(psPath)) {
    const psCSV = parseCSV(fs.readFileSync(psPath, 'utf8'));
    let count = 0;
    let totalPsVal = 0;

    let batch = db.batch();
    let opCount = 0;

    for (let i = 0; i < psCSV.rows.length; i++) {
      const row = psCSV.rows[i];
      if (!row[0] || !row[1]) continue;
      const dateStr = row[0].trim();
      const amount = parseFloat(row[1]) || 0;
      if (amount <= 0) continue;

      const dateObj = parseKenyanDate(dateStr);
      const isoDate = toDateStr(dateStr);
      totalPsVal += amount;

      const saleId = `sale_ps_${isoDate.replace(/-/g, '')}`;
      const ref = db.collection('businesses').doc(TENANT_ID).collection('pos_sales').doc(saleId);

      batch.set(ref, {
        id: saleId,
        businessId: TENANT_ID,
        saleCode: `POS-PS-${1000 + i}`,
        customerName: 'PlayStation Gamers',
        saleType: 'playstation',
        items: [{
          name: 'PlayStation Lounge Gaming (Daily Total)',
          category: 'gaming',
          quantity: 1,
          unitPrice: amount,
          total: amount,
        }],
        subtotal: amount,
        discount: 0,
        totalAmount: amount,
        paymentMethod: 'cash',
        paymentStatus: 'PAID',
        notes: 'Daily gaming station aggregate',
        servedBy: 'Lounge Manager',
        dateStr: isoDate,
        createdAt: Timestamp.fromDate(dateObj),
        updatedAt: Timestamp.fromDate(dateObj),
      });

      opCount++;
      count++;
      if (opCount >= 100) {
        await batch.commit();
        batch = db.batch();
        opCount = 0;
      }
    }
    if (opCount > 0) await batch.commit();
    console.log(`✓ Ingested ${count} PlayStation gaming revenue logs (Total: KES ${totalPsVal.toLocaleString()}).`);
  }

  // 6. Ingest Drinks & Confectionery Sales
  console.log('\n6. Ingesting Drinks & Refreshment Sales...');
  const drinkPath = path.join(dataDir, 'Drinks.csv');
  if (fs.existsSync(drinkPath)) {
    const drinkCSV = parseCSV(fs.readFileSync(drinkPath, 'utf8'));
    let count = 0;
    let totalDrinkVal = 0;

    let batch = db.batch();
    let opCount = 0;

    for (let i = 0; i < drinkCSV.rows.length; i++) {
      const row = drinkCSV.rows[i];
      if (!row[0] || !row[1]) continue;
      const dateStr = row[0].trim();
      const amount = parseFloat(row[1]) || 0;
      if (amount <= 0) continue;

      const dateObj = parseKenyanDate(dateStr);
      const isoDate = toDateStr(dateStr);
      totalDrinkVal += amount;

      const saleId = `sale_drk_${isoDate.replace(/-/g, '')}`;
      const ref = db.collection('businesses').doc(TENANT_ID).collection('pos_sales').doc(saleId);

      batch.set(ref, {
        id: saleId,
        businessId: TENANT_ID,
        saleCode: `POS-DRK-${1000 + i}`,
        customerName: 'Refreshment Customers',
        saleType: 'drink',
        items: [{
          name: 'Soft Drinks & Beverages (Daily Total)',
          category: 'drink',
          quantity: 1,
          unitPrice: amount,
          total: amount,
        }],
        subtotal: amount,
        discount: 0,
        totalAmount: amount,
        paymentMethod: 'cash',
        paymentStatus: 'PAID',
        notes: 'Daily beverage sales aggregate',
        servedBy: 'Counter Staff',
        dateStr: isoDate,
        createdAt: Timestamp.fromDate(dateObj),
        updatedAt: Timestamp.fromDate(dateObj),
      });

      opCount++;
      count++;
      if (opCount >= 100) {
        await batch.commit();
        batch = db.batch();
        opCount = 0;
      }
    }
    if (opCount > 0) await batch.commit();
    console.log(`✓ Ingested ${count} drinks sales logs (Total: KES ${totalDrinkVal.toLocaleString()}).`);
  }

  // 7. Ingest Bike Rentals, Fleet Bikes, and Customers
  console.log('\n7. Ingesting Fleet Bikes, Customers, and 335+ Bike Rentals...');
  const rentalPath = path.join(dataDir, 'Bike_Rentals.csv');
  if (fs.existsSync(rentalPath)) {
    const rentalCSV = parseCSV(fs.readFileSync(rentalPath, 'utf8'));

    const distinctBikes = new Map();
    const distinctCustomers = new Map();
    let totalRentalIncome = 0;

    // Collect distinct bikes and customer profiles
    rentalCSV.rows.forEach(r => {
      if (!r[0] || !r[1]) return;
      const bikeName = r[5] ? r[5].trim() : 'Standard Cruiser';
      if (!distinctBikes.has(bikeName)) {
        distinctBikes.set(bikeName, {
          name: bikeName,
          category: 'Mountain Bike',
          rentalsCount: 0,
          revenue: 0,
        });
      }

      const custName = r[1].trim();
      const phone = r[2] ? r[2].trim() : '';
      const regNo = r[3] ? r[3].trim() : '';
      const custKey = phone || custName;
      if (!distinctCustomers.has(custKey)) {
        distinctCustomers.set(custKey, {
          name: custName,
          phone,
          registrationNumber: regNo,
          totalRentals: 0,
          totalSpent: 0,
        });
      }
    });

    // Seed Fleet Bikes
    let bikeIdx = 1;
    for (const [bikeName, info] of distinctBikes.entries()) {
      const bikeCode = `CC-${String(bikeIdx).padStart(3, '0')}`;
      info.code = bikeCode;
      info.id = `bike_cc_${bikeIdx}`;

      await db.collection('bikes').doc(info.id).set({
        id: info.id,
        businessId: TENANT_ID,
        bikeCode,
        name: bikeName,
        category: 'Cruiser / MTB',
        type: 'Standard',
        brand: 'CampusCruiser Fleet',
        color: 'Classic Black / Teal',
        specifications: {
          gears: '7-Speed',
          suspension: 'Front',
          wheelSize: '26"',
          frameMaterial: 'Steel/Alloy',
          brakeType: 'V-Brake',
        },
        imageUrl: '',
        storagePath: '',
        hourlyRate: 50,
        dailyRate: 250,
        location: 'Campus Main Gate Hub',
        condition: 'Good condition',
        status: 'AVAILABLE',
        totalRentals: 0,
        totalRevenue: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      bikeIdx++;
    }
    console.log(`✓ Seeded ${distinctBikes.size} fleet bikes into 'bikes' collection.`);

    // Seed Bookings
    let count = 0;
    let batch = db.batch();
    let opCount = 0;

    for (let i = 0; i < rentalCSV.rows.length; i++) {
      const row = rentalCSV.rows[i];
      if (!row[0] || !row[1]) continue;

      const timestampStr = row[0].trim();
      const customerName = row[1].trim();
      const phone = row[2] ? row[2].trim() : '';
      const regNo = row[3] ? row[3].trim() : '';
      const packageType = row[4] ? row[4].trim() : 'Ksh.50/hr';
      const bikeName = row[5] ? row[5].trim() : 'Standard Cruiser';
      const timeOut = row[6] ? row[6].trim() : '';
      const timeIn = row[7] ? row[7].trim() : '';
      const amountPaid = parseFloat(row[8]) || 50;

      totalRentalIncome += amountPaid;

      const bikeInfo = distinctBikes.get(bikeName) || { id: 'bike_cc_1', code: 'CC-001' };
      const dateObj = parseKenyanDate(timestampStr);

      const bookingId = `bk_cc_${1000 + i}`;
      const bookingRef = db.collection('bookings').doc(bookingId);

      batch.set(bookingRef, {
        id: bookingId,
        businessId: TENANT_ID,
        bookingCode: `BK-CC-${1000 + i}`,
        customerId: phone || customerName,
        customerName,
        customerPhone: phone,
        customerEmail: null,
        customerRegNumber: regNo || null,
        registrationNumber: regNo || null,
        bikeId: bikeInfo.id,
        bikeCode: bikeInfo.code,
        bikeName,
        scheduledStartAt: Timestamp.fromDate(dateObj),
        actualStartAt: Timestamp.fromDate(dateObj),
        actualReturnAt: Timestamp.fromDate(new Date(dateObj.getTime() + 3600000)),
        bookingStatus: 'COMPLETED',
        paymentStatus: 'PAID',
        paymentMethod: 'mpesa',
        amountExpected: amountPaid,
        amountPaid,
        hourlyRate: packageType.includes('100') ? 100 : 50,
        dailyRate: 250,
        durationMinutes: 60,
        billableHours: 1,
        totalFare: amountPaid,
        notes: `Package: ${packageType} | Time Out: ${timeOut} | Time In: ${timeIn}`,
        createdAt: Timestamp.fromDate(dateObj),
        updatedAt: Timestamp.fromDate(dateObj),
      });

      // Update customer aggregated stats
      const custKey = phone || customerName;
      const c = distinctCustomers.get(custKey);
      if (c) {
        c.totalRentals += 1;
        c.totalSpent += amountPaid;
      }

      count++;
      opCount++;
      if (opCount >= 100) {
        await batch.commit();
        batch = db.batch();
        opCount = 0;
      }
    }
    if (opCount > 0) await batch.commit();
    console.log(`✓ Ingested ${count} completed rental bookings (Total: KES ${totalRentalIncome.toLocaleString()}).`);

    // Seed Customers
    let custBatch = db.batch();
    let cCount = 0;
    for (const [custKey, c] of distinctCustomers.entries()) {
      const custId = `cust_cc_${cCount + 1}`;
      const custRef = db.collection('customers').doc(custId);
      custBatch.set(custRef, {
        id: custId,
        businessId: TENANT_ID,
        name: c.name,
        phone: c.phone,
        email: null,
        registrationNumber: c.registrationNumber || null,
        totalRentals: c.totalRentals,
        totalSpent: c.totalSpent,
        lastRentalAt: FieldValue.serverTimestamp(),
        notes: c.registrationNumber ? `Reg/ID: ${c.registrationNumber}` : '',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });

      cCount++;
      if (cCount % 100 === 0) {
        await custBatch.commit();
        custBatch = db.batch();
      }
    }
    if (cCount % 100 !== 0) await custBatch.commit();
    console.log(`✓ Ingested ${distinctCustomers.size} registered customers with student ID numbers.`);
  }

  // 8. Associate Platform Admins and Owner Account
  console.log('\n8. Setting Up Organization Permissions & Owner Membership...');
  const ownerEmail = 'owner@campuscruisers.co.ke';
  const ownerPass = 'CampusCruisers2026!';
  let ownerUser;
  try {
    ownerUser = await auth.createUser({
      email: ownerEmail,
      password: ownerPass,
      displayName: 'CampusCruisers Station Owner',
    });
    console.log(`✓ Created Firebase Auth user: ${ownerEmail}`);
  } catch (err) {
    if (err.code === 'auth/email-already-exists') {
      ownerUser = await auth.getUserByEmail(ownerEmail);
      console.log(`ℹ Firebase Auth user already exists: ${ownerEmail}`);
    }
  }

  if (ownerUser) {
    await db.collection('users').doc(ownerUser.uid).set({
      uid: ownerUser.uid,
      email: ownerEmail,
      displayName: 'CampusCruisers Station Owner',
      isPlatformAdmin: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    await db.collection('businessMembers').doc(`${ownerUser.uid}_${TENANT_ID}`).set({
      id: `${ownerUser.uid}_${TENANT_ID}`,
      userId: ownerUser.uid,
      userEmail: ownerEmail,
      userName: 'CampusCruisers Station Owner',
      businessId: TENANT_ID,
      businessName: 'CampusCruisers',
      role: 'owner',
      status: 'active',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    console.log(`✓ Business Membership assigned to ${ownerEmail} for ${TENANT_ID}`);
  }

  // Also associate existing users with campus-cruisers so current user can switch
  const usersSnap = await db.collection('users').limit(10).get();
  for (const userDoc of usersSnap.docs) {
    const uData = userDoc.data();
    if (uData.isPlatformAdmin) {
      await db.collection('businessMembers').doc(`${uData.uid}_${TENANT_ID}`).set({
        id: `${uData.uid}_${TENANT_ID}`,
        userId: uData.uid,
        userEmail: uData.email,
        userName: uData.displayName || 'Admin',
        businessId: TENANT_ID,
        businessName: 'CampusCruisers',
        role: 'owner',
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      console.log(`✓ Granted Super-Admin (${uData.email}) direct access to ${TENANT_ID}`);
    }
  }

  console.log('\n═══════════════════════════════════════════════════════════════════');
  console.log('🎉 INGESTION COMPLETE: CAMPUSCRUISERS FULLY ONBOARDED!');
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log('All historical records have been cleanly ported into Firestore.');
  console.log(`Organization Switcher now lists: "CampusCruisers" (${TENANT_ID})`);
  console.log('═══════════════════════════════════════════════════════════════════\n');

  process.exit(0);
}

runMigration().catch((err) => {
  console.error('\nFATAL ERROR during CampusCruisers ingestion:', err);
  process.exit(1);
});
