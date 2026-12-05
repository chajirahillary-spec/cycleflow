import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  MoneyValidationError,
  assertBalancedJournalLines,
  assertCurrencySupported,
  buildIdempotencyLockId,
  buildPostingReference,
  buildReceiptClaimId,
  computeWalletBalanceFromLedger,
  formatKesFromMinor,
  minorToKes,
  minorToWholeKes,
  parseKesToMinor,
  parseWholeKesDepositToMinor,
  validateDepositLimits,
} from '../../src/lib/wallet/money.ts';

import {
  DEFAULT_WALLET_PLATFORM_CONFIG,
  defaultOrgWalletSettings,
  evaluateWalletGate,
} from '../../src/lib/wallet/gatePure.ts';

describe('Wallet Integer Money Representation & Validation', () => {
  it('converts valid KES amounts to integer minor units without floating point drift', () => {
    assert.equal(parseKesToMinor(2000), 200_000);
    assert.equal(parseKesToMinor('1,500.50'), 150_050);
    assert.equal(parseKesToMinor('0.01'), 1);
    assert.equal(minorToKes(150_050), 1500.5);
    assert.equal(formatKesFromMinor(200_000), 'KES 2,000');
    assert.equal(formatKesFromMinor(35_025), 'KES 350.25');
  });

  it('rejects unsupported precision, zero, negative, and fractional M-Pesa deposits', () => {
    assert.throws(() => parseKesToMinor(0), MoneyValidationError);
    assert.throws(() => parseKesToMinor(-100), MoneyValidationError);
    assert.throws(() => parseKesToMinor('10.123'), MoneyValidationError);
    assert.throws(() => parseKesToMinor(Number.NaN), MoneyValidationError);
    assert.throws(() => parseWholeKesDepositToMinor('50.50'), MoneyValidationError);
    assert.equal(parseWholeKesDepositToMinor('500'), 50_000);
    assert.equal(minorToWholeKes(50_000), 500);
  });

  it('enforces KES currency and deposit min/max/daily/monthly limits', () => {
    assert.equal(assertCurrencySupported('kes'), 'KES');
    assert.throws(() => assertCurrencySupported('USD'), MoneyValidationError);

    const platformConfig = { ...DEFAULT_WALLET_PLATFORM_CONFIG };
    const orgSettings = {
      ...defaultOrgWalletSettings('egerton', platformConfig),
      enabled: true,
      minimumDepositMinor: 10_000, // KES 100
      maximumDepositMinor: 500_000, // KES 5,000
      dailyDepositLimitMinor: 1_000_000, // KES 10,000
      monthlyDepositLimitMinor: 3_000_000, // KES 30,000
    };

    assert.equal(
      validateDepositLimits({ amountMinor: 5_000, currency: 'KES', orgSettings, platformConfig }).ok,
      false
    );
    assert.equal(
      validateDepositLimits({ amountMinor: 600_000, currency: 'KES', orgSettings, platformConfig }).ok,
      false
    );
    assert.equal(
      validateDepositLimits({
        amountMinor: 300_000,
        currency: 'KES',
        orgSettings,
        platformConfig,
        dailyUsedMinor: 800_000,
      }).ok,
      false
    );
    assert.equal(
      validateDepositLimits({
        amountMinor: 300_000,
        currency: 'KES',
        orgSettings,
        platformConfig,
        monthlyUsedMinor: 2_800_000,
      }).ok,
      false
    );
    assert.equal(
      validateDepositLimits({
        amountMinor: 200_000,
        currency: 'KES',
        orgSettings,
        platformConfig,
        dailyUsedMinor: 100_000,
        monthlyUsedMinor: 500_000,
      }).ok,
      true
    );
  });
});

describe('Double-Entry Journals & Ledger Balance Derivation', () => {
  it('enforces strict balanced journals (debits === credits)', () => {
    const ok = assertBalancedJournalLines([
      {
        accountType: 'ORG_MPESA_COLLECTION',
        accountCode: 'ORG_MPESA_COLLECTION:egerton',
        direction: 'DEBIT',
        amountMinor: 200_000,
      },
      {
        accountType: 'CUSTOMER_PREPAID_LIABILITY',
        accountCode: 'CUSTOMER_PREPAID_LIABILITY:egerton',
        direction: 'CREDIT',
        amountMinor: 200_000,
      },
    ]);
    assert.equal(ok.totalDebitMinor, 200_000);
    assert.equal(ok.totalCreditMinor, 200_000);

    assert.throws(
      () =>
        assertBalancedJournalLines([
          {
            accountType: 'ORG_MPESA_COLLECTION',
            accountCode: 'ORG_MPESA_COLLECTION:egerton',
            direction: 'DEBIT',
            amountMinor: 200_000,
          },
          {
            accountType: 'CUSTOMER_PREPAID_LIABILITY',
            accountCode: 'CUSTOMER_PREPAID_LIABILITY:egerton',
            direction: 'CREDIT',
            amountMinor: 199_900,
          },
        ]),
      MoneyValidationError
    );
  });

  it('derives accurate wallet balance from immutable ledger and detects drift or negative runs', () => {
    const derived = computeWalletBalanceFromLedger([
      {
        entryId: 'e1',
        type: 'DEPOSIT_CREDIT',
        direction: 'CREDIT',
        amountMinor: 200_000,
        balanceBeforeMinor: 0,
        balanceAfterMinor: 200_000,
      },
      {
        entryId: 'e2',
        type: 'RENTAL_DEBIT',
        direction: 'DEBIT',
        amountMinor: 35_000,
        balanceBeforeMinor: 200_000,
        balanceAfterMinor: 165_000,
      },
      {
        entryId: 'e3',
        type: 'ADJUSTMENT_CREDIT',
        direction: 'CREDIT',
        amountMinor: 5_000,
        balanceBeforeMinor: 165_000,
        balanceAfterMinor: 170_000,
      },
    ]);
    assert.equal(derived.availableBalanceMinor, 170_000);
    assert.equal(derived.totalDepositedMinor, 200_000);
    assert.equal(derived.totalSpentMinor, 35_000);
    assert.equal(derived.totalAdjustedNetMinor, 5_000);
    assert.equal(derived.continuityErrors.length, 0);

    const bad = computeWalletBalanceFromLedger([
      {
        entryId: 'e1',
        type: 'RENTAL_DEBIT',
        direction: 'DEBIT',
        amountMinor: 10_000,
        balanceBeforeMinor: 0,
        balanceAfterMinor: -10_000,
      },
    ]);
    assert.ok(bad.continuityErrors.length > 0);
  });
});

describe('Multi-Level Access Controls & Deterministic Idempotency Keys', () => {
  it('distinguishes platform, org, deposit, spending, and wallet suspension controls', () => {
    const platform = { ...DEFAULT_WALLET_PLATFORM_CONFIG, platformEnabled: true };
    const org = { ...defaultOrgWalletSettings('egerton', platform), enabled: true };

    assert.equal(
      evaluateWalletGate({
        operation: 'DEPOSIT',
        platformConfig: { ...platform, platformEnabled: false },
        businessStatus: 'active',
        walletEntitled: true,
        orgSettings: org,
        walletStatus: 'ACTIVE',
      }).reason,
      'PLATFORM_DISABLED'
    );

    assert.equal(
      evaluateWalletGate({
        operation: 'SPEND',
        platformConfig: platform,
        businessStatus: 'suspended',
        walletEntitled: true,
        orgSettings: org,
        walletStatus: 'ACTIVE',
      }).reason,
      'ORG_SUSPENDED'
    );

    assert.equal(
      evaluateWalletGate({
        operation: 'DEPOSIT',
        platformConfig: platform,
        businessStatus: 'active',
        walletEntitled: true,
        orgSettings: { ...org, depositsEnabled: false },
        walletStatus: 'ACTIVE',
      }).reason,
      'DEPOSITS_DISABLED'
    );

    // Deposits disabled must still allow spending existing balance
    assert.equal(
      evaluateWalletGate({
        operation: 'SPEND',
        platformConfig: platform,
        businessStatus: 'active',
        walletEntitled: true,
        orgSettings: { ...org, depositsEnabled: false, spendingEnabled: true },
        walletStatus: 'ACTIVE',
      }).allowed,
      true
    );

    assert.equal(
      evaluateWalletGate({
        operation: 'SPEND',
        platformConfig: platform,
        businessStatus: 'active',
        walletEntitled: true,
        orgSettings: org,
        walletStatus: 'SPENDING_SUSPENDED',
      }).reason,
      'WALLET_SPENDING_SUSPENDED'
    );
  });

  it('produces deterministic, tenant-scoped posting references and receipt claims', () => {
    assert.equal(buildPostingReference('deposit', 'dep_1'), 'deposit:dep_1:credit');
    assert.equal(buildPostingReference('rental', 'bk_1'), 'rental:bk_1:wallet-payment');
    assert.equal(buildReceiptClaimId('1294908', ' ua28k7xyz1 '), '1294908_UA28K7XYZ1');
    assert.notEqual(
      buildIdempotencyLockId('deposit', 'orgA', 'key1'),
      buildIdempotencyLockId('deposit', 'orgB', 'key1')
    );
  });
});

describe('Concurrency & Failure-Injection Invariants (Atomic Lock & Retry Simulation)', () => {
  it('prevents double-spending under concurrent wallet payments for two rentals', async () => {
    // Simulated atomic transactional wallet store with optimistic locking
    const state = {
      wallet: { availableBalanceMinor: 50_000, version: 1 }, // KES 500
      ledger: [],
    };

    let txMutex = Promise.resolve();
    function runAtomicTx(fn) {
      const next = txMutex.then(fn, fn);
      txMutex = next.then(() => undefined, () => undefined);
      return next;
    }

    async function spendRental(bookingId, requiredMinor) {
      return runAtomicTx(async () => {
        if (state.wallet.availableBalanceMinor < requiredMinor) {
          return { ok: false, reason: 'INSUFFICIENT_BALANCE' };
        }
        state.wallet.availableBalanceMinor -= requiredMinor;
        state.wallet.version += 1;
        state.ledger.push({ id: `rental:${bookingId}`, amountMinor: requiredMinor });
        return { ok: true, balanceAfter: state.wallet.availableBalanceMinor };
      });
    }

    // Two simultaneous KES 350 (35,000 minor) rental payments against KES 500 (50,000 minor) wallet
    const [r1, r2] = await Promise.all([spendRental('bk_1', 35_000), spendRental('bk_2', 35_000)]);
    const successes = [r1, r2].filter((r) => r.ok);
    const failures = [r1, r2].filter((r) => !r.ok);

    assert.equal(successes.length, 1);
    assert.equal(failures.length, 1);
    assert.equal(state.wallet.availableBalanceMinor, 15_000);
    assert.ok(state.wallet.availableBalanceMinor >= 0);
    assert.equal(state.ledger.length, 1);
  });

  it('prevents duplicate M-Pesa receipt credit and recovers safely from transient posting failure', async () => {
    const claims = new Set();
    const ledger = new Map();
    let balanceMinor = 0;
    let simulateTransientDbFail = true;

    const deposit = {
      depositId: 'dep_100',
      shortCode: '1294908',
      receipt: 'UA28K7XYZ1',
      amountMinor: 200_000,
      paymentStatus: 'SUCCEEDED',
      postingStatus: 'POSTING_PENDING',
    };

    function attemptPost(depId, receipt, amountMinor) {
      const postingRef = buildPostingReference('deposit', depId);
      if (ledger.has(postingRef)) return { ok: true, duplicate: true };
      const claimKey = buildReceiptClaimId('1294908', receipt);
      if (claims.has(claimKey)) return { ok: false, error: 'DUPLICATE_RECEIPT' };

      if (simulateTransientDbFail) {
        deposit.postingStatus = 'POSTING_FAILED';
        throw new Error('Simulated Firestore 503 unavailable');
      }

      claims.add(claimKey);
      ledger.set(postingRef, amountMinor);
      balanceMinor += amountMinor;
      deposit.postingStatus = 'POSTED';
      return { ok: true, duplicate: false };
    }

    // 1. First callback verifies M-Pesa payment, hits transient Firestore failure
    assert.throws(() => attemptPost(deposit.depositId, deposit.receipt, deposit.amountMinor));
    assert.equal(deposit.paymentStatus, 'SUCCEEDED');
    assert.equal(deposit.postingStatus, 'POSTING_FAILED');
    assert.equal(balanceMinor, 0);

    // 2. Recovery worker retries idempotently once Firestore recovers
    simulateTransientDbFail = false;
    const retry1 = attemptPost(deposit.depositId, deposit.receipt, deposit.amountMinor);
    assert.equal(retry1.ok, true);
    assert.equal(balanceMinor, 200_000);

    // 3. Duplicate callback for same deposit is a safe no-op
    const retry2 = attemptPost(deposit.depositId, deposit.receipt, deposit.amountMinor);
    assert.equal(retry2.duplicate, true);
    assert.equal(balanceMinor, 200_000);

    // 4. Different deposit attempting to reuse the same M-Pesa receipt is blocked
    const hijack = attemptPost('dep_999_other', deposit.receipt, 200_000);
    assert.equal(hijack.ok, false);
    assert.equal(hijack.error, 'DUPLICATE_RECEIPT');
    assert.equal(balanceMinor, 200_000);
  });
});
