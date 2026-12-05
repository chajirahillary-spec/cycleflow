import { createHash } from 'node:crypto';
import type {
  JournalLine,
  WalletCurrency,
  WalletLedgerEntry,
  WalletOrgSettings,
  WalletPlatformConfig,
} from './types';

export const SUPPORTED_WALLET_CURRENCY: WalletCurrency = 'KES';
export const MINOR_UNITS_PER_KES = 100;

export class MoneyValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyValidationError';
  }
}

/**
 * Strictly parses a KES amount (string or number) to integer minor units (cents).
 * Rejects floating-point imprecision, more than 2 decimal places, non-finite values, and <= 0.
 */
export function parseKesToMinor(raw: unknown): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) {
      throw new MoneyValidationError('Amount must be a positive finite number.');
    }
    const str = raw.toString();
    if (/[eE]/.test(str)) {
      throw new MoneyValidationError('Scientific notation is not permitted for monetary amounts.');
    }
    return parseDecimalStringToMinor(str);
  }
  if (typeof raw === 'string') {
    const clean = raw.trim().replace(/,/g, '');
    if (!clean) throw new MoneyValidationError('Amount is required.');
    return parseDecimalStringToMinor(clean);
  }
  throw new MoneyValidationError('Invalid monetary amount type.');
}

function parseDecimalStringToMinor(str: string): number {
  const match = str.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) {
    throw new MoneyValidationError('Amount must be a positive decimal number with at most 2 decimal places.');
  }
  const wholePart = Number(match[1]);
  const fracRaw = match[2] ?? '';
  if (fracRaw.length > 2) {
    throw new MoneyValidationError('KES amounts support at most 2 decimal places (cents).');
  }
  const fracPadded = fracRaw.padEnd(2, '0');
  const minor = wholePart * MINOR_UNITS_PER_KES + Number(fracPadded);
  if (!Number.isSafeInteger(minor) || minor <= 0) {
    throw new MoneyValidationError('Amount must be greater than KES 0.00.');
  }
  return minor;
}

/**
 * M-Pesa Daraja STK Push only accepts whole KES integers (>= 1).
 * Rejects fractional KES amounts explicitly instead of silently rounding.
 */
export function parseWholeKesDepositToMinor(raw: unknown): number {
  const minor = parseKesToMinor(raw);
  if (minor % MINOR_UNITS_PER_KES !== 0) {
    throw new MoneyValidationError('M-Pesa wallet deposits must be whole KES amounts (no cents).');
  }
  return minor;
}

export function minorToWholeKes(minor: number): number {
  if (!Number.isSafeInteger(minor) || minor < 0 || minor % MINOR_UNITS_PER_KES !== 0) {
    throw new MoneyValidationError('Minor amount must be a non-negative whole KES multiple.');
  }
  return minor / MINOR_UNITS_PER_KES;
}

export function minorToKes(minor: number): number {
  if (!Number.isSafeInteger(minor)) {
    throw new MoneyValidationError('Minor amount must be a safe integer.');
  }
  return Number((minor / MINOR_UNITS_PER_KES).toFixed(2));
}

export function formatKesFromMinor(minor: number): string {
  const kes = minorToKes(minor);
  const hasCents = minor % MINOR_UNITS_PER_KES !== 0;
  return `KES ${kes.toLocaleString('en-KE', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function assertCurrencySupported(currency: unknown): WalletCurrency {
  const norm = String(currency || '').trim().toUpperCase();
  if (norm !== SUPPORTED_WALLET_CURRENCY) {
    throw new MoneyValidationError(`Unsupported currency '${norm || 'empty'}'. Only KES is supported.`);
  }
  return SUPPORTED_WALLET_CURRENCY;
}

export function validateDepositLimits(params: {
  amountMinor: number;
  currency: unknown;
  orgSettings: WalletOrgSettings;
  platformConfig: WalletPlatformConfig;
  dailyUsedMinor?: number;
  monthlyUsedMinor?: number;
}): { ok: true } | { ok: false; error: string } {
  try {
    assertCurrencySupported(params.currency);
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : 'Unsupported currency' };
  }

  const { amountMinor, orgSettings, platformConfig } = params;
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return { ok: false, error: 'Deposit amount must be positive.' };
  }
  if (amountMinor % MINOR_UNITS_PER_KES !== 0) {
    return { ok: false, error: 'M-Pesa deposits must be whole KES amounts.' };
  }

  const minAllowed = Math.max(
    platformConfig.defaultMinDepositMinor,
    orgSettings.minimumDepositMinor
  );
  const maxAllowed = Math.min(
    platformConfig.hardMaxDepositMinor,
    orgSettings.maximumDepositMinor
  );

  if (amountMinor < minAllowed) {
    return {
      ok: false,
      error: `Minimum deposit is ${formatKesFromMinor(minAllowed)}.`,
    };
  }
  if (amountMinor > maxAllowed) {
    return {
      ok: false,
      error: `Maximum single deposit is ${formatKesFromMinor(maxAllowed)}.`,
    };
  }

  const dailyUsed = Math.max(0, Number(params.dailyUsedMinor) || 0);
  const effectiveDailyLimit = Math.min(
    platformConfig.hardMaxDailyLimitMinor,
    orgSettings.dailyDepositLimitMinor
  );
  if (dailyUsed + amountMinor > effectiveDailyLimit) {
    return {
      ok: false,
      error: `Daily deposit limit of ${formatKesFromMinor(effectiveDailyLimit)} exceeded.`,
    };
  }

  const monthlyUsed = Math.max(0, Number(params.monthlyUsedMinor) || 0);
  const effectiveMonthlyLimit = Math.min(
    platformConfig.hardMaxMonthlyLimitMinor,
    orgSettings.monthlyDepositLimitMinor
  );
  if (monthlyUsed + amountMinor > effectiveMonthlyLimit) {
    return {
      ok: false,
      error: `Monthly deposit limit of ${formatKesFromMinor(effectiveMonthlyLimit)} exceeded.`,
    };
  }

  return { ok: true };
}

/**
 * Verifies double-entry balance invariant: sum(DEBIT) === sum(CREDIT) in integer minor units.
 */
export function assertBalancedJournalLines(lines: JournalLine[]): {
  totalDebitMinor: number;
  totalCreditMinor: number;
} {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new MoneyValidationError('A financial journal must have at least 2 lines.');
  }
  let totalDebitMinor = 0;
  let totalCreditMinor = 0;
  for (const line of lines) {
    if (!Number.isSafeInteger(line.amountMinor) || line.amountMinor <= 0) {
      throw new MoneyValidationError(`Journal line ${line.accountCode} must have a positive integer minor amount.`);
    }
    if (line.direction === 'DEBIT') {
      totalDebitMinor += line.amountMinor;
    } else if (line.direction === 'CREDIT') {
      totalCreditMinor += line.amountMinor;
    } else {
      throw new MoneyValidationError(`Invalid journal direction '${String(line.direction)}'.`);
    }
  }
  if (totalDebitMinor !== totalCreditMinor) {
    throw new MoneyValidationError(
      `Unbalanced financial journal: debits (${totalDebitMinor}) !== credits (${totalCreditMinor}).`
    );
  }
  return { totalDebitMinor, totalCreditMinor };
}

/**
 * Pure ledger derivation used both in production reconciliation and unit tests.
 */
export function computeWalletBalanceFromLedger(
  entries: Array<
    Pick<
      WalletLedgerEntry,
      'entryId' | 'type' | 'direction' | 'amountMinor' | 'balanceBeforeMinor' | 'balanceAfterMinor'
    >
  >
): {
  availableBalanceMinor: number;
  totalDepositedMinor: number;
  totalSpentMinor: number;
  totalAdjustedNetMinor: number;
  continuityErrors: string[];
} {
  let runningBalanceMinor = 0;
  let totalDepositedMinor = 0;
  let totalSpentMinor = 0;
  let totalAdjustedNetMinor = 0;
  const continuityErrors: string[] = [];

  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.amountMinor) || entry.amountMinor <= 0) {
      continuityErrors.push(`Entry ${entry.entryId}: non-positive or non-integer amountMinor=${entry.amountMinor}`);
      continue;
    }
    if (entry.balanceBeforeMinor !== runningBalanceMinor) {
      continuityErrors.push(
        `Entry ${entry.entryId}: balanceBeforeMinor (${entry.balanceBeforeMinor}) !== running (${runningBalanceMinor})`
      );
    }

    const signed = entry.direction === 'CREDIT' ? entry.amountMinor : -entry.amountMinor;
    const expectedAfter = runningBalanceMinor + signed;
    if (entry.balanceAfterMinor !== expectedAfter) {
      continuityErrors.push(
        `Entry ${entry.entryId}: balanceAfterMinor (${entry.balanceAfterMinor}) !== expected (${expectedAfter})`
      );
    }

    runningBalanceMinor = expectedAfter;
    if (runningBalanceMinor < 0) {
      continuityErrors.push(`Entry ${entry.entryId}: negative running balance (${runningBalanceMinor})`);
    }

    if (entry.type === 'DEPOSIT_CREDIT') {
      totalDepositedMinor += entry.amountMinor;
    } else if (entry.type === 'RENTAL_DEBIT') {
      totalSpentMinor += entry.amountMinor;
    } else if (entry.type === 'REVERSAL_CREDIT' && entry.direction === 'CREDIT') {
      totalAdjustedNetMinor += entry.amountMinor;
    } else if (entry.type === 'ADJUSTMENT_CREDIT') {
      totalAdjustedNetMinor += entry.amountMinor;
    } else if (entry.type === 'ADJUSTMENT_DEBIT' || entry.type === 'REVERSAL_DEBIT') {
      totalAdjustedNetMinor -= entry.amountMinor;
    }
  }

  return {
    availableBalanceMinor: runningBalanceMinor,
    totalDepositedMinor,
    totalSpentMinor,
    totalAdjustedNetMinor,
    continuityErrors,
  };
}

export function buildPostingReference(
  kind: 'deposit' | 'rental' | 'adjustment' | 'reversal',
  id: string
): string {
  const cleanId = id.trim();
  switch (kind) {
    case 'deposit':
      return `deposit:${cleanId}:credit`;
    case 'rental':
      return `rental:${cleanId}:wallet-payment`;
    case 'adjustment':
      return `adjustment:${cleanId}:posting`;
    case 'reversal':
      return `reversal:${cleanId}:reversal`;
  }
}

export function hashPostingDocId(postingReference: string): string {
  return createHash('sha256').update(postingReference).digest('hex').slice(0, 32);
}

export function buildReceiptClaimId(shortCode: string, receiptNumber: string): string {
  const sc = shortCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const rc = receiptNumber.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return `${sc}_${rc}`;
}

export function buildIdempotencyLockId(scope: string, businessId: string, rawKey: string): string {
  const digest = createHash('sha256')
    .update(`${scope}:${businessId}:${rawKey.trim()}`)
    .digest('hex')
    .slice(0, 32);
  return `${scope}_${digest}`;
}
