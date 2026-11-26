#!/usr/bin/env node
/**
 * Dry-run by default: scans Firestore CMS documents and group-ride collections for
 * AI-generated Google (`lh3.googleusercontent.com/aida...`) or Unsplash stock image URLs,
 * replacing them with valid Firebase Storage images from the tenant's Gallery (or '').
 *
 * Usage:
 *   node scripts/cleanup-ai-images.mjs          # dry-run report only
 *   node scripts/cleanup-ai-images.mjs --apply  # commit cleaned docs
 */

import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'node:fs';
import path from 'node:path';

const APPLY = process.argv.includes('--apply');
const DISALLOWED_HOST_RE = /images\.unsplash\.com/i;
const DISALLOWED_AIDA_RE = /^https:\/\/lh3\.googleusercontent\.com\/aida(?:-public)?(?:\/|$)/i;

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

function isDisallowedImageUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return DISALLOWED_HOST_RE.test(trimmed) || DISALLOWED_AIDA_RE.test(trimmed);
}

function scrubValue(node, replacementUrl, hits, keyPath = '') {
  if (typeof node === 'string') {
    if (isDisallowedImageUrl(node)) {
      hits.push({ path: keyPath || '<root>', oldUrl: node.slice(0, 96) });
      return replacementUrl;
    }
    return node;
  }
  if (Array.isArray(node)) {
    let changed = false;
    const nextArr = node.map((entry, idx) => {
      const updated = scrubValue(entry, replacementUrl, hits, `${keyPath}[${idx}]`);
      if (updated !== entry) changed = true;
      return updated;
    });
    return changed ? nextArr : node;
  }
  if (node && typeof node === 'object') {
    let changed = false;
    const nextObj = { ...node };
    for (const [k, v] of Object.entries(node)) {
      // Never backfill logos/og banners with arbitrary gallery items
      const shouldBlankOnly = /logo|favicon|avatar/i.test(k);
      const updated = scrubValue(
        v,
        shouldBlankOnly ? '' : replacementUrl,
        hits,
        keyPath ? `${keyPath}.${k}` : k
      );
      if (updated !== v) {
        nextObj[k] = updated;
        changed = true;
      }
    }
    return changed ? nextObj : node;
  }
  return node;
}

async function resolveGalleryFallback(db, parentCollection, orgId) {
  const paths = [
    `organisations/${orgId}/website/gallery`,
    `businesses/${orgId}/website/gallery`,
    `organisations/${orgId}/website_pages/gallery`,
  ];
  if (parentCollection === 'egertonCms' || orgId === 'egerton') {
    paths.push('egertonCms/gallery');
  }
  for (const docPath of paths) {
    const snap = await db.doc(docPath).get();
    if (!snap.exists) continue;
    const items = snap.data()?.items;
    if (!Array.isArray(items)) continue;
    const candidate = items.find(
      (item) =>
        item &&
        item.isPublished !== false &&
        typeof item.imageUrl === 'string' &&
        item.imageUrl.trim() &&
        !isDisallowedImageUrl(item.imageUrl)
    );
    if (candidate?.imageUrl) return candidate.imageUrl.trim();
  }
  return '';
}

async function cleanDocRef(docRef, replacementUrl, stats) {
  const snap = await docRef.get();
  if (!snap.exists) return;
  stats.docsScanned += 1;
  const data = snap.data();
  const hits = [];
  const updated = scrubValue(data, replacementUrl, hits);
  if (hits.length === 0) return;

  stats.docsWithAiImages += 1;
  stats.urlsCleaned += hits.length;
  console.log(`  [MATCH] ${docRef.path} (${hits.length} field(s)):`);
  for (const h of hits.slice(0, 5)) {
    console.log(`     - ${h.path}: ${h.oldUrl}`);
  }
  if (hits.length > 5) {
    console.log(`     ... and ${hits.length - 5} more`);
  }
  if (APPLY) {
    await docRef.set(updated, { merge: false });
  }
}

async function run() {
  const db = initAdmin();
  console.log(`\n[cleanup-ai-images] Mode: ${APPLY ? 'APPLY (WRITING)' : 'DRY-RUN (read-only)'}\n`);

  const stats = {
    docsScanned: 0,
    docsWithAiImages: 0,
    urlsCleaned: 0,
  };

  // 1. Organisations website & website_pages subcollections
  const orgDocs = await db.collection('organisations').listDocuments();
  for (const orgRef of orgDocs) {
    const fallbackUrl = await resolveGalleryFallback(db, 'organisations', orgRef.id);
    for (const sub of ['website', 'website_pages']) {
      const subDocs = await orgRef.collection(sub).listDocuments();
      for (const d of subDocs) {
        await cleanDocRef(d, fallbackUrl, stats);
      }
    }
  }

  // 2. Businesses website subcollections
  const bizDocs = await db.collection('businesses').listDocuments();
  for (const bizRef of bizDocs) {
    const fallbackUrl = await resolveGalleryFallback(db, 'businesses', bizRef.id);
    const subDocs = await bizRef.collection('website').listDocuments();
    for (const d of subDocs) {
      await cleanDocRef(d, fallbackUrl, stats);
    }
  }

  // 3. Legacy egertonCms collection
  const legacyFallback = await resolveGalleryFallback(db, 'egertonCms', 'egerton');
  const legacyDocs = await db.collection('egertonCms').listDocuments();
  for (const d of legacyDocs) {
    await cleanDocRef(d, legacyFallback, stats);
  }

  // 4. Group rides & default group ride images
  const rideDocs = await db.collection('groupRides').get();
  for (const rideSnap of rideDocs.docs) {
    const data = rideSnap.data() || {};
    const businessFallback = data.businessId
      ? await resolveGalleryFallback(db, 'businesses', data.businessId)
      : legacyFallback;
    await cleanDocRef(rideSnap.ref, businessFallback, stats);
  }

  const defaultImgSnap = await db.collection('groupRideDefaultImages').get();
  for (const imgDoc of defaultImgSnap.docs) {
    stats.docsScanned += 1;
    const data = imgDoc.data() || {};
    if (isDisallowedImageUrl(data.imageUrl)) {
      stats.docsWithAiImages += 1;
      stats.urlsCleaned += 1;
      console.log(`  [MATCH] ${imgDoc.ref.path}: imageUrl=${String(data.imageUrl).slice(0, 96)}`);
      if (APPLY) {
        await imgDoc.ref.update({ imageUrl: '', isActive: false });
      }
    }
  }

  console.log('\n[cleanup-ai-images] Summary:', JSON.stringify(stats, null, 2));
  if (!APPLY && stats.docsWithAiImages > 0) {
    console.log('Re-run with --apply to write cleaned documents.\n');
  }
}

run().catch((err) => {
  console.error('[cleanup-ai-images] Failed:', err);
  process.exit(1);
});
