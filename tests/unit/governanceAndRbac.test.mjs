import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeBusinessStatus,
  isBusinessApproved,
  normalizeWalletEntitlement,
  evaluateOrgOperationAccess,
} from '../../src/lib/governancePure.ts';

import {
  DEFAULT_WALLET_PLATFORM_CONFIG,
  defaultOrgWalletSettings,
  normalizeOrgWalletSettings,
  evaluateWalletGate,
} from '../../src/lib/wallet/gatePure.ts';

import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_META_BY_KEY,
  STAFF_ROLE_TEMPLATES,
  getStaffRoleTemplate,
  validateDelegatedPermissions,
  checkMemberPermission,
  normalizeBusinessRole,
} from '../../src/lib/permissions.ts';

describe('Organization Lifecycle & Super-Admin Governance (Section 24)', () => {
  it('normalizes legacy and modern organization lifecycle statuses with fail-closed defaults', () => {
    assert.equal(normalizeBusinessStatus('active'), 'APPROVED');
    assert.equal(normalizeBusinessStatus('APPROVED'), 'APPROVED');
    assert.equal(normalizeBusinessStatus('PENDING_APPROVAL'), 'PENDING_APPROVAL');
    assert.equal(normalizeBusinessStatus('pending'), 'PENDING_APPROVAL');
    assert.equal(normalizeBusinessStatus('trial'), 'PENDING_APPROVAL');
    assert.equal(normalizeBusinessStatus(undefined), 'PENDING_APPROVAL');
    assert.equal(normalizeBusinessStatus('rejected'), 'REJECTED');
    assert.equal(normalizeBusinessStatus('SUSPENDED'), 'SUSPENDED');
    assert.equal(normalizeBusinessStatus('DEACTIVATED'), 'DEACTIVATED');

    assert.equal(isBusinessApproved('active'), true);
    assert.equal(isBusinessApproved('PENDING_APPROVAL'), false);
    assert.equal(isBusinessApproved('SUSPENDED'), false);
  });

  it('enforces strict access matrix for PENDING_APPROVAL organizations', () => {
    const onboarding = evaluateOrgOperationAccess({
      businessExists: true,
      rawStatus: 'PENDING_APPROVAL',
      accessMode: 'ONBOARDING_PROFILE',
    });
    assert.equal(onboarding.allowed, true);

    const readDash = evaluateOrgOperationAccess({
      businessExists: true,
      rawStatus: 'PENDING_APPROVAL',
      accessMode: 'READ',
    });
    assert.equal(readDash.allowed, true);

    for (const blockedMode of ['OPERATION', 'SETTLE_EXISTING_RENTAL', 'PORTAL_PUBLIC', 'PORTAL_OPERATION']) {
      const res = evaluateOrgOperationAccess({
        businessExists: true,
        rawStatus: 'PENDING_APPROVAL',
        accessMode: blockedMode,
        portalEnabled: true,
      });
      assert.equal(res.allowed, false);
      if (!res.allowed) {
        assert.equal(res.code, 'ORG_PENDING_APPROVAL');
        assert.equal(res.httpStatus, 403);
      }
    }
  });

  it('enforces SUSPENDED org rules: allows READ & pre-existing rental settlement, blocks new ops & portal', () => {
    assert.equal(
      evaluateOrgOperationAccess({
        businessExists: true,
        rawStatus: 'SUSPENDED',
        accessMode: 'READ',
      }).allowed,
      true
    );

    assert.equal(
      evaluateOrgOperationAccess({
        businessExists: true,
        rawStatus: 'SUSPENDED',
        accessMode: 'SETTLE_EXISTING_RENTAL',
      }).allowed,
      true
    );

    for (const blockedMode of ['OPERATION', 'ONBOARDING_PROFILE', 'PORTAL_PUBLIC', 'PORTAL_OPERATION']) {
      const res = evaluateOrgOperationAccess({
        businessExists: true,
        rawStatus: 'SUSPENDED',
        accessMode: blockedMode,
        portalEnabled: true,
      });
      assert.equal(res.allowed, false);
      if (!res.allowed) {
        assert.equal(res.code, 'ORG_SUSPENDED');
        assert.equal(res.httpStatus, 403);
      }
    }
  });

  it('enforces REJECTED, DEACTIVATED, APPROVED+PortalDisabled, and Platform Admin override rules', () => {
    assert.equal(
      evaluateOrgOperationAccess({
        businessExists: true,
        rawStatus: 'REJECTED',
        accessMode: 'READ',
      }).allowed,
      true
    );
    const rejOp = evaluateOrgOperationAccess({
      businessExists: true,
      rawStatus: 'REJECTED',
      accessMode: 'OPERATION',
    });
    assert.equal(rejOp.allowed, false);
    if (!rejOp.allowed) assert.equal(rejOp.code, 'ORG_REJECTED');

    const deactRead = evaluateOrgOperationAccess({
      businessExists: true,
      rawStatus: 'DEACTIVATED',
      accessMode: 'READ',
    });
    assert.equal(deactRead.allowed, false);
    if (!deactRead.allowed) assert.equal(deactRead.code, 'ORG_DEACTIVATED');

    // Platform Super-Admin bypasses org suspension/deactivation for governance inspection
    assert.equal(
      evaluateOrgOperationAccess({
        businessExists: true,
        rawStatus: 'DEACTIVATED',
        accessMode: 'OPERATION',
        isPlatformAdmin: true,
      }).allowed,
      true
    );

    const portalOff = evaluateOrgOperationAccess({
      businessExists: true,
      rawStatus: 'APPROVED',
      accessMode: 'PORTAL_PUBLIC',
      portalEnabled: false,
    });
    assert.equal(portalOff.allowed, false);
    if (!portalOff.allowed) assert.equal(portalOff.code, 'PORTAL_DISABLED');

    const portalOn = evaluateOrgOperationAccess({
      businessExists: true,
      rawStatus: 'APPROVED',
      accessMode: 'PORTAL_OPERATION',
      portalEnabled: true,
    });
    assert.equal(portalOn.allowed, true);
  });
});

describe('Independent Digital Wallet Entitlement Governance (Section 25)', () => {
  it('normalizes legacy walletEnabled flags and explicit walletEntitlement records accurately', () => {
    assert.equal(normalizeWalletEntitlement({ walletEnabled: false }).status, 'NOT_REQUESTED');
    assert.equal(normalizeWalletEntitlement({ walletEnabled: true }).status, 'APPROVED');
    assert.equal(
      normalizeWalletEntitlement({ walletEnabled: true, walletEntitlement: { status: 'SUSPENDED' } }).status,
      'SUSPENDED'
    );
    assert.equal(
      normalizeWalletEntitlement({ walletEnabled: false, walletEntitlement: { status: 'PENDING_APPROVAL' } }).status,
      'PENDING_APPROVAL'
    );
    assert.equal(
      normalizeWalletEntitlement({ walletEnabled: false, walletEntitlement: { status: 'APPROVED' } }).status,
      'DISABLED'
    );
  });

  it('requires BOTH approved organization AND independent wallet entitlement before allowing wallet operations', () => {
    const enabledOrgSettings = {
      ...defaultOrgWalletSettings('org1', DEFAULT_WALLET_PLATFORM_CONFIG),
      enabled: true,
      depositsEnabled: true,
      spendingEnabled: true,
    };

    // Approved org + Approved wallet -> Allowed
    assert.equal(
      evaluateWalletGate({
        operation: 'DEPOSIT',
        platformConfig: DEFAULT_WALLET_PLATFORM_CONFIG,
        businessStatus: 'APPROVED',
        walletEntitled: true,
        walletEntitlementStatus: 'APPROVED',
        orgSettings: enabledOrgSettings,
        walletStatus: 'ACTIVE',
      }).allowed,
      true
    );

    // Approved org + Wallet suspended -> Blocked with ORG_WALLET_SUSPENDED
    const walletSusp = evaluateWalletGate({
      operation: 'SPEND',
      platformConfig: DEFAULT_WALLET_PLATFORM_CONFIG,
      businessStatus: 'APPROVED',
      walletEntitled: false,
      walletEntitlementStatus: 'SUSPENDED',
      orgSettings: enabledOrgSettings,
      walletStatus: 'ACTIVE',
    });
    assert.equal(walletSusp.allowed, false);
    assert.equal(walletSusp.reason, 'ORG_WALLET_SUSPENDED');

    // Suspended org even with wallet entitlement -> Blocked with ORG_SUSPENDED
    const orgSusp = evaluateWalletGate({
      operation: 'DEPOSIT',
      platformConfig: DEFAULT_WALLET_PLATFORM_CONFIG,
      businessStatus: 'SUSPENDED',
      walletEntitled: true,
      walletEntitlementStatus: 'APPROVED',
      orgSettings: enabledOrgSettings,
      walletStatus: 'ACTIVE',
    });
    assert.equal(orgSusp.allowed, false);
    assert.equal(orgSusp.reason, 'ORG_SUSPENDED');

    // Legacy normalization check inside normalizeOrgWalletSettings
    const normalizedSettings = normalizeOrgWalletSettings(
      'org1',
      { enabled: true },
      { status: 'PENDING_APPROVAL', walletEnabled: true },
      DEFAULT_WALLET_PLATFORM_CONFIG
    );
    assert.equal(normalizedSettings.enabled, false);
  });
});

describe('Granular Staff RBAC, Role Templates & Privilege Escalation Prevention (Sections 26-27)', () => {
  it('enforces least-privilege defaults for bare staff without granting sensitive/financial permissions', () => {
    assert.deepEqual(DEFAULT_ROLE_PERMISSIONS.staff, [
      'VIEW_DASHBOARD',
      'VIEW_FLEET',
      'VIEW_BOOKINGS',
      'VIEW_CUSTOMERS',
      'VIEW_NOTIFICATIONS',
    ]);

    for (const restricted of [
      'VIEW_FINANCIAL_METRICS',
      'MANAGE_STAFF',
      'MANAGE_ACCESS_CONTROL',
      'MANAGE_BUSINESS_SETTINGS',
      'MANAGE_WALLET_SETTINGS',
      'APPROVE_WALLET_ADJUSTMENT',
      'DELETE_BIKE',
      'DELETE_CUSTOMER',
      'PUBLISH_CMS',
      'EXPORT_DATA',
    ]) {
      assert.equal(
        checkMemberPermission({ role: 'staff', useCustomPermissions: false }, restricted),
        false,
        `Bare staff should NOT hold ${restricted}`
      );
    }
  });

  it('validates all staff role templates resolve cleanly and map strictly to registered permissions', () => {
    assert.equal(STAFF_ROLE_TEMPLATES.length >= 8, true);
    for (const tpl of STAFF_ROLE_TEMPLATES) {
      assert.ok(getStaffRoleTemplate(tpl.id));
      for (const p of tpl.permissions) {
        assert.ok(PERMISSION_META_BY_KEY[p], `Template ${tpl.id} contains unknown permission ${p}`);
      }
    }

    const mechanic = getStaffRoleTemplate('maintenance_officer');
    assert.ok(mechanic);
    assert.equal(mechanic.permissions.includes('MANAGE_MAINTENANCE'), true);
    assert.equal(mechanic.permissions.includes('MANAGE_STAFF'), false);
    assert.equal(mechanic.permissions.includes('VIEW_FINANCIAL_METRICS'), false);
  });

  it('blocks privilege self-escalation, non-owner owner assignment, and upward permission delegation', () => {
    // 1. Self-modification denied for non-owner staff
    const selfMod = validateDelegatedPermissions({
      actorIsOwner: false,
      actorIsPlatformAdmin: false,
      actorEffectivePermissions: ['MANAGE_STAFF', 'VIEW_BOOKINGS'],
      requestedRole: 'staff',
      requestedPermissions: ['MANAGE_STAFF', 'VIEW_BOOKINGS', 'VIEW_FINANCIAL_METRICS'],
      targetIsSelf: true,
    });
    assert.equal(selfMod.ok, false);

    // 2. Non-owner staff cannot promote someone to owner
    const assignOwner = validateDelegatedPermissions({
      actorIsOwner: false,
      actorIsPlatformAdmin: false,
      actorEffectivePermissions: ['MANAGE_STAFF', 'MANAGE_ACCESS_CONTROL'],
      requestedRole: 'owner',
      requestedPermissions: [],
    });
    assert.equal(assignOwner.ok, false);

    // 3. Upward delegation: actor with MANAGE_STAFF cannot grant VIEW_FINANCIAL_METRICS they do not possess
    const upward = validateDelegatedPermissions({
      actorIsOwner: false,
      actorIsPlatformAdmin: false,
      actorEffectivePermissions: ['MANAGE_STAFF', 'VIEW_BOOKINGS'],
      requestedRole: 'staff',
      requestedPermissions: ['VIEW_BOOKINGS', 'VIEW_FINANCIAL_METRICS'],
    });
    assert.equal(upward.ok, false);

    // 4. Non-owner cannot grant MANAGE_ACCESS_CONTROL even if passed
    const grantRbac = validateDelegatedPermissions({
      actorIsOwner: false,
      actorIsPlatformAdmin: false,
      actorEffectivePermissions: ['MANAGE_STAFF', 'MANAGE_ACCESS_CONTROL'],
      requestedRole: 'staff',
      requestedPermissions: ['MANAGE_ACCESS_CONTROL'],
    });
    assert.equal(grantRbac.ok, false);

    // 5. Owner can grant valid permissions and unknown/forged keys are stripped cleanly
    const ownerAssign = validateDelegatedPermissions({
      actorIsOwner: true,
      actorIsPlatformAdmin: false,
      actorEffectivePermissions: [],
      requestedRole: 'staff',
      requestedPermissions: ['VIEW_BOOKINGS', 'HACK_THE_PLANET', 'RECORD_PAYMENT'],
    });
    assert.equal(ownerAssign.ok, true);
    if (ownerAssign.ok) {
      assert.deepEqual(ownerAssign.sanitizedPermissions, ['VIEW_BOOKINGS', 'RECORD_PAYMENT']);
    }

    // 6. Legacy non-staff roles collapse cleanly to 'staff' (except owner)
    assert.equal(normalizeBusinessRole('rider'), 'staff');
    assert.equal(normalizeBusinessRole('manager'), 'staff');
    assert.equal(normalizeBusinessRole('owner'), 'owner');
  });
});
