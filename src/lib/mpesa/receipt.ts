/**
 * Client-safe helpers for Safaricom M-Pesa receipt code normalization and validation.
 *
 * Real Safaricom M-Pesa receipt codes (MpesaReceiptNumber from STK callback or
 * Transaction Status Query) are 10 uppercase alphanumeric characters (e.g. "SJK81A2B3C").
 * Synthetic placeholders such as "MP-XXXXXX", "CONFIRMED", or booking codes must never
 * be treated as genuine M-Pesa transaction references.
 */

export const MPESA_RECEIPT_REGEX = /^[A-Z0-9]{10}$/;

const SYNTHETIC_PREFIXES = ['MP-', 'BK-', 'SW-', 'POS-', 'TEMP-'];
const SYNTHETIC_LITERALS = new Set([
  'CONFIRMED',
  'PENDING',
  'RECEIPTPENDING',
  'N/A',
  'NA',
  'NONE',
  'NULL',
  'UNDEFINED',
]);

/**
 * Normalizes a candidate M-Pesa receipt code to trimmed uppercase.
 * Returns null when the input is empty or obviously non-genuine.
 */
export function normalizeMpesaReceipt(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return null;
  if (SYNTHETIC_LITERALS.has(cleaned)) return null;
  if (SYNTHETIC_PREFIXES.some((prefix) => cleaned.startsWith(prefix))) return null;
  if (!MPESA_RECEIPT_REGEX.test(cleaned)) return null;
  return cleaned;
}

/**
 * Returns true if the supplied value is a genuine M-Pesa receipt code
 * and optionally does not match a fallback booking/order code.
 */
export function isRealMpesaReceipt(
  value: unknown,
  fallbackCode?: string | null
): boolean {
  const normalized = normalizeMpesaReceipt(value);
  if (!normalized) return false;
  if (fallbackCode) {
    const cleanFallback = fallbackCode.trim().toUpperCase().replace(/\s+/g, '');
    if (cleanFallback && normalized === cleanFallback) return false;
  }
  return true;
}

/**
 * Returns the normalized real M-Pesa receipt if genuine, or null if missing/synthetic.
 */
export function sanitizeMpesaReceipt(
  value: unknown,
  fallbackCode?: string | null
): string | null {
  if (!isRealMpesaReceipt(value, fallbackCode)) return null;
  return normalizeMpesaReceipt(value);
}

export interface PaymentContributionLike {
  method?: unknown;
  amount?: unknown;
  reference?: unknown;
  officialReceiptNumber?: unknown;
  mpesaReceiptNumber?: unknown;
  receiptPending?: unknown;
}

export interface MpesaReceiptRecordLike {
  bookingCode?: string | null;
  saleCode?: string | null;
  paymentStatus?: string | null;
  paymentMethod?: string | null;
  secondaryPaymentMethod?: string | null;
  mpesaPaymentStatus?: string | null;
  mpesaReceiptNumber?: unknown;
  paymentReference?: unknown;
  transactionCode?: unknown;
  latestReceiptNumber?: unknown;
  walletPaymentId?: unknown;
  mpesaCheckoutRequestId?: unknown;
  mpesaReceiptPending?: unknown;
  paymentContributions?: PaymentContributionLike[] | null;
  paymentConfirmedAt?: unknown;
  updatedAt?: unknown;
  createdAt?: unknown;
}

function isUsableNonMpesaRef(value: unknown, fallbackCode?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase().replace(/\s+/g, '');
  if (SYNTHETIC_LITERALS.has(upper)) return null;
  if (SYNTHETIC_PREFIXES.some((prefix) => upper.startsWith(prefix))) return null;
  if (fallbackCode && upper === fallbackCode.trim().toUpperCase().replace(/\s+/g, '')) return null;
  return trimmed;
}

function toTimestampMs(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'object') {
    const maybe = ts as { toMillis?: () => number; toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.toDate === 'function') return maybe.toDate().getTime();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
    if (typeof maybe._seconds === 'number') return maybe._seconds * 1000;
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function extractReceiptFromCallbackPayload(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.receiptNumber === 'string') {
    const direct = normalizeMpesaReceipt(obj.receiptNumber);
    if (direct && isRealMpesaReceipt(direct)) return direct;
  }

  const body = obj.Body as Record<string, unknown> | undefined;
  const stkCallback = (body?.stkCallback ?? obj.stkCallback ?? obj) as Record<string, unknown> | undefined;
  const callbackMeta = stkCallback?.CallbackMetadata as
    | { Item?: Array<{ Name?: unknown; Value?: unknown }> }
    | undefined;
  const items = callbackMeta?.Item;
  if (!Array.isArray(items)) return null;
  const hit = items.find((i) => i?.Name === 'MpesaReceiptNumber');
  const norm = normalizeMpesaReceipt(hit?.Value ? String(hit.Value) : null);
  return norm && isRealMpesaReceipt(norm) ? norm : null;
}

/**
 * Extracts a genuine Safaricom 10-char receipt (preferring any valid code across
 * `mpesaReceiptNumber`, `paymentReference`, `transactionCode`, and `paymentContributions`
 * instead of short-circuiting on a stale synthetic `MP-...` string) alongside any valid non-M-Pesa ref.
 */
export function extractPaymentReceipt(
  record: MpesaReceiptRecordLike | null | undefined
): { genuineMpesaReceipt: string | null; nonMpesaRef: string | null } {
  if (!record) return { genuineMpesaReceipt: null, nonMpesaRef: null };
  const fallbackCode = record.bookingCode || record.saleCode || null;
  const contribs = Array.isArray(record.paymentContributions) ? record.paymentContributions : [];
  const candidates: unknown[] = [
    record.mpesaReceiptNumber,
    record.paymentReference,
    record.transactionCode,
    record.latestReceiptNumber,
    ...contribs.filter((c) => c?.method === 'mpesa').map((c) => c?.reference),
    ...contribs.filter((c) => c?.method !== 'mpesa').map((c) => c?.reference),
  ];

  let genuineMpesaReceipt: string | null = null;
  let nonMpesaRef: string | null = null;
  for (const candidate of candidates) {
    const validMpesa = sanitizeMpesaReceipt(candidate, fallbackCode);
    if (validMpesa) {
      if (!genuineMpesaReceipt) genuineMpesaReceipt = validMpesa;
      continue;
    }
    if (!nonMpesaRef) {
      const ref = isUsableNonMpesaRef(candidate, fallbackCode);
      if (ref) nonMpesaRef = ref;
    }
  }
  return { genuineMpesaReceipt, nonMpesaRef };
}

export function isWalletReceiptRecord(record: MpesaReceiptRecordLike | null | undefined): boolean {
  if (!record) return false;
  if (record.paymentMethod === 'wallet' || record.secondaryPaymentMethod === 'wallet') return true;
  if (typeof record.walletPaymentId === 'string' && record.walletPaymentId.trim().length > 0) return true;
  const refs = [record.latestReceiptNumber, record.paymentReference, record.transactionCode];
  return refs.some((v) => typeof v === 'string' && v.trim().toUpperCase().startsWith('WLT-'));
}

export function extractWalletReceipt(
  record: MpesaReceiptRecordLike | null | undefined
): string | null {
  if (!record) return null;
  const fallbackCode = record.bookingCode || record.saleCode || null;
  const candidates = [
    record.latestReceiptNumber,
    record.paymentReference,
    record.transactionCode,
    record.walletPaymentId,
  ];
  for (const c of candidates) {
    const ref = isUsableNonMpesaRef(c, fallbackCode);
    if (ref && ref.toUpperCase().startsWith('WLT-')) return ref.toUpperCase();
  }
  for (const c of candidates) {
    const ref = isUsableNonMpesaRef(c, fallbackCode);
    if (ref && !isRealMpesaReceipt(ref, fallbackCode)) return ref.toUpperCase();
  }
  return null;
}

/**
 * Returns true if the booking/sale actually involved an M-Pesa payment.
 * Crucially, `mixed` bookings settled via Cash + Loyalty Points (no checkout ID,
 * no M-Pesa contribution, no pending M-Pesa flag) return false so they don't show "Receipt pending",
 * and bookings settled via Digital Wallet or single-method Cash never fall back to M-Pesa pending
 * even if an earlier M-Pesa prompt was abandoned.
 */
export function hasMpesaEvidence(record: MpesaReceiptRecordLike | null | undefined): boolean {
  if (!record) return false;
  if (isWalletReceiptRecord(record) && record.paymentMethod !== 'mpesa' && record.secondaryPaymentMethod !== 'mpesa') {
    return false;
  }
  if (record.paymentMethod === 'cash') {
    return false;
  }
  if (
    record.paymentMethod === 'mpesa' ||
    record.secondaryPaymentMethod === 'mpesa' ||
    record.mpesaPaymentStatus === 'completed'
  ) {
    return true;
  }
  if (Boolean(record.mpesaCheckoutRequestId) || record.mpesaReceiptPending === true) return true;
  if (Array.isArray(record.paymentContributions)) {
    if (record.paymentContributions.some((c) => c?.method === 'mpesa')) return true;
  }
  const { genuineMpesaReceipt } = extractPaymentReceipt(record);
  if (genuineMpesaReceipt && record.paymentMethod === 'mixed') return true;
  return false;
}

const ACTIVE_CALLBACK_WINDOW_MS = 30 * 60 * 1000;

export type MpesaReceiptUiState =
  | { kind: 'genuine'; receipt: string }
  | { kind: 'wallet'; receipt: string }
  | { kind: 'pending_callback' }
  | { kind: 'missing_historical' }
  | { kind: 'non_mpesa_ref'; ref: string }
  | { kind: 'none' };

/**
 * Unified UI display classifier for paid bookings/sales:
 * - `'genuine'`: verified 10-char Safaricom receipt exists.
 * - `'wallet'`: Digital Wallet settlement receipt (`WLT-...` or wallet fallback reference).
 * - `'pending_callback'`: PAID via STK Push recently (<30m) and awaiting callback receipt.
 * - `'missing_historical'`: PAID via M-Pesa in the past without a stored 10-char Safaricom code.
 * - `'non_mpesa_ref'`: Cash / Card / Loyalty Points reference.
 * - `'none'`: settled cash/points with no display badge needed.
 */
export function getMpesaReceiptUiState(
  record: MpesaReceiptRecordLike | null | undefined,
  nowMs: number = Date.now()
): MpesaReceiptUiState {
  if (!record) return { kind: 'none' };
  const { genuineMpesaReceipt, nonMpesaRef } = extractPaymentReceipt(record);

  if (isWalletReceiptRecord(record)) {
    const walletReceipt = extractWalletReceipt(record);
    if (walletReceipt) {
      return { kind: 'wallet', receipt: walletReceipt };
    }
    if (nonMpesaRef) {
      return { kind: 'wallet', receipt: nonMpesaRef };
    }
    if (record.paymentStatus === 'PAID') {
      return { kind: 'wallet', receipt: 'WALLET-SETTLED' };
    }
  }

  if (genuineMpesaReceipt) {
    return { kind: 'genuine', receipt: genuineMpesaReceipt };
  }

  const isPaid = record.paymentStatus === 'PAID';
  if (isPaid && hasMpesaEvidence(record)) {
    const hasStkTrack =
      record.mpesaReceiptPending === true || Boolean(record.mpesaCheckoutRequestId);
    if (hasStkTrack) {
      const tsMs =
        toTimestampMs(record.paymentConfirmedAt) ??
        toTimestampMs(record.updatedAt) ??
        toTimestampMs(record.createdAt);
      if (tsMs === null || nowMs - tsMs <= ACTIVE_CALLBACK_WINDOW_MS) {
        return { kind: 'pending_callback' };
      }
    }
    return { kind: 'missing_historical' };
  }

  if (nonMpesaRef) {
    return { kind: 'non_mpesa_ref', ref: nonMpesaRef };
  }
  return { kind: 'none' };
}

export interface BookingReceiptDisplayItem {
  key: string;
  kind: 'mpesa' | 'wallet' | 'cash' | 'official' | 'pending_mpesa';
  methodLabel: string;
  code: string | null;
  secondaryOfficialCode?: string | null;
  amount?: number | null;
}

function methodPrettyLabel(method: string): string {
  switch (method.toLowerCase()) {
    case 'wallet':
      return 'Digital Wallet';
    case 'mpesa':
      return 'M-Pesa';
    case 'cash':
      return 'Cash';
    case 'loyalty_points':
      return 'Loyalty Points';
    case 'mixed':
      return 'Split Settlement';
    default:
      return method ? method.toUpperCase() : 'Payment';
  }
}

/**
 * Extracts ALL distinct payment receipts for a booking or sale so split payments
 * (e.g. Digital Wallet + M-Pesa, Cash + M-Pesa, or multi-part payments) never hide earlier receipts.
 */
export function extractAllBookingReceiptRefs(
  record: MpesaReceiptRecordLike | null | undefined
): {
  items: BookingReceiptDisplayItem[];
  hasMultiple: boolean;
  hasPendingMpesa: boolean;
} {
  if (!record) return { items: [], hasMultiple: false, hasPendingMpesa: false };

  const fallbackCode = record.bookingCode || record.saleCode || null;
  const items: BookingReceiptDisplayItem[] = [];
  const seenCodes = new Set<string>();

  const pushUnique = (item: BookingReceiptDisplayItem) => {
    if (item.code) {
      const norm = item.code.trim().toUpperCase();
      if (seenCodes.has(norm)) return;
      seenCodes.add(norm);
    }
    items.push(item);
  };

  const contribs = Array.isArray(record.paymentContributions) ? record.paymentContributions : [];
  for (let idx = 0; idx < contribs.length; idx++) {
    const c = contribs[idx];
    if (!c) continue;
    const rawMethod = typeof c.method === 'string' ? c.method.trim().toLowerCase() : 'payment';
    const amt = typeof c.amount === 'number' && Number.isFinite(c.amount) ? c.amount : null;
    const label = methodPrettyLabel(rawMethod);
    const officialCandidate =
      isUsableNonMpesaRef(c.officialReceiptNumber, fallbackCode) ||
      (() => {
        const ref = isUsableNonMpesaRef(c.reference, fallbackCode);
        if (!ref) return null;
        const u = ref.toUpperCase();
        if (u === 'CASH') return null;
        return !isRealMpesaReceipt(ref, fallbackCode) ? ref : null;
      })();

    if (rawMethod === 'mpesa') {
      const mpesaCode =
        sanitizeMpesaReceipt(c.mpesaReceiptNumber, fallbackCode) ||
        sanitizeMpesaReceipt(c.reference, fallbackCode);
      if (mpesaCode) {
        pushUnique({
          key: `contrib_mpesa_${idx}_${mpesaCode}`,
          kind: 'mpesa',
          methodLabel: label,
          code: mpesaCode,
          secondaryOfficialCode: officialCandidate,
          amount: amt,
        });
      } else if (officialCandidate) {
        pushUnique({
          key: `contrib_mpesa_rcp_${idx}_${officialCandidate}`,
          kind: 'official',
          methodLabel: `${label} Receipt`,
          code: officialCandidate,
          amount: amt,
        });
      }
      if (!mpesaCode) {
        items.push({
          key: `contrib_mpesa_pending_${idx}`,
          kind: 'pending_mpesa',
          methodLabel: label,
          code: null,
          amount: amt,
        });
      }
      continue;
    }

    const walletCandidate =
      rawMethod === 'wallet' && officialCandidate && !officialCandidate.toUpperCase().startsWith('WPAY_')
        ? officialCandidate
        : rawMethod === 'wallet' && typeof record.latestReceiptNumber === 'string' && contribs.length === 1
        ? isUsableNonMpesaRef(record.latestReceiptNumber, fallbackCode)
        : officialCandidate;

    if (walletCandidate) {
      pushUnique({
        key: `contrib_${rawMethod}_${idx}_${walletCandidate}`,
        kind: rawMethod === 'wallet' ? 'wallet' : rawMethod === 'cash' ? 'cash' : 'official',
        methodLabel: label,
        code: walletCandidate,
        amount: amt,
      });
    }
  }

  // Top-level genuine Safaricom code (if not already present via contributions)
  const topMpesa = sanitizeMpesaReceipt(record.mpesaReceiptNumber, fallbackCode);
  if (topMpesa) {
    pushUnique({
      key: `top_mpesa_${topMpesa}`,
      kind: 'mpesa',
      methodLabel: 'M-Pesa',
      code: topMpesa,
    });
  }

  // Top-level official sequential receipt (`RCP-...` / `WLT-...`) if distinct from existing items
  const topOfficialCandidates = [
    record.latestReceiptNumber,
    record.paymentReference,
    record.transactionCode,
  ];
  for (let i = 0; i < topOfficialCandidates.length; i++) {
    const val = topOfficialCandidates[i];
    const mpesaMatch = sanitizeMpesaReceipt(val, fallbackCode);
    if (mpesaMatch) {
      pushUnique({
        key: `top_mpesa_ref_${i}_${mpesaMatch}`,
        kind: 'mpesa',
        methodLabel: 'M-Pesa',
        code: mpesaMatch,
      });
      continue;
    }
    const nonMpesa = isUsableNonMpesaRef(val, fallbackCode);
    if (nonMpesa && nonMpesa.toUpperCase() !== 'CASH') {
      const upper = nonMpesa.toUpperCase();
      const kind: BookingReceiptDisplayItem['kind'] = upper.startsWith('WLT-')
        ? 'wallet'
        : record.paymentMethod === 'cash'
        ? 'cash'
        : 'official';
      const methodLabel =
        kind === 'wallet'
          ? 'Digital Wallet'
          : kind === 'cash'
          ? 'Cash'
          : record.paymentMethod === 'mixed'
          ? 'Official Receipt'
          : 'Receipt';
      pushUnique({
        key: `top_official_${i}_${nonMpesa}`,
        kind,
        methodLabel,
        code: nonMpesa,
      });
    }
  }

  const hasPendingMpesa =
    items.some((i) => i.kind === 'pending_mpesa') ||
    (record.paymentStatus === 'PAID' &&
      hasMpesaEvidence(record) &&
      !items.some((i) => i.kind === 'mpesa') &&
      (record.mpesaReceiptPending === true || Boolean(record.mpesaCheckoutRequestId)));

  // If pending M-Pesa at top level wasn't captured via a contribution leg, surface one pending item
  if (hasPendingMpesa && !items.some((i) => i.kind === 'pending_mpesa')) {
    items.push({
      key: 'top_mpesa_pending',
      kind: 'pending_mpesa',
      methodLabel: 'M-Pesa',
      code: null,
    });
  }

  // Collapse duplicate official code if it is already attached as secondaryOfficialCode of an M-Pesa item
  const attachedSecondaries = new Set(
    items
      .map((i) => (i.secondaryOfficialCode ? i.secondaryOfficialCode.trim().toUpperCase() : null))
      .filter((v): v is string => Boolean(v))
  );
  const finalItems = items.filter((i) => {
    if (i.kind === 'official' && i.code && attachedSecondaries.has(i.code.trim().toUpperCase())) {
      return false;
    }
    return true;
  });

  const nonPendingCount = finalItems.filter((i) => i.kind !== 'pending_mpesa').length;
  return {
    items: finalItems,
    hasMultiple: nonPendingCount > 1 || (nonPendingCount >= 1 && hasPendingMpesa),
    hasPendingMpesa,
  };
}
