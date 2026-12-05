import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_ROLE_PERMISSIONS,
  resolveDefaultOperatorRoute,
  resolveEffectivePermissions,
  validateDelegatedPermissions,
} from '../../src/lib/permissions.ts';

describe('Staff Portal Permissions Inheritance & Routing (Part 3)', () => {
  it('ignores stale customPermissions when useCustomPermissions is false and uses orgRoleOverrides', () => {
    const resolved = resolveEffectivePermissions(
      {
        role: 'staff',
        useCustomPermissions: false,
        customPermissions: ['VIEW_FINANCIAL_METRICS', 'MANAGE_EXPENSES', 'DELETE_BOOKING'],
      },
      { staff: ['VIEW_BOOKINGS', 'RETURN_BOOKING'] }
    );
    assert.deepEqual(resolved, ['VIEW_BOOKINGS', 'RETURN_BOOKING']);
  });

  it('uses explicit customPermissions when useCustomPermissions is true', () => {
    const resolved = resolveEffectivePermissions(
      {
        role: 'staff',
        useCustomPermissions: true,
        customPermissions: ['VIEW_MAINTENANCE', 'MANAGE_MAINTENANCE'],
      },
      { staff: ['VIEW_BOOKINGS'] }
    );
    assert.deepEqual(resolved, ['VIEW_MAINTENANCE', 'MANAGE_MAINTENANCE']);
  });

  it('always grants owner all owner permissions cleanly', () => {
    const resolved = resolveEffectivePermissions({
      role: 'owner',
      useCustomPermissions: true,
      customPermissions: ['VIEW_BOOKINGS'],
    });
    assert.deepEqual(resolved, DEFAULT_ROLE_PERMISSIONS.owner);
  });

  it('routes non-dashboard staff to their first permitted operational workspace without requiring Admin', () => {
    const bookingStaffPerms = new Set(['VIEW_BOOKINGS', 'RETURN_BOOKING', 'RECORD_PAYMENT']);
    assert.equal(
      resolveDefaultOperatorRoute((p) => bookingStaffPerms.has(p), null, false),
      '/bookings'
    );

    const mechanicPerms = new Set(['VIEW_MAINTENANCE', 'MANAGE_MAINTENANCE']);
    assert.equal(
      resolveDefaultOperatorRoute((p) => mechanicPerms.has(p), null, false),
      '/maintenance'
    );

    const cmsPerms = new Set(['MANAGE_CMS']);
    assert.equal(
      resolveDefaultOperatorRoute((p) => cmsPerms.has(p), { cmsApproved: true }, false),
      '/admin/website'
    );
  });

  it('blocks privilege escalation and self-permission modification by non-owners', () => {
    const ownerEsc = validateDelegatedPermissions({
      actorIsOwner: false,
      actorIsPlatformAdmin: false,
      actorEffectivePermissions: ['MANAGE_STAFF', 'MANAGE_ACCESS_CONTROL', 'VIEW_BOOKINGS'],
      requestedRole: 'owner',
      requestedPermissions: [],
    });
    assert.equal(ownerEsc.ok, false);

    const selfEsc = validateDelegatedPermissions({
      actorIsOwner: false,
      actorIsPlatformAdmin: false,
      actorEffectivePermissions: ['MANAGE_STAFF', 'MANAGE_ACCESS_CONTROL', 'VIEW_BOOKINGS'],
      requestedRole: 'staff',
      requestedPermissions: ['VIEW_BOOKINGS'],
      targetIsSelf: true,
    });
    assert.equal(selfEsc.ok, false);

    const unheldPerm = validateDelegatedPermissions({
      actorIsOwner: false,
      actorIsPlatformAdmin: false,
      actorEffectivePermissions: ['MANAGE_STAFF', 'MANAGE_ACCESS_CONTROL', 'VIEW_BOOKINGS'],
      requestedRole: 'staff',
      requestedPermissions: ['VIEW_BOOKINGS', 'EXPORT_DATA'],
    });
    assert.equal(unheldPerm.ok, false);
  });
});
