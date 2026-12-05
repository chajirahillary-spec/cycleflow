import { FieldValue, Transaction, DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import {
  generatePhoneLookupKeys,
  normalizeKenyanPhone,
  toCanonicalPhone,
} from '@/lib/phoneUtils';
import { buildCustomerSearchFields } from '@/lib/customers/searchPure';

export interface CustomerResolutionParams {
  businessId: string;
  phone: string;
  name?: string | null;
  email?: string | null;
  registrationNumber?: string | null;
  userId?: string | null;
  nationalId?: string | null;
  address?: string | null;
  notes?: string | null;
  /** Default false: only fills empty name on existing customer; true updates name if provided */
  overwriteName?: boolean;
  /** Default false: only fills/updates regNo if provided */
  updateRegNo?: boolean;
}

export interface CustomerCandidateState {
  businessId: string;
  canonicalPhone: string;
  localPhone: string;
  indexRef: DocumentReference | null;
  indexExists: boolean;
  primaryRef: DocumentReference | null;
  primarySnap: DocumentSnapshot | null;
  duplicateIds: string[];
}

export interface ResolvedCustomerResult {
  customerId: string;
  customerRef: DocumentReference;
  canonicalPhone: string;
  localPhone: string;
  isNew: boolean;
  duplicateIds: string[];
  existingData: Record<string, any> | null;
}

function rankCustomerDocs(
  docs: FirebaseFirestore.QueryDocumentSnapshot[]
): FirebaseFirestore.QueryDocumentSnapshot[] {
  return [...docs]
    .filter((d) => d.data()?.status !== 'ARCHIVED')
    .sort((a, b) => {
      const aData = a.data() || {};
      const bData = b.data() || {};
      const ptsDiff = (Number(bData.loyaltyPoints) || 0) - (Number(aData.loyaltyPoints) || 0);
      if (ptsDiff !== 0) return ptsDiff;
      const spentDiff = (Number(bData.totalSpent) || 0) - (Number(aData.totalSpent) || 0);
      if (spentDiff !== 0) return spentDiff;
      return (Number(bData.totalRentals) || 0) - (Number(aData.totalRentals) || 0);
    });
}

/**
 * Phase 1 of transactional customer resolution: READ-ONLY.
 * Must be invoked BEFORE any transaction writes (`set`/`update`/`delete`).
 */
export async function prepareCustomerResolutionInTx(
  transaction: Transaction,
  businessId: string,
  rawPhone: string
): Promise<CustomerCandidateState> {
  if (!adminDb) throw new Error('Database not initialized');

  const norm = normalizeKenyanPhone(rawPhone);
  const canonicalPhone = toCanonicalPhone(rawPhone);
  const localPhone = norm.isValid ? norm.local : rawPhone.replace(/\s+/g, '').trim();

  const customersCol = adminDb.collection('customers');
  const indexRef = canonicalPhone
    ? adminDb.collection('businesses').doc(businessId).collection('phoneIndex').doc(canonicalPhone)
    : null;

  let indexExists = false;
  let primaryRef: DocumentReference | null = null;
  let primarySnap: DocumentSnapshot | null = null;
  let duplicateIds: string[] = [];

  if (indexRef) {
    const indexSnap = await transaction.get(indexRef);
    if (indexSnap.exists) {
      indexExists = true;
      const idxData = indexSnap.data()!;
      const mappedId = idxData.customerId;
      if (typeof mappedId === 'string' && mappedId.trim()) {
        const candidateRef = customersCol.doc(mappedId.trim());
        const candidateSnap = await transaction.get(candidateRef);
        if (candidateSnap.exists && candidateSnap.data()?.status !== 'ARCHIVED') {
          primaryRef = candidateRef;
          primarySnap = candidateSnap;
          duplicateIds = Array.isArray(idxData.duplicateCustomerIds)
            ? idxData.duplicateCustomerIds.filter((id: unknown) => typeof id === 'string' && id !== mappedId)
            : [];
        }
      }
    }
  }

  if (!primarySnap) {
    const phoneKeys = generatePhoneLookupKeys(rawPhone).slice(0, 30);
    const searchKeys = phoneKeys.length > 0 ? phoneKeys : [localPhone || rawPhone.trim()];

    const custQuery = customersCol
      .where('businessId', '==', businessId)
      .where('phone', 'in', searchKeys)
      .limit(10);

    const custQuerySnap = await transaction.get(custQuery);
    const ranked = rankCustomerDocs(custQuerySnap.docs);

    if (ranked.length > 0) {
      primarySnap = ranked[0];
      primaryRef = ranked[0].ref;
      duplicateIds = ranked.slice(1).map((d) => d.id);
    } else if (canonicalPhone) {
      // Secondary fallback query by canonicalPhone field in case stored `phone` format differs
      const byCanonicalSnap = await transaction.get(
        customersCol
          .where('businessId', '==', businessId)
          .where('canonicalPhone', '==', canonicalPhone)
          .limit(10)
      );
      const rankedCanon = rankCustomerDocs(byCanonicalSnap.docs);
      if (rankedCanon.length > 0) {
        primarySnap = rankedCanon[0];
        primaryRef = rankedCanon[0].ref;
        duplicateIds = rankedCanon.slice(1).map((d) => d.id);
      }
    }
  }

  return {
    businessId,
    canonicalPhone,
    localPhone,
    indexRef,
    indexExists,
    primaryRef,
    primarySnap,
    duplicateIds,
  };
}

/**
 * Phase 2 of transactional customer resolution: WRITES ONLY.
 * Executes after ALL transaction reads have completed.
 */
export function commitCustomerResolutionInTx(
  transaction: Transaction,
  candidate: CustomerCandidateState,
  params: CustomerResolutionParams
): ResolvedCustomerResult {
  if (!adminDb) throw new Error('Database not initialized');

  const {
    businessId,
    phone,
    name,
    email,
    registrationNumber,
    userId,
    nationalId,
    address,
    notes,
    overwriteName = false,
    updateRegNo = true,
  } = params;

  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim() : '';
  const cleanRegNo = typeof registrationNumber === 'string' ? registrationNumber.trim() : '';
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
  const cleanNatId = typeof nationalId === 'string' ? nationalId.trim() : '';
  const cleanAddress = typeof address === 'string' ? address.trim() : '';

  if (candidate.primarySnap && candidate.primaryRef) {
    const existing = candidate.primarySnap.data() || {};
    const updatePayload: Record<string, any> = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (candidate.canonicalPhone && existing.canonicalPhone !== candidate.canonicalPhone) {
      updatePayload.canonicalPhone = candidate.canonicalPhone;
    }
    if (cleanName && (overwriteName || !existing.name || existing.name === 'Portal Customer')) {
      updatePayload.name = cleanName;
    }
    if (cleanEmail && !existing.email) {
      updatePayload.email = cleanEmail;
    }
    if (cleanRegNo && updateRegNo && existing.registrationNumber !== cleanRegNo) {
      updatePayload.registrationNumber = cleanRegNo;
    }
    if (userId && !existing.userId) {
      updatePayload.userId = userId;
    }
    if (cleanNatId && !existing.nationalId) {
      updatePayload.nationalId = cleanNatId;
    }
    if (cleanAddress && !existing.address) {
      updatePayload.address = cleanAddress;
    }
    if (!existing.status) {
      updatePayload.status = 'ACTIVE';
    }

    // Keep canonical search fields in sync so the customer is discoverable in Customers, Loyalty and Wallet.
    const merged = { ...existing, ...updatePayload };
    const searchFields = buildCustomerSearchFields(merged);
    const existingTokens = Array.isArray(existing.searchTokens) ? existing.searchTokens.join('|') : '';
    if (existingTokens !== searchFields.searchTokens.join('|') || existing.nameLower !== searchFields.nameLower) {
      updatePayload.nameLower = searchFields.nameLower;
      updatePayload.searchTokens = searchFields.searchTokens;
      updatePayload.searchSchemaVersion = searchFields.searchSchemaVersion;
    }

    transaction.update(candidate.primaryRef, updatePayload);

    if (candidate.indexRef) {
      transaction.set(
        candidate.indexRef,
        {
          customerId: candidate.primaryRef.id,
          businessId,
          canonicalPhone: candidate.canonicalPhone,
          phone: existing.phone || candidate.localPhone || phone.trim(),
          duplicateCustomerIds: candidate.duplicateIds,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }

    return {
      customerId: candidate.primaryRef.id,
      customerRef: candidate.primaryRef,
      canonicalPhone: candidate.canonicalPhone,
      localPhone: existing.phone || candidate.localPhone,
      isNew: false,
      duplicateIds: candidate.duplicateIds,
      existingData: existing,
    };
  }

  // Always allocate an auto-generated Firestore ID — never use a raw phone string as customerId.
  const newRef = adminDb.collection('customers').doc();
  const storedPhone = candidate.localPhone || phone.trim();

  transaction.set(newRef, {
    id: newRef.id,
    businessId,
    name: cleanName || 'Rider',
    ...buildCustomerSearchFields({
      name: cleanName || 'Rider',
      phone: storedPhone,
      canonicalPhone: candidate.canonicalPhone,
      registrationNumber: cleanRegNo,
      nationalId: cleanNatId,
    }),
    phone: storedPhone,
    canonicalPhone: candidate.canonicalPhone || null,
    email: cleanEmail || null,
    registrationNumber: cleanRegNo || null,
    userId: userId || null,
    nationalId: cleanNatId || '',
    address: cleanAddress || '',
    notes: cleanNotes || '',
    status: 'ACTIVE',
    totalRentals: 0,
    totalSpent: 0,
    loyaltyPoints: 0,
    lifetimePoints: 0,
    membershipTier: 'Bronze',
    walletBalance: 0,
    stats: {
      totalBookings: 0,
      completedBookings: 0,
      cancelledBookings: 0,
      activeBookings: 0,
      totalRentals: 0,
      totalPaidAmount: 0,
      outstandingBalance: 0,
      totalPointsEarned: 0,
      totalPointsRedeemed: 0,
      totalPointsReversed: 0,
      availablePoints: 0,
    },
    lastRentalAt: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  if (candidate.indexRef) {
    transaction.set(candidate.indexRef, {
      customerId: newRef.id,
      businessId,
      canonicalPhone: candidate.canonicalPhone,
      phone: storedPhone,
      duplicateCustomerIds: [],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  return {
    customerId: newRef.id,
    customerRef: newRef,
    canonicalPhone: candidate.canonicalPhone,
    localPhone: storedPhone,
    isNew: true,
    duplicateIds: [],
    existingData: null,
  };
}

/**
 * Convenience single-step transactional helper when NO further reads happen after calling it.
 */
export async function resolveOrCreateCustomerInTx(
  transaction: Transaction,
  params: CustomerResolutionParams
): Promise<ResolvedCustomerResult> {
  const candidate = await prepareCustomerResolutionInTx(transaction, params.businessId, params.phone);
  return commitCustomerResolutionInTx(transaction, candidate, params);
}

/**
 * Standalone transaction wrapper to canonically resolve or create a customer for a business.
 */
export async function resolveOrCreateCustomer(
  params: CustomerResolutionParams
): Promise<ResolvedCustomerResult> {
  if (!adminDb) throw new Error('Database not initialized');
  return await adminDb.runTransaction(async (tx) => {
    return await resolveOrCreateCustomerInTx(tx, params);
  });
}

/**
 * Read-only lookup for customer record(s) by phone within a business.
 * Uses phoneIndex first for O(1) resolution and falls back to phone lookup keys.
 */
export async function lookupCustomerByPhone(
  businessId: string,
  rawPhone: string
): Promise<{
  primaryDoc: FirebaseFirestore.DocumentSnapshot | null;
  allDocs: FirebaseFirestore.QueryDocumentSnapshot[];
  canonicalPhone: string;
}> {
  if (!adminDb) throw new Error('Database not initialized');

  const canonicalPhone = toCanonicalPhone(rawPhone);
  const phoneKeys = generatePhoneLookupKeys(rawPhone).slice(0, 30);

  let primaryDoc: FirebaseFirestore.DocumentSnapshot | null = null;
  if (canonicalPhone) {
    const idxSnap = await adminDb
      .collection('businesses')
      .doc(businessId)
      .collection('phoneIndex')
      .doc(canonicalPhone)
      .get();
    if (idxSnap.exists && idxSnap.data()?.customerId) {
      const docSnap = await adminDb.collection('customers').doc(idxSnap.data()!.customerId).get();
      if (docSnap.exists && docSnap.data()?.status !== 'ARCHIVED') {
        primaryDoc = docSnap;
      }
    }
  }

  const querySnap = await adminDb
    .collection('customers')
    .where('businessId', '==', businessId)
    .where('phone', 'in', phoneKeys.length > 0 ? phoneKeys : [rawPhone.trim()])
    .limit(10)
    .get();

  const ranked = rankCustomerDocs(querySnap.docs);
  if (!primaryDoc && ranked.length > 0) {
    primaryDoc = ranked[0];
  }

  return {
    primaryDoc,
    allDocs: ranked,
    canonicalPhone,
  };
}
