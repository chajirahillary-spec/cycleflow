import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, FieldPath } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { verifyApiAuth } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import { buildCustomerSearchFields, toKenyanPhoneForms, isSafeDocId } from '@/lib/customers/searchPure';
import { toDirectoryCustomer } from '@/lib/customers/directory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Platform Admin Customer & Wallet Data Integrity Audit + Idempotent Repair API
 *
 * GET  /api/platform/data-integrity?businessId=...  -> Read-only integrity report
 * POST /api/platform/data-integrity                 -> Audited, idempotent batch repair
 *      action: 'repair_customers' | 'backfill_deposit_names'
 *      (Never auto-merges or deletes financial records.)
 */

export async function GET(req: NextRequest) {
  const rl = rateLimit(req, { limit: 25, windowMs: 60_000, keyPrefix: 'platform-data-integrity-get' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { errorResponse } = await verifyApiAuth(req, { allowPlatformAdminOnly: true, skipBusinessCheck: true });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const businessId = (req.nextUrl.searchParams.get('businessId') || '').trim();
  if (!isSafeDocId(businessId)) {
    return NextResponse.json({ error: 'A valid businessId parameter is required.' }, { status: 400 });
  }

  try {
    const [bizSnap, custSnap, walletsSnap, depositsSnap, bookingsSnap, loyaltySnap] = await Promise.all([
      adminDb.collection('businesses').doc(businessId).get(),
      adminDb
        .collection('customers')
        .where('businessId', '==', businessId)
        .select('name', 'phone', 'canonicalPhone', 'status', 'userId', 'searchTokens', 'registrationNumber', 'nationalId')
        .get(),
      adminDb.collection('businesses').doc(businessId).collection('wallets').select('customerId', 'userId', 'customerName').get(),
      adminDb
        .collection('businesses')
        .doc(businessId)
        .collection('walletDeposits')
        .select('customerId', 'walletId', 'customerName', 'customerResolutionStatus', 'paymentStatus', 'postingStatus')
        .get(),
      adminDb
        .collection('bookings')
        .where('businessId', '==', businessId)
        .select('customerId', 'customerPhone', 'customerName')
        .limit(2000)
        .get(),
      adminDb
        .collection('loyaltyTransactions')
        .where('businessId', '==', businessId)
        .select('customerId')
        .limit(2000)
        .get(),
    ]);

    if (!bizSnap.exists) {
      return NextResponse.json({ error: 'Organization not found.' }, { status: 404 });
    }

    const customerIds = new Set<string>();
    const phoneGroups = new Map<string, string[]>();
    let missingStatusCount = 0;
    let missingSearchIndexCount = 0;
    let missingCanonicalPhoneCount = 0;

    for (const doc of custSnap.docs) {
      customerIds.add(doc.id);
      const d = doc.data();
      if (!d.status) missingStatusCount++;
      if (!Array.isArray(d.searchTokens) || d.searchTokens.length === 0) missingSearchIndexCount++;
      const forms = toKenyanPhoneForms(d.canonicalPhone || d.phone);
      if (!d.canonicalPhone && forms.isValid) missingCanonicalPhoneCount++;
      if (forms.isValid && d.status !== 'ARCHIVED') {
        const list = phoneGroups.get(forms.canonical) || [];
        list.push(doc.id);
        phoneGroups.set(forms.canonical, list);
      }
    }

    const duplicatePhoneClusters = Array.from(phoneGroups.entries())
      .filter(([, ids]) => ids.length > 1)
      .map(([canonicalPhone, ids]) => ({ canonicalPhone, customerIds: ids }));

    const orphanedWallets = walletsSnap.docs
      .filter((d) => !customerIds.has(d.id) && !customerIds.has(String(d.data()?.customerId || '')))
      .map((d) => ({ walletId: d.id, customerId: d.data()?.customerId || null, customerName: d.data()?.customerName || null }));

    const orphanedLoyaltyCustomerIds = new Set<string>();
    for (const d of loyaltySnap.docs) {
      const cid = String(d.data()?.customerId || '').trim();
      if (cid && !customerIds.has(cid)) orphanedLoyaltyCustomerIds.add(cid);
    }

    const bookingsMissingCustomer = bookingsSnap.docs.filter((d) => {
      const cid = String(d.data()?.customerId || '').trim();
      return cid && !customerIds.has(cid);
    }).length;

    const depositsMissingName = depositsSnap.docs.filter((d) => !String(d.data()?.customerName || '').trim()).length;
    const unresolvedDeposits = depositsSnap.docs.filter((d) => d.data()?.customerResolutionStatus === 'UNRESOLVED').length;

    const usersLinkedSnap = await adminDb
      .collection('users')
      .where('lastActiveBusinessId', '==', businessId)
      .select('phone', 'canonicalPhone', 'linkedCustomerIds')
      .limit(1000)
      .get()
      .catch(() => null);

    return NextResponse.json({
      success: true,
      report: {
        businessId,
        businessName: bizSnap.data()?.name || businessId,
        totalCustomers: custSnap.size,
        totalWallets: walletsSnap.size,
        totalTrackedPortalUsers: usersLinkedSnap?.size ?? null,
        customersMissingStatus: missingStatusCount,
        customersMissingSearchIndex: missingSearchIndexCount,
        customersMissingCanonicalPhone: missingCanonicalPhoneCount,
        duplicatePhoneClustersCount: duplicatePhoneClusters.length,
        duplicatePhoneClusters: duplicatePhoneClusters.slice(0, 25),
        orphanedWalletsCount: orphanedWallets.length,
        orphanedWallets: orphanedWallets.slice(0, 25),
        orphanedLoyaltyCustomerIdsCount: orphanedLoyaltyCustomerIds.size,
        bookingsReferencingMissingCustomerCount: bookingsMissingCustomer,
        depositsMissingCustomerNameCount: depositsMissingName,
        unresolvedDepositsCount: unresolvedDeposits,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('[platform/data-integrity] GET failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Unable to compute data integrity report.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const rl = rateLimit(req, { limit: 15, windowMs: 60_000, keyPrefix: 'platform-data-integrity-post' });
  if (!rl.success) return createRateLimitResponse(rl.reset);

  const { authContext, errorResponse } = await verifyApiAuth(req, { allowPlatformAdminOnly: true, skipBusinessCheck: true });
  if (errorResponse) return errorResponse;
  if (!adminDb) return NextResponse.json({ error: 'Database not initialized' }, { status: 500 });

  const { uid, email } = authContext!;

  try {
    const body = await req.json();
    const businessId = String(body?.businessId || '').trim();
    const action = String(body?.action || '').trim();
    const dryRun = Boolean(body?.dryRun);

    if (!isSafeDocId(businessId)) {
      return NextResponse.json({ error: 'A valid businessId is required.' }, { status: 400 });
    }

    if (action === 'repair_customers') {
      const custSnap = await adminDb
        .collection('customers')
        .where('businessId', '==', businessId)
        .orderBy(FieldPath.documentId())
        .limit(400)
        .get();

      let updatedCustomers = 0;
      let indexedPhones = 0;
      let batch = adminDb.batch();
      let ops = 0;

      for (const doc of custSnap.docs) {
        const d = doc.data();
        const forms = toKenyanPhoneForms(d.canonicalPhone || d.phone);
        const searchFields = buildCustomerSearchFields(d);
        const existingTokens = Array.isArray(d.searchTokens) ? d.searchTokens.join('|') : '';
        const needsUpdate =
          !d.status ||
          (!d.canonicalPhone && forms.isValid) ||
          d.nameLower !== searchFields.nameLower ||
          existingTokens !== searchFields.searchTokens.join('|');

        if (needsUpdate) {
          updatedCustomers++;
          if (!dryRun) {
            const patch: Record<string, unknown> = {
              nameLower: searchFields.nameLower,
              searchTokens: searchFields.searchTokens,
              searchSchemaVersion: searchFields.searchSchemaVersion,
              updatedAt: FieldValue.serverTimestamp(),
            };
            if (!d.status) patch.status = 'ACTIVE';
            if (!d.canonicalPhone && forms.isValid) patch.canonicalPhone = forms.canonical;
            batch.update(doc.ref, patch);
            ops++;
          }
        }

        if (forms.isValid && d.status !== 'ARCHIVED') {
          const idxRef = adminDb.collection('businesses').doc(businessId).collection('phoneIndex').doc(forms.canonical);
          const idxSnap = await idxRef.get();
          if (!idxSnap.exists) {
            indexedPhones++;
            if (!dryRun) {
              batch.set(
                idxRef,
                {
                  customerId: doc.id,
                  businessId,
                  canonicalPhone: forms.canonical,
                  phone: d.phone || forms.local,
                  createdAt: FieldValue.serverTimestamp(),
                  updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true }
              );
              ops++;
            }
          }
        }

        if (ops >= 380 && !dryRun) {
          await batch.commit();
          batch = adminDb.batch();
          ops = 0;
        }
      }

      if (!dryRun && (ops > 0 || updatedCustomers > 0)) {
        const auditRef = adminDb.collection('auditLogs').doc();
        batch.set(auditRef, {
          id: auditRef.id,
          businessId,
          action: 'CUSTOMER_DATA_REPAIR',
          performedByUid: uid,
          performedByEmail: email || 'platform-admin',
          details: { updatedCustomers, indexedPhones },
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
        await batch.commit();
      }

      return NextResponse.json({
        success: true,
        dryRun,
        action,
        scannedCustomers: custSnap.size,
        updatedCustomers,
        indexedPhones,
      });
    }

    if (action === 'backfill_deposit_names') {
      const [depSnap, walletsSnap] = await Promise.all([
        adminDb.collection('businesses').doc(businessId).collection('walletDeposits').get(),
        adminDb.collection('businesses').doc(businessId).collection('wallets').select('customerName', 'customerId').get(),
      ]);

      const walletNameById = new Map<string, string>();
      for (const w of walletsSnap.docs) {
        const n = String(w.data()?.customerName || '').trim();
        if (n) walletNameById.set(w.id, n);
      }

      const missingDeps = depSnap.docs.filter((d) => !String(d.data()?.customerName || '').trim());
      const missingCustIds = Array.from(
        new Set(
          missingDeps
            .map((d) => String(d.data()?.customerId || d.data()?.walletId || '').trim())
            .filter(isSafeDocId)
        )
      );
      const custNameById = new Map<string, { name: string; reg?: string }>();
      for (let i = 0; i < missingCustIds.length; i += 100) {
        const slice = missingCustIds.slice(i, i + 100);
        const snaps = await adminDb.getAll(...slice.map((id) => adminDb!.collection('customers').doc(id)));
        for (const s of snaps) {
          if (s.exists && s.data()?.businessId === businessId) {
            const dc = toDirectoryCustomer(s.id, s.data()!, { revealNationalId: false, includeWallet: false });
            custNameById.set(s.id, { name: dc.name, reg: dc.registrationNumber });
          }
        }
      }

      let resolvedCount = 0;
      let unresolvedCount = 0;
      let batch = adminDb.batch();
      let ops = 0;

      for (const depDoc of missingDeps) {
        const dep = depDoc.data();
        const cid = String(dep.customerId || dep.walletId || '').trim();
        let resolvedName = custNameById.get(cid)?.name || walletNameById.get(String(dep.walletId || '')) || '';
        const reg = custNameById.get(cid)?.reg || '';

        if (!resolvedName && typeof dep.checkoutRequestId === 'string' && dep.checkoutRequestId) {
          const mpSnap = await adminDb.collection('mpesaTransactions').doc(dep.checkoutRequestId).get();
          if (mpSnap.exists && mpSnap.data()?.businessId === businessId) {
            resolvedName = String(mpSnap.data()?.customerName || '').trim();
          }
        }

        if (resolvedName && resolvedName !== 'Unnamed customer') {
          resolvedCount++;
          if (!dryRun) {
            batch.update(depDoc.ref, {
              customerName: resolvedName,
              ...(reg ? { customerRegistrationNumber: reg } : {}),
              customerResolutionStatus: 'RESOLVED',
              updatedAt: FieldValue.serverTimestamp(),
            });
            ops++;
          }
        } else {
          unresolvedCount++;
          if (!dryRun && dep.customerResolutionStatus !== 'UNRESOLVED') {
            batch.update(depDoc.ref, {
              customerResolutionStatus: 'UNRESOLVED',
              updatedAt: FieldValue.serverTimestamp(),
            });
            ops++;
          }
        }

        if (ops >= 380 && !dryRun) {
          await batch.commit();
          batch = adminDb.batch();
          ops = 0;
        }
      }

      if (!dryRun && (ops > 0 || resolvedCount > 0 || unresolvedCount > 0)) {
        const auditRef = adminDb.collection('auditLogs').doc();
        batch.set(auditRef, {
          id: auditRef.id,
          businessId,
          action: 'WALLET_DEPOSIT_CUSTOMER_BACKFILL',
          performedByUid: uid,
          performedByEmail: email || 'platform-admin',
          details: { resolvedCount, unresolvedCount },
          timestamp: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
        await batch.commit();
      }

      return NextResponse.json({
        success: true,
        dryRun,
        action,
        scannedMissingDeposits: missingDeps.length,
        resolvedCount,
        unresolvedCount,
      });
    }

    return NextResponse.json({ error: 'Unsupported repair action.' }, { status: 400 });
  } catch (err) {
    console.error('[platform/data-integrity] POST failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Data repair could not be completed.' }, { status: 500 });
  }
}
