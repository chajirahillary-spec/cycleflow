import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import type { AuthenticatedUserContext } from '@/lib/firebase/authServer';
import { checkMemberPermission, type Permission } from '@/lib/permissions';

export class HttpError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export interface GroupCheckoutDeniedDetails {
  permission: Permission;
  action: string;
  groupCheckoutId?: string | null;
  bookingId?: string | null;
  reason?: string;
  businessId?: string;
}

/**
 * Evaluates a permission against an authenticated API context using the full
 * RBAC chain: platform admin -> member custom overrides -> org staff overrides -> role defaults.
 */
export function hasAuthPermission(
  authContext: AuthenticatedUserContext,
  permission: Permission
): boolean {
  if (authContext.isPlatformAdmin) return true;
  return checkMemberPermission(
    {
      role: authContext.role,
      roles: authContext.roles,
      customPermissions: authContext.customPermissions,
      useCustomPermissions: authContext.useCustomPermissions,
    },
    permission,
    authContext.orgRoleOverrides
  );
}

/**
 * Records an immutable audit trail entry when a staff member attempts a Group Check-Out
 * or Collateral action without the required permission.
 */
export async function logGroupCheckoutDenied(
  businessId: string,
  authContext: AuthenticatedUserContext,
  details: GroupCheckoutDeniedDetails
): Promise<void> {
  if (!adminDb) return;
  try {
    await adminDb.collection('auditLogs').add({
      businessId,
      action: 'GROUP_CHECKOUT_DENIED',
      entityType: details.groupCheckoutId ? 'group_checkout' : 'booking',
      entityId: details.groupCheckoutId || details.bookingId || businessId,
      userId: authContext.uid,
      userEmail: authContext.email,
      actorRole: authContext.role,
      requiredPermission: details.permission,
      attemptedAction: details.action,
      groupCheckoutId: details.groupCheckoutId || null,
      bookingId: details.bookingId || null,
      reason: details.reason || `Missing required permission '${details.permission}'`,
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (auditErr) {
    console.error('[groupCheckoutAuth] Failed to write GROUP_CHECKOUT_DENIED audit log:', auditErr);
  }
}

/**
 * Checks permission on an authenticated caller, logging GROUP_CHECKOUT_DENIED and
 * returning a 403 NextResponse if denied, or null if permitted.
 */
export async function assertGroupPermissionOrLog(
  authContext: AuthenticatedUserContext,
  permission: Permission,
  details: Omit<GroupCheckoutDeniedDetails, 'permission'>
): Promise<NextResponse | null> {
  if (hasAuthPermission(authContext, permission)) {
    return null;
  }

  await logGroupCheckoutDenied(
    details.businessId || authContext.businessId,
    authContext,
    {
      ...details,
      permission,
    }
  );

  return NextResponse.json(
    {
      error:
        details.reason ||
        `Forbidden: Missing required permission '${permission}' for action '${details.action}'.`,
    },
    { status: 403 }
  );
}
