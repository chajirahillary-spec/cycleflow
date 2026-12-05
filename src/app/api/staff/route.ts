import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { FieldValue } from 'firebase-admin/firestore';
import { verifyApiAuth, invalidateAuthCache } from '@/lib/firebase/authServer';
import { rateLimit, createRateLimitResponse } from '@/lib/rateLimit';
import {
  DEFAULT_ROLE_PERMISSIONS,
  getStaffRoleTemplate,
  isValidStaffRole,
  normalizeBusinessRole,
  validateDelegatedPermissions,
} from '@/lib/permissions';

export async function GET(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredAnyPermissions: ['MANAGE_STAFF', 'MANAGE_ACCESS_CONTROL'],
      orgAccessMode: 'READ',
    });
    if (errorResponse) return errorResponse;

    const { businessId } = authContext!;
    const membersSnap = await adminDb!
      .collection('businessMembers')
      .where('businessId', '==', businessId)
      .get();

    const members = membersSnap.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    return NextResponse.json({ success: true, members });
  } catch (error: unknown) {
    console.error('List staff error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to retrieve staff team' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 15, windowMs: 60000, keyPrefix: 'manage-staff-post' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_STAFF',
    });
    if (errorResponse) return errorResponse;

    const {
      businessId,
      uid: callerUid,
      email: callerEmail,
      role: callerRole,
      roles: callerRoles,
      effectivePermissions: callerPerms = [],
      isPlatformAdmin,
    } = authContext!;
    const callerIsOwner =
      callerRole === 'owner' || (Array.isArray(callerRoles) && callerRoles.includes('owner'));

    const body = await req.json();
    const {
      email,
      role,
      roles,
      roleTemplateId,
      customPermissions,
      useCustomPermissions,
      displayName,
      temporaryPassword,
    } = body;

    const rawPrimary = isValidStaffRole(role) ? normalizeBusinessRole(role) : 'staff';
    const template = getStaffRoleTemplate(typeof roleTemplateId === 'string' ? roleTemplateId : undefined);
    const seedPermissions: string[] = Array.isArray(customPermissions)
      ? customPermissions
      : template
        ? template.permissions
        : DEFAULT_ROLE_PERMISSIONS.staff;

    const requestsAccessControl =
      rawPrimary === 'owner' ||
      Boolean(template) ||
      Array.isArray(customPermissions) ||
      useCustomPermissions === true;
    if (
      requestsAccessControl &&
      !callerIsOwner &&
      !isPlatformAdmin &&
      !callerPerms.includes('MANAGE_ACCESS_CONTROL')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Missing MANAGE_ACCESS_CONTROL permission to assign roles or custom permissions.' },
        { status: 403 }
      );
    }

    const delegation = validateDelegatedPermissions({
      actorIsOwner: callerIsOwner,
      actorIsPlatformAdmin: isPlatformAdmin,
      actorEffectivePermissions: callerPerms,
      requestedRole: rawPrimary,
      requestedPermissions: seedPermissions,
    });
    if (!delegation.ok) {
      return NextResponse.json({ error: delegation.error }, { status: 403 });
    }

    const primaryRole = rawPrimary;
    const normalizedRoles: string[] = Array.isArray(roles)
      ? roles.map((r: string) => normalizeBusinessRole(r)).filter((r) => (r === 'owner' ? callerIsOwner || isPlatformAdmin : true))
      : [primaryRole];

    if (!email || !primaryRole) {
      return NextResponse.json({ error: 'Missing required fields: email, role' }, { status: 400 });
    }

    const trimmedEmail = email.toLowerCase().trim();
    const finalPassword = temporaryPassword && temporaryPassword.trim().length >= 6 
      ? temporaryPassword.trim() 
      : `TempPass!${Math.floor(100000 + Math.random() * 900000)}`;

    if (finalPassword.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters long.' }, { status: 400 });
    }

    // 1. Find or create Firebase Auth user
    // Security: Do NOT overwrite passwords of existing accounts to prevent Account Takeover (ATO)
    let userRecord;
    let isNewUser = false;
    try {
      userRecord = await adminAuth!.getUserByEmail(trimmedEmail);
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === 'auth/user-not-found') {
        userRecord = await adminAuth!.createUser({
          email: trimmedEmail,
          password: finalPassword,
          displayName: displayName || trimmedEmail.split('@')[0],
        });
        isNewUser = true;
      } else {
        throw err;
      }
    }

    // 2. Fetch business details for the member snapshot
    const bizSnap = await adminDb!.collection('businesses').doc(businessId).get();
    const businessName = bizSnap.exists ? bizSnap.data()?.name : 'Organization';

    // 3. Ensure user document exists
    const userDocRef = adminDb!.collection('users').doc(userRecord.uid);
    await userDocRef.set({
      uid: userRecord.uid,
      email: trimmedEmail,
      displayName: displayName || userRecord.displayName || trimmedEmail.split('@')[0],
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    // 4. Create business membership
    const memberId = `${userRecord.uid}_${businessId}`;
    const memberRef = adminDb!.collection('businessMembers').doc(memberId);
    
    await memberRef.set({
      id: memberId,
      userId: userRecord.uid,
      userEmail: trimmedEmail,
      userName: displayName || userRecord.displayName || trimmedEmail.split('@')[0],
      businessId,
      businessName,
      role: primaryRole,
      roles: normalizedRoles.includes(primaryRole) ? normalizedRoles : [primaryRole, ...normalizedRoles],
      ...(template ? { roleTemplateId: template.id } : {}),
      // Least-privilege onboarding: explicit customPermissions / template or clean org-default inheritance
      ...(primaryRole === 'staff'
        ? (() => {
            const useCustom =
              typeof useCustomPermissions === 'boolean'
                ? useCustomPermissions
                : Boolean(template || Array.isArray(customPermissions));
            return {
              useCustomPermissions: useCustom,
              customPermissions: useCustom ? delegation.sanitizedPermissions : [],
            };
          })()
        : { useCustomPermissions: false, customPermissions: [] }),
      permissionsVersion: 1,
      status: 'active',
      invitedBy: callerUid,
      updatedByUid: callerUid,
      updatedByEmail: callerEmail,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    await adminDb!.collection('auditLogs').add({
      businessId,
      action: 'STAFF_ADDED',
      performedByUid: callerUid,
      performedByEmail: callerEmail,
      entityId: memberId,
      details: {
        targetUid: userRecord.uid,
        targetEmail: trimmedEmail,
        role: primaryRole,
        roleTemplateId: template?.id || null,
        permissionsCount: delegation.sanitizedPermissions.length,
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    invalidateAuthCache(userRecord.uid);

    return NextResponse.json({
      success: true,
      memberId,
      user: { uid: userRecord.uid, email: trimmedEmail, role: primaryRole, roles: normalizedRoles },
      isNewUser,
      ...(isNewUser 
        ? { temporaryPassword: finalPassword } 
        : { message: 'Existing account linked to organization. User can sign in with their existing credentials.' }),
    });
  } catch (error: unknown) {
    console.error('Add staff error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to add staff member' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const rateCheck = rateLimit(req, { limit: 30, windowMs: 60000, keyPrefix: 'manage-staff-patch' });
    if (!rateCheck.success) return createRateLimitResponse(rateCheck.reset);

    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_STAFF',
    });
    if (errorResponse) return errorResponse;

    const {
      businessId,
      uid: callerUid,
      email: callerEmail,
      role: callerRole,
      roles: callerRoles,
      effectivePermissions: callerPerms = [],
      isPlatformAdmin,
    } = authContext!;
    const callerIsOwner =
      callerRole === 'owner' || (Array.isArray(callerRoles) && callerRoles.includes('owner'));
    const body = await req.json();

    // Organization-level role permission template update (Owner or MANAGE_ACCESS_CONTROL only)
    if (body.action === 'update_role_permissions' || Array.isArray(body.updateOrgStaffTemplate)) {
      if (!callerIsOwner && !isPlatformAdmin && !callerPerms.includes('MANAGE_ACCESS_CONTROL')) {
        return NextResponse.json(
          { error: 'Forbidden: Only Owners or holders of MANAGE_ACCESS_CONTROL may update default role permissions.' },
          { status: 403 }
        );
      }
      const rolePermissions =
        body.rolePermissions && typeof body.rolePermissions === 'object'
          ? body.rolePermissions
          : Array.isArray(body.updateOrgStaffTemplate)
          ? { staff: body.updateOrgStaffTemplate }
          : null;
      if (!rolePermissions || typeof rolePermissions !== 'object') {
        return NextResponse.json({ error: 'Invalid rolePermissions payload' }, { status: 400 });
      }
      const staffDel = validateDelegatedPermissions({
        actorIsOwner: callerIsOwner,
        actorIsPlatformAdmin: isPlatformAdmin,
        actorEffectivePermissions: callerPerms,
        requestedRole: 'staff',
        requestedPermissions: Array.isArray(rolePermissions.staff) ? rolePermissions.staff : [],
      });
      if (!staffDel.ok) {
        return NextResponse.json({ error: staffDel.error }, { status: 403 });
      }
      await adminDb!.collection('businesses').doc(businessId).set(
        {
          settings: {
            rolePermissions: { staff: staffDel.sanitizedPermissions },
            updatedAt: FieldValue.serverTimestamp(),
          },
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      await adminDb!.collection('auditLogs').add({
        businessId,
        action: 'ROLE_TEMPLATE_UPDATED',
        performedByUid: callerUid,
        performedByEmail: callerEmail,
        entityId: businessId,
        details: { newStaffDefaults: staffDel.sanitizedPermissions },
        timestamp: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
      });
      invalidateAuthCache();
      return NextResponse.json({ success: true });
    }

    const {
      memberId,
      role,
      roles,
      roleTemplateId,
      customPermissions,
      useCustomPermissions,
      status,
      requestPasswordReset,
    } = body;

    if (!memberId) {
      return NextResponse.json({ error: 'Missing memberId' }, { status: 400 });
    }

    const memberRef = adminDb!.collection('businessMembers').doc(memberId);
    const memberSnap = await memberRef.get();

    if (!memberSnap.exists) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }

    const existingMember = memberSnap.data()!;
    if (existingMember.businessId !== businessId) {
      return NextResponse.json({ error: 'Forbidden: Member belongs to another organization' }, { status: 403 });
    }

    const targetIsSelf = existingMember.userId === callerUid;
    const targetIsCurrentlyOwner =
      existingMember.role === 'owner' ||
      (Array.isArray(existingMember.roles) && existingMember.roles.includes('owner'));

    if (targetIsCurrentlyOwner && !callerIsOwner && !isPlatformAdmin) {
      return NextResponse.json(
        { error: 'Forbidden: Non-owner staff cannot modify an organization owner.' },
        { status: 403 }
      );
    }

    const hasPermissionOrRoleChange =
      role !== undefined ||
      roles !== undefined ||
      customPermissions !== undefined ||
      useCustomPermissions !== undefined ||
      roleTemplateId !== undefined;

    if (
      hasPermissionOrRoleChange &&
      !callerIsOwner &&
      !isPlatformAdmin &&
      !callerPerms.includes('MANAGE_ACCESS_CONTROL')
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Missing MANAGE_ACCESS_CONTROL permission to modify roles or permissions.' },
        { status: 403 }
      );
    }

    const requestedRoleNormalized = role ? normalizeBusinessRole(role) : normalizeBusinessRole(existingMember.role);
    const delegation = validateDelegatedPermissions({
      actorIsOwner: callerIsOwner,
      actorIsPlatformAdmin: isPlatformAdmin,
      actorEffectivePermissions: callerPerms,
      requestedRole: requestedRoleNormalized,
      requestedPermissions: Array.isArray(customPermissions)
        ? customPermissions
        : existingMember.customPermissions || [],
      targetIsSelf: targetIsSelf && hasPermissionOrRoleChange,
    });
    if (!delegation.ok) {
      return NextResponse.json({ error: delegation.error }, { status: 403 });
    }

    const updateData: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
      updatedByUid: callerUid,
      updatedByEmail: callerEmail,
      permissionsVersion: FieldValue.increment(1),
    };
    if (role && isValidStaffRole(role)) {
      updateData.role = requestedRoleNormalized;
    }
    if (Array.isArray(roles)) {
      const validRoles = roles.map((r: string) => normalizeBusinessRole(r));
      if (validRoles.length > 0) {
        updateData.roles = validRoles;
        if (!role || !validRoles.includes(requestedRoleNormalized)) {
          updateData.role = validRoles[0];
        }
      }
    } else if (role && isValidStaffRole(role)) {
      updateData.roles = [requestedRoleNormalized];
    }

    if (typeof roleTemplateId === 'string') {
      updateData.roleTemplateId = roleTemplateId;
    }
    if (requestedRoleNormalized === 'owner') {
      // Owners always hold full org privileges; clear stale custom staff overrides
      updateData.useCustomPermissions = false;
      updateData.customPermissions = [];
    } else {
      if (Array.isArray(customPermissions)) {
        updateData.customPermissions = delegation.sanitizedPermissions;
      }
      if (typeof useCustomPermissions === 'boolean') {
        updateData.useCustomPermissions = useCustomPermissions;
      }
    }
    if (status) {
      if (!['active', 'suspended', 'invited'].includes(String(status))) {
        return NextResponse.json({ error: 'Invalid member status' }, { status: 400 });
      }
      if (targetIsSelf && status === 'suspended') {
        return NextResponse.json({ error: 'Cannot suspend your own account.' }, { status: 400 });
      }
      updateData.status = status;
    }

    // Security fix (CRITICAL ATO prevention): NEVER mint or return generatePasswordResetLink()
    // OOB tokens to organization staff, because Firebase Auth identities span tenants.
    if (requestPasswordReset) {
      return NextResponse.json(
        {
          error:
            'Security Policy: Administrators cannot generate password reset links for existing global accounts. Ask the team member to use "Forgot Password" on the sign-in screen.',
        },
        { status: 403 }
      );
    }

    await memberRef.update(updateData);

    await adminDb!.collection('auditLogs').add({
      businessId,
      action: hasPermissionOrRoleChange ? 'STAFF_PERMISSIONS_UPDATED' : 'STAFF_STATUS_UPDATED',
      performedByUid: callerUid,
      performedByEmail: callerEmail,
      entityId: memberId,
      details: {
        targetUid: existingMember.userId,
        targetEmail: existingMember.userEmail,
        before: {
          role: existingMember.role,
          status: existingMember.status,
          useCustomPermissions: Boolean(existingMember.useCustomPermissions),
          customPermissions: existingMember.customPermissions || [],
        },
        after: {
          role: updateData.role || existingMember.role,
          status: updateData.status || existingMember.status,
          useCustomPermissions:
            updateData.useCustomPermissions !== undefined
              ? updateData.useCustomPermissions
              : Boolean(existingMember.useCustomPermissions),
          customPermissions: updateData.customPermissions || existingMember.customPermissions || [],
        },
      },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });

    invalidateAuthCache(existingMember.userId);

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error('Update staff error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update staff member' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { authContext, errorResponse } = await verifyApiAuth(req, {
      requiredPermission: 'MANAGE_STAFF',
    });
    if (errorResponse) return errorResponse;

    const { businessId, uid: callerUid, email: callerEmail, role: callerRole, roles: callerRoles, isPlatformAdmin } = authContext!;
    const callerIsOwner =
      callerRole === 'owner' || (Array.isArray(callerRoles) && callerRoles.includes('owner'));
    const url = new URL(req.url);
    const memberId = url.searchParams.get('memberId');

    if (!memberId) {
      return NextResponse.json({ error: 'Missing memberId query parameter' }, { status: 400 });
    }

    const memberRef = adminDb!.collection('businessMembers').doc(memberId);
    const memberSnap = await memberRef.get();

    if (!memberSnap.exists) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }

    const targetData = memberSnap.data()!;
    if (targetData.businessId !== businessId) {
      return NextResponse.json({ error: 'Forbidden: Member belongs to another organization' }, { status: 403 });
    }

    if (targetData.userId === callerUid) {
      return NextResponse.json({ error: 'Cannot remove yourself from organization membership' }, { status: 400 });
    }

    if (targetData.role === 'owner' && !callerIsOwner && !isPlatformAdmin) {
      return NextResponse.json({ error: 'Forbidden: Only an Owner may remove another Owner.' }, { status: 403 });
    }

    await memberRef.delete();
    await adminDb!.collection('auditLogs').add({
      businessId,
      action: 'STAFF_REMOVED',
      performedByUid: callerUid,
      performedByEmail: callerEmail,
      entityId: memberId,
      details: { targetUid: targetData.userId, targetEmail: targetData.userEmail, role: targetData.role },
      timestamp: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
    invalidateAuthCache(targetData.userId);

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error('Delete staff error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to remove staff member' },
      { status: 500 }
    );
  }
}
