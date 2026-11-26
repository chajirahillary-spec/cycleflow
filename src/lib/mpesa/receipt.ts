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
  reference?: unknown;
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

/**
 * Returns true if the booking/sale actually involved an M-Pesa payment.
 * Crucially, `mixed` bookings settled via Cash + Loyalty Points (no checkout ID,
 * no M-Pesa contribution, no pending M-Pesa flag) return false so they don't show "Receipt pending".
 */
export function hasMpesaEvidence(record: MpesaReceiptRecordLike | null | undefined): boolean {
  if (!record) return false;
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
  | { kind: 'pending_callback' }
  | { kind: 'missing_historical' }
  | { kind: 'non_mpesa_ref'; ref: string }
  | { kind: 'none' };

/**
 * Unified UI display classifier for paid bookings/sales:
 * - `'genuine'`: verified 10-char Safaricom receipt exists.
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
