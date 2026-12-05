import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  SANDBOX_PASSKEY,
  SANDBOX_SHORTCODE,
  buildSafeGatewaySummary,
  hasCompleteTenantMpesaCredentials,
  validateAndNormalizeTenantMpesaInput,
} from '../../src/lib/mpesa/tenantConfigPure.ts';

describe('Multi-Tenant M-Pesa Gateway Validation & Secret Masking', () => {
  it('normalizes pasted production Buy Goods credentials cleanly and strips whitespace', () => {
    const res = validateAndNormalizeTenantMpesaInput(
      {
        enabled: true,
        environment: 'production',
        transactionType: 'CustomerBuyGoodsOnline',
        shortCode: ' 551122 ',
        partyB: ' 889900 ',
        consumerKey: '  ck_live_unicycles_12345  ',
        consumerSecret: '  cs_live_secret_67890 ',
        passkey: '  prod_passkey_abcdef123456 ',
        accountReference: 'UNICYCLES BIKE!',
      },
      {
        generatedCallbackToken: 'a1b2c3d4e5f67890a1b2c3d4e5f67890',
        defaultCallbackBaseUrl: 'https://cycleflow.site/',
      }
    );

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.config.enabled, true);
      assert.equal(res.config.environment, 'production');
      assert.equal(res.config.transactionType, 'CustomerBuyGoodsOnline');
      assert.equal(res.config.shortCode, '551122');
      assert.equal(res.config.partyB, '889900');
      assert.equal(res.config.consumerKey, 'ck_live_unicycles_12345');
      assert.equal(res.config.consumerSecret, 'cs_live_secret_67890');
      assert.equal(res.config.passkey, 'prod_passkey_abcdef123456');
      assert.equal(res.config.accountReference, 'UNICYCLESBIK');
      assert.equal(
        res.config.callbackUrl,
        'https://cycleflow.site/api/payments/stk-callback/a1b2c3d4e5f67890a1b2c3d4e5f67890'
      );
    }
  });

  it('auto-mirrors shortCode to partyB for Paybill and blocks sandbox credentials in production', () => {
    const paybillRes = validateAndNormalizeTenantMpesaInput(
      {
        environment: 'production',
        transactionType: 'CustomerPayBillOnline',
        shortCode: '400200',
        consumerKey: 'ck_pb_1',
        consumerSecret: 'cs_pb_1',
        passkey: 'pk_pb_1',
      },
      {
        generatedCallbackToken: '00112233445566778899aabbccddeeff',
        defaultCallbackBaseUrl: 'https://cycleflow.site',
      }
    );
    assert.equal(paybillRes.ok, true);
    if (paybillRes.ok) {
      assert.equal(paybillRes.config.partyB, '400200');
    }

    const sandboxPasskeyBlocked = validateAndNormalizeTenantMpesaInput(
      {
        environment: 'production',
        transactionType: 'CustomerBuyGoodsOnline',
        shortCode: '551122',
        partyB: '889900',
        consumerKey: 'ck',
        consumerSecret: 'cs',
        passkey: SANDBOX_PASSKEY,
      },
      { generatedCallbackToken: '00112233445566778899aabbccddeeff' }
    );
    assert.equal(sandboxPasskeyBlocked.ok, false);

    const sandboxShortcodeBlocked = validateAndNormalizeTenantMpesaInput(
      {
        environment: 'production',
        transactionType: 'CustomerPayBillOnline',
        shortCode: SANDBOX_SHORTCODE,
        consumerKey: 'ck',
        consumerSecret: 'cs',
        passkey: 'prod_pk',
      },
      { generatedCallbackToken: '00112233445566778899aabbccddeeff' }
    );
    assert.equal(sandboxShortcodeBlocked.ok, false);
  });

  it('preserves existing stored secrets when blank during updates while failing initial save if missing', () => {
    const missingInitial = validateAndNormalizeTenantMpesaInput(
      {
        environment: 'production',
        transactionType: 'CustomerBuyGoodsOnline',
        shortCode: '551122',
        partyB: '889900',
      },
      { generatedCallbackToken: '00112233445566778899aabbccddeeff' }
    );
    assert.equal(missingInitial.ok, false);

    const existing = {
      enabled: true,
      environment: 'production',
      transactionType: 'CustomerBuyGoodsOnline',
      shortCode: '551122',
      partyB: '889900',
      consumerKey: 'stored_key_999',
      consumerSecret: 'stored_secret_999',
      passkey: 'stored_passkey_999',
      callbackToken: '00112233445566778899aabbccddeeff',
    };

    const updated = validateAndNormalizeTenantMpesaInput(
      {
        enabled: true,
        shortCode: '551122',
        partyB: '777888',
      },
      { existing, defaultCallbackBaseUrl: 'https://cycleflow.site' }
    );
    assert.equal(updated.ok, true);
    if (updated.ok) {
      assert.equal(updated.config.partyB, '777888');
      assert.equal(updated.config.consumerKey, 'stored_key_999');
      assert.equal(updated.config.consumerSecret, 'stored_secret_999');
      assert.equal(updated.config.passkey, 'stored_passkey_999');
    }
  });

  it('isolates organizations without MPESA_BUSINESS_IDS and strips all secrets/tokens from summaries', () => {
    const unconfiguredTenant = buildSafeGatewaySummary({
      businessId: 'unicycles-bike-shop',
      tenantMpesa: null,
      allowedByEnv: false,
      envConfigSummary: null,
      bizMpesaEnabled: true,
    });
    assert.equal(unconfiguredTenant.source, 'none');
    assert.equal(unconfiguredTenant.configured, false);
    assert.equal(unconfiguredTenant.gatewayReady, false);
    assert.equal(unconfiguredTenant.shortCode, '');

    const stored = {
      enabled: true,
      environment: 'production',
      transactionType: 'CustomerBuyGoodsOnline',
      shortCode: '551122',
      partyB: '889900',
      consumerKey: 'AbCdEf123456WxYz',
      consumerSecret: 'SecretTokenValue12345',
      passkey: 'PasskeySecret987654',
      callbackToken: '00112233445566778899aabbccddeeff',
      callbackBaseUrl: 'https://cycleflow.site',
      callbackUrl: 'https://cycleflow.site/api/payments/stk-callback/00112233445566778899aabbccddeeff',
    };
    assert.equal(hasCompleteTenantMpesaCredentials(stored), true);

    const safe = buildSafeGatewaySummary({
      businessId: 'unicycles-bike-shop',
      tenantMpesa: stored,
      allowedByEnv: false,
      bizMpesaEnabled: true,
    });
    assert.equal(safe.source, 'firestore');
    assert.equal(safe.configured, true);
    assert.equal(safe.gatewayReady, true);
    assert.equal(safe.hasConsumerKey, true);
    assert.equal(safe.hasConsumerSecret, true);
    assert.equal(safe.hasPasskey, true);
    assert.equal(safe.hasCallbackToken, true);
    assert.equal(safe.callbackBaseUrl, 'https://cycleflow.site');
    const serialized = JSON.stringify(safe);
    assert.equal(serialized.includes('AbCdEf123456WxYz'), false);
    assert.equal(serialized.includes('SecretTokenValue12345'), false);
    assert.equal(serialized.includes('PasskeySecret987654'), false);
    assert.equal(serialized.includes('00112233445566778899aabbccddeeff'), false);
    assert.equal('consumerKeyMasked' in safe, false);
    assert.equal('callbackUrl' in safe, false);
  });
});
