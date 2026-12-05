/**
 * Pure server-side payment purpose classification & callback-binding guards.
 *
 * Financial Invariant:
 *   ONLY verified transactions explicitly created as WALLET_DEPOSIT may ever
 *   increase a customer's wallet balance. Ordinary booking payments, rental
 *   payments, group ride payments, and POS payments must NEVER credit wallets.
 */

export const MPESA_PAYMENT_PURPOSES = [
  'BOOKING_PAYMENT',
  'RENTAL_PAYMENT',
  'WALLET_DEPOSIT',
  'GROUP_RIDE_PAYMENT',
  'POS_PAYMENT',
] as const;

export type MpesaPaymentPurpose = (typeof MPESA_PAYMENT_PURPOSES)[number];

/**
 * Classifies an ordinary booking/rental STK Push based on server-side booking status.
 */
export function classifyBookingMpesaPurpose(
  bookingStatus: unknown
): 'BOOKING_PAYMENT' | 'RENTAL_PAYMENT' {
  const s = String(bookingStatus || '').trim().toUpperCase();
  if (s === 'ACTIVE' || s === 'PAYMENT_PENDING' || s === 'COMPLETED') {
    return 'RENTAL_PAYMENT';
  }
  return 'BOOKING_PAYMENT';
}

/**
 * Rejects any attempt by a frontend payload to smuggle a wallet target or override
 * server-determined paymentPurpose on ordinary checkout endpoints.
 */
export function assertClientDidNotInjectWalletTarget(
  body: Record<string, unknown> | null | undefined
): string | null {
  if (!body || typeof body !== 'object') return null;
  if (body.paymentPurpose !== undefined) {
    return 'paymentPurpose is determined strictly by the server and must not be provided by the client.';
  }
  if (body.targetType !== undefined) {
    return 'targetType is determined strictly by the server and must not be provided by the client.';
  }
  if (body.walletDepositId !== undefined || body.walletId !== undefined) {
    return 'Wallet deposit fields are not permitted on rental/booking payment endpoints.';
  }
  return null;
}

/**
 * Rejects any attempt by a frontend payload to bind a wallet deposit request to
 * an unrelated booking, POS sale, or group obligation.
 */
export function assertClientDidNotInjectCheckoutTarget(
  body: Record<string, unknown> | null | undefined
): string | null {
  if (!body || typeof body !== 'object') return null;
  if (
    body.bookingId !== undefined ||
    body.posSaleId !== undefined ||
    body.groupCheckoutId !== undefined ||
    body.obligationId !== undefined
  ) {
    return 'Checkout target references are not permitted on wallet deposit requests.';
  }
  if (body.paymentPurpose !== undefined && body.paymentPurpose !== 'WALLET_DEPOSIT') {
    return 'Invalid paymentPurpose on wallet deposit endpoint.';
  }
  return null;
}

export type ResolvedMpesaPurpose =
  | { ok: true; purpose: MpesaPaymentPurpose }
  | {
      ok: false;
      code:
        | 'MISSING_PURPOSE'
        | 'AMBIGUOUS_PURPOSE'
        | 'INVALID_WALLET_TARGET'
        | 'INVALID_NON_WALLET_TARGET';
      reason: string;
    };

function nonEmpty(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

/**
 * Resolves the trusted transaction purpose from a stored `mpesaTransactions` document.
 *
 * Strictly enforces:
 * - Never infers `WALLET_DEPOSIT` from phone, amount, or customer ownership.
 * - Rejects any cross-linked record carrying BOTH wallet targets and booking/POS/group targets.
 * - Requires complete wallet ownership metadata for `WALLET_DEPOSIT`.
 */
export function resolveMpesaTransactionPurpose(
  tx: Record<string, unknown> | null | undefined
): ResolvedMpesaPurpose {
  if (!tx || typeof tx !== 'object') {
    return {
      ok: false,
      code: 'MISSING_PURPOSE',
      reason: 'Transaction document is empty.',
    };
  }

  const explicitPurpose = nonEmpty(tx.paymentPurpose);
  const targetType = nonEmpty(tx.targetType);
  const walletDepositId = nonEmpty(tx.walletDepositId);
  const walletId = nonEmpty(tx.walletId);
  const customerId = nonEmpty(tx.customerId);
  const businessId = nonEmpty(tx.businessId);
  const bookingId = nonEmpty(tx.bookingId);
  const posSaleId = nonEmpty(tx.posSaleId);
  const groupCheckoutId = nonEmpty(tx.groupCheckoutId);
  const obligationId = nonEmpty(tx.obligationId);

  const hasAnyWalletField = Boolean(walletDepositId || walletId);
  const hasAnyNonWalletTarget = Boolean(
    bookingId || posSaleId || groupCheckoutId || obligationId
  );
  const claimsWallet =
    explicitPurpose === 'WALLET_DEPOSIT' || targetType === 'wallet_deposit';

  if (claimsWallet) {
    if (explicitPurpose && explicitPurpose !== 'WALLET_DEPOSIT') {
      return {
        ok: false,
        code: 'AMBIGUOUS_PURPOSE',
        reason: `Conflicting paymentPurpose (${explicitPurpose}) on wallet_deposit transaction.`,
      };
    }
    if (hasAnyNonWalletTarget) {
      return {
        ok: false,
        code: 'AMBIGUOUS_PURPOSE',
        reason: 'Wallet deposit transaction illegally references a booking, POS sale, or group obligation.',
      };
    }
    if (!walletDepositId || !walletId || !customerId || !businessId) {
      return {
        ok: false,
        code: 'INVALID_WALLET_TARGET',
        reason: 'WALLET_DEPOSIT transaction is missing required deposit, wallet, customer, or business identifiers.',
      };
    }
    return { ok: true, purpose: 'WALLET_DEPOSIT' };
  }

  // Non-wallet path: NEVER allow wallet markers on booking/rental/group/POS records
  if (hasAnyWalletField) {
    return {
      ok: false,
      code: 'AMBIGUOUS_PURPOSE',
      reason: 'Non-wallet transaction illegally contains walletDepositId or walletId.',
    };
  }

  if (explicitPurpose) {
    if (explicitPurpose === 'GROUP_RIDE_PAYMENT') {
      if (!groupCheckoutId || !obligationId) {
        return {
          ok: false,
          code: 'INVALID_NON_WALLET_TARGET',
          reason: 'GROUP_RIDE_PAYMENT missing groupCheckoutId or obligationId.',
        };
      }
      return { ok: true, purpose: 'GROUP_RIDE_PAYMENT' };
    }
    if (explicitPurpose === 'POS_PAYMENT') {
      if (!posSaleId) {
        return {
          ok: false,
          code: 'INVALID_NON_WALLET_TARGET',
          reason: 'POS_PAYMENT missing posSaleId.',
        };
      }
      return { ok: true, purpose: 'POS_PAYMENT' };
    }
    if (explicitPurpose === 'BOOKING_PAYMENT' || explicitPurpose === 'RENTAL_PAYMENT') {
      if (!bookingId) {
        return {
          ok: false,
          code: 'INVALID_NON_WALLET_TARGET',
          reason: `${explicitPurpose} missing bookingId.`,
        };
      }
      return { ok: true, purpose: explicitPurpose };
    }
    return {
      ok: false,
      code: 'AMBIGUOUS_PURPOSE',
      reason: `Unsupported paymentPurpose: ${explicitPurpose}`,
    };
  }

  // Legacy pre-classification fallback for existing non-wallet transactions only.
  // NEVER infers WALLET_DEPOSIT.
  if (groupCheckoutId && obligationId) return { ok: true, purpose: 'GROUP_RIDE_PAYMENT' };
  if (posSaleId) return { ok: true, purpose: 'POS_PAYMENT' };
  if (bookingId) return { ok: true, purpose: 'RENTAL_PAYMENT' };

  return {
    ok: false,
    code: 'MISSING_PURPOSE',
    reason: 'Transaction has no valid target (booking, rental, group obligation, POS sale, or wallet deposit).',
  };
}

export interface WalletDepositBindingInput {
  checkoutRequestId: string;
  incomingMerchantRequestId?: string | null;
  tx: Record<string, unknown>;
  deposit: {
    depositId: string;
    businessId: string;
    walletId: string;
    customerId: string;
    checkoutRequestId: string | null;
    merchantRequestId: string | null;
    merchantConfigurationVersion: string;
    merchantConfigSnapshot: {
      shortCode: string;
      partyB: string;
    };
    amountMinor: number;
  };
  paidAmountMinor?: number | null;
  via?: 'callback' | 'query';
  resultCode?: number;
}

export type WalletDepositBindingResult =
  | { ok: true }
  | {
      ok: false;
      category:
        | 'CROSS_PURPOSE_ROUTING_BLOCKED'
        | 'CALLBACK_BINDING_MISMATCH'
        | 'AMOUNT_MISMATCH'
        | 'MERCHANT_MISMATCH';
      reason: string;
    };

/**
 * Validates that an incoming M-Pesa callback/query maps strictly 1:1 to the
 * original WALLET_DEPOSIT transaction and merchant configuration.
 */
export function validateWalletDepositBinding(
  params: WalletDepositBindingInput
): WalletDepositBindingResult {
  const resolved = resolveMpesaTransactionPurpose(params.tx);
  if (!resolved.ok || resolved.purpose !== 'WALLET_DEPOSIT') {
    return {
      ok: false,
      category: 'CROSS_PURPOSE_ROUTING_BLOCKED',
      reason: resolved.ok
        ? `Expected WALLET_DEPOSIT purpose, got ${resolved.purpose}.`
        : resolved.reason,
    };
  }

  const { tx, deposit } = params;
  if (nonEmpty(tx.businessId) !== nonEmpty(deposit.businessId)) {
    return {
      ok: false,
      category: 'CALLBACK_BINDING_MISMATCH',
      reason: `Organization mismatch: tx.businessId=${String(tx.businessId)} vs deposit.businessId=${deposit.businessId}.`,
    };
  }

  if (
    deposit.checkoutRequestId &&
    nonEmpty(deposit.checkoutRequestId) !== nonEmpty(params.checkoutRequestId)
  ) {
    return {
      ok: false,
      category: 'CALLBACK_BINDING_MISMATCH',
      reason: `CheckoutRequestID mismatch: expected ${deposit.checkoutRequestId}, got ${params.checkoutRequestId}.`,
    };
  }

  if (nonEmpty(tx.walletDepositId) !== nonEmpty(deposit.depositId)) {
    return {
      ok: false,
      category: 'CALLBACK_BINDING_MISMATCH',
      reason: `Deposit ID mismatch: tx references ${String(tx.walletDepositId)}, expected ${deposit.depositId}.`,
    };
  }

  if (
    nonEmpty(tx.walletId) !== nonEmpty(deposit.walletId) ||
    nonEmpty(tx.customerId) !== nonEmpty(deposit.customerId)
  ) {
    return {
      ok: false,
      category: 'CALLBACK_BINDING_MISMATCH',
      reason: 'Customer/wallet ownership mismatch between M-Pesa transaction and wallet deposit.',
    };
  }

  const expectedMerchantReq =
    nonEmpty(deposit.merchantRequestId) || nonEmpty(tx.merchantRequestId);
  const incomingMerchantReq = nonEmpty(params.incomingMerchantRequestId);
  if (expectedMerchantReq && incomingMerchantReq && expectedMerchantReq !== incomingMerchantReq) {
    return {
      ok: false,
      category: 'CALLBACK_BINDING_MISMATCH',
      reason: `MerchantRequestID mismatch: expected ${expectedMerchantReq}, got ${incomingMerchantReq}.`,
    };
  }

  if (params.via === 'callback' && expectedMerchantReq && !incomingMerchantReq) {
    return {
      ok: false,
      category: 'CALLBACK_BINDING_MISMATCH',
      reason: 'MerchantRequestID missing on verified M-Pesa callback.',
    };
  }

  if (
    nonEmpty(tx.shortCode) &&
    nonEmpty(deposit.merchantConfigSnapshot?.shortCode) &&
    nonEmpty(tx.shortCode) !== nonEmpty(deposit.merchantConfigSnapshot.shortCode)
  ) {
    return {
      ok: false,
      category: 'MERCHANT_MISMATCH',
      reason: `Merchant shortCode mismatch: tx=${String(tx.shortCode)} vs snapshot=${deposit.merchantConfigSnapshot.shortCode}.`,
    };
  }

  if (
    nonEmpty(tx.partyB) &&
    nonEmpty(deposit.merchantConfigSnapshot?.partyB) &&
    nonEmpty(tx.partyB) !== nonEmpty(deposit.merchantConfigSnapshot.partyB)
  ) {
    return {
      ok: false,
      category: 'MERCHANT_MISMATCH',
      reason: `Merchant Till/PartyB mismatch: tx=${String(tx.partyB)} vs snapshot=${deposit.merchantConfigSnapshot.partyB}.`,
    };
  }

  if (
    nonEmpty(tx.merchantConfigurationVersion) &&
    nonEmpty(deposit.merchantConfigurationVersion) &&
    nonEmpty(tx.merchantConfigurationVersion) !== nonEmpty(deposit.merchantConfigurationVersion)
  ) {
    return {
      ok: false,
      category: 'MERCHANT_MISMATCH',
      reason: 'Merchant configuration version mismatch between M-Pesa transaction and deposit.',
    };
  }

  if (params.paidAmountMinor !== undefined && params.paidAmountMinor !== null) {
    if (params.paidAmountMinor !== deposit.amountMinor) {
      return {
        ok: false,
        category: 'AMOUNT_MISMATCH',
        reason: `Amount mismatch: expected ${deposit.amountMinor} minor, received ${params.paidAmountMinor} minor.`,
      };
    }
  } else if (params.via === 'callback' && params.resultCode === 0) {
    return {
      ok: false,
      category: 'AMOUNT_MISMATCH',
      reason: 'Paid amount missing on successful M-Pesa callback.',
    };
  }

  return { ok: true };
}
