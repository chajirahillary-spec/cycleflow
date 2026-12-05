import { FieldValue, Transaction } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import {
  generatePhoneLookupKeys,
  isSameCanonicalPhone,
  normalizeKenyanPhone,
  toCanonicalPhone,
} from '@/lib/phoneUtils';
import type { WalletAccount, WalletStatus } from './types';
import { SUPPORTED_WALLET_CURRENCY } from './money';

export function walletDocRef(businessId: string, walletId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('wallets').doc(walletId);
}

export function walletSettingsDocRef(businessId: string) {
  if (!adminDb) throw new Error('Database not initialized');
  return adminDb.collection('businesses').doc(businessId).collection('walletSettings').doc('configuration');
}

export interface AuthenticatedWalletOwner {
  uid: string;
  email: string;
  userPhone: string;
  canonicalPhone: string;
  displayName: string;
  customerId: string;
  customerRef: FirebaseFirestore.DocumentReference;
  customerData: Record<string, unknown>;
  walletId: string;
  walletRef: FirebaseFirestore.DocumentReference;
}

/**
 * Resolves the authenticated customer's organization-specific wallet ownership.
 * Never trusts client-supplied customerId or walletBalance without validating:
 *   1. Authenticated Firebase user (users/{uid})
 *   2. Verified phone / userId ownership on customers/{customerId}
 *   3. Exact businessId match (strict tenant isolation)
 *   4. Non-archived canonical customer record
 */
export async function resolveAuthenticatedCustomerWallet(params: {
  uid: string;
  email: string;
  businessId: string;
  createCustomerIfMissing?: boolean;
}): Promise<
  | { ok: true; owner: AuthenticatedWalletOwner }
  | { ok: false; status: number; error: string; code?: string }
> {
  if (!adminDb) return { ok: false, status: 500, error: 'Database not initialized' };
  const { uid, email, businessId, createCustomerIfMissing = false } = params;

  const userSnap = await adminDb.collection('users').doc(uid).get();
  const userData = userSnap.exists ? userSnap.data()! : null;
  const rawUserPhone = String(userData?.phone || '').trim();
  const normPhone = normalizeKenyanPhone(rawUserPhone);
  const canonicalPhone = toCanonicalPhone(rawUserPhone);
  const displayName = String(userData?.displayName || email.split('@')[0] || 'Rider').trim();

  // 1. Try matching by userId within this exact businessId
  const byUserSnap = await adminDb
    .collection('customers')
    .where('businessId', '==', businessId)
    .where('userId', '==', uid)
    .limit(5)
    .get();

  let customerDoc: FirebaseFirestore.DocumentSnapshot | null =
    byUserSnap.docs.find((d) => d.data()?.status !== 'ARCHIVED') ?? null;

  // 2. Fallback to verified phoneIndex / phone lookup for this businessId
  if (!customerDoc && canonicalPhone) {
    const idxSnap = await adminDb
      .collection('businesses')
      .doc(businessId)
      .collection('phoneIndex')
      .doc(canonicalPhone)
      .get();
    if (idxSnap.exists && idxSnap.data()?.customerId) {
      const cSnap = await adminDb.collection('customers').doc(String(idxSnap.data()!.customerId)).get();
      if (
        cSnap.exists &&
        cSnap.data()?.businessId === businessId &&
        cSnap.data()?.status !== 'ARCHIVED'
      ) {
        const cUserId = cSnap.data()?.userId;
        if (!cUserId || cUserId === uid) {
          customerDoc = cSnap;
        }
      }
    }
  }

  if (!customerDoc && rawUserPhone) {
    const phoneKeys = generatePhoneLookupKeys(rawUserPhone).slice(0, 30);
    if (phoneKeys.length > 0) {
      const byPhoneSnap = await adminDb
        .collection('customers')
        .where('businessId', '==', businessId)
        .where('phone', 'in', phoneKeys)
        .limit(5)
        .get();
      const eligible = byPhoneSnap.docs.filter((d) => {
        const data = d.data();
        return data?.status !== 'ARCHIVED' && (!data?.userId || data.userId === uid);
      });
      if (eligible.length > 0) {
        eligible.sort((a, b) => (Number(b.data()?.totalSpent) || 0) - (Number(a.data()?.totalSpent) || 0));
        customerDoc = eligible[0];
      }
    }
  }

  if (!customerDoc) {
    if (!rawUserPhone || !normPhone.isValid) {
      return {
        ok: false,
        status: 412,
        code: 'PROFILE_PHONE_REQUIRED',
        error: 'Link and verify your Kenyan mobile number in My Profile before activating your organization wallet.',
      };
    }
    if (!createCustomerIfMissing) {
      return {
        ok: false,
        status: 404,
        code: 'CUSTOMER_NOT_FOUND',
        error: 'Customer profile not found for this organization.',
      };
    }

    // Create canonical org-scoped customer profile linked to this uid
    const newCustRef = adminDb.collection('customers').doc();
    const indexRef = canonicalPhone
      ? adminDb.collection('businesses').doc(businessId).collection('phoneIndex').doc(canonicalPhone)
      : null;

    await adminDb.runTransaction(async (t) => {
      if (indexRef) {
        const idx = await t.get(indexRef);
        if (idx.exists && idx.data()?.customerId) {
          const existingRef = adminDb!.collection('customers').doc(String(idx.data()!.customerId));
          const existingSnap = await t.get(existingRef);
          if (existingSnap.exists && existingSnap.data()?.status !== 'ARCHIVED') {
            customerDoc = existingSnap;
            return;
          }
        }
      }
      const { buildCustomerSearchFields } = await import('@/lib/customers/searchPure');
      t.set(newCustRef, {
        id: newCustRef.id,
        businessId,
        userId: uid,
        name: displayName,
        phone: normPhone.local,
        canonicalPhone: canonicalPhone || null,
        ...buildCustomerSearchFields({
          name: displayName,
          phone: normPhone.local,
          canonicalPhone,
        }),
        email: email || null,
        status: 'ACTIVE',
        totalRentals: 0,
        totalSpent: 0,
        loyaltyPoints: 0,
        lifetimePoints: 0,
        membershipTier: 'Bronze',
        walletBalance: 0,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      if (indexRef) {
        t.set(
          indexRef,
          {
            customerId: newCustRef.id,
            businessId,
            canonicalPhone,
            phone: normPhone.local,
            duplicateCustomerIds: [],
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    });

    if (!customerDoc) {
      customerDoc = await newCustRef.get();
    }
  }

  const cData = customerDoc.data()!;
  if (cData.businessId !== businessId) {
    return { ok: false, status: 403, error: 'Forbidden: Cross-organization wallet access denied.' };
  }
  if (cData.userId && cData.userId !== uid) {
    return { ok: false, status: 403, error: 'Forbidden: Customer profile belongs to another account.' };
  }
  // Ensure phone parity if user has a verified phone and customer does too
  if (rawUserPhone && cData.phone && !isSameCanonicalPhone(rawUserPhone, cData.phone) && cData.userId !== uid) {
    return { ok: false, status: 403, error: 'Forbidden: Verified phone does not match wallet owner.' };
  }

  const walletId = customerDoc.id;
  return {
    ok: true,
    owner: {
      uid,
      email,
      userPhone: normPhone.isValid ? normPhone.local : String(cData.phone || ''),
      canonicalPhone: canonicalPhone || toCanonicalPhone(cData.phone || ''),
      displayName: String(cData.name || displayName),
      customerId: customerDoc.id,
      customerRef: customerDoc.ref,
      customerData: cData,
      walletId,
      walletRef: walletDocRef(businessId, walletId),
    },
  };
}

/**
 * Builds or reads an existing WalletAccount inside a Firestore transaction.
 * Does NOT write unless `createIfMissing` is true.
 */
export function buildInitialWalletDoc(params: {
  businessId: string;
  customerId: string;
  userId: string | null;
  customerName: string;
  customerPhone: string;
  canonicalPhone: string;
}): WalletAccount {
  return {
    walletId: params.customerId,
    businessId: params.businessId,
    customerId: params.customerId,
    userId: params.userId,
    customerName: params.customerName || 'Customer',
    customerPhone: params.customerPhone || '',
    canonicalPhone: params.canonicalPhone || '',
    currency: SUPPORTED_WALLET_CURRENCY,
    availableBalanceMinor: 0,
    totalDepositedMinor: 0,
    totalSpentMinor: 0,
    totalAdjustedNetMinor: 0,
    status: 'ACTIVE',
    suspensionReason: null,
    suspendedAt: null,
    suspendedBy: null,
    version: 0,
    lastLedgerEntryId: null,
  };
}

export async function ensureWalletAccount(params: {
  businessId: string;
  customerId: string;
  userId: string | null;
  customerName: string;
  customerPhone: string;
  canonicalPhone: string;
}): Promise<WalletAccount> {
  if (!adminDb) throw new Error('Database not initialized');
  const ref = walletDocRef(params.businessId, params.customerId);
  return adminDb.runTransaction(async (t) => {
    const snap = await t.get(ref);
    if (snap.exists) {
      return snap.data() as WalletAccount;
    }
    const docData = buildInitialWalletDoc(params);
    t.set(ref, {
      ...docData,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return docData;
  });
}

export function readWalletInTxOrDefault(
  walletSnap: FirebaseFirestore.DocumentSnapshot,
  fallbackParams: {
    businessId: string;
    customerId: string;
    userId: string | null;
    customerName: string;
    customerPhone: string;
    canonicalPhone: string;
  }
): { exists: boolean; account: WalletAccount } {
  if (walletSnap.exists) {
    return { exists: true, account: walletSnap.data() as WalletAccount };
  }
  return { exists: false, account: buildInitialWalletDoc(fallbackParams) };
}

export async function updateCustomerWalletStatus(params: {
  businessId: string;
  walletId: string;
  nextStatus: WalletStatus;
  reason: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ previousStatus: WalletStatus; nextStatus: WalletStatus }> {
  if (!adminDb) throw new Error('Database not initialized');
  const { businessId, walletId, nextStatus, reason, actorUid, actorEmail } = params;
  const wRef = walletDocRef(businessId, walletId);
  const cRef = adminDb.collection('customers').doc(walletId);

  return adminDb.runTransaction(async (t) => {
    const [wSnap, cSnap] = await Promise.all([t.get(wRef), t.get(cRef)]);
    if (!cSnap.exists || cSnap.data()?.businessId !== businessId) {
      throw new Error('Customer wallet not found for this organization.');
    }

    const cData = cSnap.data()!;
    let previousStatus: WalletStatus = 'ACTIVE';
    if (!wSnap.exists) {
      const initial = buildInitialWalletDoc({
        businessId,
        customerId: walletId,
        userId: cData.userId || null,
        customerName: cData.name || 'Customer',
        customerPhone: cData.phone || '',
        canonicalPhone: cData.canonicalPhone || toCanonicalPhone(cData.phone || ''),
      });
      t.set(wRef, {
        ...initial,
        status: nextStatus,
        suspensionReason: nextStatus === 'ACTIVE' ? null : reason,
        suspendedAt: nextStatus === 'ACTIVE' ? null : FieldValue.serverTimestamp(),
        suspendedBy: nextStatus === 'ACTIVE' ? null : actorEmail || actorUid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else {
      previousStatus = (wSnap.data()!.status as WalletStatus) || 'ACTIVE';
      t.update(wRef, {
        status: nextStatus,
        suspensionReason: nextStatus === 'ACTIVE' ? null : reason,
        suspendedAt: nextStatus === 'ACTIVE' ? null : FieldValue.serverTimestamp(),
        suspendedBy: nextStatus === 'ACTIVE' ? null : actorEmail || actorUid,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    const auditRef = adminDb!.collection('auditLogs').doc();
    t.set(auditRef, {
      id: auditRef.id,
      businessId,
      action: 'WALLET_STATUS_CHANGED',
      performedByUid: actorUid,
      performedByEmail: actorEmail,
      entityId: walletId,
      details: { walletId, previousStatus, nextStatus, reason },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    return { previousStatus, nextStatus };
  });
}

export function attachCustomerWalletSyncInTx(
  t: Transaction,
  customerRef: FirebaseFirestore.DocumentReference,
  newAvailableBalanceMinor: number
) {
  t.update(customerRef, {
    walletBalance: Number((newAvailableBalanceMinor / 100).toFixed(2)),
    updatedAt: FieldValue.serverTimestamp(),
  });
}
