import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  decryptTenantMpesaField,
  encryptTenantMpesaField,
  hashCallbackToken,
  isEncryptedVaultValue,
  safeTokenEquals,
} from '../../src/lib/mpesa/secretVault.ts';
import {
  buildSafeGatewaySummary,
  sanitizeDarajaTestStatus,
} from '../../src/lib/mpesa/tenantConfigPure.ts';
import { redactPath, redactString } from '../../src/lib/diagnostics/redact.ts';
import {
  DEFAULT_ROLE_PERMISSIONS,
  getStaffRoleTemplate,
  validateDelegatedPermissions,
} from '../../src/lib/permissions.ts';
import { extractReceiptFromCallbackPayload } from '../../src/lib/mpesa/receipt.ts';

describe('M-Pesa Encrypted Secret Vault & Hardening Guarantees', () => {
  const prevMaster = process.env.MPESA_VAULT_MASTER_KEY;
  const prevRotated = process.env.MPESA_VAULT_PREVIOUS_KEYS;

  beforeEach(() => {
    process.env.MPESA_VAULT_MASTER_KEY = crypto.randomBytes(32).toString('base64');
    delete process.env.MPESA_VAULT_PREVIOUS_KEYS;
  });

  afterEach(() => {
    if (prevMaster === undefined) delete process.env.MPESA_VAULT_MASTER_KEY;
    else process.env.MPESA_VAULT_MASTER_KEY = prevMaster;
    if (prevRotated === undefined) delete process.env.MPESA_VAULT_PREVIOUS_KEYS;
    else process.env.MPESA_VAULT_PREVIOUS_KEYS = prevRotated;
  });

  it('encrypts secrets with per-org/field AAD and blocks cross-tenant or cross-field decryption', () => {
    const cipher = encryptTenantMpesaField(
      'unicycles-bike-shop',
      'consumerSecret',
      'unicycles_prod_secret_abc999'
    );
    assert.equal(isEncryptedVaultValue(cipher), true);
    assert.equal(cipher.includes('unicycles_prod_secret_abc999'), false);

    // Same org + field succeeds
    const plain = decryptTenantMpesaField('unicycles-bike-shop', 'consumerSecret', cipher);
    assert.equal(plain, 'unicycles_prod_secret_abc999');

    // Cross-tenant AAD mismatch fails cleanly
    assert.throws(() =>
      decryptTenantMpesaField('other-tenant-id', 'consumerSecret', cipher)
    );

    // Cross-field AAD mismatch fails cleanly
    assert.throws(() =>
      decryptTenantMpesaField('unicycles-bike-shop', 'passkey', cipher)
    );
  });

  it('detects ciphertext tampering and supports master key rotation', () => {
    const keyV1 = crypto.randomBytes(32).toString('base64');
    const keyV2 = crypto.randomBytes(32).toString('base64');

    process.env.MPESA_VAULT_MASTER_KEY = keyV1;
    const cipherV1 = encryptTenantMpesaField('unicycles-bike-shop', 'passkey', 'pk_live_001');

    // Rotate master key to v2 while keeping v1 in MPESA_VAULT_PREVIOUS_KEYS
    process.env.MPESA_VAULT_MASTER_KEY = keyV2;
    process.env.MPESA_VAULT_PREVIOUS_KEYS = keyV1;

    assert.equal(
      decryptTenantMpesaField('unicycles-bike-shop', 'passkey', cipherV1),
      'pk_live_001'
    );

    // Tampered tag should fail
    const parts = cipherV1.split(':');
    parts[3] = Buffer.from('0123456789abcdef', 'utf8').toString('base64url');
    assert.throws(() =>
      decryptTenantMpesaField('unicycles-bike-shop', 'passkey', parts.join(':'))
    );
  });

  it('verifies webhook callback tokens deterministically and in constant time', () => {
    const token = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    assert.equal(safeTokenEquals(token, token), true);
    assert.equal(safeTokenEquals(token, 'a1b2c3d4e5f60718293a4b5c6d7e8f91'), false);
    assert.equal(safeTokenEquals(token, 'short'), false);
    assert.equal(hashCallbackToken(token).length, 64);
    assert.equal(hashCallbackToken(token), hashCallbackToken(token));
  });

  it('sanitizes Daraja test failures so raw error bodies never leak to client responses', () => {
    assert.equal(
      sanitizeDarajaTestStatus({
        ok: false,
        rawMessage: 'Daraja OAuth failed (401) {"errorCode":"401.002.01","errorMessage":"Invalid Client"}',
      }).message,
      'Authentication failed'
    );
    assert.equal(
      sanitizeDarajaTestStatus({
        ok: false,
        rawMessage: 'Production shortcode invalid',
      }).message,
      'Invalid configuration'
    );
    assert.equal(
      sanitizeDarajaTestStatus({ ok: true }).message,
      'Connection successful'
    );
    // Legacy stored raw message in Firestore also gets scrubbed before rendering
    const safe = buildSafeGatewaySummary({
      businessId: 'unicycles-bike-shop',
      tenantMpesa: {
        enabled: true,
        environment: 'production',
        transactionType: 'CustomerBuyGoodsOnline',
        shortCode: '551122',
        partyB: '889900',
        consumerKey: 'v1:kid:iv:tag:ct',
        consumerSecret: 'v1:kid:iv:tag:ct',
        passkey: 'v1:kid:iv:tag:ct',
        callbackToken: 'v1:kid:iv:tag:ct',
        lastTestOk: false,
        lastTestMessage: 'Raw stack https://api.safaricom.co.ke Basic secret_leak_xyz',
      },
      allowedByEnv: false,
      bizMpesaEnabled: true,
    });
    assert.equal(safe.lastTestMessage, 'Service temporarily unavailable');
    assert.equal(safe.vaultEncrypted, true);
    assert.equal(JSON.stringify(safe).includes('secret_leak_xyz'), false);
  });

  it('redacts tx-status-callback and stk-callback webhook tokens in logs and paths', () => {
    assert.equal(
      redactPath('/api/payments/tx-status-callback/supersecrettoken123456'),
      '/api/payments/tx-status-callback/[token]'
    );
    assert.equal(
      redactPath('/api/payments/stk-callback/supersecrettoken123456'),
      '/api/payments/stk-callback/[token]'
    );
    process.env.MPESA_VAULT_MASTER_KEY = 'master_secret_for_redaction_test_xyz';
    assert.equal(
      redactString('Failed near master_secret_for_redaction_test_xyz in handler').includes(
        'master_secret_for_redaction_test_xyz'
      ),
      false
    );
  });

  it('restricts MANAGE_PAYMENT_GATEWAY to privileged owners/org_admins and blocks staff self-escalation', () => {
    assert.equal(DEFAULT_ROLE_PERMISSIONS.owner.includes('MANAGE_PAYMENT_GATEWAY'), true);
    const orgAdmin = getStaffRoleTemplate('org_admin');
    const basicStaff = getStaffRoleTemplate('read_only_basic');
    assert.equal(orgAdmin?.permissions.includes('MANAGE_PAYMENT_GATEWAY'), true);
    assert.equal(basicStaff?.permissions.includes('MANAGE_PAYMENT_GATEWAY'), false);

    const escalation = validateDelegatedPermissions({
      actorIsOwner: false,
      actorIsPlatformAdmin: false,
      actorEffectivePermissions: ['VIEW_DASHBOARD', 'MANAGE_BOOKINGS'],
      requestedRole: 'staff',
      requestedPermissions: ['MANAGE_PAYMENT_GATEWAY'],
    });
    assert.equal(escalation.ok, false);
  });

  it('extracts genuine Safaricom receipts from both raw Daraja payloads and sanitized callback summaries', () => {
    assert.equal(
      extractReceiptFromCallbackPayload({
        Body: {
          stkCallback: {
            CallbackMetadata: {
              Item: [
                { Name: 'Amount', Value: 10 },
                { Name: 'MpesaReceiptNumber', Value: 'ua28k7xyz1' },
              ],
            },
          },
        },
      }),
      'UA28K7XYZ1'
    );
    assert.equal(
      extractReceiptFromCallbackPayload({
        checkoutRequestId: 'ws_CO_123',
        receiptNumber: 'sjk90ab123',
      }),
      'SJK90AB123'
    );
    assert.equal(
      extractReceiptFromCallbackPayload({
        receiptNumber: 'CONFIRMED',
      }),
      null
    );
  });
});
