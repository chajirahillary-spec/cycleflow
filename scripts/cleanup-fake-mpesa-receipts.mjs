#!/usr/bin/env node
/**
 * Dry-run by default: scans Firestore for synthetic `MP-...` or bookingCode
 * placeholders masquerading as M-Pesa receipt numbers, recovers genuine Safaricom
 * receipt codes from `rawCallback` / `mpesaCallbackLogs` when available, and marks
 * unrecovered M-Pesa records with `receiptPending: true` + `mpesaReceiptNumber: null`.
 *
 * Usage:
 *   node scripts/cleanup-fake-mpesa-receipts.mjs          # dry-run report only
 *   node scripts/cleanup-fake-mpesa-receipts.mjs --apply  # commit updates
 */

import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import fs from 'node:fs';
import path from 'node:path';

const MPESA_RECEIPT_REGEX = /^[A-Z0-9]{10}$/;
const SYNTHETIC_PREFIXES = ['MP-', 'BK-', 'SW-', 'POS-', 'TEMP-'];
const APPLY = process.argv.includes('--apply');

function initAdmin() {
  if (getApps().length > 0) return getFirestore();

  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (rawJson) {
    initializeApp({ credential: cert(JSON.parse(rawJson)) });
    return getFirestore();
  }

  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || path.resolve('serviceAccountKey.json');
  if (fs.existsSync(keyPath)) {
    const parsed = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
    initializeApp({ credential: cert(parsed) });
    return getFirestore();
  }

  initializeApp();
  return getFirestore();
}

function isFakeReceipt(value, bookingCode = null) {
  if (!value || typeof value !== 'string') return false;
  const upper = value.trim().toUpperCase();
  if (!upper) return false;
  if (SYNTHETIC_PREFIXES.some((p) => upper.startsWith(p))) return true;
  if (upper === 'CONFIRMED' || upper === 'PENDING') return true;
  if (bookingCode && upper === String(bookingCode).trim().toUpperCase()) return true;
  return !MPESA_RECEIPT_REGEX.test(upper);
}

function extractReceiptFromCallback(raw) {
  const items = raw?.Body?.stkCallback?.CallbackMetadata?.Item;
  if (!Array.isArray(items)) return null;
  const hit = items.find((i) => i?.Name === 'MpesaReceiptNumber');
  const val = hit?.Value ? String(hit.Value).trim().toUpperCase() : '';
  return MPESA_RECEIPT_REGEX.test(val) ? val : null;
}

async function run() {
  const db = initAdmin();
  console.log(`\n[cleanup-fake-mpesa-receipts] Mode: ${APPLY ? 'APPLY (WRITING)' : 'DRY-RUN (read-only)'}\n`);

  const stats = {
    mpesaTransactionsScanned: 0,
    mpesaTransactionsFixedFromCallback: 0,
    mpesaTransactionsCleared: 0,
    bookingsScanned: 0,
    bookingsCleaned: 0,
    paymentsCleaned: 0,
    posSalesCleaned: 0,
  };

  // Build checkoutRequestId -> real receipt lookup from callback logs
  const callbackReceiptByCheckout = new Map();
  const cbSnap = await db.collection('mpesaCallbackLogs').limit(2000).get();
  for (const docSnap of cbSnap.docs) {
    const d = docSnap.data();
    const cid = d.checkoutRequestId || d?.rawBody?.Body?.stkCallback?.CheckoutRequestID;
    const receipt = extractReceiptFromCallback(d.rawBody || d.rawCallback);
    if (cid && receipt) callbackReceiptByCheckout.set(cid, receipt);
  }

  // 1. Scan mpesaTransactions
  const txSnap = await db.collection('mpesaTransactions').get();
  for (const docSnap of txSnap.docs) {
    stats.mpesaTransactionsScanned++;
    const tx = docSnap.data();
    const currentReceipt = tx.mpesaReceiptNumber || null;
    if (currentReceipt && isFakeReceipt(currentReceipt)) {
      const recovered =
        extractReceiptFromCallback(tx.rawCallback) ||
        callbackReceiptByCheckout.get(docSnap.id) ||
        null;

      if (recovered) {
        stats.mpesaTransactionsFixedFromCallback++;
        console.log(`  [tx] ${docSnap.id}: ${currentReceipt} -> RECOVERED ${recovered}`);
        if (APPLY) {
          await docSnap.ref.update({
            mpesaReceiptNumber: recovered,
            receiptPending: false,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      } else {
        stats.mpesaTransactionsCleared++;
        console.log(`  [tx] ${docSnap.id}: ${currentReceipt} -> CLEARED (receiptPending: true)`);
        if (APPLY) {
          await docSnap.ref.update({
            mpesaReceiptNumber: null,
            receiptPending: true,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    }
  }

  // 2. Scan bookings
  const bookingsSnap = await db.collection('bookings').where('paymentMethod', 'in', ['mpesa', 'mixed']).get();
  for (const docSnap of bookingsSnap.docs) {
    stats.bookingsScanned++;
    const b = docSnap.data();
    const candidate = b.mpesaReceiptNumber || b.transactionCode || b.paymentReference;
    if (isFakeReceipt(b.mpesaReceiptNumber, b.bookingCode) || isFakeReceipt(b.paymentReference, b.bookingCode)) {
      const recovered = b.mpesaCheckoutRequestId
        ? callbackReceiptByCheckout.get(b.mpesaCheckoutRequestId) || null
        : null;
      stats.bookingsCleaned++;
      console.log(`  [booking] ${b.bookingCode || docSnap.id}: "${candidate}" -> ${recovered || 'NULL (receiptPending)'}`);
      if (APPLY) {
        await docSnap.ref.update({
          mpesaReceiptNumber: recovered,
          paymentReference: recovered,
          transactionCode: recovered,
          mpesaReceiptPending: !recovered,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
  }

  // 3. Scan payments collection
  const paySnap = await db.collection('payments').where('method', 'in', ['mpesa', 'mixed']).get();
  for (const docSnap of paySnap.docs) {
    const p = docSnap.data();
    if (isFakeReceipt(p.mpesaReceiptNumber) || isFakeReceipt(p.reference) || isFakeReceipt(p.transactionCode)) {
      stats.paymentsCleaned++;
      const recovered = p.mpesaCheckoutRequestId
        ? callbackReceiptByCheckout.get(p.mpesaCheckoutRequestId) || null
        : null;
      console.log(`  [payment] ${docSnap.id}: "${p.mpesaReceiptNumber || p.reference}" -> ${recovered || 'Receipt pending'}`);
      if (APPLY) {
        await docSnap.ref.update({
          mpesaReceiptNumber: recovered,
          reference: recovered || 'Receipt pending',
          transactionCode: recovered,
          receiptPending: !recovered,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
  }

  // 4. Scan businesses/*/pos_sales
  const bizSnap = await db.collection('businesses').get();
  for (const biz of bizSnap.docs) {
    const salesSnap = await biz.ref.collection('pos_sales').where('paymentMethod', '==', 'mpesa').get();
    for (const sDoc of salesSnap.docs) {
      const s = sDoc.data();
      if (isFakeReceipt(s.mpesaReceiptNumber, s.saleCode) || isFakeReceipt(s.paymentReference, s.saleCode)) {
        stats.posSalesCleaned++;
        console.log(`  [pos_sale] ${biz.id}/${s.saleCode || sDoc.id}: "${s.mpesaReceiptNumber || s.paymentReference}" -> NULL`);
        if (APPLY) {
          await sDoc.ref.update({
            mpesaReceiptNumber: null,
            paymentReference: null,
            transactionCode: null,
            mpesaReceiptPending: true,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    }
  }

  console.log('\nSummary:', JSON.stringify(stats, null, 2));
  if (!APPLY) {
    console.log('\nDry-run complete. Re-run with --apply to write changes to Firestore.\n');
  }
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
