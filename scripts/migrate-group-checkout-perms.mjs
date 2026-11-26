#!/usr/bin/env node
/**
 * Dry-run by default: backfills `GROUP_CHECKOUT_VIEW` (keeping `GROUP_CHECKOUT_DISPATCH`,
 * `GROUP_CHECKOUT_RETURN`, and `GROUP_CHECKOUT_REPORT_LOST` disabled by default) for legacy
 * organization `settings.rolePermissions.staff` overrides and custom `businessMembers`
 * permission lists created before granular Group Check-Out RBAC existed.
 *
 * Usage:
 *   node scripts/migrate-group-checkout-perms.mjs          # dry-run report only
 *   node scripts/migrate-group-checkout-perms.mjs --apply  # commit updates
 */

import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import fs from 'node:fs';
import path from 'node:path';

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

async function run() {
  const db = initAdmin();
  console.log(`\n[migrate-group-checkout-perms] Mode: ${APPLY ? 'APPLY (WRITING)' : 'DRY-RUN (read-only)'}\n`);

  const stats = {
    businessesScanned: 0,
    businessesUpdated: 0,
    membersScanned: 0,
    membersUpdated: 0,
  };

  const bizSnap = await db.collection('businesses').get();
  for (const docSnap of bizSnap.docs) {
    stats.businessesScanned += 1;
    const data = docSnap.data();
    const staffList = data?.settings?.rolePermissions?.staff;
    if (!Array.isArray(staffList)) continue;
    if (data?.settings?.groupCheckoutPermsMigratedAt) continue;

    const nextSet = new Set(staffList);
    if (nextSet.has('VIEW_BOOKINGS') && !nextSet.has('GROUP_CHECKOUT_VIEW')) {
      nextSet.add('GROUP_CHECKOUT_VIEW');
    }

    const updatedList = Array.from(nextSet);
    const changed = updatedList.length !== staffList.length;
    console.log(
      `Business ${docSnap.id} (${data?.name || 'Unnamed'}): staffPerms=${staffList.length} -> ${updatedList.length}${changed ? ' [+GROUP_CHECKOUT_VIEW]' : ' [no-op]'}`
    );

    if (APPLY && changed) {
      await docSnap.ref.set(
        {
          settings: {
            rolePermissions: {
              ...data.settings.rolePermissions,
              staff: updatedList,
            },
            groupCheckoutPermsMigratedAt: FieldValue.serverTimestamp(),
          },
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      stats.businessesUpdated += 1;
    } else if (changed) {
      stats.businessesUpdated += 1;
    }
  }

  const membersSnap = await db.collection('businessMembers').get();
  for (const docSnap of membersSnap.docs) {
    stats.membersScanned += 1;
    const data = docSnap.data();
    if (!data?.useCustomPermissions || !Array.isArray(data?.customPermissions)) continue;
    if (data?.groupCheckoutPermsMigratedAt) continue;

    const perms = data.customPermissions;
    const nextSet = new Set(perms);
    if (
      (nextSet.has('VIEW_BOOKINGS') || nextSet.has('RELEASE_COLLATERAL')) &&
      !nextSet.has('GROUP_CHECKOUT_VIEW')
    ) {
      nextSet.add('GROUP_CHECKOUT_VIEW');
    }

    const updatedPerms = Array.from(nextSet);
    const changed = updatedPerms.length !== perms.length;
    if (changed) {
      console.log(
        `Member ${docSnap.id} (${data?.userEmail || 'unknown'}): customPerms=${perms.length} -> ${updatedPerms.length} [+GROUP_CHECKOUT_VIEW]`
      );
      if (APPLY) {
        await docSnap.ref.update({
          customPermissions: updatedPerms,
          groupCheckoutPermsMigratedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      stats.membersUpdated += 1;
    }
  }

  console.log('\n[migrate-group-checkout-perms] Summary:', JSON.stringify(stats, null, 2));
}

run().catch((err) => {
  console.error('[migrate-group-checkout-perms] Fatal error:', err);
  process.exit(1);
});
