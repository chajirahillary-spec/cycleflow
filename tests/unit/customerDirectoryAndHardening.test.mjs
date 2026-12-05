import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomerSearchFields,
  parseCustomerQuery,
  nameMatchesAllWords,
  maskNationalId,
  maskPhone,
  isSafeDocId,
  clampPageSize,
} from '../../src/lib/customers/searchPure.ts';
import {
  getWalletTermsDocument,
  CURRENT_WALLET_TERMS_VERSION,
  isValidWalletTermsVersion,
  suggestNextWalletTermsVersion,
  validateAndNormalizeWalletTermsInput,
} from '../../src/lib/wallet/terms.ts';
import {
  getStaffRoleTemplate,
  checkMemberPermission,
} from '../../src/lib/permissions.ts';
import { validateWalletDepositBinding } from '../../src/lib/mpesa/paymentSeparationPure.ts';
import {
  DEFAULT_WALLET_PLATFORM_CONFIG,
  normalizeOrgWalletSettings,
} from '../../src/lib/wallet/gatePure.ts';

describe('Canonical Customer Search, Phone Normalization & ID Masking', () => {
  it('indexes partial case-insensitive names, Kenyan phones, reg numbers, and authorized IDs', () => {
    const fields = buildCustomerSearchFields({
      name: 'Jane Wanjiku Kamau',
      phone: '+254 712 345 678',
      registrationNumber: 's13/04521/22',
      nationalId: '34567890',
    });

    assert.equal(fields.canonicalPhone, '254712345678');
    assert.equal(fields.nameLower, 'jane wanjiku kamau');
    assert.equal(fields.searchTokens.includes('n:jan'), true);
    assert.equal(fields.searchTokens.includes('n:wanjiku'), true);
    assert.equal(fields.searchTokens.includes('p:254712345678'), true);
    assert.equal(fields.searchTokens.includes('p:0712345678'), true);
    assert.equal(fields.searchTokens.includes('r:S13/04521/22'), true);
    assert.equal(fields.searchTokens.includes('i:34567890'), true);
  });

  it('normalizes 07/01/+254 queries identically and preserves multi-word name disambiguation', () => {
    const q1 = parseCustomerQuery('0712 345 678');
    const q2 = parseCustomerQuery('+254712345678');
    assert.equal(q1.kind, 'phone');
    assert.equal(q2.kind, 'phone');
    assert.deepEqual(q1.tokens, q2.tokens);

    const qName = parseCustomerQuery('  jane   wanjiku ');
    assert.equal(qName.kind, 'name');
    assert.equal(nameMatchesAllWords('Jane Wanjiku Kamau', qName.nameWords), true);
    assert.equal(nameMatchesAllWords('Jane Muthoni', qName.nameWords), false);

    // National ID lookup excluded unless caller is authorized
    const qIdBlocked = parseCustomerQuery('34567890', { allowIdSearch: false });
    const qIdAllowed = parseCustomerQuery('34567890', { allowIdSearch: true });
    assert.equal(qIdBlocked.idTokens.length, 0);
    assert.equal(qIdAllowed.idTokens.includes('i:34567890'), true);
  });

  it('masks sensitive IDs/phones cleanly and validates cursor doc IDs', () => {
    assert.equal(maskNationalId('34567890'), '•••••890');
    assert.equal(maskPhone('+254712345678'), '0712•••678');
    assert.equal(isSafeDocId('cust_123ABC'), true);
    assert.equal(isSafeDocId('../etc/passwd'), false);
    assert.equal(isSafeDocId(''), false);
    assert.equal(clampPageSize(500, 25, 100), 100);
    assert.equal(clampPageSize(-10, 25, 100), 25);
  });
});

describe('Digital Wallet Terms of Service & RBAC Checkout Permissions', () => {
  it('provides complete structured wallet terms A-J with explicit legal-review flags', () => {
    const doc = getWalletTermsDocument(CURRENT_WALLET_TERMS_VERSION);
    assert.equal(doc.version, CURRENT_WALLET_TERMS_VERSION);
    assert.equal(doc.legalReviewStatus, 'DRAFT_PENDING_KENYAN_COUNSEL_REVIEW');
    assert.equal(doc.sections.length, 10);
    assert.equal(doc.sections.some((s) => s.id === 'refunds-and-corrections' && s.requiresLegalReview), true);
    assert.equal(doc.sections.some((s) => s.id === 'organization-closure' && s.requiresLegalReview), true);
  });

  it('validates and bumps organization-edited wallet terms versions cleanly', () => {
    assert.equal(isValidWalletTermsVersion('2026.11-v2'), true);
    assert.equal(isValidWalletTermsVersion('../bad'), false);
    assert.equal(suggestNextWalletTermsVersion('2026.11-v1', ['2026.11-v1', '2026.11-v2']), '2026.11-v3');

    const okRes = validateAndNormalizeWalletTermsInput({
      version: '2026.11-v2',
      effectiveDate: '2026-12-01',
      legalReviewStatus: 'COUNSEL_REVIEWED',
      legalCounselNote: 'Approved by counsel',
      title: 'Custom Org Wallet Terms',
      subtitle: 'Custom org summary',
      sections: [
        {
          heading: 'A. Custom Clause',
          summary: 'Summary line',
          body: 'First paragraph.\n\nSecond paragraph.',
          requiresLegalReview: false,
        },
      ],
    });
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.document.sections.length, 1);
      assert.deepEqual(okRes.document.sections[0].body, ['First paragraph.', 'Second paragraph.']);
      assert.equal(okRes.document.legalReviewStatus, 'COUNSEL_REVIEWED');
    }

    const badRes = validateAndNormalizeWalletTermsInput({
      version: 'bad version!!',
      effectiveDate: '2026-12-01',
      title: 'Bad',
      sections: [],
    });
    assert.equal(badRes.ok, false);
  });

  it('keeps viewing wallet records separate from processing staff wallet checkout', () => {
    const supportTpl = getStaffRoleTemplate('customer_support');
    const opsTpl = getStaffRoleTemplate('rental_ops');
    assert.ok(supportTpl && opsTpl);

    assert.equal(supportTpl.permissions.includes('VIEW_WALLET_OVERVIEW'), true);
    assert.equal(supportTpl.permissions.includes('PROCESS_WALLET_PAYMENT'), false);
    assert.equal(opsTpl.permissions.includes('PROCESS_WALLET_PAYMENT'), true);

    const viewOnlyMember = {
      role: 'staff',
      useCustomPermissions: true,
      customPermissions: supportTpl.permissions,
    };
    assert.equal(checkMemberPermission(viewOnlyMember, 'VIEW_WALLET_OVERVIEW'), true);
    assert.equal(checkMemberPermission(viewOnlyMember, 'PROCESS_WALLET_PAYMENT'), false);
  });
});

describe('Wallet Security Hardening Invariants (Callback Binding & Limits)', () => {
  it('rejects successful callbacks missing paid amount or MerchantRequestID when expected', () => {
    const baseTx = {
      paymentPurpose: 'WALLET_DEPOSIT',
      targetType: 'wallet_deposit',
      businessId: 'biz_1',
      walletDepositId: 'dep_1',
      walletId: 'cust_1',
      customerId: 'cust_1',
      merchantRequestId: 'MR-1',
      shortCode: '174379',
      partyB: '174379',
      merchantConfigurationVersion: 'v1',
    };
    const baseDeposit = {
      depositId: 'dep_1',
      paymentPurpose: 'WALLET_DEPOSIT',
      businessId: 'biz_1',
      walletId: 'cust_1',
      customerId: 'cust_1',
      amountMinor: 50000,
      merchantRequestId: 'MR-1',
      merchantConfigurationVersion: 'v1',
      merchantConfigSnapshot: { shortCode: '174379', partyB: '174379' },
    };

    const missingAmount = validateWalletDepositBinding({
      tx: baseTx,
      deposit: baseDeposit,
      via: 'callback',
      resultCode: 0,
      incomingMerchantRequestId: 'MR-1',
      paidAmountMinor: null,
    });
    assert.equal(missingAmount.ok, false);
    assert.equal(missingAmount.category, 'AMOUNT_MISMATCH');

    const missingMerchantReq = validateWalletDepositBinding({
      tx: baseTx,
      deposit: baseDeposit,
      via: 'callback',
      resultCode: 0,
      incomingMerchantRequestId: null,
      paidAmountMinor: 50000,
    });
    assert.equal(missingMerchantReq.ok, false);
    assert.equal(missingMerchantReq.category, 'CALLBACK_BINDING_MISMATCH');

    // STK query API path passes paidAmountMinor: null cleanly
    const validQuery = validateWalletDepositBinding({
      tx: baseTx,
      deposit: baseDeposit,
      via: 'query',
      resultCode: 0,
      incomingMerchantRequestId: null,
      paidAmountMinor: null,
    });
    assert.equal(validQuery.ok, true);
  });

  it('caps org singleApprovalLimitMinor at platform hardMaxDepositMinor', () => {
    const normalized = normalizeOrgWalletSettings(
      'biz_1',
      { singleApprovalLimitMinor: 999_999_999_999 },
      { status: 'APPROVED', walletEntitlement: { status: 'APPROVED' } },
      DEFAULT_WALLET_PLATFORM_CONFIG
    );
    assert.equal(
      normalized.singleApprovalLimitMinor,
      DEFAULT_WALLET_PLATFORM_CONFIG.hardMaxDepositMinor
    );
  });
});
