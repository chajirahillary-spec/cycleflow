import { FieldPath } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import type { AuthenticatedUserContext } from '@/lib/firebase/authServer';
import type { Permission } from '@/lib/permissions';
import { minorToKes } from '@/lib/wallet/money';
import type { WalletAccount } from '@/lib/wallet/types';
import {
  clampPageSize,
  isSafeDocId,
  maskNationalId,
  nameMatchesAllWords,
  parseCustomerQuery,
  toKenyanPhoneForms,
  normalizeIdentifier,
} from '@/lib/customers/searchPure';

/**
 * Canonical, organization-scoped customer directory.
 *
 * The Customers admin page, Loyalty administration and Digital Wallet administration
 * all resolve customers through this single service:
 *  - Source of truth: top-level `customers` documents where `businessId == org`.
 *  - Identity: the customer document ID (never the Firebase Auth UID, never a phone number).
 *  - Listing: cursor pagination ordered by document ID. This ordering includes EVERY
 *    customer document for the organization, including legacy records that are missing
 *    `name`, `nameLower`, `status` or `searchTokens` (fields that would silently exclude
 *    them from `orderBy` queries).
 *  - Search: indexed `searchTokens` lookups plus legacy-safe exact fallbacks
 *    (`phone in lookupKeys`, `canonicalPhone`, `phoneIndex`, `registrationNumber`,
 *    `customerRegNumber`) so un-migrated records are still discoverable.
 *  - Module data (wallet, loyalty) enriches canonical rows; it never creates customers.
 */

export type DirectoryModule = 'customers' | 'loyalty' | 'wallet';

export const MODULE_VIEW_PERMISSION: Record<DirectoryModule, Permission> = {
  customers: 'VIEW_CUSTOMERS',
  loyalty: 'VIEW_LOYALTY',
  wallet: 'VIEW_WALLET_TRANSACTIONS',
};

export function hasEffectivePermission(ctx: AuthenticatedUserContext, perm: Permission): boolean {
  if (ctx.isPlatformAdmin) return true;
  if (ctx.role === 'owner' || (ctx.roles || []).includes('owner')) return true;
  return Array.isArray(ctx.effectivePermissions) && ctx.effectivePermissions.includes(perm);
}

/** National ID search & unmasked display is limited to staff who can manage customer records. */
export function canAccessNationalId(ctx: AuthenticatedUserContext): boolean {
  return hasEffectivePermission(ctx, 'MANAGE_CUSTOMERS');
}

export interface DirectoryWalletSummary {
  walletId: string;
  exists: boolean;
  status: string;
  availableBalanceMinor: number;
  availableBalanceKes: number;
  totalDepositedKes: number;
  totalSpentKes: number;
  updatedAt: string | null;
}

export interface DirectoryCustomer {
  customerId: string;
  name: string;
  phone: string;
  canonicalPhone: string;
  registrationNumber: string;
  nationalIdMasked: string;
  nationalId?: string;
  email: string;
  status: string;
  userLinked: boolean;
  loyaltyPoints: number;
  lifetimePoints: number;
  membershipTier: string;
  totalRentals: number;
  lastRentalAt: string | null;
  searchIndexed: boolean;
  wallet?: DirectoryWalletSummary;
}

export interface DirectoryPage {
  customers: DirectoryCustomer[];
  nextCursor: string | null;
  pageSize: number;
  query: string;
  queryKind: string;
  /** True when results come from a bounded search (search results are not cursor-paginated beyond the cap). */
  isSearch: boolean;
  truncated: boolean;
}

function toIso(v: unknown): string | null {
  const t = v as { toDate?: () => Date } | null | undefined;
  try {
    return t?.toDate?.()?.toISOString?.() || null;
  } catch {
    return null;
  }
}

export function toDirectoryCustomer(
  id: string,
  d: FirebaseFirestore.DocumentData,
  opts: { revealNationalId: boolean; wallet?: WalletAccount | null; includeWallet: boolean }
): DirectoryCustomer {
  const phone = String(d.phone || d.customerPhone || '');
  const forms = toKenyanPhoneForms(d.canonicalPhone || phone);
  const rawId = d.nationalId || d.idNumber || '';
  const row: DirectoryCustomer = {
    customerId: id,
    name: String(d.name || d.customerName || '').trim() || 'Unnamed customer',
    phone: forms.isValid ? forms.local : phone,
    canonicalPhone: forms.canonical,
    registrationNumber: String(d.registrationNumber || d.customerRegNumber || '').trim(),
    nationalIdMasked: maskNationalId(rawId),
    email: String(d.email || ''),
    status: String(d.status || 'ACTIVE'),
    userLinked: Boolean(d.userId),
    loyaltyPoints: Number(d.loyaltyPoints) || 0,
    lifetimePoints: Number(d.lifetimePoints || d.loyaltyPoints) || 0,
    membershipTier: String(d.membershipTier || 'Bronze'),
    totalRentals: Number(d.totalRentals) || 0,
    lastRentalAt: toIso(d.lastRentalAt),
    searchIndexed: Array.isArray(d.searchTokens) && d.searchTokens.length > 0,
  };
  if (opts.revealNationalId && rawId) row.nationalId = normalizeIdentifier(rawId);
  if (opts.includeWallet) {
    const w = opts.wallet || null;
    row.wallet = {
      walletId: id,
      exists: Boolean(w),
      status: w?.status || 'ACTIVE',
      availableBalanceMinor: w?.availableBalanceMinor || 0,
      availableBalanceKes: minorToKes(w?.availableBalanceMinor || 0),
      totalDepositedKes: minorToKes(w?.totalDepositedMinor || 0),
      totalSpentKes: minorToKes(w?.totalSpentMinor || 0),
      updatedAt: toIso(w?.updatedAt),
    };
  }
  return row;
}

async function loadWallets(businessId: string, ids: string[]): Promise<Map<string, WalletAccount>> {
  const map = new Map<string, WalletAccount>();
  if (!adminDb || ids.length === 0) return map;
  const refs = ids.map((id) => adminDb!.collection('businesses').doc(businessId).collection('wallets').doc(id));
  const snaps = await adminDb.getAll(...refs);
  for (const s of snaps) if (s.exists) map.set(s.id, s.data() as WalletAccount);
  return map;
}

export interface ListDirectoryParams {
  businessId: string;
  pageSize?: number;
  cursor?: string | null;
  query?: string | null;
  includeArchived?: boolean;
  includeWallet?: boolean;
  ctx: AuthenticatedUserContext;
}

export async function listDirectoryCustomers(params: ListDirectoryParams): Promise<DirectoryPage> {
  if (!adminDb) throw new Error('Database not initialized');
  const { businessId, ctx } = params;
  const pageSize = clampPageSize(params.pageSize);
  const reveal = canAccessNationalId(ctx);
  const includeWallet = Boolean(params.includeWallet);
  const queryStr = (params.query || '').trim();

  if (queryStr) {
    return searchDirectoryCustomers({ ...params, pageSize, query: queryStr });
  }

  const col = adminDb.collection('customers');
  const collected: { id: string; data: FirebaseFirestore.DocumentData }[] = [];
  let cursor = isSafeDocId(params.cursor) ? params.cursor : null;
  let hasMore = true;

  // Fill the page while skipping archived records; bounded to 6 round-trips.
  for (let round = 0; round < 6 && collected.length < pageSize && hasMore; round++) {
    let q = col.where('businessId', '==', businessId).orderBy(FieldPath.documentId()).limit(pageSize + 1);
    if (cursor) q = q.startAfter(cursor);
    const snap = await q.get();
    hasMore = snap.docs.length > pageSize;
    const batch = snap.docs.slice(0, pageSize);
    if (batch.length === 0) hasMore = false;
    for (let i = 0; i < batch.length; i++) {
      const d = batch[i];
      cursor = d.id;
      const data = d.data();
      if (!params.includeArchived && data.status === 'ARCHIVED') continue;
      collected.push({ id: d.id, data });
      if (collected.length >= pageSize) {
        if (i < batch.length - 1) hasMore = true;
        break;
      }
    }
  }

  const wallets = includeWallet ? await loadWallets(businessId, collected.map((c) => c.id)) : new Map();
  return {
    customers: collected.map((c) =>
      toDirectoryCustomer(c.id, c.data, { revealNationalId: reveal, wallet: wallets.get(c.id), includeWallet })
    ),
    nextCursor: hasMore ? cursor : null,
    pageSize,
    query: '',
    queryKind: 'empty',
    isSearch: false,
    truncated: false,
  };
}

const SEARCH_RESULT_CAP = 50;

export async function searchDirectoryCustomers(params: ListDirectoryParams & { query: string }): Promise<DirectoryPage> {
  if (!adminDb) throw new Error('Database not initialized');
  const { businessId, ctx } = params;
  const pageSize = clampPageSize(params.pageSize);
  const reveal = canAccessNationalId(ctx);
  const includeWallet = Boolean(params.includeWallet);
  const parsed = parseCustomerQuery(params.query, { allowIdSearch: reveal });
  const col = adminDb.collection('customers');
  const found = new Map<string, FirebaseFirestore.DocumentData>();

  const add = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) => {
    for (const d of docs) {
      const data = d.data();
      if (data.businessId !== businessId) continue; // defense-in-depth tenant guard
      if (!params.includeArchived && data.status === 'ARCHIVED') continue;
      found.set(d.id, data);
    }
  };

  const tasks: Promise<void>[] = [];
  // 1. Indexed token lookups (migrated records).
  for (const token of parsed.tokens.slice(0, 6)) {
    tasks.push(
      col
        .where('businessId', '==', businessId)
        .where('searchTokens', 'array-contains', token)
        .limit(SEARCH_RESULT_CAP)
        .get()
        .then((s) => add(s.docs))
        .catch((err) => console.warn('[customerDirectory] token query failed', token.slice(0, 2), err?.code || ''))
    );
  }

  // 2. Legacy-safe exact fallbacks (records not yet migrated).
  if (parsed.kind === 'phone') {
    const forms = toKenyanPhoneForms(parsed.raw);
    const keys = Array.from(new Set([forms.local, forms.canonical, forms.international, forms.canonical.slice(3)]));
    tasks.push(
      col.where('businessId', '==', businessId).where('phone', 'in', keys).limit(20).get().then((s) => add(s.docs))
    );
    tasks.push(
      col
        .where('businessId', '==', businessId)
        .where('canonicalPhone', '==', forms.canonical)
        .limit(20)
        .get()
        .then((s) => add(s.docs))
    );
    tasks.push(
      adminDb
        .collection('businesses')
        .doc(businessId)
        .collection('phoneIndex')
        .doc(forms.canonical)
        .get()
        .then(async (idx) => {
          const ids = [idx.data()?.customerId, ...((idx.data()?.duplicateCustomerIds as string[]) || [])].filter(
            isSafeDocId
          );
          if (ids.length === 0) return;
          const snaps = await adminDb!.getAll(...ids.slice(0, 10).map((id) => col.doc(id)));
          add(snaps.filter((s) => s.exists) as unknown as FirebaseFirestore.QueryDocumentSnapshot[]);
        })
    );
  }
  if (parsed.kind === 'identifier' || parsed.kind === 'digits' || parsed.kind === 'name') {
    const raw = parsed.raw.trim();
    const variants = Array.from(new Set([raw, raw.toUpperCase(), raw.toLowerCase(), normalizeIdentifier(raw)])).filter(
      (v) => v.length >= 2
    );
    for (const field of ['registrationNumber', 'customerRegNumber']) {
      tasks.push(
        col
          .where('businessId', '==', businessId)
          .where(field, 'in', variants.slice(0, 10))
          .limit(10)
          .get()
          .then((s) => add(s.docs))
      );
    }
    if (reveal && parsed.kind !== 'name') {
      tasks.push(
        col
          .where('businessId', '==', businessId)
          .where('nationalId', 'in', variants.slice(0, 10))
          .limit(10)
          .get()
          .then((s) => add(s.docs))
      );
    }
  }
  if (parsed.kind === 'name') {
    const first = parsed.raw.trim();
    const title = first.replace(/\b\w/g, (c) => c.toUpperCase());
    const variants = Array.from(new Set([first, title, first.toLowerCase(), first.toUpperCase()]));
    for (const v of variants.slice(0, 4)) {
      tasks.push(
        col
          .where('businessId', '==', businessId)
          .where('name', '>=', v)
          .where('name', '<=', `${v}\uf8ff`)
          .limit(20)
          .get()
          .then((s) => add(s.docs))
          .catch(() => undefined)
      );
    }
  }

  await Promise.all(tasks.map((t) => t.catch(() => undefined)));

  let rows = Array.from(found.entries());
  if (parsed.kind === 'name' && parsed.nameWords.length > 1) {
    rows = rows.filter(([, d]) => nameMatchesAllWords(d.name, parsed.nameWords));
  }
  rows.sort((a, b) => String(a[1].name || '').localeCompare(String(b[1].name || ''), undefined, { sensitivity: 'base' }));
  const truncated = rows.length > SEARCH_RESULT_CAP;
  rows = rows.slice(0, SEARCH_RESULT_CAP);

  const wallets = includeWallet ? await loadWallets(businessId, rows.map(([id]) => id)) : new Map();
  return {
    customers: rows.map(([id, d]) =>
      toDirectoryCustomer(id, d, { revealNationalId: reveal, wallet: wallets.get(id), includeWallet })
    ),
    nextCursor: null,
    pageSize,
    query: parsed.raw,
    queryKind: parsed.kind,
    isSearch: true,
    truncated,
  };
}

/** Resolve a single canonical customer (tenant-checked). Returns null when not found or cross-tenant. */
export async function getDirectoryCustomer(
  businessId: string,
  customerId: string,
  ctx: AuthenticatedUserContext,
  includeWallet = false
): Promise<DirectoryCustomer | null> {
  if (!adminDb || !isSafeDocId(customerId)) return null;
  const snap = await adminDb.collection('customers').doc(customerId).get();
  if (!snap.exists || snap.data()?.businessId !== businessId) return null;
  const wallets = includeWallet ? await loadWallets(businessId, [customerId]) : new Map();
  return toDirectoryCustomer(customerId, snap.data()!, {
    revealNationalId: canAccessNationalId(ctx),
    wallet: wallets.get(customerId),
    includeWallet,
  });
}
